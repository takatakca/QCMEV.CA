/** An addition shared between customers: what each one gets, and the same amounts on the site before it is issued. */
import { everyone, nobody, restTo, splitPreview, Takers, touched, unitsOf as unitsOnSite, without } from '../../frontend/src/lib/split';
import { lineTotal, TaxCode } from '../src/common/money';
import { Discount, EnteredItem, enteredOf, saleLines } from '../src/transactions/descriptions';
import { splitLines, unitsOf } from '../src/transactions/split';
import { saleTotals, SaleLine, toMevItems } from '../src/transactions/trans-builder';

const line = (description: string, quantity: string, unitPriceCents: number, tax: TaxCode = 'FP'): SaleLine => ({ description, quantity, unitPriceCents, totalCents: lineTotal(unitPriceCents, quantity), tax, activity: 'RES' });
const said = (part: SaleLine[]) => part.map((l) => [l.quantity, l.description, l.unitPriceCents, l.totalCents]);
/** Repeatable: the same numbers at each run. */
function numbers(seed: number) {
  let n = seed;
  return (below: number) => {
    n = (n * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((n / 2_147_483_648) * below);
  };
}

describe('who pays what', () => {
  it('each one has what they took; what they share says so, with their part of the price', () => {
    const [one, two, three] = splitLines([line('Poutine', '1', 1295), line('Nachos', '1', 1500), line('Bière', '3', 750)], [[[1]], [[1, 2, 3]], [[1], [2], [2, 3]]], 3);
    expect(said(one)).toEqual([['1', 'Poutine', 1295, 1295], ['1', 'Nachos (1/3)', 500, 500], ['1', 'Bière', 750, 750]]);
    expect(said(two)).toEqual([['1', 'Nachos (1/3)', 500, 500], ['1', 'Bière', 750, 750], ['1', 'Bière (1/2)', 375, 375]]);
    expect(said(three)).toEqual([['1', 'Nachos (1/3)', 500, 500], ['1', 'Bière (1/2)', 375, 375]]);
  });

  it('the same thing twice is one line, the whole ones and the shared ones apart', () => {
    const [one, two] = splitLines([line('Bière', '5', 750)], [[[1], [1], [1, 2], [1, 2], [2]]], 2);
    expect(said(one)).toEqual([['2', 'Bière', 750, 1500], ['2', 'Bière (1/2)', 375, 750]]);
    expect(said(two)).toEqual([['2', 'Bière (1/2)', 375, 750], ['1', 'Bière', 750, 750]]);
  });

  it('two lines of the same name stay two lines: one may be taxed otherwise', () => {
    const [one] = splitLines([line('Café', '1', 300), line('Café', '1', 300, 'NON'), line('Thé', '1', 300)], [[[1]], [[1]], [[2]]], 2);
    expect(one.map((l) => [l.quantity, l.tax])).toEqual([['1', 'FP'], ['1', 'NON']]);
  });

  it('the cents that do not divide are not always for the same customer', () => {
    const shared = (count: number) => splitLines(Array.from({ length: count }, (_, i) => line(`Plat ${i}`, '1', 100)), Array.from({ length: count }, () => [[1, 2, 3]]), 3).map((p) => saleTotals({ lines: p }).subtotalCents);
    expect(shared(1)).toEqual([34, 33, 33]);
    expect(shared(2)).toEqual([67, 67, 66]);
    expect(shared(3)).toEqual([100, 100, 100]);
  });

  it('a weight is not cut into units: one customer takes it as it is, or they share it', () => {
    expect(unitsOf(line('Fromage (kg)', '0.5', 2001))).toBe(1);
    expect(said(splitLines([line('Fromage (kg)', '0.5', 2001), line('Pain', '1', 400)], [[[2]], [[1]]], 2)[1])).toEqual([['0.5', 'Fromage (kg)', 2001, 1001]]);
    expect(said(splitLines([line('Fromage (kg)', '0.5', 2001)], [[[1, 2]]], 2)[1])).toEqual([['1', 'Fromage (kg) (1/2)', 500, 500]]);
    expect([unitsOf(line('Aile', '30', 100)), unitsOf(line('Aile', '31', 100))]).toEqual([30, 1]);
  });

  it('a long name still says which part it is, in the 100 characters that are sent', () => {
    const [one] = splitLines([line('x'.repeat(100), '1', 1000)], [[[1, 2]]], 2);
    expect(toMevItems(one)[0].descr).toBe(`${'x'.repeat(94)} (1/2)`);
  });

  it('a discount, a service charge and a package follow what each one takes: nobody has to give them out', () => {
    const bill = saleLines([
      { ...line('Poutine', '2', 1299), discount: { percent: '10' } },
      { ...line('Nachos', '1', 1500), discount: { cents: 200 } },
      { ...line('Souper', '2', 3500), inPackage: true },
    ], { discount: { cents: 300 }, servicePercent: '15' });
    // 23,38 + 13,00 - 3,00 = 33,38, and 15 % of it: 5,01. Then for each: 2,00 in three, 3,00 on 16,03 + 16,02 + 4,33.
    expect(bill.map((l) => l.totalCents)).toEqual([2598, -260, 1500, -200, -300, 501, -7000, 7000]);
    const [one, two, three] = splitLines(bill, [[[1], [2]], [[1, 2, 3]], [[3], [3]]], 3);
    expect(said(one)).toEqual([['1', 'Poutine', 1299, 1299], ['1', 'Rabais 10 % : Poutine', -130, -130], ['1', 'Nachos (1/3)', 500, 500], ['1', 'Rabais : Nachos (1/3)', -66, -66], ['1', 'Rabais', -133, -133], ['1', 'Frais de service 15 %', 221, 221]]);
    expect(said(two)).toEqual([['1', 'Poutine', 1299, 1299], ['1', 'Rabais 10 % : Poutine', -130, -130], ['1', 'Nachos (1/3)', 500, 500], ['1', 'Rabais : Nachos (1/3)', -67, -67], ['1', 'Rabais', -132, -132], ['1', 'Frais de service 15 %', 221, 221]]);
    expect(said(three)).toEqual([['1', 'Nachos (1/3)', 500, 500], ['1', 'Rabais : Nachos (1/3)', -67, -67], ['1', 'Rabais', -35, -35], ['1', 'Frais de service 15 %', 60, 60], ['1', 'FORFAIT', -7000, -7000], ['2', 'Souper', 3500, 7000]]);
    expect(three.map((l) => [l.kind ?? null, l.ofLine ?? null, l.percent ?? null])).toEqual([[null, null, null], ['DISCOUNT', 0, null], ['DISCOUNT', null, null], ['SERVICE', null, '15'], ['PACKAGE', null, null], [null, null, null]]);
  });

  it('a customer with nothing to pay has no part of an amount off', () => {
    const bill = saleLines([line('Poutine', '1', 1299), line('Café', '1', 275), { ...line('Souper', '1', 3500), inPackage: true }], { discount: { cents: 100 } });
    const parts = splitLines(bill, [[[2]], [[3]], [[1]]], 3); // 1,00 on 0 + 12,99 + 2,75
    expect(parts.map((p) => p.filter((l) => l.kind === 'DISCOUNT').map((l) => l.totalCents))).toEqual([[], [-82], [-18]]);
  });

  it('whatever the bill: nothing is lost or billed twice, and the site shows the same amounts before', () => {
    const next = numbers(20270102);
    const off = (cents: number): Discount | undefined => (next(3) ? undefined : next(2) ? { percent: ['5', '12.5', '33.33', '100'][next(4)] } : cents ? { cents: 1 + next(cents) } : undefined);
    for (let round = 0; round < 800; round++) {
      const customers = 2 + next(6);
      const sameTax = next(2) === 1;
      const entered = Array.from({ length: 1 + next(8) }, (_, i): EnteredItem => line(`Plat ${i % 5}`, next(6) ? String(1 + next(4)) : `${next(3)}.${1 + next(9)}`, next(5000), sameTax ? 'FP' : (['FP', 'FP', 'F', 'P', 'NON'] as const)[next(5)]));
      let lines: SaleLine[] = entered;
      if (round % 2) { // every other bill has discounts, a service charge or a package
        const items = entered.map((i) => (next(6) ? { ...i, discount: off(i.totalCents) } : { ...i, inPackage: true }));
        const net = saleLines(items).reduce((s, l) => s + l.totalCents, 0);
        lines = saleLines(items, { discount: sameTax || next(2) ? off(sameTax ? net : 0) : undefined, servicePercent: next(2) ? '15' : undefined });
        const again = enteredOf(lines);
        expect(saleLines(again.items, again.changes)).toEqual(lines);
      }
      const items = lines.map((l, i) => ({ ...l, id: String(i) }));
      let takers: Takers = nobody(items);
      for (const [id, units] of Object.entries(takers)) units.forEach((_, u) => everyone(customers).forEach((c) => { if (!next(3)) takers = touched(takers, id, u, c); }));
      takers = restTo(takers, next(2) ? everyone(customers) : [1 + next(customers)]);
      expect(items.map(unitsOnSite)).toEqual(lines.map(unitsOf));

      const parts = splitLines(lines, items.filter((i) => !i.kind).map((i) => takers[i.id]), customers);
      const all = parts.flat();
      const sum = (ls: SaleLine[], of: (l: SaleLine) => boolean) => ls.filter(of).reduce((s, l) => s + l.totalCents, 0);
      for (const tax of ['FP', 'F', 'P', 'NON'] as const) {
        expect(sum(all, (l) => l.tax === tax && !l.percent)).toBe(sum(lines, (l) => l.tax === tax && !l.percent)); // the items, the amounts off, the package
      }
      const rounded = all.filter((l) => l.percent); // each bill rounds its own percentages, as it does its taxes
      expect(Math.abs(sum(rounded, () => true) - sum(lines, (l) => !!l.percent))).toBeLessThanOrEqual(rounded.length + 1);
      for (const l of all) expect(l.totalCents).toBe(lineTotal(l.unitPriceCents, l.quantity));
      const { parts: shown, left } = splitPreview(items, takers, customers);
      expect(left).toEqual({ units: 0, cents: 0 });
      expect(shown).toEqual(parts.map((p) => {
        const { subtotalCents, tpsCents, tvqCents, totalCents } = saleTotals({ lines: p });
        return { empty: !p.length, subtotalCents, tpsCents, tvqCents, totalCents };
      }));
    }
  });

  it('all shared equally: nobody pays a cent more than another before taxes', () => {
    const next = numbers(7);
    for (let round = 0; round < 100; round++) {
      const customers = 2 + next(8);
      const items = Array.from({ length: 1 + next(12) }, (_, i) => ({ ...line(`Plat ${i}`, String(1 + next(5)), next(4000)), id: String(i) }));
      const paid = splitPreview(items, restTo(nobody(items), everyone(customers)), customers).parts.map((p) => p.subtotalCents);
      expect(Math.max(...paid) - Math.min(...paid)).toBeLessThanOrEqual(1);
    }
  });
});

describe('on the site, while it is being shared', () => {
  const items = [{ ...line('Bière', '2', 750), id: 'b' }, { ...line('Nachos', '1', 1500), id: 'n' }];

  it('touching gives, touching again takes back; what nobody has is still to give', () => {
    let takers = touched(touched(nobody(items), 'b', 0, 2), 'b', 0, 1);
    expect(takers).toEqual({ b: [[1, 2], []], n: [[]] });
    expect(splitPreview(items, takers, 2)).toMatchObject({ left: { units: 2, cents: 2250 }, parts: [{ empty: false, subtotalCents: 375 }, { subtotalCents: 375 }] });
    takers = touched(takers, 'b', 0, 1);
    expect(takers.b[0]).toEqual([2]);
    expect(splitPreview(items, takers, 2).parts[0]).toEqual({ empty: true, subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0 });
    expect(restTo(takers, [1])).toEqual({ b: [[2], [1]], n: [[1]] });
  });

  it('an amount off is not all for the first one who takes something', () => {
    const bill = saleLines([{ ...line('Bière', '2', 750), discount: { cents: 200 } }, line('Nachos', '1', 1500)], { discount: { cents: 280 } }).map((l, i) => ({ ...l, id: String(i) }));
    const shown = splitPreview(bill, touched(nobody(bill), '0', 0, 1), 2); // 7,50 - 1,00, then its part of 2,80 on 28,00
    expect(shown).toMatchObject({ parts: [{ subtotalCents: 585 }, { empty: true, subtotalCents: 0 }], left: { units: 2, cents: 2250 } });
  });

  it('one customer fewer: what they had alone is to give again, what they shared stays with the others', () => {
    const takers = { b: [[3], [1, 3]], n: [[2]] };
    expect(without(takers, 2)).toEqual({ b: [[], [1]], n: [[2]] });
  });
});
