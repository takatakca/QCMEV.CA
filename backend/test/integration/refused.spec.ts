/**
 * What MEV-WEB refused (src/transactions/refused.ts), on PostgreSQL and the local simulator: done again once, for the same sale,
 * counted once, and never blindly when the answer to an earlier sending was lost.
 */
import { ReportsService } from '../../src/reports/reports';
import { Business, Harness, RUN_DB, hex } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('what MEV-WEB refused (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  let cashier: Awaited<ReturnType<Harness['staff']>>;
  beforeAll(async () => {
    h = await Harness.start();
  });
  afterAll(async () => {
    await h?.stop();
  });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
    cashier = await h.staff(b);
  });

  const item = (description: string, unitPriceCents: number, quantity = '1') => ({ description, quantity, unitPriceCents, tax: 'FP' });
  const MEAL = [item("Table d'hôte", 2400, '2'), item('Café', 325)];
  const DESSERT = item('Gâteau', 800);
  const post = (path: string, body: object = {}, token = b.admin.token, key?: string) => h.api('POST', `/transactions${path}`, body, token, undefined, key ? { 'Idempotency-Key': key } : {});
  const made = async (path: string, body: object = {}) => {
    const r = await post(path, body);
    expect([path, r.status, r.body?.message]).toEqual([path, 201, undefined]);
    return r.body;
  };
  const sell = (extra: object = {}) => made('', { deviceId: device, items: MEAL, paymentMode: 'CRE', serviceType: 'CMP', ...extra });
  const addition = (extra: object = {}) => sell({ paymentMode: 'AUC', documentKind: 'ADDITION', serviceType: 'TBL', tableNumber: '12', numberOfCovers: 2, ...extra });
  const paid = { outcome: 'PAID', paymentMode: 'DEB', tipCents: 500 };
  const read = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const states = async (...docs: Array<{ id: string }>) => Promise.all(docs.map(async ({ id }) => { const t = await read(id); return `${t.mevStatus}${t.settledAt ? ' settled' : ''}`; }));
  const open = async () => (await h.ok('GET', '/transactions/open', undefined, b.admin.token)).bills.map((x: any) => x.id);
  const toSettle = async () => (await h.ok('GET', '/transactions/search?state=TO_SETTLE', undefined, b.admin.token)).items.map((x: any) => x.id).sort();
  const flush = async () => { await h.mevDown(false); await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token); };
  const redo = (id: string, token = b.admin.token, body: object = {}, key?: string) => post(`/${id}/redo`, body, token, key);
  const redone = async (id: string) => {
    const r = await redo(id);
    expect([r.status, r.body.message, r.body.mevStatus]).toEqual([201, undefined, 'ACCEPTED']);
    return r.body;
  };
  /** MEV-WEB refuses what is signed meanwhile: it does not know the person. What is stored stays what was signed. */
  const byUnknown = async <T>(work: () => Promise<T>): Promise<T> => {
    const { mevUserName } = await h.prisma.sEVUser.findUniqueOrThrow({ where: { id: b.admin.id } });
    await h.prisma.sEVUser.update({ where: { id: b.admin.id }, data: { mevUserName: 'PERSONNE-INCONNUE' } });
    const result = await work();
    await h.prisma.sEVUser.update({ where: { id: b.admin.id }, data: { mevUserName } });
    return result;
  };
  const refused = async (work: () => Promise<any>) => {
    const tx = await byUnknown(work);
    expect(tx.mevStatus).toBe('REJECTED');
    return tx;
  };
  /** Every place that adds up sales: the day, the list, the file for the accountant, the yearly report. */
  const totals = async () => {
    const day = await h.ok('GET', '/transactions/daily-summary', undefined, b.admin.token);
    const list = (await h.ok('GET', '/transactions/search', undefined, b.admin.token)).totals;
    const year = await h.app.get(ReportsService).summary(b.operatorId, Number(day.civilDate.slice(0, 4)), device);
    const d = `${day.civilDate.slice(0, 4)}-${day.civilDate.slice(4, 6)}-${day.civilDate.slice(6)}`;
    const rows = (await (await h.raw('GET', `/transactions/export?from=${d}&to=${d}`, b.admin.token)).text()).trim().split('\r\n').map((l) => l.split(';'));
    const col = (name: string) => rows[0].indexOf(name);
    const file = rows.slice(1).filter((r) => r[col('Compte dans les ventes')] === 'oui').reduce((s, r) => s + Math.round(Number(r[col('Sous-total')].replace(',', '.')) * 100), 0);
    const all = [day.salesCents + day.creditNotesCents, list.salesCents + list.creditNotesCents, year.avantTax, file];
    expect(all).toEqual(Array(4).fill(all[0]));
    return all[0];
  };

  it('a sale is done again as it was, once, and counts once everywhere (was: nothing to do it again; typed again, it counted twice)', async () => {
    const sale = await refused(() => sell({ tipCents: 700, externalRef: 'CMD-7' }));
    expect([await toSettle(), await totals()]).toEqual([[sale.id], 5125]); // it took place
    const again = (await redo(sale.id, cashier.token)).body;
    expect(again).toMatchObject({ mevStatus: 'ACCEPTED', relatedTransactionId: null, documentKind: 'RECEIPT', printMode: 'FAC', printFormat: 'PAP', paymentMode: 'CRE', totalCents: sale.totalCents, tpsCents: sale.tpsCents, tvqCents: sale.tvqCents, tipCents: 700, externalRef: 'CMD-7', userId: cashier.id, deviceSeq: sale.deviceSeq + 1 });
    expect(again.items.map((i: any) => [i.description, i.quantity, i.totalCents])).toEqual(sale.items.map((i: any) => [i.description, i.quantity, i.totalCents]));
    expect(again.requestJson.refs).toBeUndefined();
    expect(again.receipt.qr.content).toBeTruthy();
    expect(await read(sale.id)).toMatchObject({ mevStatus: 'REJECTED', settledAt: expect.any(String), redoneBy: { id: again.id }, redoOf: null });
    expect(await read(again.id)).toMatchObject({ settledAt: null, redoOf: { id: sale.id }, redoneBy: null, occurredAt: sale.createdAt });
    expect([await toSettle(), await totals()]).toEqual([[], 5125]);
    expect(await redo(sale.id)).toMatchObject({ status: 409, body: { error: 'already_settled' } });
    const log = await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token);
    expect(log.entries.find((e: any) => e.action === 'refusedRedone')).toMatchObject({ severity: 'WARNING', by: { id: cashier.id } });
    const csv = await (await h.raw('GET', `/transactions/export?from=${again.datTrans.slice(0, 4)}-01-01&to=${again.datTrans.slice(0, 4)}-12-31`, b.admin.token)).text();
    expect(csv.split('\r\n')[1]).toMatch(/;non;non;.*;Refusée, réglée;/);
  });

  it('two screens, or the same request sent twice: one new sale', async () => {
    const first = await refused(() => sell());
    const answers = await Promise.all([redo(first.id), redo(first.id, cashier.token), redo(first.id)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409, 409]);
    const second = await refused(() => sell());
    const key = hex(16);
    const same = [await redo(second.id, undefined, {}, key), await redo(second.id, undefined, {}, key)];
    expect(same.map((a) => a.status)).toEqual([201, 201]);
    expect(same[0].body.id).toBe(same[1].body.id);
    expect(await h.prisma.transaction.count({ where: { operatorId: b.operatorId } })).toBe(4);
    expect(await totals()).toBe(2 * 5125);
    expect((await h.sell(b.admin.token, device)).body.mevStatus).toBe('ACCEPTED'); // the chain holds
  });

  it('refused again, the new one is to settle', async () => {
    const sale = await refused(() => sell());
    const again = await refused(async () => (await redo(sale.id)).body);
    expect([await states(sale, again), await toSettle(), await totals()]).toEqual([['REJECTED settled', 'REJECTED'], [again.id], 5125]);
    await redone(again.id);
    expect([await toSettle(), await totals()]).toEqual([[], 5125]);
  });

  it('an addition, its revision and its receipt are done again for the same bill', async () => {
    const first = await redone((await refused(() => addition())).id);
    expect(first).toMatchObject({ transactionType: 'ADDI', tableNumber: '12', numberOfCovers: 2, paymentMode: 'AUC', replaces: 0 });
    expect(await open()).toEqual([first.id]);
    const second = await refused(() => made(`/${first.id}/revise`, { items: [...MEAL, DESSERT] }));
    expect(await open()).toEqual([first.id]);
    const revised = await redone(second.id);
    expect(revised).toMatchObject({ relatedTransactionId: first.id, replaces: 1, totalCents: second.totalCents });
    expect(revised.receipt.mentions).toContain('FACTURE RÉVISÉE');
    expect(await open()).toEqual([revised.id]);
    const receipt = await refused(() => made(`/${revised.id}/close`, paid));
    expect(await open()).toEqual([revised.id]);
    const closed = await redone(receipt.id);
    expect(closed).toMatchObject({ relatedTransactionId: revised.id, printMode: 'FAC', paymentMode: 'DEB', tipCents: 500, totalCents: revised.totalCents });
    expect([await open(), await toSettle(), await totals()]).toEqual([[], [], 5925]);
  });

  it('the bill went on without it: nothing is done again over something newer', async () => {
    const first = await addition();
    const lost = await refused(() => made(`/${first.id}/revise`, { items: [...MEAL, DESSERT] }));
    const second = await made(`/${first.id}/revise`, { items: [...MEAL, item('Thé', 250)] });
    expect(await redo(lost.id)).toMatchObject({ status: 409, body: { error: 'bill_replaced', id: second.id } });
    const closed = await made(`/${second.id}/close`, paid);
    expect(await redo(lost.id)).toMatchObject({ status: 409, body: { error: 'bill_closed', id: closed.id } });
    expect(await toSettle()).toEqual([lost.id]); // the cake is on no other document: someone must say so
    expect((await post(`/${lost.id}/settle`, { how: 'NOTHING_TO_SEND' })).status).toBe(204);
    expect([await toSettle(), await totals()]).toEqual([[], 5375]);
  });

  it('done again by the usual way, with the same items: settled by itself', async () => {
    const bill = await addition();
    const receipt = await refused(() => made(`/${bill.id}/close`, paid));
    expect([await toSettle(), await totals()]).toEqual([[receipt.id], 5125]);
    await made(`/${bill.id}/close`, { ...paid, paymentMode: 'ARG' });
    const sale = await sell();
    const note = await refused(() => made(`/${sale.id}/credit-note`, { full: true }));
    await made(`/${sale.id}/credit-note`, { full: true });
    expect([await states(receipt, note), await toSettle(), await totals()]).toEqual([['REJECTED settled', 'REJECTED settled'], [], 5125]);
  });

  it('another item at the same price is not the same document, and one settles one', async () => {
    const beers = await sell({ items: [item('Bière', 700, '3'), item('Cidre', 700)] });
    const back = (name: 0 | 1) => made(`/${beers.id}/credit-note`, { items: [{ id: beers.items[name].id, quantity: '1' }] });
    await h.mevDown(true);
    const [first, second] = await byUnknown(async () => [await back(0), await back(0)]); // two beers, one after the other
    await flush();
    await back(1);
    expect(await states(first, second)).toEqual(['REJECTED', 'REJECTED']);
    await redone(first.id);
    expect(await states(first, second)).toEqual(['REJECTED settled', 'REJECTED']);
    await back(0);
    expect(await states(second)).toEqual(['REJECTED settled']);
    expect(await read(beers.id)).toMatchObject({ left: { subtotalCents: 700 } });
    const bill = await addition();
    const cake = await refused(() => made(`/${bill.id}/revise`, { items: [...MEAL, DESSERT] }));
    await made(`/${bill.id}/revise`, { items: [...MEAL, item('Verre de vin', 800)] });
    expect([await toSettle(), await totals()]).toEqual([[cake.id], 700]);
  });

  it('after an outage where everything was refused, only the last document of each bill is to do again, and it starts the sale', async () => {
    await h.mevDown(true);
    const [first, second, receipt, waiting] = await byUnknown(async () => {
      const one = await addition();
      const two = await made(`/${one.id}/revise`, { items: [...MEAL, DESSERT] });
      return [one, two, await made(`/${two.id}/close`, paid), await addition({ tableNumber: '3' })];
    });
    await flush();
    expect(await states(first, second, receipt, waiting)).toEqual(['REJECTED settled', 'REJECTED settled', 'REJECTED', 'REJECTED']);
    expect([await toSettle(), await open(), await totals()]).toEqual([[receipt.id, waiting.id].sort(), [], 5925]);
    expect(await redone(receipt.id)).toMatchObject({ relatedTransactionId: null, documentKind: 'RECEIPT', paymentMode: 'DEB', tipCents: 500, totalCents: receipt.totalCents });
    const table3 = await redone(waiting.id);
    expect([await toSettle(), await open(), await totals()]).toEqual([[], [table3.id], 5925]);
  });

  it('only a version refused, and its receipt too: the receipt closes what MEV-WEB has of the bill', async () => {
    const first = await addition();
    await h.mevDown(true);
    const [second, receipt] = await byUnknown(async () => {
      const two = await made(`/${first.id}/revise`, { items: [...MEAL, DESSERT] });
      return [two, await made(`/${two.id}/close`, paid)];
    });
    await flush();
    expect([await states(first, second, receipt), await open()]).toEqual([['ACCEPTED', 'REJECTED settled', 'REJECTED'], [first.id]]);
    expect(await redone(receipt.id)).toMatchObject({ relatedTransactionId: first.id, totalCents: receipt.totalCents });
    expect([await open(), await toSettle(), await totals()]).toEqual([[], [], 5925]);
  });

  it('a refund and a correction are done again by a manager, a copy by anyone', async () => {
    const sale = await sell();
    const note = await refused(() => made(`/${sale.id}/credit-note`, { items: [{ id: sale.items[0].id, quantity: '1' }], paymentMode: 'ARG', customerName: 'Marie Exemple', reason: 'Froid' }));
    expect((await redo(note.id, cashier.token)).status).toBe(403);
    expect((await read(sale.id)).status).toBe('ISSUED');
    const back = await redone(note.id);
    expect(back).toMatchObject({ documentKind: 'CREDIT_NOTE', relatedTransactionId: sale.id, totalCents: note.totalCents, paymentMode: 'ARG', creditedTo: 'Marie Exemple' });
    expect(await read(sale.id)).toMatchObject({ status: 'PARTIALLY_CREDITED', left: { subtotalCents: 2725 } });
    const copy = await refused(() => made(`/${sale.id}/reprint`, { mode: 'RPR' }));
    expect((await redo(copy.id, cashier.token)).body).toMatchObject({ printMode: 'RPR', relatedTransactionId: sale.id, mevStatus: 'ACCEPTED' });
    const wrong = await sell();
    const reversal = await made(`/${wrong.id}/credit-note`, { full: true });
    const right = await refused(() => made(`/${wrong.id}/correct`, { items: [item('Café', 325)], paymentMode: 'CRE' }));
    expect((await redo(right.id, cashier.token)).status).toBe(403);
    const corrected = await redone(right.id);
    expect(corrected.receipt.mentions).toContain('Facture corrigée');
    expect(corrected.requestJson.refs.map((r: any) => r.noTrans)).toEqual([wrong.noTrans, reversal.noTrans]);
    expect([await toSettle(), await totals()]).toEqual([[], 2725 + 325]);
    // Corrected otherwise meanwhile: one correction for each receipt.
    const other = await sell();
    await made(`/${other.id}/credit-note`, { full: true });
    const late = await refused(() => made(`/${other.id}/correct`, { items: [item('Café', 325)], paymentMode: 'CRE' }));
    const kept = await made(`/${other.id}/correct`, { items: [item('Thé', 250)], paymentMode: 'CRE' });
    expect(await redo(late.id)).toMatchObject({ status: 409, body: { error: 'already_corrected', id: kept.id } });
  });

  it('a sale and its refund both refused: the sale first, then the refund on the new sale', async () => {
    await h.mevDown(true);
    const [sale, note] = await byUnknown(async () => {
      const s = await sell();
      return [s, await made(`/${s.id}/credit-note`, { itemIds: [s.items[1].id] })];
    });
    await flush();
    expect(await redo(note.id)).toMatchObject({ status: 409, body: { error: 'redo_first', id: sale.id } });
    const again = await redone(sale.id);
    expect(await redone(note.id)).toMatchObject({ relatedTransactionId: again.id, totalCents: note.totalCents });
    expect(await read(again.id)).toMatchObject({ status: 'PARTIALLY_CREDITED', left: { subtotalCents: 4800 } });
    expect([await toSettle(), await totals()]).toEqual([[], 4800]);
  });

  it('a refund whose sale was typed again by hand: made by hand too', async () => {
    await h.mevDown(true);
    const [sale, note] = await byUnknown(async () => {
      const s = await sell();
      return [s, await made(`/${s.id}/credit-note`, { full: true })];
    });
    await flush();
    await post(`/${sale.id}/settle`, { how: 'REENTERED' });
    expect(await redo(note.id)).toMatchObject({ status: 409, body: { error: 'redo_by_hand' } });
  });

  describe('the answer to an earlier sending was lost', () => {
    /** MEV-WEB got the sale; its answer did not arrive. Sent again, it is refused: the number was already used. */
    const twice = async (work: () => Promise<any> = () => sell()) => {
      await h.ok('POST', '/mev-simulator/_control', { lostAnswers: 1 });
      const tx = await work();
      expect(tx.mevStatus).toBe('OFFLINE_PENDING');
      await flush();
      const after = await read(tx.id);
      expect(after).toMatchObject({ mevStatus: 'REJECTED', maybeReceived: true });
      expect(JSON.stringify(after.mevErrors)).toContain('NOTRANS-DUP');
      return tx;
    };

    it('it is not done again blindly: a manager looks first (was: a second sale for one customer)', async () => {
      const sale = await twice();
      for (const answer of [await redo(sale.id, cashier.token), await redo(sale.id, cashier.token, { notReceived: true }), await redo(sale.id)]) expect(answer).toMatchObject({ status: 409, body: { error: 'maybe_received' } });
      expect((await redo(sale.id, undefined, { notReceived: 'yes' })).status).toBe(400);
      expect(await h.prisma.transaction.count({ where: { operatorId: b.operatorId } })).toBe(1);
      const again = await redo(sale.id, undefined, { notReceived: true });
      expect(again).toMatchObject({ status: 201, body: { mevStatus: 'ACCEPTED', maybeReceived: false } });
    });

    it('the server was killed after MEV-WEB had answered, before the answer was written: in doubt too', async () => {
      const real = h.prisma.$transaction.bind(h.prisma) as (...args: any[]) => Promise<any>;
      let batches = 0; // the one written before the sending, then the one that stores the answer
      const killed = jest.spyOn(h.prisma, '$transaction').mockImplementation(((work: any, options: any) => (Array.isArray(work) && ++batches === 2 ? Promise.reject(new Error('killed')) : real(work, options))) as any);
      const answer = await post('', { deviceId: device, items: MEAL, paymentMode: 'CRE', serviceType: 'CMP' });
      killed.mockRestore();
      expect(answer.status).toBe(500);
      const sale = await h.prisma.transaction.findFirstOrThrow({ where: { operatorId: b.operatorId } });
      expect(sale).toMatchObject({ mevStatus: 'PENDING', maybeReceived: true });
      await flush();
      expect(await read(sale.id)).toMatchObject({ mevStatus: 'REJECTED', maybeReceived: true });
      expect((await redo(sale.id, cashier.token)).status).toBe(409);
    });

    it('Revenu Québec has it: it is an accepted document again, whatever its kind', async () => {
      const received = async (id: string) => expect((await post(`/${id}/settle`, { how: 'RECEIVED' })).status).toBe(204);
      const sale = await twice();
      await received(sale.id);
      expect(await read(sale.id)).toMatchObject({ mevStatus: 'ACCEPTED', settledAt: null, maybeReceived: false, left: { totalCents: sale.totalCents } });
      const bill = await twice(() => addition());
      expect(await open()).toEqual([]);
      await received(bill.id);
      expect(await open()).toEqual([bill.id]);
      const receipt = await twice(() => made(`/${bill.id}/close`, paid));
      expect(await open()).toEqual([bill.id]);
      await received(receipt.id);
      expect(await open()).toEqual([]);
      const note = await twice(() => made(`/${sale.id}/credit-note`, { full: true }));
      expect((await read(sale.id)).status).toBe('ISSUED');
      await received(note.id);
      expect(await read(sale.id)).toMatchObject({ status: 'CREDITED', left: { totalCents: 0 } });
      expect([await toSettle(), await totals()]).toEqual([[], 5125]);
    });

    it('a refund that Revenu Québec has, but that was made again for another amount: not both', async () => {
      const sale = await sell();
      const note = await twice(() => made(`/${sale.id}/credit-note`, { full: true }));
      await made(`/${sale.id}/credit-note`, { itemIds: [sale.items[0].id] });
      expect(await post(`/${note.id}/settle`, { how: 'RECEIVED' })).toMatchObject({ status: 409, body: { error: 'already_refunded' } });
      expect(await states(note)).toEqual(['REJECTED']);
    });

    it('a sale that never left is not in doubt', async () => {
      await h.mevDown(true);
      const sale = await byUnknown(() => sell());
      expect(await read(sale.id)).toMatchObject({ mevStatus: 'OFFLINE_PENDING', maybeReceived: false });
      await flush();
      expect(await read(sale.id)).toMatchObject({ mevStatus: 'REJECTED', maybeReceived: false });
      expect((await redo(sale.id, cashier.token)).status).toBe(201);
    });

    it('« not recorded, send it again » takes nothing back from an earlier doubt; an accepted sale has none', async () => {
      await h.ok('POST', '/mev-simulator/_control', { notSentNext: 1 });
      const plain = await sell();
      expect(await read(plain.id)).toMatchObject({ mevStatus: 'RETRY_BATCH', maybeReceived: false });
      await flush();
      expect(await states(plain)).toEqual(['ACCEPTED']);
      await h.ok('POST', '/mev-simulator/_control', { lostAnswers: 1 });
      const sale = await sell();
      await h.ok('POST', '/mev-simulator/_control', { notSentNext: 1 });
      await flush();
      expect(await read(sale.id)).toMatchObject({ maybeReceived: true });
    });
  });

  it('a whole outage refused: all done again in one gesture, in order, but for what needs a person', async () => {
    const all = async (after?: string, token = b.admin.token) => post('/redo-refused', { after }, token);
    const bill = await addition();
    await h.ok('POST', '/mev-simulator/_control', { lostAnswers: 1 });
    const doubt = await sell();
    await flush();
    await h.mevDown(true);
    const [sale] = await byUnknown(async () => {
      const first = await sell();
      await made(`/${first.id}/credit-note`, { itemIds: [first.items[1].id] });
      await made(`/${bill.id}/close`, paid);
      for (let i = 0; i < 22; i++) await sell({ items: [item('Café', 100)] });
      return [first];
    });
    await flush();
    await made(`/${bill.id}/close`, { outcome: 'UNPAID' }); // closed in the end, in another way: its refused receipt is settled
    const before = await totals();
    expect(await toSettle()).toHaveLength(25);
    expect((await all(undefined, cashier.token)).status).toBe(403);
    const first = await all();
    expect(first).toMatchObject({ status: 200, body: { done: 20, refusedAgain: null, offline: false, next: expect.any(String) } });
    expect(await all(first.body.next)).toMatchObject({ status: 200, body: { done: 4, next: null, refusedAgain: null } });
    expect([await toSettle(), await totals()]).toEqual([[doubt.id], before]);
    const { redoneBy } = await read(sale.id);
    expect(await read(redoneBy.id)).toMatchObject({ mevStatus: 'ACCEPTED', status: 'PARTIALLY_CREDITED', left: { subtotalCents: 4800 } });
    expect(await h.prisma.offlineQueue.count({ where: { device: { operatorId: b.operatorId }, status: 'PENDING' } })).toBe(0);
  });

  it('one that breaks a rule of today is left, and does not stop the others', async () => {
    const [broken, fine] = [await refused(() => sell()), await refused(() => sell())];
    await h.prisma.transaction.update({ where: { id: broken.id }, data: { ecommerce: true, paymentMode: 'ARG' } }); // cash on the Internet
    expect((await post('/redo-refused')).body).toEqual({ done: 1, next: null, refusedAgain: null, offline: false });
    expect(await states(broken, fine)).toEqual(['REJECTED', 'REJECTED settled']);
  });

  it('the cause is still there: it stops at the first one refused again', async () => {
    await refused(() => sell());
    await refused(() => sell());
    const stopped = (await byUnknown(() => post('/redo-refused'))).body;
    expect(stopped).toMatchObject({ done: 0, next: null, refusedAgain: { noTrans: '3' } });
    expect(await h.prisma.transaction.count({ where: { operatorId: b.operatorId } })).toBe(3);
    expect(await toSettle()).toHaveLength(2);
    await h.whileExpired(device, async () => expect(await post('/redo-refused')).toMatchObject({ status: 423, body: { error: 'location_not_ready' } }));
    expect((await post('/redo-refused')).body).toMatchObject({ done: 2, next: null, refusedAgain: null });
    expect([await toSettle(), await totals()]).toEqual([[], 2 * 5125]);
  });

  it('a device that cannot sign keeps its sales, and the others go on', async () => {
    const [old, fine] = [await refused(() => sell()), await refused(() => sell())];
    const second = await h.certifiedDevice(b);
    const last = await refused(() => sell({ deviceId: second }));
    await h.whileExpired(device, async () => expect((await post('/redo-refused')).body).toMatchObject({ done: 1, next: null }));
    expect(await states(old, fine, last)).toEqual(['REJECTED', 'REJECTED', 'REJECTED settled']);
  });

  it('MEV-WEB does not answer: one is signed and waits, the others are for later', async () => {
    const two = [await refused(() => sell()), await refused(() => sell())];
    await h.mevDown(true);
    expect((await post('/redo-refused')).body).toEqual({ done: 1, next: null, refusedAgain: null, offline: true });
    await flush();
    expect(await states(...two)).toEqual(['REJECTED settled', 'REJECTED']);
    expect(await totals()).toBe(2 * 5125);
  });

  it('settled by hand: a manager, a known reason, kept in the log; it no longer counts', async () => {
    const [typed, trial] = [await refused(() => sell()), await refused(() => sell())];
    expect((await post(`/${typed.id}/settle`, { how: 'REENTERED' }, cashier.token)).status).toBe(403);
    for (const body of [{}, { how: 'BECAUSE' }, { how: 'toString' }]) expect((await post(`/${typed.id}/settle`, body)).status).toBe(400);
    expect(await totals()).toBe(2 * 5125);
    expect((await post(`/${typed.id}/settle`, { how: 'REENTERED' })).status).toBe(204);
    expect((await post(`/${trial.id}/settle`, { how: 'NOTHING_TO_SEND' })).status).toBe(204);
    expect(await post(`/${trial.id}/settle`, { how: 'RECEIVED' })).toMatchObject({ status: 409, body: { error: 'already_settled' } });
    expect([await toSettle(), await totals()]).toEqual([[], 0]);
    const log = await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token);
    expect(log.entries.map((e: any) => e.action).filter((a: string) => a?.startsWith('refused')).sort()).toEqual(['refusedNothingToSend', 'refusedReentered']);
  });

  it('only what MEV-WEB refused, of this business, and not what Food Hub issued', async () => {
    const accepted = await sell();
    for (const [path, body] of [['redo', {}], ['settle', { how: 'REENTERED' }]] as const) expect((await post(`/${accepted.id}/${path}`, body)).status).toBe(400);
    const sale = await refused(() => sell());
    const other = await h.business();
    for (const [path, body] of [['redo', {}], ['settle', { how: 'REENTERED' }]] as const) expect((await post(`/${sale.id}/${path}`, body, other.admin.token)).status).toBe(404);
    const auto = await h.prisma.sEVUser.create({ data: { operatorId: b.operatorId, username: `foodhub-auto.${hex(4)}`, firstName: 'Food Hub', lastName: 'auto', role: 'SYSTEM', mevUserName: 'FOODHUB-AUTO' } });
    await h.prisma.transaction.update({ where: { id: sale.id }, data: { userId: auto.id } });
    expect(await redo(sale.id)).toMatchObject({ status: 409, body: { error: 'issued_elsewhere' } });
  });

  it('signing out sends what waits, on every device of the business, and nothing of another one', async () => {
    const second = await h.certifiedDevice(b);
    const other = await h.business();
    const theirs = await h.certifiedDevice(other);
    await h.mevDown(true);
    for (const [token, d] of [[b.admin.token, device], [b.admin.token, second], [other.admin.token, theirs]]) expect((await h.sell(token, d)).status).toBe(201);
    await h.mevDown(false);
    expect(await h.ok('POST', '/devices/flush-queue', {}, cashier.token)).toEqual({ accepted: 2 });
    expect((await h.ok('GET', '/operators/mev-status', undefined, other.admin.token)).waiting.count).toBe(1);
  });
});
