/**
 * An addition shared between customers who pay apart (src/transactions/split.ts), on PostgreSQL and the local simulator. The
 * simulator checks what Revenu Québec publishes, which says nothing of a split: each document is one it does describe.
 */
import { MevWebService } from '../../src/mev-web/mev-web.service';
import * as validator from '../../src/mev-web/payload-validator';
import { Business, Harness, hex, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('an addition split between customers (database + local simulator)', () => {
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
  afterEach(() => jest.restoreAllMocks());

  const ITEMS = [
    { description: 'Poutine', quantity: '1', unitPriceCents: 1295, tax: 'FP' },
    { description: 'Nachos', quantity: '1', unitPriceCents: 1600, tax: 'FP' },
    { description: 'Bière', quantity: '3', unitPriceCents: 750, tax: 'FP' },
  ];
  /** Customer 1: the poutine, a beer. 2: two beers. All three share the nachos. */
  const SHARES = [[[1]], [[1, 2, 3]], [[1], [2], [2]]];
  const order = async (extra: object = {}) => h.ok('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'AUC', documentKind: 'ADDITION', printFormat: 'NON', serviceType: 'TBL', tableNumber: '5', numberOfCovers: 4, ...extra }, b.admin.token);
  const body = (bill: any, customers = 3, shares: number[][][] = SHARES, extra: object = {}) => ({ customers, items: bill.items.map((i: any, n: number) => ({ id: i.id, to: shares[n] })), printFormat: 'PAP', ...extra });
  const split = (bill: any, asked: object = body(bill), token = b.admin.token, key?: string) => h.api('POST', `/transactions/${bill.id}/split`, asked, token, undefined, key ? { 'Idempotency-Key': key } : {});
  const done = async (bill: any, asked?: object) => {
    const r = await split(bill, asked);
    expect(r.status).toBe(201);
    return r.body;
  };
  const settlement = (id: string) => h.ok('GET', `/transactions/${id}/settlement`, undefined, b.admin.token);
  const bills = async (id: string): Promise<any[]> => (await settlement(id)).split;
  const pay = (id: string, extra: object = {}) => h.ok('POST', `/transactions/${id}/close`, { outcome: 'PAID', paymentMode: 'DEB', printFormat: 'PAP', ...extra }, b.admin.token);
  const text = (r: any) => r.receipt.text80mm.join('\n') as string;
  const document = (id: string) => h.ok('GET', `/transactions/${id}`, undefined, b.admin.token);
  const receipt = (id: string) => h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token);
  const chain = () => h.prisma.transaction.findMany({ where: { deviceId: device }, orderBy: { deviceSeq: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  const open = () => h.ok('GET', '/transactions/open', undefined, b.admin.token);

  it('the addition becomes that of the first customer, each other one gets their own; nothing is lost, and all are sent', async () => {
    const bill = await order();
    const first = await done(bill);
    const all = await chain();
    expect(all).toHaveLength(4);
    const [, one, two, three] = all;
    expect(first).toMatchObject({ id: one.id, mevStatus: 'ACCEPTED', documentKind: 'ADDITION', printFormat: 'PAP', replaces: 1, warnings: [] });
    expect(all.map((t) => [t.mevStatus, t.transactionType, t.tableNumber, t.serviceType, t.paymentMode])).toEqual(all.map(() => ['ACCEPTED', 'ADDI', '5', 'TBL', 'AUC']));
    expect(all.map((t) => t.deviceSeq)).toEqual([1, 2, 3, 4]);
    expect(all.slice(1).map((t) => t.previousSignature)).toEqual(all.slice(0, 3).map((t) => t.signature));

    // 16.00 for three: 5.34 + 5.33 + 5.33
    expect([one, two, three].map((t) => t.items.map((i) => [i.quantity, i.description, i.totalCents]))).toEqual([
      [['1', 'Poutine', 1295], ['1', 'Nachos (1/3)', 534], ['1', 'Bière', 750]],
      [['1', 'Nachos (1/3)', 533], ['2', 'Bière', 1500]],
      [['1', 'Nachos (1/3)', 533]],
    ]);
    expect(one.subtotalCents + two.subtotalCents + three.subtotalCents).toBe(bill.subtotalCents);
    expect([one, two, three].map((t) => t.numberOfCovers)).toEqual([2, 1, 1]); // four people, still

    // What Revenu Québec publishes of each: a reference to the initial transaction, or none on the first document of a customer.
    expect([one, two, three].map((t) => (t.requestJson as any).refs)).toEqual([[{ noTrans: bill.noTrans, datTrans: bill.datTrans, avantTax: '51.45' }], undefined, undefined]);
    expect(text(first)).toMatch(/FACTURE RÉVISÉE[\s\S]*Remplace 1 facture/);
    const others = await Promise.all([two, three].map((t) => receipt(t.id)));
    for (const r of others) expect(r.text80mm.join('\n')).toMatch(/FACTURE ORIGINALE/);
    expect(others[1].text80mm.join('\n')).toMatch(/Nachos \(1\/3\)/);

    expect((await open()).bills.map((x: any) => x.id)).toEqual([one.id, two.id, three.id]);
    expect(await settlement(bill.id)).toMatchObject({ canClose: false, replacedBy: { id: one.id } });
    for (const t of all) {
      expect((await bills(t.id)).map((x) => [x.id, x.totalCents, x.toPrint, x.given, x.closedBy, x.refused])).toEqual([one, two, three].map((t) => [t.id, t.totalCents, true, false, null, null]));
    }
    const log = (await h.ok('GET', '/operators/audit?take=50', undefined, b.admin.token)).entries;
    expect(log.filter((e: any) => e.action === 'billSplit')).toMatchObject([{ severity: 'INFO', by: { id: b.admin.id } }]);
    expect(log.some((e: any) => e.action === 'billReduced')).toBe(false); // the same amount, in several documents
  });

  it('each one pays their own; the receipt leads to those who still have to pay, and the day adds up', async () => {
    const before = await h.ok('GET', '/transactions/daily-summary', undefined, b.admin.token);
    const bill = await order();
    const [one, two, three] = await bills((await done(bill)).id);
    await h.ok('POST', `/transactions/${two.id}/printed`, {}, b.admin.token);
    expect((await bills(one.id)).map((x) => [x.toPrint, x.given])).toEqual([[true, false], [false, true], [true, false]]);
    const paid = await pay(two.id, { tipCents: 300 });
    expect(paid.totalCents).toBe(two.totalCents);
    expect(await settlement(paid.id)).toMatchObject({ closes: { id: two.id }, split: [{ id: one.id, closedBy: null }, { id: two.id, closedBy: { id: paid.id, printMode: 'FAC' }, toPrint: false }, { id: three.id, closedBy: null }] });
    await pay(one.id);
    await h.ok('POST', `/transactions/${three.id}/close`, { outcome: 'UNPAID' }, b.admin.token);
    expect((await bills(bill.id)).map((x) => x.closedBy.printMode)).toEqual(['FAC', 'FAC', 'PSP']);
    expect(await open()).toMatchObject({ count: 0 });
    const after = await h.ok('GET', '/transactions/daily-summary', undefined, b.admin.token);
    expect([after.transactionCount - before.transactionCount, after.salesCents - before.salesCents]).toEqual([2, bill.subtotalCents - 533]);
  });

  it('printed together in one request, each one once, even from two screens; again after a printer problem', async () => {
    const bill = await order();
    const first = await done(bill);
    const print = (again?: string[]) => h.ok('POST', `/transactions/${first.id}/split/printed`, { again }, b.admin.token);
    const all = (await bills(bill.id)).map((x) => x.id);
    const answers = (await Promise.all([print(), print()])).map((r) => r.printed.map((p: any) => p.id));
    expect(answers.flat().sort()).toEqual([...all].sort()); // each one came out of one of the two
    expect((await bills(bill.id)).map((x) => [x.toPrint, x.given])).toEqual(all.map(() => [false, true]));
    expect((await print()).printed).toEqual([]);
    const again = (await print(all.slice(1))).printed;
    expect(again.map((p: any) => [p.id, p.receipt.qcmevTransactionId])).toEqual(all.slice(1).map((id) => [id, id]));
    const single = await order();
    expect((await h.ok('POST', `/transactions/${single.id}/split/printed`, {}, b.admin.token)).printed).toEqual([]); // not split
    const other = await h.business();
    expect((await h.api('POST', `/transactions/${first.id}/split/printed`, {}, other.admin.token)).status).toBe(404);
    expect((await h.api('POST', `/transactions/${first.id}/split/printed`, { again: 'all' }, b.admin.token)).status).toBe(400);
  });

  it('two screens at the same moment: one split, and nothing more', async () => {
    const bill = await order();
    const answers = await Promise.all([split(bill), split(bill, body(bill, 2, [[[1]], [[2]], [[1], [1], [1]]])), split(bill)]);
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(answers.filter((r) => r.status === 409).map((r) => r.body.error)).toEqual(['bill_replaced', 'bill_replaced']);
    const split_ = await bills(bill.id);
    expect(await chain()).toHaveLength(1 + split_.length);
    expect((await open()).count).toBe(split_.length);

    const closed = await order();
    await pay(closed.id);
    const count = (await chain()).length;
    expect(await split(closed)).toMatchObject({ status: 409, body: { error: 'bill_closed' } });
    expect(await chain()).toHaveLength(count);
  });

  it('the answer is lost and the request is sent again: the same additions, once', async () => {
    const bill = await order();
    const key = hex(16);
    const [one, again] = [await split(bill, undefined, b.admin.token, key), await split(bill, undefined, b.admin.token, key)];
    expect([one.status, again.status, again.body.id]).toEqual([201, 201, one.body.id]);
    expect(await chain()).toHaveLength(4);
    expect(await split(bill, body(bill, 2, [[[1]], [[2]], [[1], [1], [1]]]), b.admin.token, key)).toMatchObject({ status: 409, body: { error: 'already_issued', id: one.body.id } });
  });

  it('one document that cannot be stored: none is', async () => {
    const bill = await order();
    const real = validator.assertTransCore;
    const create = jest.spyOn(validator, 'assertTransCore');
    let n = 0;
    create.mockImplementation((t: any) => {
      if (++n === 3) throw new Error('the third one fails');
      return real(t);
    });
    expect((await split(bill)).status).toBe(500);
    expect(n).toBe(3);
    create.mockRestore();
    expect(await chain()).toHaveLength(1);
    expect(await settlement(bill.id)).toMatchObject({ canClose: true, split: null });
    await done(bill); // and it is split the next time
    expect((await chain()).map((t) => t.deviceSeq)).toEqual([1, 2, 3, 4]);
  });

  it('what is asked must share the whole addition: otherwise nothing is issued', async () => {
    const bill = await order();
    const refused = [
      body(bill, 3, [[[1]], [[1, 2, 3]], [[1], [2]]]), // a beer is missing
      body(bill, 3, [[[1]], [[1, 2, 3]], [[1], [2], []]]), // nobody takes it
      body(bill, 3, [[[1]], [[1, 2, 3]], [[1], [2], [4]]]), // there is no fourth customer
      body(bill, 3, [[[1]], [[1, 1, 3]], [[1], [2], [2]]]), // twice the same
      body(bill, 3, [[[1]], [[1, 2, 3]], [[1], [2], ['2' as never]]]),
      body(bill, 4), // the fourth takes nothing
      body(bill, 1, [[[1]], [[1]], [[1], [1], [1]]]),
      body(bill, 21),
      { ...body(bill), items: body(bill).items.slice(1) },
      { ...body(bill), items: [...body(bill).items, body(bill).items[0]] },
      { ...body(bill), items: body(bill).items.map((i: any) => ({ ...i, id: '00000000-0000-4000-8000-000000000000' })) },
      { customers: 3 },
    ];
    for (const asked of refused) expect((await split(bill, asked)).status).toBe(400);
    const estimate = await h.ok('POST', '/transactions', { deviceId: device, items: ITEMS, paymentMode: 'AUC', documentKind: 'ESTIMATE', serviceType: 'TBL' }, b.admin.token);
    expect(await split(estimate)).toMatchObject({ status: 400 });
    const sale = (await h.sell(b.admin.token, device)).body;
    expect(await split(sale, { customers: 2, items: [{ id: sale.items?.[0]?.id ?? '00000000-0000-4000-8000-000000000000', to: [[1, 2]] }] })).toMatchObject({ status: 400 });
    expect(await chain()).toHaveLength(3);
    const other = await h.business();
    expect((await split(bill, body(bill), other.admin.token)).status).toBe(404);
  });

  it('one of them asks for more, another splits theirs again: the table stays together', async () => {
    const bill = await order();
    const [one, two, three] = await bills((await done(bill)).id);
    const coffee = await h.ok('POST', `/transactions/${three.id}/revise`, { items: [{ description: 'Café', quantity: '1', unitPriceCents: 300, tax: 'FP' }], printFormat: 'PAP' }, b.admin.token);
    const beers = await document(two.id);
    const half = await done(beers, body(beers, 2, [[[1, 2]], [[1], [2]]]));
    const now = await bills(bill.id);
    expect(now.map((x) => x.id)).toEqual([one.id, half.id, coffee.id, now[3].id]);
    expect(now[1].totalCents + now[3].totalCents).toBeGreaterThanOrEqual(two.totalCents - 1);
    expect((await document(now[3].id)).items.map((i: any) => i.description)).toEqual(['Nachos (1/3) (1/2)', 'Bière']);
    for (const id of [half.id, now[3].id, coffee.id]) expect((await bills(id)).map((x) => x.id)).toEqual(now.map((x) => x.id));
  });

  it('a discount, a service charge and a package go with what each one takes; what that one paid is what a refund gives back', async () => {
    const bill = await order({ items: [{ ...ITEMS[0], discount: { percent: '10' } }, ITEMS[1], ITEMS[2], { description: 'Souper', quantity: '2', unitPriceCents: 3500, tax: 'FP', inPackage: true }], discount: { cents: 500 }, servicePercent: '15' });
    const asked = { ...body(bill), items: bill.items.filter((i: any) => !i.kind).map((i: any, n: number) => ({ id: i.id, to: [...SHARES, [[2], [3]]][n] })) };
    const withDiscount = { ...asked, items: [...asked.items, { id: bill.items.find((i: any) => i.kind === 'DISCOUNT').id, to: [[1]] }] };
    expect((await split(bill, withDiscount)).status).toBe(400); // nobody gives it out
    await done(bill, asked);
    const [, one, two, three] = await chain();
    expect([one, two, three].map((t) => t.items.map((i) => [i.quantity, i.description, i.totalCents]))).toEqual([
      // 5,00 shared on 24,49 + 20,33 + 5,33
      [['1', 'Poutine', 1295], ['1', 'Rabais 10 % : Poutine', -130], ['1', 'Nachos (1/3)', 534], ['1', 'Bière', 750], ['1', 'Rabais', -245], ['1', 'Frais de service 15 %', 331]],
      [['1', 'Nachos (1/3)', 533], ['2', 'Bière', 1500], ['1', 'Rabais', -202], ['1', 'Frais de service 15 %', 275], ['1', 'FORFAIT', -3500], ['1', 'Souper', 3500]],
      [['1', 'Nachos (1/3)', 533], ['1', 'Rabais', -53], ['1', 'Frais de service 15 %', 72], ['1', 'FORFAIT', -3500], ['1', 'Souper', 3500]],
    ]);
    expect([one, two, three].map((t) => t.mevStatus)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    const paid = await pay(one.id);
    const back = await h.ok('POST', `/transactions/${paid.id}/credit-note`, { itemIds: [paid.items[0].id] }, b.admin.token);
    expect(back.items.map((i: any) => [i.description, i.totalCents])).toEqual([['Poutine', -1295], ['Rabais 10 % : Poutine', 130], ['Rabais', 117], ['Frais de service 15 %', -157]]); // 11,65 of 24,49: its part of 2,45, and 15 %
  });

  it('on an addition that the customer already has: same support by default, and a training one stays one', async () => {
    const bill = await order({ printFormat: 'ELE', training: true });
    const first = await done(bill, body(bill, 3, SHARES, { printFormat: undefined }));
    expect((await chain()).map((t) => [t.printFormat, t.transactionMode])).toEqual([['ELE', 'FOR'], ['ELE', 'FOR'], ['ELE', 'FOR'], ['ELE', 'FOR']]);
    expect((await bills(first.id)).map((x) => [x.toPrint, x.toSend])).toEqual([[false, true], [false, true], [false, true]]);
    expect((await open()).count).toBe(0); // training is never waited for
  });

  it('during an outage: all are signed and wait, then leave in order', async () => {
    const bill = await order();
    await h.mevDown(true);
    try {
      const first = await done(bill);
      expect(first).toMatchObject({ mevStatus: 'OFFLINE_PENDING', warnings: ['offline'] });
      const all = await bills(first.id);
      expect(all.map((x) => x.mevStatus)).toEqual(['OFFLINE_PENDING', 'OFFLINE_PENDING', 'OFFLINE_PENDING']);
      for (const { id } of all) expect((await receipt(id)).text80mm.join('\n')).toMatch(/PROBLÈME DE COMMUNICATION/i); // each one says it
    } finally {
      await h.mevDown(false);
    }
    await h.ok('POST', `/devices/${device}/flush-queue`, {}, b.admin.token);
    expect((await chain()).map((t) => t.mevStatus)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
  });

  /** What is sent, call by call. MEV-WEB refuses what its nth call carried; the signature chain goes on, as it does in the simulator. */
  const sending = (refusedCall = 0) => {
    const mev = h.app.get(MevWebService);
    const real = mev.sendTransactions.bind(mev);
    const calls: string[][] = [];
    jest.spyOn(mev, 'sendTransactions').mockImplementation(async (op, material, trans) => {
      calls.push(trans.map((t) => t.noTrans));
      const refused = calls.length === refusedCall;
      const answer = await real(op, material, trans);
      return refused ? trans.map(() => ({ listErr: [{ id: 'TEST', mess: 'refusé', codRetour: '42' }] })) : answer;
    });
    return calls;
  };

  it('each document is sent by itself, with its own answer; the one that MEV-WEB wants with the next leaves with those behind it', async () => {
    const bill = await order();
    const calls = sending();
    await done(bill);
    expect(calls).toEqual([['2'], ['3'], ['4']]);
    const other = await order();
    await h.ok('POST', '/mev-simulator/_control', { notSentNext: 1 });
    const first = await done(other);
    expect(calls.slice(4)).toEqual([['6'], ['6', '7', '8']]);
    expect([first.mevStatus, ...(await bills(other.id)).map((x) => x.mevStatus)]).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
  });

  it('MEV-WEB refuses the first one: the whole addition counts again, and the page says what to do again; once done, it is as asked', async () => {
    const bill = await order();
    sending(1);
    const first = await done(bill);
    expect(first.mevStatus).toBe('REJECTED');
    jest.restoreAllMocks();
    const [one, two, three] = await bills(bill.id);
    expect(one).toMatchObject({ id: bill.id, totalCents: bill.totalCents, refused: { id: first.id }, toPrint: false });
    expect([two.mevStatus, three.mevStatus, two.refused]).toEqual(['ACCEPTED', 'ACCEPTED', null]);
    const again = await h.ok('POST', `/transactions/${first.id}/redo`, {}, b.admin.token);
    expect((await bills(bill.id)).map((x) => [x.id, x.refused])).toEqual([[again.id, null], [two.id, null], [three.id, null]]);
    expect(again).toMatchObject({ totalCents: first.totalCents, replaces: 1 });
  });

  it('MEV-WEB refuses another one: done again, it stays with its table', async () => {
    const bill = await order();
    sending(2);
    const first = await done(bill);
    jest.restoreAllMocks();
    const [one, two, three] = await bills(bill.id);
    expect([one.id, two.mevStatus, two.refused.id, two.toPrint, three.mevStatus]).toEqual([first.id, 'REJECTED', two.id, false, 'ACCEPTED']);
    const again = await h.ok('POST', `/transactions/${two.id}/redo`, {}, b.admin.token);
    expect((await bills(bill.id)).map((x) => [x.id, x.refused])).toEqual([[one.id, null], [three.id, null], [again.id, null]]);
    expect((await bills(again.id))).toHaveLength(3);
  });
});
