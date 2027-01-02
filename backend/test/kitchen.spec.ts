/** What the kitchen is told (src/transactions/kitchen-state.ts): each dish asked for once, and asked back once, whatever happens to the additions of a table. */
import { dishesOf, handOn, Kitchen, toTell } from '../src/transactions/kitchen-state';

type Line = Parameters<typeof dishesOf>[0][number];
const line = (description: string, quantity = '1', more: Partial<Line> = {}): Line => ({ description, quantity, ...more });
/** The slip is printed: the kitchen has all of it. */
const printed = (orders: Line[]): Kitchen => ({ has: dishesOf(orders), last: null });
const says = (k: Kitchen | null, orders: Line[]) => { const t = toTell(k, orders); return [t.add, t.cancel].map((l) => l.map((x) => [x.quantity, x.name, ...x.details].join(' | '))); };

describe('the slip of the kitchen', () => {
  it('the first one says everything that is cooked, as the bill names it', () => {
    expect(says(null, [line('Poutine', '2', { details: 'Sans oignon' }), line('Rabais 10 %', '1', { kind: 'DISCOUNT' }), line('Frais de service', '1', { kind: 'SERVICE' }), line('Entrée', '3', { drinks: 2, details: 'Bière ou vin' }), line('Saumon', '0.5')]))
      .toEqual([['2 | Poutine | Sans oignon', '3 | Entrée | Comprend 6 boissons | Bière ou vin', '0.5 | Saumon'], []]);
  });

  it('then only what is new, and what is not to be made any more', () => {
    const before = [line('Poutine', '2'), line('Tourtière'), line('Café', '2')];
    const now = [line('Poutine', '3'), line('Poutine', '1', { details: 'Sans fromage' }), line('Café')];
    const [kitchen] = handOn([printed(before)], [now]);
    expect(says(kitchen, now)).toEqual([['1 | Poutine', '1 | Poutine | Sans fromage'], ['1 | Café', '1 | Tourtière']]);
    expect(says(printed(now), now)).toEqual([[], []]);
  });

  it('nobody uses the slips: nothing is kept, and the first one still says everything', () => {
    expect(handOn([null, null], [[line('Café')], [line('Thé')]])).toEqual([null, null]);
  });

  it('split between three customers, a shared dish included: the kitchen has nothing to make again', () => {
    const table = [line('Nachos'), line('Bière', '3')];
    const parts = [1, 2, 3].map(() => [line('Nachos (1/3)'), line('Bière')]);
    const kitchens = handOn([printed(table)], parts);
    kitchens.forEach((k, i) => expect(says(k, parts[i])).toEqual([[], []]));
    // One of them has a dessert: the kitchen hears about the dessert only.
    const second = [...parts[1], line('Gâteau')];
    expect(says(handOn([kitchens[1]], [second])[0], second)).toEqual([['1 | Gâteau'], []]);
    // All together again.
    expect(says(handOn(kitchens, [table])[0], table)).toEqual([[], []]);
  });

  it('an item that goes to another table: nothing for either, unless the kitchen had not heard of it', () => {
    const [a, b] = [[line('Poutine', '2'), line('Café')], [line('Poutine')]];
    const [a2, b2] = [[line('Poutine'), line('Café')], [line('Poutine', '2')]];
    for (const [i, k] of handOn([printed(a), printed(b)], [a2, b2]).entries()) expect(says(k, [a2, b2][i])).toEqual([[], []]);
    // The kitchen had everything of table A and nothing of table B: it still has to hear of the poutine of table B, under table B.
    const [ka, kb] = handOn([printed(a), null], [a2, b2]);
    expect([says(ka, a2), says(kb, b2)]).toEqual([[[], []], [['1 | Poutine'], []]]);
  });

  it('anything, in any order: what was asked for, less what was asked back, is what is on the bills', () => {
    let seed = 20270102;
    const dice = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const names = ['Poutine', 'Café', 'Nachos', 'Bière'];
    for (let round = 0; round < 300; round++) {
      let bills: Line[][] = [[line('Poutine')], [line('Café', '2')]];
      let kitchens: Array<Kitchen | null> = [null, null];
      const told: Record<string, number> = {};
      const tell = (i: number) => {
        const t = toTell(kitchens[i], bills[i]);
        for (const [l, sign] of [...t.add.map((x) => [x, 1] as const), ...t.cancel.map((x) => [x, -1] as const)]) {
          const part = / \(1\/(\d+)\)$/.exec(l.name);
          const name = l.name.replace(/ \(1\/\d+\)$/, '');
          told[name] = (told[name] ?? 0) + (sign * Number(l.quantity)) / Number(part?.[1] ?? 1);
        }
        kitchens[i] = printed(bills[i]);
      };
      for (let step = 0; step < 12; step++) {
        const i = dice(bills.length);
        switch (dice(5)) {
          case 0: { // added to, or taken from
            const next = dice(3) ? [...bills[i], line(names[dice(4)], String(1 + dice(3)))] : bills[i].slice(1);
            if (!next.length) break;
            [kitchens[i]] = handOn([kitchens[i]], [next]);
            bills[i] = next;
            break;
          }
          case 1: // the slip is printed
            tell(i);
            break;
          case 2: { // split in two, the first dish shared
            if (bills.length > 4 || / \(1\//.test(bills[i][0].description)) break;
            const shared = { ...bills[i][0], description: `${bills[i][0].description} (1/2)` };
            const parts = [[shared, ...bills[i].slice(1)], [shared]];
            const [first, second] = handOn([kitchens[i]], parts);
            bills = [...bills.map((b, at) => (at === i ? parts[0] : b)), parts[1]];
            kitchens = [...kitchens.map((k, at) => (at === i ? first : k)), second];
            break;
          }
          case 3: { // grouped with another one
            const j = dice(bills.length);
            if (i === j) break;
            const all = [...bills[i], ...bills[j]];
            const [k] = handOn([kitchens[i], kitchens[j]], [all]);
            bills = [all, ...bills.filter((_, at) => at !== i && at !== j)];
            kitchens = [k, ...kitchens.filter((_, at) => at !== i && at !== j)];
            break;
          }
          default: { // a dish goes to another table
            const j = dice(bills.length);
            if (i === j || bills[i].length < 2) break;
            const [from, to] = [bills[i].slice(1), [...bills[j], bills[i][0]]];
            [kitchens[i], kitchens[j]] = handOn([kitchens[i], kitchens[j]], [from, to]);
            [bills[i], bills[j]] = [from, to];
          }
        }
      }
      bills.forEach((_, i) => tell(i));
      const wanted = dishesOf(bills.flat());
      for (const name of names) expect([round, name, Math.round((told[name] ?? 0) * 100) / 100]).toEqual([round, name, Math.round((wanted[name] ?? 0) * 100) / 100]);
    }
  });
});
