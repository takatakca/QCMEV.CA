/** What the page of the sales book makes of the server's lines (frontend/src/lib/book.ts): the same words as its file, and nothing lost. */
import { ItemTax } from '@prisma/client';
import { BookLine, receivedOf, rowsOf, soldOf, sumOf, TAX_LABEL } from '../../frontend/src/lib/book';
import { TAXES } from '../src/reports/sales-book';

const line = (day: string, netCents: number, more: Partial<BookLine> = {}): BookLine => ({
  day, receipts: 1, creditNotes: 0, salesCents: netCents, refundsCents: 0, netCents, byTax: { FP: netCents }, tpsCents: 5, tvqCents: 10, tipCents: 0, roundingCents: 0,
  payments: { DEB: netCents + 15 }, depositCents: null, differenceCents: null, ...more,
});

describe('the sales book on the page', () => {
  it('a kind of tax has the same name on the page and in the file', () => {
    expect(Object.keys(TAX_LABEL).sort()).toEqual(Object.keys(ItemTax).sort());
    for (const [code, name] of Object.entries(TAXES)) expect(TAX_LABEL[code].toLowerCase()).toBe(name.toLowerCase());
  });

  it('a sum: each kind of payment and of tax, and no deposit when no register was closed', () => {
    const [a, b] = [line('2026-12-30', 1000, { payments: { ARG: 1015 }, depositCents: 900, differenceCents: -115 }), line('2026-12-31', 500, { byTax: { NON: 500 }, tipCents: 200, payments: { ARG: 500, CRE: 215 } })];
    const total = sumOf([a, b]);
    expect(total).toMatchObject({ day: '2026-12-30', receipts: 2, netCents: 1500, tpsCents: 10, tvqCents: 20, tipCents: 200, byTax: { FP: 1000, NON: 500 }, payments: { ARG: 1515, CRE: 215 }, depositCents: 900, differenceCents: -115 });
    expect([receivedOf(total), soldOf(total)]).toEqual([1730, 1730]);
    expect(sumOf([b]).depositCents).toBeNull();
    expect(sumOf([])).toMatchObject({ receipts: 0, netCents: 0, payments: {}, depositCents: null });
  });

  it('a line a day for two months, then a line a month, cut at both ends of the period', () => {
    const lines = Array.from({ length: 100 }, (_, i) => line(new Date(Date.UTC(2026, 8, 20 + i)).toISOString().slice(0, 10), i + 1));
    const short = rowsOf({ from: '2026-10-01', to: '2026-12-01', lines: lines.slice(11, 73) });
    expect([short.unit, short.rows.length, short.rows[0].last]).toEqual(['day', 62, '2026-10-01']);
    const long = rowsOf({ from: '2026-09-15', to: '2026-12-28', lines });
    expect(long.unit).toBe('month');
    expect(long.rows.map((r) => [r.day, r.last])).toEqual([['2026-09-15', '2026-09-30'], ['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-28']]);
    expect(sumOf(long.rows)).toMatchObject({ receipts: 100, netCents: 5050, payments: { DEB: 5050 + 1500 } });
    for (const r of long.rows) expect(receivedOf(r)).toBe(soldOf(r));
  });
});
