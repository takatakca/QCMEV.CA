/** Additions grouped, or items that go from one to another: the lines of each, before and after (src/transactions/group.ts). */
import { lineTotal, TaxCode } from '../src/common/money';
import { addLines, joinShares, takeOut } from '../src/transactions/group';
import { splitLines, unitsOf } from '../src/transactions/split';
import type { SaleLine } from '../src/transactions/trans-builder';

const line = (description: string, quantity: string, unitPriceCents: number, tax: TaxCode = 'FP'): SaleLine => ({ description, quantity, unitPriceCents, totalCents: lineTotal(unitPriceCents, quantity), tax, activity: 'RES' });
const said = (lines: SaleLine[]) => lines.map((l) => [l.quantity, l.description, l.unitPriceCents, l.totalCents]);
const sum = (lines: SaleLine[]) => lines.reduce((s, l) => s + l.totalCents, 0);
const items = (lines: SaleLine[]) => lines.map((_, i) => ({ id: String(i) }));

describe('two additions made one', () => {
  it('the same thing, at the same price and with the same taxes, is one line', () => {
    expect(said(addLines([line('Bière', '2', 750), line('Café', '1', 300)], [line('Bière', '1', 750), line('Bière', '1', 700), line('Café', '1', 300, 'NON'), line('Thé', '1', 300)])))
      .toEqual([['3', 'Bière', 750, 2250], ['1', 'Café', 300, 300], ['1', 'Bière', 700, 700], ['1', 'Café', 300, 300], ['1', 'Thé', 300, 300]]);
  });

  it('a weight stays a line of its own', () => {
    expect(said(addLines([line('Fromage (kg)', '0.5', 2000)], [line('Fromage (kg)', '0.25', 2000)]))).toEqual([['0.5', 'Fromage (kg)', 2000, 1000], ['0.25', 'Fromage (kg)', 2000, 500]]);
  });

  it('what is given is not changed: the additions are still as they were if nothing is issued', () => {
    const before = [line('Bière', '2', 750)];
    addLines(before, before);
    expect(said(before)).toEqual([['2', 'Bière', 750, 1500]]);
  });
});

describe('the parts of a shared dish, back on one addition', () => {
  const back = (lines: SaleLine[], to: number[][][], customers: number) => {
    const [first, ...others] = splitLines(lines, to, customers);
    return joinShares(others.reduce(addLines, first), lines.map((l) => l.description));
  };

  it('all of them: the dish, at its price', () => {
    expect(said(back([line('Nachos', '1', 1600), line('Bière', '3', 750)], [[[1, 2, 3]], [[1], [2, 3], [2]]], 3))).toEqual([['1', 'Nachos', 1600, 1600], ['3', 'Bière', 750, 2250]]);
  });

  it('some of them: they stay parts', () => {
    const [one, two] = splitLines([line('Nachos', '1', 1600)], [[[1, 2, 3]]], 3);
    expect(said(joinShares(addLines(one, two), ['Nachos']))).toEqual([['1', 'Nachos (1/3)', 534, 534], ['1', 'Nachos (1/3)', 533, 533]]);
  });

  it('a part that was shared again, and two dishes of the same name at two prices', () => {
    const [one, two] = splitLines([line('Nachos', '1', 1600)], [[[1, 2]]], 2);
    const [three, four] = splitLines(one, [[[1, 2]]], 2);
    expect(said(joinShares([...four, ...two, ...three], ['Nachos', 'Nachos (1/2)']))).toEqual([['1', 'Nachos', 1600, 1600]]);
    const [a, b] = splitLines([line('Plat du jour', '1', 1500), line('Plat du jour', '1', 1900)], [[[1, 2]], [[1, 2]]], 2);
    expect(said(joinShares(addLines(a, b), ['Plat du jour']))).toEqual([['1', 'Plat du jour', 1500, 1500], ['1', 'Plat du jour', 1900, 1900]]);
  });

  it('a name too long for a receipt line gets its end back', () => {
    const long = `Plateau de ${'fromages et charcuteries '.repeat(4)}`.trim().slice(0, 100);
    expect(said(back([line(long, '1', 4801)], [[[1, 2]]], 2))).toEqual([['1', long, 4801, 4801]]);
  });

  it('a name that only looks like a part is left alone', () => {
    const lines = [line('Pizza (1/2)', '2', 900), line('Pichet (1/2', '2', 1200), line('(1/2)', '2', 100), line('Demi (1/2)', '0.5', 300)];
    expect(joinShares(lines, ['Salade', 'Demi', 'Pichet', ''])).toEqual(lines);
  });

  it('whatever was split, all put back together is what was ordered', () => {
    let n = 20270102;
    const next = (below: number) => { n = (n * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((n / 2_147_483_648) * below); };
    for (let round = 0; round < 300; round++) {
      const customers = 2 + next(5);
      const lines = Array.from({ length: 1 + next(6) }, (_, i) => line(`Plat ${i}`, String(1 + next(4)), 100 + next(4000), (['FP', 'F', 'P', 'NON'] as const)[next(4)]));
      const to = lines.map((l) => Array.from({ length: unitsOf(l) }, () => { const who = Array.from({ length: customers }, (_, c) => c + 1).filter(() => next(2)); return who.length ? who : [1 + next(customers)]; }));
      const whole = back(lines, to, customers);
      expect(sum(whole)).toBe(sum(lines));
      for (const l of whole) expect(l.totalCents).toBe(lineTotal(l.unitPriceCents, l.quantity));
      for (const l of lines) expect(whole.filter((w) => w.description.startsWith(l.description)).reduce((s, w) => s + w.totalCents, 0)).toBe(l.totalCents);
    }
  });
});

describe('items that go to another addition', () => {
  const lines = [line('Bière', '3', 750), line('Poutine', '1', 1295), line('Fromage (kg)', '0.5', 2000)];
  it('all of a line, or some of it; nothing is lost', () => {
    const { moved, left } = takeOut(items(lines), lines, [{ id: '0', units: 2 }, { id: '2' }]);
    expect(said(moved)).toEqual([['2', 'Bière', 750, 1500], ['0.5', 'Fromage (kg)', 2000, 1000]]);
    expect(said(left)).toEqual([['1', 'Bière', 750, 750], ['1', 'Poutine', 1295, 1295]]);
    expect(takeOut(items(lines), lines, [{ id: '0' }, { id: '1' }, { id: '2' }]).left).toEqual([]);
  });
  it('not more than there is, nor an item of another addition', () => {
    expect(() => takeOut(items(lines), lines, [{ id: '0', units: 4 }])).toThrow('there are only 3 of it');
    expect(() => takeOut(items(lines), lines, [{ id: '2', units: 2 }])).toThrow('there are only 1 of it');
    expect(() => takeOut(items(lines), lines, [{ id: '9' }])).toThrow('not an item of this addition');
  });
});
