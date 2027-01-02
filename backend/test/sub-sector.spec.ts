/**
 * The sub-sector of what is sold (« Particularités relatives à la saisie des renseignements exigés », restaurants): a bar, a food
 * truck, what the measures do not cover. Over the database: test/integration/sub-sector.spec.ts.
 */
import { countOf, MenuItem, renamed, withItem } from '../../frontend/src/lib/menu';
import { activityOf, establishmentOf } from '../src/receipts/establishment';
import { cancellationLine, saleLines } from '../src/transactions/descriptions';
import { SaleLine, toMevItems, TRUCK_ACTI } from '../src/transactions/trans-builder';

const line = (description: string, cents: number, more: Partial<SaleLine> = {}): SaleLine => ({ description, quantity: '1', unitPriceCents: cents, totalCents: cents, tax: 'FP', activity: 'RES', ...more });
const SHIRT = line('Chandail', 2500, { activity: 'NON' });
const sent = (lines: SaleLine[], truck?: boolean) => toMevItems(lines, truck).map((i) => i.acti);

describe('the sub-sector of what is sold', () => {
  it('is that of the register: a bar permit makes it a bar', () => {
    expect([activityOf({ barPermit: true }), activityOf({ barPermit: false }), activityOf({}), activityOf(null)]).toEqual(['BAR', 'RES', 'RES', 'RES']);
  });

  it('a food truck: all that it sells, details included; not what the measures do not cover', () => {
    const lines = [line('Taco', 600, { details: 'Sans oignon' }), SHIRT];
    expect(sent(lines)).toEqual(['RES', 'RES', 'NON']);
    expect(sent(lines, true)).toEqual([TRUCK_ACTI, TRUCK_ACTI, 'NON']);
    const business = { name: 'Chez Ada', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4' };
    const device = { tradeName: null, address: null, city: null, postalCode: null };
    expect(establishmentOf(business, { ...device, foodTruck: true })).toEqual({ name: 'Chez Ada', address: null, city: null, postalCode: null, truck: true });
    expect(establishmentOf(business, { ...device, foodTruck: false })).toEqual(business); // what is stored of any other document does not change
  });

  it('a service charge and a cancellation are in the one of the sale, not in the one of a T-shirt', () => {
    const sale = (lines: SaleLine[]) => saleLines(lines, { servicePercent: '15' }).pop()!.activity;
    expect([sale([SHIRT, line('Bière', 800, { activity: 'BAR' })]), sale([line('Poutine', 1299), SHIRT]), sale([SHIRT])]).toEqual(['BAR', 'RES', 'RES']);
    expect([cancellationLine('Erreur', [SHIRT, line('Bière', 800, { activity: 'BAR' })]).activity, cancellationLine('Erreur', [line('Poutine', 1299)]).activity]).toEqual(['BAR', 'RES']);
  });

  it('a discount on the whole is given on each sub-sector apart', () => {
    const off = saleLines([line('Bière', 800, { activity: 'BAR' }), SHIRT], { discount: { percent: '10' } }).filter((l) => l.kind);
    expect(off.map((l) => [l.activity, l.totalCents])).toEqual([['BAR', -80], ['NON', -250]]);
  });

  it('the page brings it from the menu, touched or typed, and it goes with the name', () => {
    const onMenu = (name: string, notCovered: boolean): MenuItem => ({ id: name, name, contents: null, drinks: 0, category: null, unitPriceCents: 2500, tax: 'FP', alcohol: false, notCovered, available: true });
    const [shirt, lunch] = [onMenu('Chandail', true), onMenu('Dîner', false)];
    const sale = withItem(withItem(withItem([], shirt), shirt), lunch);
    expect(sale.map((l) => [l.description, l.quantity, l.activity])).toEqual([['Chandail', 2, 'NON'], ['Dîner', 1, undefined]]);
    expect([countOf(sale, shirt), countOf([{ ...sale[0], activity: 'RES' }], shirt)]).toEqual([2, 0]);
    const typed = renamed([shirt, lunch], { description: '', quantity: 1, unitPrice: 25, taxCode: 'FP' }, 'chandail');
    expect([typed.activity, renamed([shirt, lunch], typed, 'chandail bleu').activity]).toEqual(['NON', undefined]);
  });
});
