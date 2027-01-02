/** What the page of the sales report makes of the server's figures (frontend/src/lib/report.ts): nothing lost between the columns. */
import { byDate, byHour, changeOf, labelled, SalesReport, ticksOf } from '../../frontend/src/lib/report';

const sale = (day: string, netCents: number, receipts = 1): SalesReport['byDay'][number] => ({ day, netCents, receipts });
const total = (columns: Array<{ cents: number }>) => columns.reduce((s, c) => s + c.cents, 0);

describe('the columns of the sales report', () => {
  it('a day each, those without a sale too', () => {
    const { unit, columns } = byDate([sale('2026-12-30', 1000), sale('2027-01-02', 500, 2)], '2026-12-30', '2027-01-03');
    expect(unit).toBe('day');
    expect(columns.map((c) => [c.key, c.cents, c.receipts])).toEqual([['2026-12-30', 1000, 1], ['2026-12-31', 0, 0], ['2027-01-01', 0, 0], ['2027-01-02', 500, 2], ['2027-01-03', 0, 0]]);
    expect([columns[3].label, columns[3].short]).toEqual(['samedi 2 janvier', 'sam. 2']);
  });

  it('weeks from Monday, cut at both ends of the period; then months', () => {
    const days = Array.from({ length: 120 }, (_, i) => sale(new Date(Date.UTC(2026, 8, 3 + i)).toISOString().slice(0, 10), 100));
    const weeks = byDate(days, '2026-09-03', '2026-12-31');
    expect(weeks.unit).toBe('week');
    expect(weeks.columns.slice(0, 2).map((c) => [c.key, c.cents, c.label])).toEqual([['2026-09-03', 400, 'du 3 sept. au 6 sept.'], ['2026-09-07', 700, 'du 7 sept. au 13 sept.']]);
    expect(weeks.columns.at(-1)).toMatchObject({ key: '2026-12-28', label: 'du 28 déc. au 31 déc.', cents: 400 });
    expect(total(weeks.columns)).toBe(12000);
    const year = byDate([...days, sale('2026-02-28', 7), sale('2026-03-01', 11)], '2026-01-15', '2027-01-14');
    expect([year.unit, year.columns.length, total(year.columns)]).toEqual(['month', 13, 12018]);
    expect(year.columns.slice(0, 3).map((c) => [c.label, c.short, c.cents])).toEqual([['janvier 2026', 'janv.', 0], ['février 2026', 'févr.', 7], ['mars 2026', 'mars', 11]]);
  });

  it('whatever the period, every day is in one column and only one', () => {
    for (const length of [1, 2, 7, 8, 31, 45, 46, 100, 189, 190, 366]) {
      const from = '2026-01-31';
      const days = Array.from({ length }, (_, i) => sale(new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), i + 1));
      const { columns } = byDate(days, from, days[length - 1].day);
      expect([length, total(columns), columns.reduce((s, c) => s + c.receipts, 0)]).toEqual([length, (length * (length + 1)) / 2, length]);
      expect(columns.length).toBeLessThanOrEqual(45);
    }
  });

  it('hours from the first sale to the last', () => {
    expect(byHour([{ hour: 11, receipts: 2, salesCents: 900 }, { hour: 13, receipts: 1, salesCents: 100 }]).map((c) => [c.short, c.label, c.cents])).toEqual([['11\u00a0h', 'de 11 h à 12 h', 900], ['12\u00a0h', 'de 12 h à 13 h', 0], ['13\u00a0h', 'de 13 h à 14 h', 100]]);
    expect(byHour([])).toEqual([]);
  });

  it('round lines that hold every column, above and below zero', () => {
    expect(ticksOf([123456])).toEqual([0, 50000, 100000, 150000]);
    expect(ticksOf([0, 0])).toEqual([0, 100]);
    expect(ticksOf([-4200, 9000])).toEqual([-5000, 0, 5000, 10000]);
    for (const values of [[1], [99], [250], [1999], [87654], [1234567], [-1], [-987654, 12], [5, -5]]) {
      const ticks = ticksOf(values);
      expect([values, ticks.length <= 7, ticks.includes(0), Math.min(...values) >= ticks[0], Math.max(...values) <= ticks.at(-1)!]).toEqual([values, true, true, true, true]);
    }
  });

  it('a word under about eight columns, whatever their number', () => {
    for (const count of [1, 5, 8, 9, 24, 31, 45]) expect(Array.from({ length: count }, (_, i) => i).filter(labelled(count)).length).toBeLessThanOrEqual(8);
  });

  it('compared with the week before: in words, and never with nothing', () => {
    expect([changeOf(1120, 1000), changeOf(500, 1000), changeOf(1004, 1000), changeOf(10, 0), changeOf(10, -50), changeOf(-100, 1000), changeOf(0, 1000)]).toEqual([
      { up: true, words: '12 % de plus' }, { up: false, words: '50 % de moins' }, { up: null, words: 'Autant' }, null, null, null, { up: false, words: '100 % de moins' },
    ]);
  });
});
