/**
 * Discounts, service charge, package and cancellation over a real PostgreSQL: what is sent, printed, given back and counted. The
 * amounts themselves: test/descriptions.spec.ts and test/refunds.spec.ts.
 */
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('the words that Revenu Québec wants on a line', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: Awaited<ReturnType<Harness['staff']>>;
  beforeAll(async () => {
    h = await Harness.start();
    b = await h.business();
    cashier = await h.staff(b);
    device = await h.certifiedDevice(b);
  }, 60_000);
  afterAll(() => h.stop());

  const boss = () => b.admin.token;
  const POUTINES = { description: 'Poutine', quantity: '2', unitPriceCents: 1299, tax: 'FP', discount: { percent: '10' } };
  const COFFEE = { description: 'Café', quantity: '1', unitPriceCents: 275, tax: 'FP' };
  const call = (p: string, body: object, token = boss()) => h.api('POST', `/transactions${p}`, body, token);
  const sell = (extra: object = {}, token = boss()) => h.ok('POST', '/transactions', { deviceId: device, items: [POUTINES, COFFEE], discount: { cents: 113 }, servicePercent: '15', paymentMode: 'CRE', serviceType: 'CMP', ...extra }, token);
  const table = (extra: object = {}) => sell({ documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '4', ...extra });
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, boss());
  const printed = async (id: string): Promise<string[]> => (await h.ok('GET', `/transactions/${id}/receipt`, undefined, boss())).text80mm.map((l: string) => l.trim().replace(/\s+/g, ' '));
  const shown = (tx: any) => tx.items.map((i: any) => `${i.quantity} ${i.description} ${i.totalCents}`);
  const said = ['2 Poutine 2598', '1 Rabais 10 % : Poutine -260', '1 Café 275', '1 Rabais -113', '1 Frais de service 15 % 375'];

  it('a sale with all of them: signed, sent and printed line by line, with the taxes of what is left to pay', async () => {
    const sale = await sell();
    expect(shown(sale)).toEqual(said);
    expect(sale).toMatchObject({ subtotalCents: 2875, tpsCents: 144, tvqCents: 287, totalCents: 3306, mevStatus: 'ACCEPTED' });
    expect(sale.items.map((i: any) => [i.kind, i.percent, i.ofLine])).toEqual([[null, null, null], ['DISCOUNT', '10', 0], [null, null, null], ['DISCOUNT', null, null], ['SERVICE', '15', null]]);
    expect(sale.requestJson.items[1]).toMatchObject({ descr: 'Rabais 10 % : Poutine', qte: '1', unitr: '-2.60', prix: '-2.60', tax: 'FP' });
    expect(sale.requestJson.mont).toMatchObject({ avantTax: '28.75', TPS: '1.44', TVQ: '2.87', apresTax: '33.06' });
    expect(JSON.stringify(sale.requestJson)).not.toMatch(/DISCOUNT|percent|ofLine/); // only what is published leaves
    expect(await printed(sale.id)).toEqual(expect.arrayContaining(['2 x Poutine 25,98 $ FP', 'Rabais 10 % : Poutine -2,60 $ FP', 'Rabais -1,13 $ FP', 'Frais de service 15 % 3,75 $ FP', 'Sous-total 28,75 $']));
  });

  it('at a table: given on a bill that is open, kept by the receipt and by a copy; the log says the bill went down', async () => {
    const order = await h.ok('POST', '/transactions', { deviceId: device, items: [{ ...POUTINES, discount: undefined }, COFFEE], documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', printFormat: 'NON' }, cashier.token);
    const bill = (await call(`/${order.id}/revise`, { items: [POUTINES, COFFEE], discount: { cents: 113 }, servicePercent: '15', printFormat: 'PAP' }, cashier.token)).body;
    expect(shown(bill)).toEqual(said);
    const less = (await call(`/${bill.id}/revise`, { items: [POUTINES, COFFEE], discount: { percent: '50' } }, cashier.token)).body;
    expect(shown(less)).toEqual([...said.slice(0, 3), '1 Rabais 50 % -1307']);
    expect(await h.prisma.auditLog.count({ where: { entityId: less.id, eventType: 'TRANSACTION_MODIFIED', userId: cashier.id } })).toBe(1);
    const receipt = (await call(`/${less.id}/close`, { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'PAP' }, cashier.token)).body;
    const copy = (await call(`/${receipt.id}/reprint`, { mode: 'RPR' })).body;
    for (const same of [receipt, copy]) {
      expect(shown(same)).toEqual(shown(less));
      expect(same).toMatchObject({ totalCents: less.totalCents, tpsCents: less.tpsCents, mevStatus: 'ACCEPTED' });
      expect(same.items[1]).toMatchObject({ kind: 'DISCOUNT', percent: '10', ofLine: 0 }); // what a refund or a correction needs
    }
  });

  it('a refund gives back the price that was paid; then the rest, to the cent', async () => {
    const sale = await sell();
    const [poutines, tenPercent, coffee] = sale.items;
    expect(await call(`/${sale.id}/credit-note`, { itemIds: [tenPercent.id] })).toMatchObject({ status: 400 }); // it follows its item
    expect(await call(`/${sale.id}/items/${tenPercent.id}/price`, { newUnitPriceCents: 0 })).toMatchObject({ status: 400 });
    const one = (await call(`/${sale.id}/credit-note`, { items: [{ id: poutines.id, quantity: '1' }] })).body;
    expect(shown(one)).toEqual(['1 Poutine -1299', '1 Rabais 10 % : Poutine 130', '1 Rabais 51', '1 Frais de service 15 % -168']); // 12,99 - 10 %, its share of 1,13 $, and 15 %
    expect(one).toMatchObject({ subtotalCents: -1286, mevStatus: 'ACCEPTED' });
    for (const i of one.items) expect(i.unitPriceCents * Number(i.quantity)).toBe(i.totalCents);
    expect((await read(sale.id)).left.items.map((i: any) => [i.quantity, i.totalCents])).toEqual([['1', 1299], ['1', -130], ['1', 275], ['1', -62], ['1', 207]]);
    const rest = (await call(`/${sale.id}/credit-note`, { itemIds: [poutines.id, coffee.id] })).body;
    expect(await read(sale.id)).toMatchObject({ status: 'CREDITED', left: { subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0 } });
    expect(one.totalCents + rest.totalCents).toBe(-sale.totalCents);
    // Changing one price afterwards gives back what was paid for it, then sells it again.
    const other = await sell();
    const changed = (await call(`/${other.id}/items/${other.items[2].id}/price`, { newUnitPriceCents: 300 })).body;
    expect([shown(changed.creditNote), shown(changed.replacement)]).toEqual([['1 Café -275', '1 Rabais 12', '1 Frais de service 15 % -39'], ['1 Café 300']]);
  });

  it('a receipt with a wrong discount is corrected: given back whole, then issued as it should have been', async () => {
    const wrong = await sell();
    const right = (await call(`/${wrong.id}/correct`, { items: [POUTINES, COFFEE], servicePercent: '15', paymentMode: 'CRE' })).body;
    expect(shown(right)).toEqual(['2 Poutine 2598', '1 Rabais 10 % : Poutine -260', '1 Café 275', '1 Frais de service 15 % 392']);
    expect(await read(right.creditNote.id)).toMatchObject({ totalCents: -wrong.totalCents });
    expect(await read(wrong.id)).toMatchObject({ status: 'CREDITED', correctedBy: { id: right.id } });
  });

  it('free, or paid in a package: nothing to pay, and an invoice all the same', async () => {
    const free = await sell({ items: [COFFEE], discount: { percent: '100' }, servicePercent: undefined, paymentMode: 'AUC' });
    expect(free).toMatchObject({ totalCents: 0, paymentMode: 'AUC', printFormat: 'PAP', mevStatus: 'ACCEPTED' });
    expect(shown(free)).toEqual(['1 Café 275', '1 Rabais 100 % -275']);
    const packaged = await sell({ items: [{ description: 'Souper', quantity: '2', unitPriceCents: 3500, inPackage: true }, { ...COFFEE, inPackage: true }], discount: undefined, servicePercent: undefined, paymentMode: 'AUC' });
    expect(packaged).toMatchObject({ subtotalCents: 0, tpsCents: 0, totalCents: 0, mevStatus: 'ACCEPTED' });
    expect(await printed(packaged.id)).toEqual(expect.arrayContaining(['FORFAIT -72,75 $ FP', '2 x Souper 70,00 $ FP', '1 x Café 2,75 $ FP', 'Paiement : Aucun paiement']));
    expect(await call(`/${packaged.id}/credit-note`, { itemIds: [packaged.items[1].id] })).toMatchObject({ status: 400 }); // paid elsewhere, given back there
  });

  it('what MEV-WEB refused is done again with the same discounts; an entry given up is sent with them', async () => {
    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const refused = await sell();
    expect(refused.mevStatus).toBe('REJECTED');
    const again = (await call(`/${refused.id}/redo`, {})).body;
    expect([again.mevStatus, shown(again)]).toEqual(['ACCEPTED', said]);
    const given = (await call('/without-payment', { outcome: 'ABANDONED', deviceId: device, items: [POUTINES], servicePercent: '15' })).body;
    expect([given.printMode, shown(given)]).toEqual(['ANN', ['2 Poutine 2598', '1 Rabais 10 % : Poutine -260', '1 Frais de service 15 % 351']]);
  });

  it('« divers » and what is no discount are refused, on a sale and in the menu; nothing is issued', async () => {
    const before = await h.prisma.transaction.count({ where: { deviceId: device } });
    const sale = (item: object, extra: object = {}) => call('', { deviceId: device, items: [{ ...COFFEE, ...item }], paymentMode: 'CRE', ...extra });
    for (const description of ['Divers', 'Boissons diverses', 'Rabais']) expect((await sale({ description })).status).toBe(422);
    for (const discount of [{ cents: 276 }, {}, { percent: '10', cents: 5 }]) expect((await sale({ discount })).status).toBe(422);
    for (const discount of [{ percent: '0' }, { percent: '101' }, { percent: '-5' }, { percent: 'x' }, { cents: 0 }, { cents: 1.5 }]) expect((await sale({ discount })).status).toBe(400);
    for (const servicePercent of ['0', '100.01', '1e1']) expect((await sale({}, { servicePercent })).status).toBe(400);
    expect((await call('', { deviceId: device, items: [COFFEE, { ...COFFEE, tax: 'NON' }], discount: { cents: 100 }, paymentMode: 'CRE' })).body.errors[0]).toMatchObject({ field: 'discount' });
    expect(await h.prisma.transaction.count({ where: { deviceId: device } })).toBe(before);
    for (const name of ['Articles divers', 'Rabais étudiant']) expect((await h.api('POST', '/menu', { items: [{ name, unitPriceCents: 500, tax: 'FP' }] }, boss())).status).toBe(422);
    const { items } = await h.ok('POST', '/menu', { items: [{ name: 'Café', unitPriceCents: 275, tax: 'FP' }] }, boss());
    expect((await h.api('PUT', `/menu/${items[0].id}`, { name: 'Divers' }, boss())).status).toBe(422);
  });

  it('the owner sees what was given: a filter, a total, a column of the file, a line of the register closing', async () => {
    const other = await h.business();
    const register = await h.certifiedDevice(other);
    const make = (extra: object) => h.ok('POST', '/transactions', { deviceId: register, items: [COFFEE], paymentMode: 'ARG', ...extra }, other.admin.token);
    await make({});
    const cheaper = await make({ discount: { cents: 75 } });
    await make({ items: [{ ...COFFEE, discount: { percent: '20' } }] });
    await h.ok('POST', `/transactions/${cheaper.id}/credit-note`, { full: true }, other.admin.token);
    await make({ documentKind: 'ADDITION', paymentMode: 'AUC', discount: { percent: '50' } }); // not a sale yet
    const list = await h.ok('GET', '/transactions/search?kind=DISCOUNTED', undefined, other.admin.token);
    expect([list.total, list.totals.discountCents, list.totals.receipts, list.totals.creditNotes]).toEqual([3, -55, 2, 1]);
    expect((await h.ok('GET', '/transactions/search', undefined, other.admin.token)).totals).toMatchObject({ discountCents: -55, receipts: 3 });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date());
    const csv = (await (await h.raw('GET', `/transactions/export?from=${today}&to=${today}`, other.admin.token)).text()).split('\r\n').map((l) => l.split(';'));
    const column = csv[0].indexOf('Dont rabais');
    expect(csv.slice(1, 5).map((l) => l[column])).toEqual(['', '-0,75', '-0,55', '0,75']);
    const shift = await h.ok('GET', `/closings/current?deviceId=${register}`, undefined, other.admin.token);
    expect(shift.summary.discountCents).toBe(-55);
    const closing = await h.ok('POST', '/closings', { deviceId: register, from: shift.from, upTo: shift.upTo, floatCents: 0, countedCents: 500, leftCents: 0 }, other.admin.token);
    expect(closing.text80mm.join('\n')).toMatch(/Avant taxes +4,95 \$\n {2}rabais déduits +-0,55 \$/);
  });

  describe('cancelling a bill that nobody has to pay', () => {
    const cancel = (id: string, reason: unknown, token = boss()) => call(`/${id}/close`, { outcome: 'CANCELLED', reason }, token);

    it('a manager, with the reason: sent, and said on the document; the bill waits for nothing any more', async () => {
      const bill = await table();
      expect((await cancel(bill.id, 'Erreur de saisie', cashier.token)).status).toBe(403);
      for (const reason of [undefined, '   ', 'x'.repeat(81)]) expect((await cancel(bill.id, reason)).status).toBe(400);
      expect((await cancel(bill.id, 'Raisons diverses')).status).toBe(422);
      const { status, body: closed } = await cancel(bill.id, '  Erreur   de saisie ');
      expect(status).toBe(201);
      expect(closed).toMatchObject({ transactionType: 'RFER', printMode: 'ANN', paymentMode: 'AUC', printFormat: 'NON', totalCents: bill.totalCents, mevStatus: 'ACCEPTED', relatedTransactionId: bill.id });
      expect(shown(closed)).toEqual([...said, '1 Annulation : Erreur de saisie 0']);
      expect(closed.requestJson.items.at(-1)).toMatchObject({ descr: 'Annulation : Erreur de saisie', prix: '0.00' });
      const text = await printed(closed.id);
      expect(text).toContain('FACTURE ANNULÉE');
      expect(text).not.toContain('ANNULATION');
      expect(await h.ok('GET', `/transactions/${bill.id}/settlement`, undefined, boss())).toMatchObject({ canClose: false, closedBy: { id: closed.id } });
      expect((await cancel(bill.id, 'Encore')).body.error).toBe('bill_closed');
      const log = await h.prisma.auditLog.findFirstOrThrow({ where: { entityId: closed.id, eventType: 'TRANSACTION_CREATED' } });
      expect(log).toMatchObject({ severity: 'WARNING', userId: b.admin.id, metadata: { action: 'billCancelled' } });
      expect(log.description).not.toContain('Erreur'); // what a person typed stays on the document
      // It is no sale.
      const sales = await h.ok('GET', `/transactions/search?kind=SALES&q=${encodeURIComponent('Erreur de saisie')}`, undefined, boss());
      expect(sales.total).toBe(0);
    });

    it('a refused estimate says so too; a quote needs nothing', async () => {
      const estimate = await table({ documentKind: 'ESTIMATE' });
      const closed = (await call(`/${estimate.id}/close`, { outcome: 'REFUSED' }, cashier.token)).body;
      const text = (await printed(closed.id)).join(' ');
      expect(text).toContain('Annulation : refusée par le 0,00 $ NON client');
      expect(text).toContain('ESTIMATION ANNULÉE');
      const quote = await table({ documentKind: 'QUOTE' });
      expect((await cancel(quote.id, 'Erreur')).status).toBe(400);
    });
  });
});
