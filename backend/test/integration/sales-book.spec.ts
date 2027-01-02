/** The sales book (src/reports/sales-book.ts), against the whole API and PostgreSQL: every day balances, and says what the other totals say. */
import { civilTime } from '../../src/common/time';
import type { BookLine } from '../../src/reports/sales-book';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
const suite = RUN_DB ? describe : describe.skip;
jest.setTimeout(60_000);

suite('the sales book (database + local simulator)', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => { h = await Harness.start(); });
  afterAll(async () => { await h?.stop(); });
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });

  const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  const today = () => iso(civilTime().civilDate);
  const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
  const post = (path: string, body: object) => h.ok('POST', path, body, b.admin.token);
  const sell = (items: object[], more: object = {}) => post('/transactions', { deviceId: device, items: items.map((i) => ({ quantity: '1', tax: 'FP', ...i })), paymentMode: 'DEB', serviceType: 'CMP', ...more });
  const ask = (q: Record<string, string> = {}) => new URLSearchParams({ from: today(), to: today(), ...q }).toString();
  const read = async (q: Record<string, string> = {}): Promise<BookLine[]> => (await h.ok('GET', `/reports/book?${ask(q)}`, undefined, b.admin.token)).lines;
  const report = (q: Record<string, string> = {}) => h.ok('GET', `/reports/sales?${ask(q)}`, undefined, b.admin.token);
  const all = (o: object) => Object.values(o).reduce((s: number, c: number) => s + c, 0);
  const balances = (lines: BookLine[]) => {
    for (const l of lines) {
      expect([l.day, all(l.payments)]).toEqual([l.day, l.netCents + l.tpsCents + l.tvqCents + l.tipCents + l.roundingCents]);
      expect([l.day, all(l.byTax), l.salesCents + l.refundsCents]).toEqual([l.day, l.netCents, l.netCents]);
    }
  };

  it('a day: each kind of payment, each tax, what went back, and it balances', async () => {
    await sell([{ description: 'Poutine', unitPriceCents: 1299 }, { description: 'Pain', unitPriceCents: 400, tax: 'NON' }], { paymentMode: 'ARG', tipCents: 200 }); // 18.94 + 2.00 → 20.95
    await sell([{ description: 'Livre de recettes', unitPriceCents: 2000, tax: 'F' }], { paymentMode: 'CRE' });
    await sell([{ description: 'Chose', unitPriceCents: 1000, tax: 'P' }], { paymentMode: 'MIX' });
    const given = await sell([{ description: 'Souper', quantity: '2', unitPriceCents: 3000 }], { tipCents: 900 });
    await post(`/transactions/${given.id}/credit-note`, { items: [{ id: given.items[0].id, quantity: '1' }], paymentMode: 'ARG' });
    const wrong = await sell([{ description: 'Burger', unitPriceCents: 1500 }], { paymentMode: 'ARG', tipCents: 303 });
    await post(`/transactions/${wrong.id}/correct`, { items: [{ description: 'Burger', quantity: '1', unitPriceCents: 1700, tax: 'FP' }], paymentMode: 'CRE', tipCents: 303, serviceType: 'CMP' });
    // Nothing of these is a sale.
    await sell([{ description: 'Essai', unitPriceCents: 99900 }], { training: true });
    await sell([{ description: 'Noce', unitPriceCents: 99900 }], { documentKind: 'ESTIMATE', paymentMode: 'AUC' });
    await post(`/transactions/${given.id}/reprint`, { mode: 'RPR' });

    const [line, ...others] = await read();
    balances([line]);
    expect(others).toEqual([]);
    const { totals, byPayment } = await report();
    expect(line).toMatchObject({ day: today(), receipts: totals.receipts, creditNotes: totals.creditNotes, salesCents: totals.salesCents, refundsCents: totals.refundsCents, netCents: totals.netCents, tpsCents: totals.tpsCents, tvqCents: totals.tvqCents, tipCents: totals.tipCents });
    expect([line.receipts, line.creditNotes, line.tipCents]).toEqual([6, 2, 200 + 900 + 303]); // the tip of the corrected one, once
    expect(line.byTax).toEqual({ FP: 1299 + 6000 - 3000 + 1700, NON: 400, F: 2000, P: 1000 });
    // Cash, rounded each time: the first sale, less the meal given back, and the wrong burger came and went back whole.
    const meal = given.totalCents / 2;
    expect(line.payments.ARG).toBe(Math.round((1894 + 200) / 5) * 5 - Math.round(meal / 5) * 5 + (Math.round((wrong.totalCents + 303) / 5) * 5 - Math.round(wrong.totalCents / 5) * 5 - 305));
    expect(Object.keys(line.payments).sort()).toEqual(['ARG', 'CRE', 'DEB', 'MIX']);
    expect(byPayment.find((p: any) => p.mode === 'ARG').tipCents).toBe(200); // the 3.03 went back to who had paid it in cash
    expect(byPayment.find((p: any) => p.mode === 'CRE').tipCents).toBe(303);
    expect((await h.ok('GET', `/transactions/search?${ask()}`, undefined, b.admin.token)).totals.tipCents).toBe(totals.tipCents);
  });

  it('the closings: what was deposited and what was missing, on the day in Montréal; a day without a sale has its line too', async () => {
    await sell([{ description: 'Poutine', unitPriceCents: 2000 }], { paymentMode: 'ARG' }); // 23.00
    const shiftNow = await h.ok('GET', `/closings/current?deviceId=${device}`, undefined, b.admin.token);
    const closing = await post('/closings', { deviceId: device, from: shiftNow.from, upTo: shiftNow.upTo, floatCents: 10000, countedCents: 12200, paidOutCents: 0, leftCents: 10000 });
    expect((await read())[0]).toMatchObject({ depositCents: 2200, differenceCents: -100 });
    // Half past eleven in the evening of the day before, in winter: already tomorrow for the server.
    const eve = shift(today(), -1);
    await h.prisma.registerClosing.update({ where: { id: closing.id }, data: { closedAt: new Date(`${today()}T04:30:00Z`) } });
    const winter = civilTime(new Date(`${today()}T04:30:00Z`)).civilDate === eve.replace(/-/g, '');
    const lines = await read({ from: eve });
    balances(lines);
    if (winter) expect(lines.map((l) => [l.day, l.receipts, l.depositCents, l.differenceCents])).toEqual([[eve, 0, 2200, -100], [today(), 1, null, null]]);
  });

  it('one register, or all of them; a period; the file says the same', async () => {
    const second = await h.certifiedDevice(b);
    const old = await sell([{ description: 'Café', unitPriceCents: 300 }]);
    await sell([{ description: 'Thé', unitPriceCents: 500 }], { deviceId: second, paymentMode: 'CRE' });
    const eve = shift(today(), -1);
    await h.prisma.transaction.update({ where: { id: old.id }, data: { civilDate: eve.replace(/-/g, '') } });
    expect((await read()).map((l) => [l.day, l.netCents])).toEqual([[today(), 500]]);
    expect((await read({ from: eve })).map((l) => [l.day, l.netCents])).toEqual([[eve, 300], [today(), 500]]);
    expect((await read({ from: eve, deviceId: device })).map((l) => l.netCents)).toEqual([300]);
    const file = await h.raw('GET', `/reports/book/csv?${ask({ from: eve })}`, b.admin.token);
    expect([file.status, file.headers.get('content-disposition')]).toEqual([200, `attachment; filename="livre-des-ventes-${eve}-au-${today()}.csv"`]);
    const text = Buffer.from(await file.arrayBuffer()).toString('utf8');
    expect(text.startsWith('\uFEFFJour;Factures;')).toBe(true);
    const [titles, ...rows] = text.slice(1).trim().split('\r\n').map((r) => r.split(';'));
    const at = (row: string[], title: string) => row[titles.indexOf(title)];
    expect(rows.map((r) => [r[0], at(r, 'Ventes nettes'), at(r, 'TPS'), at(r, 'TVQ'), at(r, 'Carte de débit'), at(r, 'Carte de crédit'), at(r, 'Dépôt')])).toEqual([
      [eve, '3,00', '0,15', '0,30', '3,45', '0,00', ''], [today(), '5,00', '0,25', '0,50', '0,00', '5,75', ''], ['Total', '8,00', '0,40', '0,80', '3,45', '5,75', ''],
    ]);
    expect(titles).not.toContain('Chèque');
  });

  it('for managers, and for their own business', async () => {
    await sell([{ description: 'Café', unitPriceCents: 300 }]);
    const [cashier, manager, stranger] = [await h.staff(b), await h.staff(b, 'MANAGER'), await h.business('Autre')];
    for (const path of ['book', 'book/csv']) expect((await h.api('GET', `/reports/${path}?${ask()}`, undefined, cashier.token)).status).toBe(403);
    expect((await h.api('GET', `/reports/book?${ask()}`, undefined, manager.token)).status).toBe(200);
    expect((await h.ok('GET', `/reports/book?${ask()}`, undefined, stranger.admin.token)).lines).toEqual([]);
    for (const q of [{ from: '2027-02-01', to: '2027-01-01' }, { from: '2025-01-01' }, { from: 'hier' }]) expect([q, (await h.api('GET', `/reports/book?${ask(q as any)}`, undefined, b.admin.token)).status]).toEqual([q, 400]);
  });
});
