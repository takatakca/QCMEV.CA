/** What an invoice says under an item: a contract, the drinks that it includes, details. The server and the site agree on it. */
import { MenuItem, renamed, withItem } from '../../frontend/src/lib/menu';
import { contractName as shownName, descriptionProblem, detailsProblem, enteredSale, freeItems, isComplete, isTyped, lineProblem, SaleLine as Typed, StoredLine } from '../../frontend/src/lib/price-changes';
import { lineTotal } from '../src/common/money';
import { renderReceipt } from '../src/receipts/receipt-renderer';
import { assertDescription, assertDetails, EnteredItem, enteredOf, saleLines } from '../src/transactions/descriptions';
import { addLines, joinShares, takeOut } from '../src/transactions/group';
import { contractName, detailLines, ItemDetails } from '../src/transactions/item-details';
import { splitLines } from '../src/transactions/split';
import { toMevItems } from '../src/transactions/trans-builder';

const day = (from = 0) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
const CONTRACT = { reference: '2027-014', about: 'Service de traiteur', suppliedOn: day(-3), people: 40, payableOn: day(30) };
const item = (description: string, quantity: string, unitPriceCents: number, more: Partial<EnteredItem> = {}): EnteredItem => ({ description, quantity, unitPriceCents, totalCents: lineTotal(unitPriceCents, quantity), tax: 'FP', activity: 'RES', ...more });
const catering = item(contractName(CONTRACT), '1', 140000, { contract: CONTRACT });
const entry = (quantity: string) => item("Droit d'entrée", quantity, 2000, { drinks: 1, details: 'Bière en fût\nVerre de vin maison' });
const burger = (details?: string) => item('Burger', '1', 1500, { details });
const error = (fn: () => unknown): string | null => { try { fn(); return null; } catch (e) { return (e as { field?: string }).field ?? String(e); } };

describe('what an invoice says under an item', () => {
  it('a contract: all that Revenu Québec asks for, and the name that the site shows before sending', () => {
    expect(contractName(CONTRACT)).toBe('Contrat 2027-014 : Service de traiteur');
    expect(detailLines(catering, '1')).toEqual([`Date de la fourniture : ${CONTRACT.suppliedOn}`, 'Nombre de personnes : 40', `Payable le ${CONTRACT.payableOn}`]);
    for (const [reference, about] of [['2027-014', 'Service de traiteur'], ['  A 12 ', ' Événement   de groupe ']]) {
      expect(shownName({ reference, about })).toBe(contractName({ ...CONTRACT, reference: reference.trim().replace(/\s+/g, ' '), about: about.trim().replace(/\s+/g, ' ') }));
    }
    expect([shownName({ reference: '', about: '' }), shownName({ reference: '12', about: '' }), shownName({ reference: '', about: 'Mariage' })]).toEqual(['Contrat', 'Contrat 12', 'Contrat : Mariage']);
  });

  it('a verbal agreement is named after the customer; the last instalment is said only when it is not due on the day of the agreement', () => {
    const verbal = { ...CONTRACT, verbal: true, reference: 'Marie Tremblay' };
    expect([contractName(verbal), shownName(verbal)]).toEqual(Array(2).fill('Contrat avec Marie Tremblay : Service de traiteur'));
    expect([shownName({ verbal: true, reference: ' ', about: '' }), shownName({ verbal: true, reference: 'Marie', about: '' })]).toEqual(['Contrat', 'Contrat avec Marie']);
    expect(contractName({ ...verbal, reference: 'x'.repeat(39), about: 'y'.repeat(45) }).length).toBeLessThanOrEqual(100);
    for (const payableOn of [undefined, null, '']) expect(detailLines({ contract: { ...CONTRACT, payableOn } }, '1')).toEqual([`Date de la fourniture : ${CONTRACT.suppliedOn}`, 'Nombre de personnes : 40']);
  });

  it('the page names what will be « Gratuit » on the invoice', () => {
    const typed = (description: string, unitPrice: number, more: Partial<Typed> = {}): Typed => ({ description, quantity: 1, unitPrice, taxCode: 'FP', ...more });
    expect(freeItems([typed('Poutine', 12.99), typed(' Gâteau  de fête ', 0), typed('', 0), typed('Soupe', 0, { inPackage: true })])).toEqual(['Gâteau de fête']);
    expect(freeItems([typed('Gâteau', 0), typed('Contrat', 1400, { contract: { ...CONTRACT, people: '40' } })])).toEqual([]);
  });

  it('the drinks that it includes: how many in all, for what is on the line, and what they are', () => {
    expect(detailLines(entry('1'), '1')).toEqual(['Comprend 1 boisson', 'Bière en fût', 'Verre de vin maison']);
    expect(detailLines(entry('3'), '3')[0]).toBe('Comprend 3 boissons');
    expect(detailLines({ ...entry('2'), drinks: 2 }, '2')[0]).toBe('Comprend 4 boissons');
    expect(detailLines(entry('0.5'), '0.5')[0]).toBe('Comprend 1 boisson');
    expect(detailLines({ details: 'Sans oignon', drinks: 0 }, '1')).toEqual(['Sans oignon']);
    expect(detailLines({}, '1')).toEqual([]);
  });

  it('sent and printed right under the item, at no price; a long line wraps', async () => {
    const lines = saleLines([entry('2'), item('Table haute près de la scène', '1', 500, { tax: 'P', details: 'Réservée jusqu’à la fin du deuxième spectacle de la soirée' })], { discount: { percent: '10' } });
    expect(toMevItems(lines)).toEqual([
      { qte: '2', descr: "Droit d'entrée", unitr: '20.00', prix: '40.00', tax: 'FP', acti: 'RES' },
      ...['+ Comprend 2 boissons', '+ Bière en fût', '+ Verre de vin maison'].map((descr) => ({ qte: '1', descr, unitr: '0.00', prix: '0.00', tax: 'FP', acti: 'RES' })),
      { qte: '1', descr: 'Table haute près de la scène', unitr: '5.00', prix: '5.00', tax: 'P', acti: 'RES' },
      { qte: '1', descr: '+ Réservée jusqu’à la fin du deuxième spectacle de la soirée', unitr: '0.00', prix: '0.00', tax: 'P', acti: 'RES' },
      expect.objectContaining({ descr: 'Rabais 10 %', prix: '-4.00' }), expect.objectContaining({ descr: 'Rabais 10 %', prix: '-0.50' }),
    ]);
    const { text80mm } = await renderReceipt({
      merchant: { name: 'Resto', noTPS: '1', noTVQ: '2' }, documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', modPai: 'CRE', noTrans: '1', datTrans: '20270102120000', utc: '-05:00', deviceId: 'D',
      lines: [catering, ...lines].map((l) => ({ ...l, isModifier: false, details: detailLines(l, l.quantity) })), subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0, mevStatus: 'ACCEPTED', qrContent: 'x',
    });
    const at = text80mm.findIndex((l) => l.startsWith('1 x Contrat'));
    expect(text80mm.slice(at, at + 12)).toEqual([
      '1 x Contrat 2027-014 :        1400,00 $ FP', '    Service de traiteur', `  + Date de la fourniture : ${CONTRACT.suppliedOn}`, '  + Nombre de personnes : 40', `  + Payable le ${CONTRACT.payableOn}`,
      "2 x Droit d'entrée              40,00 $ FP", '  + Comprend 2 boissons', '  + Bière en fût', '  + Verre de vin maison',
      '1 x Table haute près de la scène 5,00 $ P ', '  + Réservée jusqu’à la fin du deuxième', '    spectacle de la soirée',
    ]);
    expect(text80mm.every((l) => l.length <= 42)).toBe(true);
  });

  it('what is missing, or cannot be, is refused; the site says so first', () => {
    const refused = (d: ItemDetails, quantity = '1') => error(() => assertDetails(d, quantity, 'items[0].'));
    const both = (d: { details?: string; drinks?: number }, problem: ReturnType<typeof detailsProblem>) => expect([detailsProblem(d), refused(d)]).toEqual([problem, problem && 'items[0].details']);
    both({}, null);
    both({ details: 'Sans oignon\nBien cuit' }, null);
    both({ details: 'x'.repeat(90) }, null);
    both({ details: `Court\n${'x'.repeat(91)}` }, 'long');
    both({ details: 'Boissons diverses' }, 'vague');
    both({ drinks: 2 }, 'drinks');
    both({ drinks: 2, details: 'Café' }, null);
    expect(refused({ contract: CONTRACT })).toBeNull();
    expect(refused({ contract: CONTRACT }, '2')).toBe('items[0].quantity');
    expect(refused({ contract: { ...CONTRACT, about: 'Services divers' } })).toBe('items[0].contract.about');
    for (const key of ['suppliedOn', 'payableOn'] as const) for (const wrong of ['2027-02-30', '0027-01-15', day(7 * 366), day(-7 * 366), 'demain']) expect(refused({ contract: { ...CONTRACT, [key]: wrong } })).toBe(`items[0].contract.${key}`);
  });

  it('« Contrat » is not typed as an item: it says its terms', () => {
    for (const name of ['Contrat', ' contrat de traiteur', 'CONTRATS 2027']) expect([descriptionProblem(name), error(() => assertDescription(name, 'description'))]).toEqual(['contract', 'description']);
    for (const name of ['Contre-filet', 'Contratto rosso', 'Repas sous contrat']) expect([descriptionProblem(name), error(() => assertDescription(name, 'description'))]).toEqual([null, null]);
    const typed = { ...CONTRACT, people: '40' };
    expect(lineProblem({ description: shownName(typed), contract: typed })).toBeNull();
    expect(lineProblem({ description: 'x', contract: { ...typed, about: 'Frais divers' } })).toBe('vague');
    expect([isComplete(typed), isComplete({ ...typed, people: '0' }), isComplete({ ...typed, reference: ' ' }), isComplete({ ...typed, payableOn: '' })]).toEqual([true, false, false, true]);
    const line = (more: Partial<typeof typed>, unitPrice = 0): Typed => ({ description: 'Contrat', quantity: 1, unitPrice, taxCode: 'FP', contract: { reference: '', about: '', suppliedOn: day(), people: '', payableOn: day(), ...more } });
    expect([isTyped(line({})), isTyped(line({ people: '4' })), isTyped(line({}, 5)), isTyped({ description: 'Café', quantity: 1, unitPrice: 0, taxCode: 'FP' })]).toEqual([false, true, true, true]);
  });
});

describe('it follows the item', () => {
  it('on an addition that is split: whoever takes it, or a part of it', () => {
    const [one, two] = splitLines(saleLines([burger('Sans oignon'), catering, entry('2')]), [[[1]], [[1, 2]], [[1], [2]]], 2);
    expect(one.map((l) => [l.description, l.details ?? null, l.drinks ?? null, !!l.contract])).toEqual([['Burger', 'Sans oignon', null, false], ['Contrat 2027-014 : Service de traiteur (1/2)', null, null, true], ["Droit d'entrée", 'Bière en fût\nVerre de vin maison', 1, false]]);
    expect(two.map((l) => detailLines(l, l.quantity)[0])).toEqual([`Date de la fourniture : ${CONTRACT.suppliedOn}`, 'Comprend 1 boisson']);
    const back = joinShares(addLines(enteredOf(one).items, enteredOf(two).items), [catering.description]);
    expect(back.map((l) => [l.description, l.quantity, l.totalCents, detailLines(l, l.quantity).length])).toEqual([['Burger', '1', 1500, 1], [catering.description, '1', 140000, 3], ["Droit d'entrée", '2', 4000, 3]]);
  });

  it('on additions that are grouped: two things are the same one only if they say the same', () => {
    const all = addLines([burger(), burger('Sans oignon')], [burger('Sans oignon'), burger(), burger('Bien cuit'), { ...burger(), drinks: 1, details: 'Café' }]);
    expect(all.map((l) => [l.quantity, l.details ?? null])).toEqual([['2', null], ['2', 'Sans oignon'], ['1', 'Bien cuit'], ['1', 'Café']]);
    const { moved, left } = takeOut([{ id: 'a' }], [entry('3')], [{ id: 'a', units: 1 }]);
    expect([moved, left].map(([l]) => detailLines(l, l.quantity)[0])).toEqual(['Comprend 1 boisson', 'Comprend 2 boissons']);
    const parts = (details?: string) => item('Nachos (1/2)', '1', 800, { details });
    expect(joinShares([parts(), parts('Sans fromage')], ['Nachos'])).toHaveLength(2); // not two halves of one thing
  });

  it('back in the form of the site, as it had been typed', () => {
    const stored = ({ discount: _none, kind = null, percent = null, ofLine = null, inPackage = false, ...l }: EnteredItem): StoredLine => ({ ...l, kind, percent, ofLine, inPackage });
    const { items } = enteredSale([catering, entry('2'), burger()].map(stored));
    expect(items).toMatchObject([{ description: 'Contrat 2027-014 : Service de traiteur', unitPrice: 1400, contract: { ...CONTRACT, people: '40' } }, { quantity: 2, drinks: 1, details: 'Bière en fût\nVerre de vin maison' }, { description: 'Burger' }]);
    expect(Object.keys(items[2])).not.toEqual(expect.arrayContaining(['details']));
    const { payableOn: _none, ...noDay } = CONTRACT;
    expect(enteredSale([stored({ ...catering, contract: { ...noDay, verbal: true } })]).items[0].contract).toMatchObject({ verbal: true, payableOn: '' });
  });

  it('from the menu: touched, or typed under the same name', () => {
    const onMenu = (name: string, drinks: number, contents: string | null): MenuItem => ({ id: name, name, contents, drinks, category: null, unitPriceCents: 2000, tax: 'FP', alcohol: false, notCovered: false, available: true });
    const [door, lunch] = [onMenu("Droit d'entrée", 1, 'Bière en fût'), onMenu('Menu du jour n° 1', 0, 'Soupe\nPâtes')];
    const twice = withItem(withItem([], door), door);
    expect(twice).toEqual([{ description: "Droit d'entrée", quantity: 2, unitPrice: 20, taxCode: 'FP', drinks: 1, details: 'Bière en fût' }]);
    expect(withItem([], lunch)[0]).not.toHaveProperty('details'); // kept, not printed
    const special = [{ ...twice[0], details: 'Cidre' }];
    expect(withItem(special, door)).toHaveLength(2);
    expect(withItem([{ description: lunch.name, quantity: 1, unitPrice: 20, taxCode: 'FP', details: 'Sans pain' }], lunch)).toHaveLength(2);
    const typed = (from: Partial<Typed>, name: string) => renamed([door, lunch], { description: '', quantity: 1, unitPrice: 5, taxCode: 'FP', ...from }, name);
    expect(typed({}, 'DROIT D’ENTREE')).toMatchObject({ description: 'DROIT D’ENTREE', unitPrice: 5, drinks: 1, details: 'Bière en fût' });
    for (const name of [lunch.name, 'Café']) expect(typed({}, name)).toMatchObject({ description: name, drinks: undefined, details: undefined });
    // What the menu brought goes with the name; what a person wrote stays.
    expect(typed(typed({}, door.name), `${door.name} VIP`)).toMatchObject({ drinks: undefined, details: undefined });
    expect(typed({ ...typed({}, door.name), details: 'Cidre' }, `${door.name} VIP`)).toMatchObject({ drinks: 1, details: 'Cidre' });
  });
});
