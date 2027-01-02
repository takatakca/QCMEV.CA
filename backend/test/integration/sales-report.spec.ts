/**
 * What the restaurant sold (src/reports/sales-report.ts), against the whole API, PostgreSQL and the local simulator: everything that
 * counts, nothing that does not, and figures that add up whichever way they are looked at.
 */
import { randomUUID } from 'crypto';
import { civilTime } from '../../src/common/time';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(120_000);

suite('the sales report of a restaurant (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });
  beforeEach(async () => { b = await h.business(); });

  const today = () => { const { civilDate: d } = civilTime(); return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`; };
  const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
  const report = (q: Record<string, string> = {}, token = b.admin.token) => h.api('GET', `/reports/sales?${new URLSearchParams({ from: today(), to: today(), ...q })}`, undefined, token);
  const read = async (q: Record<string, string> = {}) => { const r = await report(q); expect(r.status).toBe(200); return r.body; };
  const sum = (rows: any[], k: string) => rows.reduce((s, r) => s + r[k], 0);
  /** Whichever way they are looked at, the figures are the same. */
  const addsUp = (r: any) => {
    const t = r.totals;
    expect(t.salesCents + t.refundsCents).toBe(t.netCents);
    expect(t.netCents + t.tpsCents + t.tvqCents).toBe(t.totalCents);
    expect({
      days: sum(r.byDay, 'netCents'), registers: sum(r.byRegister, 'netCents'), items: sum(r.items, 'cents') + t.discountCents + t.serviceCents,
      hours: sum(r.byHour, 'salesCents'), services: sum(r.byService, 'salesCents'), people: sum(r.byPerson, 'salesCents'), refunds: sum(r.byPerson, 'refundsCents'), payments: sum(r.byPayment, 'totalCents'), tips: sum(r.byPayment, 'tipCents'), tips2: sum(r.byPerson, 'tipCents'),
      n: [sum(r.byDay, 'receipts'), sum(r.byHour, 'receipts'), sum(r.byPayment, 'receipts'), sum(r.byPerson, 'receipts'), sum(r.byService, 'receipts'), sum(r.byRegister, 'receipts')],
    }).toEqual({ days: t.netCents, registers: t.netCents, items: t.netCents, hours: t.salesCents, services: t.salesCents, people: t.salesCents, refunds: t.refundsCents, payments: t.totalCents, tips: t.tipCents, tips2: t.tipCents, n: Array(6).fill(t.receipts) });
  };

  it('everything that counts, once; nothing that does not; the same totals as the list of sales', async () => {
    const [bar, room] = [await h.certifiedDevice(b), await h.certifiedDevice(b)];
    await h.prisma.device.update({ where: { id: room }, data: { name: 'Salle' } });
    const [lea, tom] = [await h.staff(b, 'CASHIER', 'Léa', 'Roy'), await h.staff(b, 'CASHIER', 'Tom', 'Côté')];
    const post = (path: string, body: object, token = lea.token) => h.ok('POST', path, body, token);
    const sell = (items: object[], more: object = {}, token = lea.token) => post('/transactions', { deviceId: bar, items: items.map((i) => ({ quantity: '1', tax: 'FP', ...i })), paymentMode: 'ARG', serviceType: 'CMP', ...more }, token);

    const first = await sell([{ description: 'Poutine', quantity: '2', unitPriceCents: 1299 }, { description: 'Café', unitPriceCents: 300 }], { tipCents: 250 });
    const wrong = await sell([{ description: 'poutine', unitPriceCents: 1299, discount: { percent: '10' } }, { description: 'Vin', unitPriceCents: 900 }], { paymentMode: 'CRE', discount: { percent: '5' } }, tom.token);
    await sell([{ description: 'Souper', quantity: '8', unitPriceCents: 4000 }], { deviceId: room, serviceType: 'TBL', tableNumber: '1', servicePercent: '15', paymentMode: 'DEB' }, tom.token);
    await sell([{ description: 'Souper', unitPriceCents: 4000, inPackage: true }, { description: 'Vin', unitPriceCents: 900 }], { paymentMode: 'CRE' });
    // One of the two poutines is given back, by the boss: it comes off the sales of Léa.
    await post(`/transactions/${first.id}/credit-note`, { items: [{ id: first.items[0].id, quantity: '1' }] }, b.admin.token);
    // A table that shares nachos, then pays apart: two customers out of three so far.
    const table = await sell([{ description: 'Nachos', unitPriceCents: 1600 }], { deviceId: room, documentKind: 'ADDITION', paymentMode: 'AUC', serviceType: 'TBL', tableNumber: '5', numberOfCovers: 3 });
    const shared = await post(`/transactions/${table.id}/split`, { customers: 3, items: [{ id: table.items[0].id, to: [[1, 2, 3]] }], printFormat: 'PAP' });
    const { split: bills } = await h.ok('GET', `/transactions/${shared.id}/settlement`, undefined, lea.token);
    expect(bills).toHaveLength(3);
    for (const bill of bills.slice(0, 2)) await post(`/transactions/${bill.id}/close`, { outcome: 'PAID', paymentMode: 'DEB' });

    // What does not count: an estimate, training, copies, someone who left, an entry given up.
    await sell([{ description: 'Mariage', unitPriceCents: 900000 }], { documentKind: 'ESTIMATE', paymentMode: 'AUC' });
    await sell([{ description: 'Essai', unitPriceCents: 100000 }], { training: true });
    await post(`/transactions/${first.id}/reprint`, { mode: 'RPR' });
    await post('/transactions/without-payment', { deviceId: bar, outcome: 'UNPAID', items: [{ description: 'Burger', quantity: '1', unitPriceCents: 1500, tax: 'FP' }], serviceType: 'CMP' });
    await post('/transactions/without-payment', { deviceId: bar, outcome: 'ABANDONED', items: [{ description: 'Burger', quantity: '1', unitPriceCents: 1500, tax: 'FP' }], serviceType: 'CMP' });
    // Refused by MEV-WEB, then done again: once.
    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const refused = await sell([{ description: 'Tarte', unitPriceCents: 700 }], {}, tom.token);
    expect(refused.mevStatus).toBe('REJECTED');
    const once = await read();
    await post(`/transactions/${refused.id}/redo`, {}, b.admin.token);

    const r = await read();
    addsUp(once);
    addsUp(r);
    expect(r.totals).toEqual(once.totals); // refused, it counted already; done again, it is not counted twice
    const list = (await h.ok('GET', `/transactions/search?from=${today()}&to=${today()}`, undefined, b.admin.token)).totals;
    expect(r.totals).toMatchObject({ receipts: list.receipts, creditNotes: list.creditNotes, salesCents: list.salesCents, refundsCents: list.creditNotesCents, tpsCents: list.tpsCents, tvqCents: list.tvqCents, totalCents: list.totalCents, tipCents: list.tipCents, discountCents: list.discountCents });
    expect([r.totals.receipts, r.totals.creditNotes, r.totals.packageCents, r.totals.tipCents]).toEqual([7, 1, 4000, 250]);
    expect(Object.fromEntries(r.items.map((i: any) => [i.name, [i.quantity, i.cents]]))).toEqual({
      Souper: [9, 32000], Poutine: [2, 2598], Vin: [2, 1800], Nachos: [0.667, 1067], Tarte: [1, 700], 'Café': [1, 300],
    });
    expect(r.byPerson.map((p: any) => [p.name, p.receipts, p.refundsCents])).toEqual(expect.arrayContaining([['Léa Roy', 4, -1299], ['Tom Côté', 3, 0]]));
    expect(r.byPerson).toHaveLength(2);
    expect(r.byRegister.map((d: any) => d.name).sort()).toEqual(['Caisse', 'Salle']);
    expect(r.byService.map((s: any) => s.type).sort()).toEqual(['CMP', 'TBL']);
    expect(r.byPayment.map((p: any) => p.mode).sort()).toEqual(['ARG', 'CRE', 'DEB']);
    addsUp(await read({ deviceId: room }));
    expect((await read({ deviceId: room })).byRegister.map((d: any) => d.name)).toEqual(['Salle']);

    // The boss corrects a sale of Tom, then gives the whole of it back: all of it stays his, and hers is nothing.
    const { id: right } = await post(`/transactions/${wrong.id}/correct`, { items: [{ description: 'Poutine', quantity: '1', unitPriceCents: 1299, tax: 'FP' }], paymentMode: 'CRE', serviceType: 'CMP' }, b.admin.token);
    await post(`/transactions/${right}/credit-note`, { full: true }, b.admin.token);
    const corrected = await read();
    addsUp(corrected);
    expect(corrected.byPerson.map((p: any) => [p.name, p.receipts, p.refundsCents])).toEqual(expect.arrayContaining([['Léa Roy', 4, -1299], ['Tom Côté', 4, -(wrong.subtotalCents + 1299)]]));
    expect([corrected.byPerson.length, corrected.totals.netCents]).toEqual([2, r.totals.netCents - wrong.subtotalCents]);

    const file = await h.raw('GET', `/reports/sales/items?from=${today()}&to=${today()}`, b.admin.token);
    expect([file.headers.get('content-type'), file.headers.get('content-disposition')]).toEqual(['text/csv; charset=utf-8', `attachment; filename="articles-${today()}-au-${today()}.csv"`]);
    const csv = Buffer.from(await file.arrayBuffer()).toString('utf8').split('\r\n');
    expect(csv[0]).toBe('\uFEFFArticle;Quantité;Ventes avant taxes');
    expect(csv).toContain('Nachos;0,667;10,67');
    expect(csv.at(-2)).toBe(`Total;;${(corrected.totals.netCents / 100).toFixed(2).replace('.', ',')}`);
  });

  it('a name that a spreadsheet would run as a formula does not', async () => {
    const device = await h.certifiedDevice(b);
    await h.ok('POST', '/transactions', { deviceId: device, items: [{ description: '=HYPERLINK("http://x";"y")', quantity: '1', unitPriceCents: 500, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP' }, b.admin.token);
    const file = await h.raw('GET', `/reports/sales/items?from=${today()}&to=${today()}`, b.admin.token);
    expect(await file.text()).toContain(`"'=HYPERLINK(""http://x"";""y"")";1;5,00`);
  });

  it('the same days of the week before; a day that is not over, up to the same time', async () => {
    const device = await h.certifiedDevice(b);
    const sale = (await h.sell(b.admin.token, device, 2000)).body;
    const source = await h.prisma.transaction.findUniqueOrThrow({ where: { id: sale.id } });
    let n = 0;
    const at = async (day: string, time: string, cents: number) => {
      n += 1;
      const civilDate = day.replace(/-/g, '');
      await h.prisma.transaction.create({ data: { ...source, id: randomUUID(), noTrans: String(5000 + n), transactionNumber: 5000 + n, deviceSeq: 5000 + n, civilDate, datTrans: `${civilDate}${time}`, subtotalCents: cents, tpsCents: 0, tvqCents: 0, totalCents: cents, qrContent: null, requestKey: null, requestJson: {}, mevResponse: undefined, mevErrors: undefined, establishment: undefined, mentions: undefined } as any });
    };
    const d = today();
    await at(shift(d, -7), '000001', 1500);
    await at(shift(d, -7), '235959', 9900); // later in the day than now: not compared yet
    await at(shift(d, -8), '235959', 700);
    await at(shift(d, -1), '120000', 100);
    expect((await read()).before).toEqual({ from: shift(d, -7), to: shift(d, -7), sameTime: true, receipts: 1, netCents: 1500 });
    expect((await read({ from: shift(d, -1) })).before).toMatchObject({ from: shift(d, -8), to: shift(d, -7), receipts: 2, netCents: 2200 });
    expect((await read({ from: shift(d, -7), to: shift(d, -7) })).before).toEqual({ from: shift(d, -14), to: shift(d, -14), sameTime: false, receipts: 0, netCents: 0 });
    const month = await read({ from: shift(d, -29) });
    expect(month.before).toBeNull();
    // Until when: only when today is in it.
    const { name } = await h.prisma.operator.findUniqueOrThrow({ where: { id: source.operatorId } });
    expect(month).toMatchObject({ business: name, until: expect.stringMatching(/^([01]\d|2[0-3])[0-5]\d$/) });
    expect([(await read({ to: shift(d, 3) })).until, (await read({ from: shift(d, -2), to: shift(d, -1) })).until, (await read({ from: shift(d, 1), to: shift(d, 2) })).until]).toEqual([expect.any(String), null, null]);
    expect(month.byDay.map((x: any) => [x.day, x.netCents])).toEqual([[shift(d, -8), 700], [shift(d, -7), 11400], [shift(d, -1), 100], [d, 2000]]);
    expect(month.byHour.map((x: any) => x.hour)).toEqual([...new Set([0, 12, 23, Number(source.datTrans.slice(8, 10))])].sort((x, y) => x - y));
    // These rows were never signed: the next step of CI verifies every transaction of this database (scripts/verify-foodhub-e2e.ts).
    await h.prisma.transaction.deleteMany({ where: { operatorId: source.operatorId, deviceSeq: { gt: 5000 } } });
  });

  it('a day without a sale; what is refused; only the managers of this business', async () => {
    const empty = await read();
    expect(empty).toMatchObject({ totals: { receipts: 0, netCents: 0, totalCents: 0 }, byDay: [], byHour: [], items: [], byPayment: [], byPerson: [] });
    const wrong: Array<Record<string, string>> = [{ from: '2026-02-30' }, { from: shift(today(), 1) }, { from: shift(today(), -366) }, { to: 'demain' }, { deviceId: 'x' }];
    for (const q of wrong) expect([q, (await report(q)).status]).toEqual([q, 400]);
    expect((await report({ from: shift(today(), -365) })).status).toBe(200);
    const [cashier, manager, other] = [await h.staff(b), await h.staff(b, 'MANAGER'), await h.business()];
    expect([(await report({}, cashier.token)).status, (await report({}, manager.token)).status, (await report({}, '')).status]).toEqual([403, 200, 401]);
    const device = await h.certifiedDevice(other);
    await h.sell(other.admin.token, device);
    expect((await read()).totals.receipts).toBe(0);
    expect((await read({ deviceId: device })).totals.receipts).toBe(0);
  });
});
