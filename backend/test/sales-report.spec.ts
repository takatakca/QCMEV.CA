/** The items of the sales report (src/reports/sales-report.ts), without a database. All of it: test/integration/sales-report.spec.ts. */
import { ItemRow, soldItems } from '../src/reports/sales-report';

const row = (description: string, quantity: number, cents: number, inPackage = false): ItemRow => ({ description, quantity, cents, inPackage });

describe('what sold', () => {
  it('the same item however it was typed; the name is the one written most of the time', () => {
    expect(soldItems([row('Poutine', 10, 12990), row('poutine', 2, 2598), row('  POUTINE  ', 1, 1299), row('Café', 3, 900)], [])).toEqual([
      { name: 'Poutine', quantity: 13, cents: 16887 },
      { name: 'Café', quantity: 3, cents: 900 },
    ]);
  });

  it('the shares of a dish are the dish again, whatever the number of people', () => {
    expect(soldItems([row('Nachos (1/3)', 3, 1501), row('Nachos', 1, 1500), row('Nachos (1/7)', 7, 1500)], [])).toEqual([{ name: 'Nachos', quantity: 3, cents: 4501 }]);
    expect(soldItems([row('Nachos (1/3)', 1, 500)], [])).toEqual([{ name: 'Nachos', quantity: 0.333, cents: 500 }]); // the two others pay tomorrow
  });

  it('but « Pizza (1/2) » is what the menu sells by that name', () => {
    expect(soldItems([row('Pizza (1/2)', 4, 4000), row('Pizza', 1, 1800)], ['pizza  (1/2)'])).toEqual([{ name: 'Pizza (1/2)', quantity: 4, cents: 4000 }, { name: 'Pizza', quantity: 1, cents: 1800 }]);
  });

  it('given back whole: it did not sell; in part: what is left', () => {
    expect(soldItems([row('Soupe', 2, 1200), row('Soupe', -2, -1200), row('Pain', 3, 900), row('Pain', -1, -300)], [])).toEqual([{ name: 'Pain', quantity: 2, cents: 600 }]);
  });

  it('in a package: served, and paid elsewhere', () => {
    expect(soldItems([row('Souper', 1, 4000), row('Souper', 2, 8000, true), row('Cocktail', 2, 2400, true)], [])).toEqual([{ name: 'Souper', quantity: 3, cents: 4000 }, { name: 'Cocktail', quantity: 2, cents: 0 }]);
  });

  it('by weight', () => {
    expect(soldItems([row('Fromage', 0.255, 765), row('Fromage', 1.1, 3300)], [])).toEqual([{ name: 'Fromage', quantity: 1.355, cents: 4065 }]);
  });
});
