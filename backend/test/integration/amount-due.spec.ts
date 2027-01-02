/**
 * Cash, over a real PostgreSQL: the amount due is sent, printed, kept, counted in the drawer, in the user report and in the file of the
 * accountant, on every document that a cash payment ends with. The rounding itself: test/amount-due.spec.ts.
 */
import { civilTime } from '../../src/common/time';
import { ReportsService } from '../../src/reports/reports';
import { Business, Harness, RUN_DB } from './harness';

/* eslint-disable @typescript-eslint/no-explicit-any */
(RUN_DB ? describe : describe.skip)('what a customer owes in cash', () => {
  let h: Harness;
  let b: Business;
  let device: string;
  beforeAll(async () => { h = await Harness.start(); }, 60_000);
  afterAll(() => h.stop());
  beforeEach(async () => {
    b = await h.business();
    device = await h.certifiedDevice(b);
  });

  const LUNCH = { description: 'Dîner', unitPriceCents: 3500, tax: 'FP' }; // 40,24 $
  const post = (p: string, body: object) => h.ok('POST', `/transactions${p}`, body, b.admin.token);
  const sell = (extra: object = {}) => post('', { deviceId: device, items: [LUNCH], paymentMode: 'ARG', ...extra });
  const row = (id: string) => h.prisma.transaction.findUniqueOrThrow({ where: { id } });
  /** What is kept, then what was sent. */
  const due = async (id: string) => { const t = await row(id); const { ajus, mtdu } = (t.requestJson as any).mont; return [t.adjustCents, t.amountDueCents, ajus, mtdu]; };
  const says = async (id: string) => (await h.ok('GET', `/transactions/${id}/receipt`, undefined, b.admin.token)).text80mm.filter((l: string) => l.startsWith('Montant')).map((l: string) => l.replace(/\s+/g, ' '));
  const UP = [1, 4025, '0.01', '40.25'];
  const BACK = [-1, -4025, '-0.01', '-40.25'];
  const NONE = [null, null, undefined, undefined];

  it('a sale in cash, its copy, its refund: each one says the amount due; the total stays what it is', async () => {
    const sale = await sell();
    expect(sale).toMatchObject({ totalCents: 4024, adjustCents: 1, amountDueCents: 4025, mevStatus: 'ACCEPTED' });
    expect(await due(sale.id)).toEqual(UP);
    expect(await says(sale.id)).toEqual(['Montant ajusté : 0,01 $', 'Montant dû : 40,25 $']);
    const copy = await post(`/${sale.id}/reprint`, { mode: 'RPR' });
    expect([await due(copy.id), await says(copy.id)]).toEqual([UP, await says(sale.id)]);
    const note = await post(`/${sale.id}/credit-note`, { full: true });
    expect([await due(note.id), await says(note.id)]).toEqual([BACK, ['Montant ajusté : -0,01 $', 'Montant dû : -40,25 $']]);
  });

  it('a card, and what is given back another way than it was paid', async () => {
    const card = await sell({ paymentMode: 'DEB' });
    expect([await due(card.id), await says(card.id)]).toEqual([NONE, []]);
    expect(await due((await post(`/${card.id}/credit-note`, { full: true, paymentMode: 'ARG' })).id)).toEqual(BACK);
    const cash = await sell();
    expect(await due((await post(`/${cash.id}/credit-note`, { full: true, paymentMode: 'CRE' })).id)).toEqual(NONE);
  });

  it('an addition paid in cash with a tip, a receipt that is corrected, a price that is changed', async () => {
    const bill = await sell({ documentKind: 'ADDITION', paymentMode: 'AUC' });
    expect(await due(bill.id)).toEqual(NONE);
    const receipt = await post(`/${bill.id}/close`, { outcome: 'PAID', paymentMode: 'ARG', tipCents: 603, printFormat: 'PAP' }); // 46,27 $
    expect(await due(receipt.id)).toEqual([-2, 4022, '-0.02', '40.22']);
    const right = await post(`/${receipt.id}/correct`, { items: [{ ...LUNCH, unitPriceCents: 3000 }], paymentMode: 'ARG' }); // 34,49 $
    expect([await due(right.creditNote.id), await due(right.id)]).toEqual([BACK, [1, 3450, '0.01', '34.50']]);
    const other = await sell();
    const item = (await h.prisma.transactionItem.findFirstOrThrow({ where: { transactionId: other.id } })).id;
    const changed = await post(`/${other.id}/items/${item}/price`, { newUnitPriceCents: 3000 });
    expect([await due(changed.creditNote.id), await due(changed.replacement.id)]).toEqual([BACK, [1, 3450, '0.01', '34.50']]);
  });

  it('refused, then done again: as it was paid; a receipt issued before this was said is copied as it is', async () => {
    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const refused = await sell();
    expect([refused.mevStatus, await due((await post(`/${refused.id}/redo`, {})).id)]).toEqual(['REJECTED', UP]);
    const sale = await sell();
    await h.ok('POST', '/mev-simulator/_control', { refuseNext: 1 });
    const note = await post(`/${sale.id}/credit-note`, { full: true });
    expect([note.mevStatus, await due((await post(`/${note.id}/redo`, {})).id)]).toEqual(['REJECTED', BACK]);
    const old = await sell();
    await h.prisma.transaction.update({ where: { id: old.id }, data: { adjustCents: null, amountDueCents: null } });
    expect(await due((await post(`/${old.id}/reprint`, { mode: 'DUP' })).id)).toEqual(NONE);
  });

  it('the drawer, the user report and the file of the accountant agree', async () => {
    for (const unitPriceCents of [3500, 3497, 3000]) await sell({ items: [{ ...LUNCH, unitPriceCents }] }); // 40,24 + 40,21 + 34,49
    await sell({ paymentMode: 'CRE' });
    const back = await sell();
    await post(`/${back.id}/credit-note`, { full: true });
    const rows = await h.prisma.transaction.findMany({ where: { deviceId: device, paymentMode: 'ARG' } });
    const owed = rows.reduce((s, t) => s + (t.amountDueCents ?? t.totalCents), 0);
    expect(owed).toBe(4025 + 4020 + 3450);
    expect((await h.ok('GET', `/closings/current?deviceId=${device}`, undefined, b.admin.token)).summary.cashCents).toBe(owed);
    const day = civilTime().iso.slice(0, 10);
    const report = await h.app.get(ReportsService).summary(b.operatorId, Number(day.slice(0, 4)), device);
    expect(report).toMatchObject({ ajus: 1 - 1 + 1, mtdu: owed + 4024, apresTax: 4024 + 4021 + 3449 + 4024 });
    const csv = Buffer.from(await (await h.raw('GET', `/transactions/export?from=${day}&to=${day}`, b.admin.token)).arrayBuffer()).toString('utf8').trim().split('\r\n').map((l) => l.split(';'));
    const at = csv[0].indexOf('Montant ajusté');
    expect(csv[0].slice(at - 1, at + 2)).toEqual(['Total', 'Montant ajusté', 'Pourboire']);
    expect(csv.slice(1).map((l) => `${l[at - 1]} ${l[at]}`).sort()).toEqual(['-40,24 -0,01', '34,49 0,01', '40,21 -0,01', '40,24 ', '40,24 0,01', '40,24 0,01']);
  });
});
