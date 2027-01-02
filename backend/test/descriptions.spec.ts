/** Discounts, service charge, package, and the words that Revenu Québec does not want: the server and the site agree on all of it. */
import { descriptionProblem, Discount as TypedDiscount, enteredSale, priceSale, PriceChanges as TypedChanges, SaleLine as Typed, StoredLine } from '../../frontend/src/lib/price-changes';
import { computeTaxes, lineTotal, TaxCode } from '../src/common/money';
import { assertDescription, Discount, EnteredItem, saleLines } from '../src/transactions/descriptions';
import type { SaleLine } from '../src/transactions/trans-builder';

const item = (description: string, quantity: string, unitPriceCents: number, more: Partial<EnteredItem> = {}): EnteredItem => ({ description, quantity, unitPriceCents, totalCents: lineTotal(unitPriceCents, quantity), tax: 'FP', activity: 'RES', ...more });
const shown = (lines: SaleLine[]) => lines.map((l) => `${l.quantity} ${l.description} ${l.totalCents}${l.tax === 'FP' ? '' : ` ${l.tax}`}`);

describe('what changes the price of a sale', () => {
  it('the example that Revenu Québec publishes: 10 % off each item, the taxes on the reduced price (« Réductions de prix »)', () => {
    const lines = saleLines([item('Table', '10', 15000, { discount: { percent: '10' } }), item('Chaise', '40', 5000, { discount: { percent: '10' } })]);
    expect(shown(lines)).toEqual(['10 Table 150000', '1 Rabais 10 % : Table -15000', '40 Chaise 200000', '1 Rabais 10 % : Chaise -20000']);
    expect(computeTaxes(lines)).toMatchObject({ subtotalCents: 315000, tpsCents: 15750, tvqCents: 31421, totalCents: 362171 });
  });

  it('on the whole sale, one line for each tax; then the service charge, always taxable, on what is left to pay', () => {
    const lines = saleLines([item('Poutine', '2', 1299), item('Pain', '1', 500, { tax: 'NON' })], { discount: { percent: '12.5' }, servicePercent: '15' });
    expect(shown(lines)).toEqual(['2 Poutine 2598', '1 Pain 500 NON', '1 Rabais 12,5 % -325', '1 Rabais 12,5 % -63 NON', '1 Frais de service 15 % 407']);
    expect(lines.slice(2).map(({ kind, percent, ofLine }) => ({ kind, percent, ofLine }))).toEqual([{ kind: 'DISCOUNT', percent: '12.5' }, { kind: 'DISCOUNT', percent: '12.5' }, { kind: 'SERVICE', percent: '15' }]);
  });

  it('an amount: on one item, or on a sale that is taxed in one way; nothing is guessed when it is not', () => {
    expect(shown(saleLines([item('Poutine', '1', 1299, { discount: { cents: 299 } }), item('Café', '1', 275)], { discount: { cents: 500 } }))).toEqual(['1 Poutine 1299', '1 Rabais : Poutine -299', '1 Café 275', '1 Rabais -500']);
    expect(() => saleLines([item('Poutine', '1', 1299), item('Pain', '1', 500, { tax: 'NON' })], { discount: { cents: 500 } })).toThrow(/not all taxed the same way/);
    expect(saleLines([item('Poutine', '1', 1299), item('Eau', '1', 0, { tax: 'NON' })], { discount: { cents: 500 } })).toHaveLength(3); // the second one costs nothing
  });

  it('a package: its name in capitals, what it includes with its price, and nothing to pay for it', () => {
    const lines = saleLines([item('Vin', '1', 900), item('Souper', '2', 3500, { inPackage: true }), item('Café', '2', 300, { inPackage: true })], { discount: { percent: '10' }, servicePercent: '10' });
    expect(shown(lines)).toEqual(['1 Vin 900', '1 Rabais 10 % -90', '1 Frais de service 10 % 81', '1 FORFAIT -7600', '2 Souper 7000', '2 Café 600']);
    expect(computeTaxes(lines).subtotalCents).toBe(891);
    expect(shown(saleLines([item('Déjeuner', '1', 0, { inPackage: true })]))).toEqual(['1 FORFAIT 0', '1 Déjeuner 0']); // « chaque élément peut être nul »
  });

  it('what cannot be is refused', () => {
    const one = (discount: Discount, more = {}) => () => saleLines([item('Poutine', '1', 1299, { discount, ...more })]);
    expect(one({ cents: 1300 })).toThrow(/more than the price/);
    expect(one({ cents: 1299 })).not.toThrow(); // free: an invoice all the same
    for (const d of [{}, { percent: '10', cents: 5 }]) expect(one(d)).toThrow(/a percentage or an amount/);
    expect(one({ percent: '10' }, { inPackage: true })).toThrow(/package/);
    expect(() => saleLines([item('Poutine', '1', 1299)], { discount: { cents: 1300 } })).toThrow(/more than the price/);
    expect(() => saleLines([item('Eau', '1', 0)], { discount: { cents: 100 } })).toThrow(/more than the price/);
  });

  it('« divers » is no description, and a discount is no item; neither are words that only look like them', () => {
    const refused = (name: string) => { try { assertDescription(name, 'description'); return false; } catch { return true; } };
    const both = (names: string[], problem: 'vague' | 'discount' | null) => expect(names.map((name) => [name, descriptionProblem(name), refused(name)])).toEqual(names.map((name) => [name, problem, problem !== null]));
    both(['Divers', 'Articles divers', 'boissons DIVERSES', 'Various drinks', '(divers)'], 'vague');
    both(['Rabais', ' rabais étudiant', 'RABAIS 10 %'], 'discount');
    both(['Poutine', 'Pièce de théâtre « Diversité »', 'Crêpe Rabaska', 'Rabaska', 'Universel', 'Café'], null);
  });
});

describe('the site shows what the server will issue (frontend/src/lib/price-changes.ts)', () => {
  let seed = 20270102;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const pick = <T>(list: readonly T[]) => list[random(list.length)];
  const typedDiscount = (most: number): TypedDiscount => (random(2) ? { value: pick(['5', '10', '12.5', '33.33', '100']), unit: '%' } : { value: String((1 + random(Math.max(1, most))) / 100), unit: '$' });
  const sent = (d?: TypedDiscount): Discount | undefined => d && (d.unit === '%' ? { percent: d.value } : { cents: Math.round(Number(d.value) * 100) });
  let register: 'RES' | 'BAR' = 'RES'; // one sub-sector for all that it sells, except what the measures do not cover
  const sale = (): { items: Typed[]; whole: TypedChanges } => {
    register = pick(['RES', 'BAR']);
    const items = Array.from({ length: 1 + random(6) }, (_, i): Typed => {
      const [quantity, unit] = [random(4) ? 1 + random(5) : (1 + random(4000)) / 1000, random(3000)];
      const packaged = !random(6);
      return { description: `Article ${i}`, quantity, unitPrice: unit / 100, taxCode: pick(['FP', 'FP', 'FP', 'F', 'P', '']), ...(random(5) ? {} : { activity: 'NON' }), ...(packaged ? { inPackage: true } : !random(3) ? { discount: typedDiscount(lineTotal(unit, String(quantity))) } : {}) };
    });
    return { items, whole: { ...(random(2) ? { discount: typedDiscount(800) } : {}), ...(random(2) ? { service: pick(['15', '18', '12.75']) } : {}) } };
  };
  const issue = (items: Typed[], whole: TypedChanges) => saleLines(
    items.map((i) => item(i.description, String(i.quantity), Math.round(i.unitPrice * 100), { tax: (i.taxCode || 'NON') as TaxCode, activity: i.activity === 'NON' ? 'NON' : register, discount: sent(i.discount), inPackage: i.inPackage })),
    { discount: sent(whole.discount), servicePercent: whole.service },
  );

  it('600 sales: the same lines, the same taxes, the same refusals; read back, each one is what had been typed', () => {
    const met = { issued: 0, refused: 0, packages: 0 };
    for (let round = 0; round < 600; round++) {
      const { items, whole } = sale();
      const preview = priceSale(items, whole);
      let lines: SaleLine[];
      try { lines = issue(items, whole); } catch (e) {
        expect([(e as Error).message, preview.problem]).toEqual([expect.stringMatching(preview.problem === 'several_taxes' ? /taxed the same way/ : /more than the price/), expect.any(String)]);
        met.refused++;
        continue;
      }
      const { subtotalCents, tpsCents, tvqCents, totalCents } = computeTaxes(lines);
      expect(preview).toMatchObject({ subtotalCents, tpsCents, tvqCents, totalCents, problem: null });
      expect(preview.changes.map((c) => [c.kind, c.description, c.cents])).toEqual(lines.filter((l) => l.kind).map((l) => [l.kind, l.description, l.totalCents]));
      expect(subtotalCents).toBeGreaterThanOrEqual(0);

      const stored = lines.map((l): StoredLine => ({ description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, totalCents: l.totalCents, tax: l.tax, activity: l.activity, kind: l.kind ?? null, percent: l.percent ?? null, ofLine: l.ofLine ?? null, inPackage: !!l.inPackage }));
      const again = enteredSale(stored);
      expect(issue(again.items, again)).toEqual(lines);
      met.issued++;
      if (items.some((i) => i.inPackage)) met.packages++;
    }
    for (const n of Object.values(met)) expect(n).toBeGreaterThan(50);
  });

  it('a field that is not finished changes nothing yet; a discount of Food Hub, which has no kind, is read as one', () => {
    const items: Typed[] = [{ description: 'Poutine', quantity: 1, unitPrice: 12.99, taxCode: 'FP', discount: { value: '', unit: '%' } }];
    expect(priceSale(items, { service: '', discount: { value: '0', unit: '$' } }, 2)).toMatchObject({ subtotalCents: 1299, totalCents: 1494 + 200, changes: [], problem: null });
    const line = (description: string, totalCents: number): StoredLine => ({ description, quantity: '1', unitPriceCents: totalCents, totalCents, tax: 'FP', activity: 'RES', kind: null, percent: null, ofLine: null, inPackage: false });
    expect(enteredSale([line('Pizza', 2000), line('Rabais', -350)])).toMatchObject({ items: [{ description: 'Pizza', unitPrice: 20 }], discount: { value: '3.5', unit: '$' } });
  });
});
