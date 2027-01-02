/** Additions grouped, or items that go from one to another: the lines of each, before and after (src/transactions/group.ts). */
import { parted, priceOf, sumOf, together as shownTogether } from '../../frontend/src/lib/group';
import { lineTotal, TaxCode } from '../src/common/money';
import { Discount, EnteredItem, enteredOf, netByTax, PriceChanges, saleLines } from '../src/transactions/descriptions';
import { addLines, joinShares, takeOut, together } from '../src/transactions/group';
import { splitLines, unitsOf } from '../src/transactions/split';
import { SaleLine, SaleRuleError, saleTotals } from '../src/transactions/trans-builder';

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

describe('discounts, service charges and packages', () => {
  const bill = (items: EnteredItem[], changes: PriceChanges = {}) => enteredOf(saleLines(items, changes));
  const issued = (...bills: Array<ReturnType<typeof bill>>) => { const { items: all, changes } = together(bills); return saleLines(all, changes); };
  const short = (lines: SaleLine[]) => lines.map((l) => [l.description, l.totalCents]);

  it('the same percentage on all of them is still one; amounts add up', () => {
    const tenOff = { discount: { percent: '10' }, servicePercent: '15' };
    expect(short(issued(bill([line('Poutine', '1', 1295)], tenOff), bill([line('Vin', '1', 3000)], tenOff)))).toEqual([['Poutine', 1295], ['Vin', 3000], ['Rabais 10 %', -430], ['Frais de service 15 %', 580]]);
    expect(short(issued(bill([line('Poutine', '1', 1295)], { discount: { cents: 200 } }), bill([line('Vin', '1', 3000)]), bill([line('Thé', '1', 300)], { discount: { cents: 50 } })))).toEqual([['Poutine', 1295], ['Vin', 3000], ['Thé', 300], ['Rabais', -250]]);
  });

  it('otherwise each one stays on what it was given on, to the cent; the service charge is that of the first one', () => {
    const coupon = bill([line('Poutine', '1', 1295), line('Bière', '3', 750)], { discount: { percent: '10' }, servicePercent: '15' });
    const other = bill([{ ...line('Vin', '1', 3000), discount: { cents: 500 } }, line('Bière', '1', 750)], { servicePercent: '18' });
    // 10 % of 35,45 is 3,55: 1,30 on the poutine, 2,25 on the beers. 15 % of 31,90 + 32,50
    expect(short(issued(coupon, other))).toEqual([['Poutine', 1295], ['Rabais : Poutine', -130], ['Bière', 2250], ['Rabais : Bière', -225], ['Vin', 3000], ['Rabais : Vin', -500], ['Bière', 750], ['Frais de service 15 %', 966]]);
    // An amount in dollars, and items that are not all taxed alike any more.
    expect(short(issued(bill([line('Poutine', '1', 1295), line('Café', '1', 300)], { discount: { cents: 200 } }), bill([line('Pain', '1', 500, 'NON')])))).toEqual([['Poutine', 1295], ['Rabais : Poutine', -163], ['Café', 300], ['Rabais : Café', -37], ['Pain', 500]]);
  });

  it('an item that leaves takes its own discount, its part of an amount, and not the one on the whole addition', () => {
    const here = bill([{ ...line('Bière', '3', 750), discount: { cents: 200 } }, { ...line('Vin', '1', 3000), discount: { percent: '5' } }, { ...line('Souper', '2', 3500), inPackage: true }], { discount: { percent: '10' } });
    const { moved, left } = takeOut(items(here.items), here.items, [{ id: '0', units: 1 }, { id: '1' }, { id: '2', units: 1 }]);
    expect(short(saleLines(moved))).toEqual([['Bière', 750], ['Rabais : Bière', -67], ['Vin', 3000], ['Rabais 5 % : Vin', -150], ['FORFAIT', -3500], ['Souper', 3500]]);
    expect(short(saleLines(left, here.changes))).toEqual([['Bière', 1500], ['Rabais : Bière', -133], ['Rabais 10 %', -137], ['FORFAIT', -3500], ['Souper', 3500]]);
  });

  it('an amount that does not divide: each cent is on one side', () => {
    const here = bill([{ ...line('Bière', '2', 750), discount: { cents: 101 } }]);
    const rows = saleLines(here.items).map((l, i) => ({ ...l, id: String(i) }));
    const { moved, left } = takeOut(items(here.items), here.items, [{ id: '0', units: 1 }]);
    const sides = parted(rows, () => 1);
    expect([moved, left].map((l) => sum(saleLines(l)))).toEqual([699, 700]);
    expect([sides.moved, sides.left].map((x) => priceOf(x).subtotalCents)).toEqual([699, 700]);
  });

  it('a discount in dollars that is more than what is left, or that meets another tax: refused, and the site says it first', () => {
    const here = bill([line('Poutine', '1', 1295), line('Café', '1', 300)], { discount: { cents: 500 } });
    const rows = saleLines(here.items, here.changes).map((l, i) => ({ ...l, id: String(i) }));
    const { left } = takeOut(items(here.items), here.items, [{ id: '0' }]);
    expect(() => saleLines(left, here.changes)).toThrow(SaleRuleError);
    expect(priceOf(parted(rows, (i) => (i.id === '0' ? 1 : 0)).left).problem).toBe('more_than_price');
    expect(() => saleLines(addLines(here.items, [line('Pain', '1', 500, 'NON')]), here.changes)).toThrow(SaleRuleError);
    expect(priceOf(sumOf(rows), [{ tax: 'NON', cents: 500 }]).problem).toBe('several_taxes');
  });

  it('whatever the additions, the site shows the totals that the server will issue', () => {
    let n = 20270103;
    const next = (below: number) => { n = (n * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((n / 2_147_483_648) * below); };
    const off = (cents: number): Discount | undefined => (next(3) ? undefined : next(2) ? { percent: ['5', '12.5', '33.33', '100'][next(4)] } : cents ? { cents: 1 + next(cents) } : undefined);
    const totals = (lines: SaleLine[]) => { const { subtotalCents, tpsCents, tvqCents, totalCents } = saleTotals({ lines }); return { subtotalCents, tpsCents, tvqCents, totalCents }; };
    const refusedOr = (lines: () => SaleLine[]) => { try { return totals(lines()); } catch (e) { if (e instanceof SaleRuleError) return 'refused'; throw e; } };
    const shown = ({ problem, subtotalCents, tpsCents, tvqCents, totalCents }: ReturnType<typeof priceOf>) => (problem ? 'refused' : { subtotalCents, tpsCents, tvqCents, totalCents });
    const seen = { refused: 0, percent: 0, amount: 0, written: 0 };
    for (let round = 0; round < 1200; round++) {
      const sameTax = next(3) > 0;
      const dish = (i: number) => line(`Plat ${i}`, next(6) ? String(1 + next(4)) : `${next(3)}.${1 + next(9)}`, 100 * (1 + next(3)) + next(2), sameTax ? 'FP' : (['FP', 'F', 'P', 'NON'] as const)[next(4)]);
      const discount = off(0);
      const bills = Array.from({ length: 2 + next(2) }, () => {
        const plain = Array.from({ length: 1 + next(5) }, () => dish(next(5)));
        const parts = next(3) ? plain : splitLines(plain, plain.map((l) => Array.from({ length: unitsOf(l) }, () => [1, 2])), 2)[0]; // « Plat 1 (1/2) »
        const all = parts.map((i): EnteredItem => (next(6) ? { ...i, discount: next(2) ? off(i.totalCents) : undefined } : { ...i, inPackage: true }));
        const net = netByTax(all).filter((t) => t.cents > 0);
        return saleLines(all, { discount: next(2) ? discount : net.length === 1 ? off(net[0].cents) : undefined, servicePercent: next(2) ? '15' : undefined });
      });
      const entered = bills.map(enteredOf);
      const rows = bills.map((b) => b.map((l, i) => ({ ...l, id: String(i) })));

      const one = together(entered);
      if (one.changes.discount?.percent) seen.percent++;
      else if (one.changes.discount) seen.amount++;
      else if (entered.some((e) => e.changes.discount)) seen.written++;
      const lines = saleLines(joinShares(one.items, [0, 1, 2, 3, 4].map((i) => `Plat ${i}`)), one.changes);
      expect(shown(shownTogether(rows.map(sumOf)))).toEqual(totals(lines));
      expect(shown(shownTogether([sumOf(rows[0]), ...entered.slice(1).map((e) => ({ byTax: netByTax(e.items), ...e.changes }))]))).toEqual(totals(lines)); // as GET :id/others gives them
      const before = bills.flat().filter((l) => l.kind !== 'SERVICE').reduce((s, l) => s + l.totalCents, 0);
      const after = lines.filter((l) => l.kind !== 'SERVICE').reduce((s, l) => s + l.totalCents, 0);
      expect(Math.abs(after - before)).toBeLessThanOrEqual(one.changes.discount?.percent ? 2 * bills.length : 0); // one percentage is rounded once

      const [here, there] = entered;
      const going = new Map(here.items.map((i, at) => [String(at), next(2) ? next(unitsOf(i) + 1) : 0]));
      const sold = rows[0].filter((l) => !l.kind);
      const { moved, left } = takeOut(items(here.items), here.items, [...going].filter(([, units]) => units).map(([id, units]) => ({ id, units })));
      const sides = parted(rows[0], (i) => going.get(String(sold.findIndex((x) => x.id === i.id)))!);
      const [from, to] = [refusedOr(() => saleLines(left, here.changes)), refusedOr(() => saleLines(addLines(there.items, moved), there.changes))];
      if (from === 'refused' || to === 'refused') seen.refused++;
      expect([shown(priceOf(sides.left)), shown(priceOf(sumOf(rows[1]), sides.moved.byTax))]).toEqual([from, to]);
    }
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(20);
  });
});
