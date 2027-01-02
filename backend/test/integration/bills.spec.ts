/**
 * From the bill to its closing receipt, customers who leave without paying, abandoned entries (src/transactions/bills.ts),
 * on PostgreSQL and the local simulator. The simulator checks what Revenu Québec publishes, not its real answers.
 */
import { MevWebService } from '../../src/mev-web/mev-web.service';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('bills and their closing receipts (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });
  const ITEMS = [{ description: "Table d'hôte", quantity: '2', unitPriceCents: 2400, tax: 'FP' }, { description: 'Café', quantity: '1', unitPriceCents: 325, tax: 'FP' }];
  const bill = async (documentKind = 'ADDITION', extra: object = {}) => {
    const r = await h.api('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'ARG', documentKind, serviceType: 'TBL', tableNumber: '12', numberOfCovers: 2, ...extra }, b.admin.token);
    expect(r).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED' } });
    return r.body;
  };
  const close = (id: string, body: object, token = b.admin.token) => h.api('POST', `/transactions/${id}/close`, body, token);
  const closed = async (id: string, body: object, token?: string) => {
    const r = await close(id, body, token);
    expect(r.status).toBe(201);
    return r.body;
  };
  const open = async (token = b.admin.token) => h.ok('GET', '/transactions/open', undefined, token);
  /** What the list of transactions shows with one of its filters, the latest first. */
  const listed = async (kind: string) => (await h.ok('GET', `/transactions/search?kind=${kind}`, undefined, b.admin.token)).items.map((t: any) => t.id);
  const settlement = (id: string, token = b.admin.token) => h.ok('GET', `/transactions/${id}/settlement`, undefined, token);
  const sentAs = async (id: string) => (await h.prisma.transaction.findUniqueOrThrow({ where: { id } })).requestJson as any;
  const today = () => h.ok('GET', '/transactions/daily-summary', undefined, b.admin.token);
  const text = (r: any) => r.receipt.text80mm.join('\n') as string;

  it('an addition waits for its closing receipt; once paid, the receipt refers to it, with the same items and the same taxes', async () => {
    const addition = await bill();
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: addition.id, documentKind: 'ADDITION', tableNumber: '12', totalCents: addition.totalCents, device: 'Caisse' }] });
    expect(await listed('OPEN')).toEqual([addition.id]);
    expect(await settlement(addition.id)).toEqual({ canClose: true, closedBy: null, replacedBy: null, revises: null, closes: null, split: null, groupedInto: null, groups: [], refused: null });
    const receipt = await closed(addition.id, { outcome: 'PAID', paymentMode: 'CRE', tipCents: 1000 });
    expect(receipt).toMatchObject({ mevStatus: 'ACCEPTED', documentKind: 'RECEIPT', transactionType: 'RFER', printMode: 'FAC', printFormat: 'PAP', paymentMode: 'CRE', tipCents: 1000, serviceType: 'TBL', tableNumber: '12', numberOfCovers: 2, totalCents: addition.totalCents, tpsCents: addition.tpsCents, tvqCents: addition.tvqCents });
    expect((await sentAs(receipt.id)).refs).toEqual([{ noTrans: addition.noTrans, datTrans: addition.datTrans, avantTax: '51.25' }]);
    expect((await sentAs(receipt.id)).items).toEqual((await sentAs(addition.id)).items);
    expect(text(receipt)).toMatch(/PAIEMENT REÇU/);
    expect(text(receipt)).toMatch(new RegExp(`transaction ${addition.noTrans}\\s+du `));
    expect(await open()).toEqual({ count: 0, bills: [] });
    expect([await listed('OPEN'), await listed('UNPAID'), await listed('LOST')]).toEqual([[], [addition.id], []]);
    expect(await settlement(addition.id)).toMatchObject({ canClose: false, closedBy: { id: receipt.id, printMode: 'FAC' } });
    expect(await settlement(receipt.id)).toMatchObject({ canClose: false, closedBy: null, closes: { id: addition.id, documentKind: 'ADDITION' } });
  });

  it('nothing is paid on an addition: « Aucun paiement » is sent, no tip, no payment on the document (was: « Argent comptant »)', async () => {
    const addition = await bill('ADDITION', { paymentMode: 'ARG', tipCents: 500 });
    const sent = await sentAs(addition.id);
    expect([sent.typTrans, sent.modPai, sent.mont.pourb, sent.refs]).toEqual(['ADDI', 'AUC', undefined, undefined]);
    expect(text(addition)).toMatch(/FACTURE ORIGINALE/);
    expect(text(addition)).not.toMatch(/Paiement/);
  });

  it('the customer left without paying: all is sent, nothing for the customer, a copy for the merchant, and the log says who', async () => {
    const before = await today();
    const cashier = await h.staff(b);
    const addition = await bill();
    const unpaid = await closed(addition.id, { outcome: 'UNPAID' }, cashier.token);
    const sent = await sentAs(unpaid.id);
    expect(unpaid.mevStatus).toBe('ACCEPTED');
    expect([sent.typTrans, sent.modImpr, sent.modPai, sent.formImpr, sent.refs[0].noTrans, sent.mont.apresTax]).toEqual(['RFER', 'PSP', 'AUC', 'NON', addition.noTrans, (addition.totalCents / 100).toFixed(2)]);
    expect(text(unpaid)).toMatch(/PAIEMENT NON REÇU/);
    expect(text(unpaid)).not.toMatch(/PAIEMENT REÇU/);
    expect(await open()).toMatchObject({ count: 0 });
    expect(await today()).toEqual(before); // no money came in
    expect(await listed('LOST')).toEqual([unpaid.id]);
    const log = await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token);
    expect(log.entries.find((e: any) => e.action === 'leftUnpaid')).toMatchObject({ severity: 'WARNING', by: { id: cashier.id } });
    // The merchant's copy only.
    expect((await h.api('POST', `/transactions/${unpaid.id}/reprint`, { mode: 'RPR' }, b.admin.token)).status).toBe(400);
    const copy = await h.ok('POST', `/transactions/${unpaid.id}/reprint`, { mode: 'DUP' }, b.admin.token);
    expect(copy.mevStatus).toBe('ACCEPTED');
    expect(text(copy)).toMatch(/PAIEMENT NON REÇU[\s\S]*COPIE DU COMMERÇANT[\s\S]*NE PAS REMETTRE AU CLIENT/);
    expect((await h.api('POST', `/transactions/${unpaid.id}/credit-note`, {}, b.admin.token)).status).toBe(400);
    expect((await h.api('POST', `/transactions/${unpaid.id}/items`, { description: 'Thé', unitPriceCents: 250 }, b.admin.token)).status).toBe(400);
  });

  it('two people close the same addition at the same moment: one receipt, and the other is told', async () => {
    const addition = await bill();
    const cashier = await h.staff(b);
    const answers = await Promise.all([close(addition.id, { outcome: 'PAID', paymentMode: 'DEB' }), close(addition.id, { outcome: 'UNPAID' }, cashier.token), close(addition.id, { outcome: 'PAID', paymentMode: 'ARG' }, cashier.token)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409, 409]);
    const winner = answers.find((a) => a.status === 201)!.body;
    for (const a of answers.filter((x) => x.status === 409)) expect(a.body).toMatchObject({ error: 'bill_closed', closedBy: winner.id });
    expect(await h.prisma.transaction.count({ where: { relatedTransactionId: addition.id } })).toBe(1);
    expect((await close(addition.id, { outcome: 'PAID', paymentMode: 'ARG' })).status).toBe(409);
    expect((await h.sell(b.admin.token, device)).body.mevStatus).toBe('ACCEPTED'); // nothing of the refused ones is left in the chain
  });

  it('an estimate is paid, refused or left unpaid; a quote only needs something when it is accepted', async () => {
    const refused = await bill('ESTIMATE');
    const cancelled = await closed(refused.id, { outcome: 'REFUSED' });
    expect([cancelled.transactionType, cancelled.printMode, cancelled.paymentMode, cancelled.printFormat, cancelled.mevStatus]).toEqual(['RFER', 'ANN', 'AUC', 'NON', 'ACCEPTED']);
    expect(text(cancelled)).toMatch(/ESTIMATION ANNULÉE/);
    expect(text(cancelled)).not.toMatch(/PAIEMENT/);
    expect((await closed((await bill('ESTIMATE')).id, { outcome: 'PAID', paymentMode: 'DEB' })).mevStatus).toBe('ACCEPTED');
    const quote = await bill('QUOTE');
    expect(await open()).toMatchObject({ count: 0 });
    expect(await settlement(quote.id)).toMatchObject({ canClose: true });
    for (const outcome of ['REFUSED', 'UNPAID']) expect((await close(quote.id, { outcome })).status).toBe(400);
    expect((await closed(quote.id, { outcome: 'PAID', paymentMode: 'DEB' })).mevStatus).toBe('ACCEPTED');
    expect((await close((await bill()).id, { outcome: 'REFUSED' })).status).toBe(400); // an addition is not refused: it is UNPAID
  });

  it('a free addition is closed without payment', async () => {
    const free = (await h.api('POST', '/transactions', { deviceId: device, items: [{ description: 'Café offert', unitPriceCents: 0 }], paymentMode: 'AUC', documentKind: 'ADDITION' }, b.admin.token)).body;
    expect(await closed(free.id, { outcome: 'PAID', paymentMode: 'ARG' })).toMatchObject({ printMode: 'FAC', paymentMode: 'AUC', totalCents: 0, mevStatus: 'ACCEPTED' });
  });

  it('refuses a payment that makes no sense', async () => {
    const addition = await bill();
    expect((await close(addition.id, { outcome: 'PAID' })).status).toBe(400);
    expect((await close(addition.id, { outcome: 'LATER', paymentMode: 'ARG' })).status).toBe(400);
    expect(await close(addition.id, { outcome: 'PAID', paymentMode: 'AUC' })).toMatchObject({ status: 422 });
    expect(await open()).toMatchObject({ count: 1 });
    const receipt = await h.sell(b.admin.token, device);
    expect((await close(receipt.body.id, { outcome: 'PAID', paymentMode: 'ARG' })).status).toBe(400);
  });

  it('during an outage the addition and its receipt are both signed, and both accepted afterwards, in order', async () => {
    await h.mevDown(true);
    const addition = (await h.api('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'AUC', documentKind: 'ADDITION' }, b.admin.token)).body;
    const receipt = await closed(addition.id, { outcome: 'PAID', paymentMode: 'ARG' });
    expect([addition.mevStatus, receipt.mevStatus]).toEqual(['OFFLINE_PENDING', 'OFFLINE_PENDING']);
    await h.mevDown(false);
    expect(await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token)).toMatchObject({ accepted: 2, pendingCount: 0 });
  });

  /** What MEV-WEB will refuse: it does not know the person who signs it. What is stored stays what was signed. */
  const signedByUnknown = async (create: () => Promise<any>) => {
    const signer = { id: b.admin.id };
    const { mevUserName } = await h.prisma.sEVUser.findUniqueOrThrow({ where: signer });
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName: 'PERSONNE-INCONNUE' } });
    const tx = await create();
    await h.prisma.sEVUser.update({ where: signer, data: { mevUserName } });
    return tx;
  };
  const refusedByMevWeb = async (create: () => Promise<any>) => {
    const tx = await signedByUnknown(create);
    expect(tx.mevStatus).toBe('REJECTED');
    return tx;
  };

  it('a closing receipt refused by MEV-WEB closes nothing: the addition waits again, and can be closed again', async () => {
    const addition = await bill();
    await refusedByMevWeb(() => closed(addition.id, { outcome: 'PAID', paymentMode: 'ARG' }));
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: addition.id }] });
    expect(await settlement(addition.id)).toMatchObject({ canClose: true, closedBy: null });
    expect((await closed(addition.id, { outcome: 'PAID', paymentMode: 'ARG' })).mevStatus).toBe('ACCEPTED');
    expect(await open()).toMatchObject({ count: 0 });
  });

  it('an addition refused by MEV-WEB cannot be referenced: it no longer waits', async () => {
    const addition = await refusedByMevWeb(async () => (await h.api('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'AUC', documentKind: 'ADDITION' }, b.admin.token)).body);
    expect(await open()).toMatchObject({ count: 0 });
    expect(await settlement(addition.id)).toMatchObject({ canClose: false });
    expect((await close(addition.id, { outcome: 'PAID', paymentMode: 'ARG' })).status).toBe(400);
  });

  it('an abandoned entry is sent as cancelled; a customer can leave without paying at the counter, without any addition', async () => {
    const before = await today();
    const entry = (outcome: string, extra: object = {}) => h.api('POST', '/transactions/without-payment', { outcome, deviceId: device, items: [{ description: 'Poutine', unitPriceCents: 1299 }], ...extra }, b.admin.token);
    const abandoned = await entry('ABANDONED');
    expect(abandoned).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED', transactionType: 'RFER', printMode: 'ANN', paymentMode: 'AUC', printFormat: 'NON', subtotalCents: 1299, relatedTransactionId: null } });
    const left = await entry('UNPAID', { serviceType: 'CMP' });
    expect(left).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED', transactionType: 'RFER', printMode: 'PSP', paymentMode: 'AUC', printFormat: 'NON' } });
    expect(await today()).toEqual(before);
    expect((await entry('PAID')).status).toBe(400);
    expect((await entry('ABANDONED', { items: [] })).status).toBe(400);
    expect(await entry('ABANDONED', { items: [{ description: 'Article sans nom', unitPriceCents: 0 }] })).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED', totalCents: 0 } }); // given up before its price
    const { entries } = await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token);
    expect(entries.filter((e: any) => ['saleAbandoned', 'leftUnpaid'].includes(e.action)).map((e: any) => e.action)).toEqual(['saleAbandoned', 'leftUnpaid', 'saleAbandoned']);
  });

  it('a training addition is no sale: it waits for nothing, and can be closed in training', async () => {
    const addition = await bill('ADDITION', { training: true });
    expect(await open()).toMatchObject({ count: 0 });
    expect(await closed(addition.id, { outcome: 'PAID', paymentMode: 'ARG' })).toMatchObject({ transactionMode: 'FOR', mevStatus: 'ACCEPTED' });
  });

  it('an addition is closed, not credited nor completed by a separate receipt', async () => {
    const addition = await bill();
    expect((await h.api('POST', `/transactions/${addition.id}/credit-note`, {}, b.admin.token)).status).toBe(400);
    expect((await h.api('POST', `/transactions/${addition.id}/items`, { description: 'Thé', unitPriceCents: 250 }, b.admin.token)).status).toBe(400);
    expect(await open()).toMatchObject({ count: 1 });
  });

  it('only the bills of one’s own business', async () => {
    const addition = await bill();
    const other = await h.business();
    expect((await close(addition.id, { outcome: 'UNPAID' }, other.admin.token)).status).toBe(404);
    expect((await h.api('GET', `/transactions/${addition.id}/settlement`, undefined, other.admin.token)).status).toBe(404);
    expect(await open(other.admin.token)).toEqual({ count: 0, bills: [] });
    expect((await h.api('GET', '/transactions/open')).status).toBe(401);
  });

  // ── Revised before it is paid ──
  const DESSERT = { description: 'Tarte au sucre', quantity: '1', unitPriceCents: 900, tax: 'FP' };
  const revise = (id: string, body: object, token = b.admin.token) => h.api('POST', `/transactions/${id}/revise`, body, token);
  const revised = async (id: string, body: object, token?: string) => {
    const r = await revise(id, body, token);
    expect(r.status).toBe(201);
    return r.body;
  };

  it('a revised addition says so, references the first one, and is the only one left to close', async () => {
    const first = await bill();
    const second = await revised(first.id, { items: [...ITEMS, DESSERT] });
    expect(second).toMatchObject({ mevStatus: 'ACCEPTED', documentKind: 'ADDITION', printMode: 'FAC', printFormat: 'PAP', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '12', numberOfCovers: 2, subtotalCents: first.subtotalCents + 900, replaces: 1 });
    const third = await revised(second.id, { items: [ITEMS[0], DESSERT], tableNumber: '', numberOfCovers: 0, serviceType: 'CMP' });
    expect(third).toMatchObject({ mevStatus: 'ACCEPTED', serviceType: 'CMP', tableNumber: null, numberOfCovers: null, replaces: 2 });
    for (const [version, count] of [[second, 'Remplace 1 facture'], [third, 'Remplace 2 factures']]) {
      const sent = await sentAs(version.id);
      expect([sent.typTrans, sent.modImpr, sent.modPai, sent.refs]).toEqual(['ADDI', 'FAC', 'AUC', [{ noTrans: first.noTrans, datTrans: first.datTrans, avantTax: '51.25' }]]);
      expect(text(version)).toMatch(new RegExp(`FACTURE RÉVISÉE\\s+${count}\\n`));
      expect(text(version)).not.toMatch(/FACTURE ORIGINALE/);
      expect(text(version)).toMatch(new RegExp(`transaction ${first.noTrans}\\s+du `));
    }
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: third.id }] });
    expect(await listed('OPEN')).toEqual([third.id]);
    expect(await settlement(first.id)).toMatchObject({ canClose: false, closedBy: null, replacedBy: { id: third.id }, revises: null });
    expect(await settlement(second.id)).toMatchObject({ canClose: false, closedBy: null, replacedBy: { id: third.id }, revises: { id: first.id } });
    expect(await settlement(third.id)).toMatchObject({ canClose: true, closedBy: null, replacedBy: null, revises: { id: first.id } });
    for (const old of [first, second]) {
      expect(await close(old.id, { outcome: 'PAID', paymentMode: 'ARG' })).toMatchObject({ status: 409, body: { error: 'bill_replaced', replacedBy: third.id } });
      expect(await revise(old.id, { items: ITEMS })).toMatchObject({ status: 409, body: { error: 'bill_replaced', replacedBy: third.id } });
    }
    const receipt = await closed(third.id, { outcome: 'PAID', paymentMode: 'DEB' });
    expect(receipt).toMatchObject({ mevStatus: 'ACCEPTED', totalCents: third.totalCents });
    expect((await sentAs(receipt.id)).refs).toMatchObject([{ noTrans: third.noTrans }]);
    expect(await open()).toMatchObject({ count: 0 });
    expect(await revise(third.id, { items: ITEMS })).toMatchObject({ status: 409, body: { error: 'bill_closed', closedBy: receipt.id } });
  });

  // ── At a table: the scenario that Revenu Québec publishes (« Remise de la facture », restaurants, « Service aux tables ») ──
  const print = (id: string) => h.ok('POST', `/transactions/${id}/printed`, {}, b.admin.token);

  it('at a table: the order is sent when it is taken, again with an extra item, then printed as the addition, then paid', async () => {
    const order = await bill('ADDITION', { printFormat: 'NON' });
    expect(await h.api('POST', `/transactions/${order.id}/printed`, {}, b.admin.token)).toMatchObject({ status: 409, body: { error: 'not_on_paper' } });
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: order.id, given: false }] });
    const more = await revised(order.id, { items: [...ITEMS, DESSERT] });
    const addition = await revised(more.id, { printFormat: 'PAP' });
    expect(addition).toMatchObject({ documentKind: 'ADDITION', serviceType: 'TBL', tableNumber: '12', numberOfCovers: 2, replaces: 2, subtotalCents: more.subtotalCents, tpsCents: more.tpsCents, tvqCents: more.tvqCents, totalCents: more.totalCents });
    await print(addition.id);
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: addition.id, given: true }] });
    const receipt = await closed(addition.id, { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'NON' });
    const all = [order, more, addition, receipt];
    expect(all.map((t) => t.mevStatus)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    const sent = await Promise.all(all.map((t) => sentAs(t.id)));
    expect(sent.map((t) => [t.typTrans, t.formImpr, t.modPai, t.refs?.[0].noTrans])).toEqual([
      ['ADDI', 'NON', 'AUC', undefined],
      ['ADDI', 'NON', 'AUC', order.noTrans],
      ['ADDI', 'PAP', 'AUC', order.noTrans],
      ['RFER', 'NON', 'DEB', addition.noTrans],
    ]);
    expect([sent[2].items, sent[3].items]).toEqual([sent[1].items, sent[1].items]);
    expect(await open()).toMatchObject({ count: 0 });
  });

  it('the receipt is for the customer, unless they have the addition and it only adds the payment mode', async () => {
    const unprinted = { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'NON' };
    const needed = async (id: string, body: object = unprinted) => expect(await close(id, body)).toMatchObject({ status: 422, body: { errors: [{ field: 'printFormat' }] } });
    const order = await bill('ADDITION', { printFormat: 'NON' });
    await needed(order.id); // the customer has nothing
    expect((await closed(order.id, { outcome: 'PAID', paymentMode: 'DEB' })).printFormat).toBe('PAP');
    const addition = await bill();
    await needed(addition.id); // it has not come out of the printer
    await print(addition.id);
    await needed(addition.id, { ...unprinted, tipCents: 500 }); // a tip is not on the addition
    const notNeeded = await closed(addition.id, unprinted);
    expect(notNeeded).toMatchObject({ printFormat: 'NON', mevStatus: 'ACCEPTED' });
    // What follows it is for the customer: an invoice for an item added afterwards, a credit note, both at once for a price.
    const after = (path: string, body: object) => h.ok('POST', `/transactions/${notNeeded.id}${path}`, body, b.admin.token);
    expect((await after('/items', { description: 'Thé', unitPriceCents: 250 })).printFormat).toBe('PAP');
    const [meal, coffee] = (await h.ok('GET', `/transactions/${notNeeded.id}`, undefined, b.admin.token)).items;
    const price = await after(`/items/${coffee.id}/price`, { newUnitPriceCents: 300 });
    expect([price.creditNote.printFormat, price.replacement.printFormat]).toEqual(['PAP', 'PAP']);
    expect(await h.api('POST', `/transactions/${notNeeded.id}/credit-note`, { items: [{ id: meal.id, quantity: '1' }], printFormat: 'NON' }, b.admin.token)).toMatchObject({ status: 422, body: { errors: [{ field: 'printFormat' }] } });
    expect((await after('/credit-note', { items: [{ id: meal.id, quantity: '1' }] })).printFormat).toBe('PAP');
    expect((await after(`/items/${meal.id}/remove`, {})).printFormat).toBe('PAP');
    const electronic = await bill('ADDITION', { printFormat: 'ELE' });
    await needed(electronic.id);
    expect(await open()).toMatchObject({ bills: [{ id: electronic.id, given: false }] });
    await h.ok('POST', `/transactions/${electronic.id}/sent`, { to: 'client@example.test' }, b.admin.token);
    expect(await open()).toMatchObject({ bills: [{ id: electronic.id, given: true }] });
    expect((await closed(electronic.id, unprinted)).printFormat).toBe('NON');
    const estimate = await bill('ESTIMATE');
    await print(estimate.id);
    await needed(estimate.id); // an estimate is no invoice
    expect((await closed(estimate.id, { outcome: 'REFUSED', printFormat: 'NON' })).printMode).toBe('ANN'); // nothing is paid, nothing is given
  });

  it('at the counter the customer is always given the invoice: « none » is refused, and nothing is issued', async () => {
    const before = await h.prisma.transaction.count({ where: { operatorId: b.operatorId } });
    expect(await h.api('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'ARG', printFormat: 'NON' }, b.admin.token)).toMatchObject({ status: 422, body: { errors: [{ field: 'printFormat' }] } });
    expect(await h.prisma.transaction.count({ where: { operatorId: b.operatorId } })).toBe(before);
  });

  it('issued again as it is: an order that was only recorded, never a bill the customer has', async () => {
    const addition = await bill();
    expect((await revise(addition.id, { printFormat: 'PAP' })).status).toBe(400); // that would be a copy
    expect((await revise(addition.id, { items: [] })).status).toBe(400);
  });

  it('the open bills of one table', async () => {
    const [five, six] = [await bill('ADDITION', { tableNumber: '5', printFormat: 'NON' }), await bill('ADDITION', { tableNumber: '6' })];
    const at = async (query: string) => (await h.ok('GET', `/transactions/open${query}`, undefined, b.admin.token)).bills.map((x: any) => x.id);
    expect(await at('?table=5')).toEqual([five.id]);
    expect(await at('?table=7')).toEqual([]);
    for (const everything of ['', '?table=', '?table=5&table=6']) expect(await at(everything)).toEqual([five.id, six.id]);
  });

  it('two screens revise and a third closes at the same moment: one of them only', async () => {
    const addition = await bill();
    const answers = await Promise.all([revise(addition.id, { items: [DESSERT] }), revise(addition.id, { items: [...ITEMS, DESSERT] }), close(addition.id, { outcome: 'PAID', paymentMode: 'DEB' })]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409, 409]);
    expect(await h.prisma.transaction.count({ where: { relatedTransactionId: addition.id } })).toBe(1);
  });

  it('an estimate and a quote are revised in their own words; a replaced quote is not closed', async () => {
    const estimate = await revised((await bill('ESTIMATE')).id, { items: ITEMS });
    expect(text(estimate)).toMatch(/ESTIMATION RÉVISÉE\s+Remplace 1 estimation\n/);
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: estimate.id }] });
    expect((await closed(estimate.id, { outcome: 'REFUSED' })).printMode).toBe('ANN');
    const quote = await bill('QUOTE');
    const better = await revised(quote.id, { items: [DESSERT] });
    expect(text(better)).toMatch(/SOUMISSION RÉVISÉE\s+Remplace 1 soumission\n/);
    expect(await open()).toMatchObject({ count: 0 });
    expect(await close(quote.id, { outcome: 'PAID', paymentMode: 'DEB' })).toMatchObject({ status: 409, body: { error: 'bill_replaced' } });
    expect((await closed(better.id, { outcome: 'PAID', paymentMode: 'DEB' })).mevStatus).toBe('ACCEPTED');
  });

  it('a revision refused by MEV-WEB replaces nothing: the one before it waits again', async () => {
    const first = await bill();
    const second = await revised(first.id, { items: [...ITEMS, DESSERT] });
    const refused = await refusedByMevWeb(() => revised(second.id, { items: [DESSERT] }));
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: second.id }] });
    expect(await settlement(second.id)).toMatchObject({ canClose: true, replacedBy: null });
    expect(await settlement(refused.id)).toMatchObject({ canClose: false, replacedBy: null });
    const again = await revised(second.id, { items: [DESSERT] });
    expect([again.replaces, again.mevStatus]).toEqual([2, 'ACCEPTED']);
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: again.id }] });
  });

  it('after an outage, only what MEV-WEB accepted counts, whatever it refused on the way', async () => {
    const flush = async () => { await h.mevDown(false); await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token); };
    const stateOf = async (id: string) => (await h.prisma.transaction.findUniqueOrThrow({ where: { id } })).mevStatus;
    // The revision is refused, its receipt is not: the customer has paid, nothing is left to close.
    const paid = await bill();
    await h.mevDown(true);
    const lost = await signedByUnknown(() => revised(paid.id, { items: [...ITEMS, DESSERT] }));
    const receipt = await closed(lost.id, { outcome: 'PAID', paymentMode: 'ARG' });
    await flush();
    expect([await stateOf(lost.id), await stateOf(receipt.id)]).toEqual(['REJECTED', 'ACCEPTED']);
    expect(await open()).toMatchObject({ count: 0 });
    expect(await settlement(paid.id)).toMatchObject({ canClose: false, closedBy: { id: receipt.id } });
    // Both are refused: the first one waits again.
    const waiting = await bill();
    await h.mevDown(true);
    const both = await signedByUnknown(async () => {
      const version = await revised(waiting.id, { items: [DESSERT] });
      return [version, await closed(version.id, { outcome: 'PAID', paymentMode: 'ARG' })];
    });
    expect(await open()).toMatchObject({ count: 0 });
    await flush();
    expect(await Promise.all(both.map((t: any) => stateOf(t.id)))).toEqual(['REJECTED', 'REJECTED']);
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: waiting.id }] });
    expect((await closed(waiting.id, { outcome: 'PAID', paymentMode: 'ARG' })).mevStatus).toBe('ACCEPTED');
  });

  it('the refusal of a version arrives while its receipt is being signed: the customer has paid, nothing is left to close', async () => {
    const receipt = (await h.sell(b.admin.token, device)).body;
    const first = await bill();
    await h.mevDown(true);
    const version = await signedByUnknown(() => revised(first.id, { items: [DESSERT] }));
    await h.mevDown(false);
    const mevWeb = h.app.get(MevWebService);
    const send = mevWeb.sendTransactions.bind(mevWeb);
    let signing!: () => void;
    const lockTaken = new Promise<void>((done) => { signing = done; });
    const answered = new Promise<void>((done) => {
      jest.spyOn(mevWeb, 'sendTransactions').mockImplementationOnce(async (...request) => {
        const answer = await send(...request);
        done();
        await lockTaken;
        return answer;
      });
    });
    const flushed = h.api('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    await answered;
    await h.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM "Device" WHERE id = ${device} FOR UPDATE`; // what issue() holds while it signs
      signing();
      await new Promise((done) => setTimeout(done, 500)); // the refusal is being written, or waits
      await db.transaction.update({ where: { id: receipt.id }, data: { relatedTransactionId: version.id } }); // stands for the receipt, stored now
    });
    await flushed;
    expect((await h.prisma.transaction.findUniqueOrThrow({ where: { id: version.id } })).mevStatus).toBe('REJECTED');
    expect(await open()).toMatchObject({ count: 0 });
    expect(await settlement(first.id)).toMatchObject({ canClose: false, closedBy: { id: receipt.id } });
  });

  it('a bill revised for less is written in the activity log, with who did it; for more, it is ordinary', async () => {
    const cashier = await h.staff(b);
    const first = await bill();
    const more = await revised(first.id, { items: [...ITEMS, DESSERT] }, cashier.token);
    const reduced = async () => (await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token)).entries.filter((e: any) => e.action === 'billReduced');
    expect(await reduced()).toEqual([]);
    await revised(more.id, { items: [ITEMS[1]] }, cashier.token);
    expect(await reduced()).toMatchObject([{ severity: 'WARNING', by: { id: cashier.id } }]);
  });

  it('a copy of a revised addition says the same as the original; only an open bill of one’s own business is revised', async () => {
    const version = await revised((await bill()).id, { items: [DESSERT] });
    const copy = await h.ok('POST', `/transactions/${version.id}/reprint`, { mode: 'RPR' }, b.admin.token);
    expect(text(copy)).toMatch(/FACTURE RÉVISÉE\s+Remplace 1 facture[\s\S]*REPRODUCTION/);
    expect((await revise(copy.id, { items: ITEMS })).status).toBe(400);
    expect((await revise((await h.sell(b.admin.token, device)).body.id, { items: ITEMS })).status).toBe(400);
    expect((await revise(version.id, { items: [] })).status).toBe(400);
    expect((await revise(version.id, { items: ITEMS }, (await h.business()).admin.token)).status).toBe(404);
    expect(await open()).toMatchObject({ count: 1, bills: [{ id: version.id }] }); // neither the copy nor the refusals change it
  });

  it('the dashboard says so when an addition is forgotten', async () => {
    const addition = await bill();
    const attention = async () => (await h.ok('GET', '/operators/mev-status', undefined, b.admin.token)).attention;
    expect(await attention()).toEqual([]);
    const createdAt = new Date(Date.now() - 13 * 3_600_000);
    await h.prisma.transaction.update({ where: { id: addition.id }, data: { createdAt } });
    expect(await attention()).toEqual([{ code: 'billsOpen', level: 'warning', count: 1, at: createdAt.toISOString() }]);
    await closed(addition.id, { outcome: 'UNPAID' });
    expect(await attention()).toEqual([]);
  });
});
