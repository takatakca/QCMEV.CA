/**
 * An alcoholic drink (Règlement, annexe VI, 10° h and 12° h): the invoice says that its price includes the specific tax. How a
 * person says it on the menu, in a pasted list or on a sale; the server and the site.
 */
import { asAlcohol, countOf, looksAlcoholic, MenuItem, parseMenu, renamed, taxChoice, withItem } from '../../frontend/src/lib/menu';
import { enteredSale, priceSale, SaleLine as Typed } from '../../frontend/src/lib/price-changes';
import { ReceiptInput, RECEIPT_WIDTH, renderReceipt } from '../src/receipts/receipt-renderer';
import { assertAlcohol, saleLines } from '../src/transactions/descriptions';
import { addLines } from '../src/transactions/group';
import { SaleLine, saleTotals, toMevItems } from '../src/transactions/trans-builder';

const line = (description: string, cents: number, more: Partial<SaleLine> = {}): SaleLine => ({ description, quantity: '1', unitPriceCents: cents, totalCents: cents, tax: 'FP', activity: 'RES', ...more });
const BEER = line('Bière blonde', 800, { alcohol: true });
const onMenu = (name: string, more: Partial<MenuItem> = {}): MenuItem => ({ id: name, name, contents: null, drinks: 0, category: null, unitPriceCents: 800, tax: 'FP', alcohol: false, notCovered: false, available: true, ...more });

/** The items of an invoice, and what is under them. */
async function items(lines: SaleLine[], more: Partial<ReceiptInput> = {}): Promise<string[]> {
  const { text80mm, electronic } = await renderReceipt({
    merchant: { name: 'Bistro', noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001' }, documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', modPai: 'CRE',
    noTrans: '7', datTrans: '20270102181500', utc: '-05:00', deviceId: 'D1', lines: lines.map((l) => ({ ...l, isModifier: false, details: [] })), subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0,
    mevStatus: 'ACCEPTED', mevTransactionNumber: '1', qrContent: 'x', ...more,
  });
  for (const l of [...text80mm, ...(electronic?.lines ?? [])]) expect(l.length).toBeLessThanOrEqual(RECEIPT_WIDTH);
  const rules = text80mm.flatMap((l, i) => (l === '-'.repeat(RECEIPT_WIDTH) ? [i] : []));
  return text80mm.slice(rules[1] + 1, rules[2]);
}

describe('an alcoholic drink on an invoice', () => {
  it('the letter S next to the other taxes, one line for all of them, and the amounts one above the other', async () => {
    expect(await items([line('Poutine', 1299), BEER, line('Verre de vin', 950, { alcohol: true }), line('Journal', 200, { tax: 'F' })])).toEqual([
      '1 x Poutine                    12,99 $ FP ',
      '1 x Bière blonde                8,00 $ FPS',
      '1 x Verre de vin                9,50 $ FPS',
      '1 x Journal                     2,00 $ F  ',
      'S : taxe spécifique comprise dans le prix',
    ]);
    expect(await items([{ ...BEER, tax: 'P' }])).toEqual(['1 x Bière blonde                 8,00 $ PS', 'S : taxe spécifique comprise dans le prix']);
  });

  it('given back: the refund includes that tax too', async () => {
    const back = { ...BEER, unitPriceCents: -800, totalCents: -800 };
    expect(await items([back], { documentKind: 'CREDIT_NOTE' })).toEqual(['1 x Bière blonde               -8,00 $ FPS', 'S : comprend la taxe spécifique remboursée']);
  });

  it('nothing of it without alcohol, nor for a drink that is given', async () => {
    expect(await items([line('Poutine', 1299), line('Café', 275)])).toEqual(['1 x Poutine                     12,99 $ FP', '1 x Café                         2,75 $ FP']);
    expect(await items([line('Poutine', 1299), { ...BEER, unitPriceCents: 0, totalCents: 0 }])).toEqual(['1 x Poutine                     12,99 $ FP', '1 x Bière blonde                   Gratuit']);
  });

  it('a discount on it is taxed like it, without the S: that tax is on the volume, not on the price', async () => {
    const lines = saleLines([{ ...BEER, discount: { percent: '10' } }], { servicePercent: '15' });
    expect((await items(lines)).map((l) => l.trim().split(/ +/).pop())).toEqual(['FPS', 'FP', 'FP', 'prix']);
  });

  it('the same amounts as any other item; what is sent does not change: annexe V does not ask for that tax', () => {
    const plain = { ...BEER, alcohol: undefined };
    expect(saleTotals({ lines: [BEER] })).toEqual(saleTotals({ lines: [plain] }));
    expect(toMevItems([BEER])).toEqual(toMevItems([plain]));
    expect(toMevItems([BEER])).toEqual([{ qte: '1', descr: 'Bière blonde', unitr: '8.00', prix: '8.00', tax: 'FP', acti: 'RES' }]);
  });

  it('is always taxable, and never one line with a drink that is not said to be one', () => {
    for (const tax of ['FP', 'P']) expect(() => assertAlcohol(true, tax, '')).not.toThrow();
    for (const tax of ['F', 'NON']) {
      expect(() => assertAlcohol(true, tax, 'items[2].')).toThrow(expect.objectContaining({ field: 'items[2].tax' }));
      expect(() => assertAlcohol(false, tax, '')).not.toThrow();
    }
    expect(addLines([BEER], [BEER])).toMatchObject([{ quantity: '2', totalCents: 1600, alcohol: true }]);
    expect(addLines([BEER], [{ ...BEER, alcohol: undefined }])).toHaveLength(2);
  });
});

describe('said by a person', () => {
  it('a name or a category that looks like it, to ask the manager', () => {
    const yes = ['Bière blonde', 'BIÈRE EN FÛT 473 ml', 'Verre de vin maison', 'Grand verre de vin rouge', 'Bouteille de prosecco', 'Pichet de sangria', '12 oz bière', 'Vin du mois', 'Gin tonic', 'Rhum & cola', 'IPA du Nord', 'Cocktail du jour', 'Bloody Caesar', 'Shooter de tequila', 'Beer', 'Glass of wine', 'Copa de vino', 'Cerveza', 'Boisson alcoolisée'];
    const no = ['Poutine', 'Coq au vin', 'Fish and chips à la bière', 'Moules sauce au vin blanc', 'Vinaigrette', 'Ginger ale', 'Rumsteak', 'Champignons portobello', 'Salade César', 'Pizza margherita', 'Bière d’épinette', 'Bière sans alcool', 'Vin désalcoolisé', 'Bière 0,0 %', 'Virgin mojito', 'Verre de lait', 'Double cheeseburger', ''];
    expect(yes.filter((name) => !looksAlcoholic(name))).toEqual([]);
    expect(no.filter((name) => looksAlcoholic(name))).toEqual([]);
    expect(['Bières', 'Nos vins', 'Carte des vins', 'Cocktails', 'Boissons alcooliques', 'Wines'].filter((c) => !looksAlcoholic('La Fin du Monde', c))).toEqual([]);
    expect(['Boissons', 'Vins et fromages', 'Bières sans alcool', 'Plats', null, undefined].filter((c) => looksAlcoholic('Heineken', c))).toEqual([]);
  });

  it('in a pasted list: a column can say it; otherwise nothing is decided here', () => {
    expect(parseMenu('Bière\t8\tTPS+TVQ+taxe spécifique\nVin\t9\tFPS\nCidre\t7\tPS\nPorto\t9\tAlcool : TPS et TVQ\nGin\t8\tTPS+TVQ\nRhum\t8\tAlcool').items).toEqual([
      { name: 'Bière', unitPriceCents: 800, tax: 'FP', alcohol: true }, { name: 'Vin', unitPriceCents: 900, tax: 'FP', alcohol: true }, { name: 'Cidre', unitPriceCents: 700, tax: 'P', alcohol: true },
      { name: 'Porto', unitPriceCents: 900, tax: 'FP', alcohol: true }, { name: 'Gin', unitPriceCents: 800, tax: 'FP' }, { name: 'Rhum', unitPriceCents: 800, category: 'Alcool' },
    ]);
    expect([asAlcohol('NON'), asAlcohol('F'), asAlcohol(undefined), asAlcohol('P')].map(taxChoice)).toEqual(['FPS', 'FPS', 'FPS', 'PS']);
  });

  it('on a sale: brought by the menu, touched or typed; gone with the name', () => {
    const [beer, coffee] = [onMenu('Bière', { alcohol: true }), onMenu('Café')];
    const sold = withItem(withItem(withItem([], beer), beer), coffee);
    expect(sold).toEqual([{ description: 'Bière', quantity: 2, unitPrice: 8, taxCode: 'FP', alcohol: true }, { description: 'Café', quantity: 1, unitPrice: 8, taxCode: 'FP' }]);
    expect([countOf(sold, beer), countOf([{ ...sold[0], alcohol: undefined }], beer)]).toEqual([2, 0]);
    const typed = (from: Partial<Typed>, name: string) => renamed([beer, coffee], { description: '', quantity: 1, unitPrice: 0, taxCode: '', ...from }, name);
    expect(typed({}, 'biere')).toMatchObject({ description: 'biere', taxCode: 'FP', alcohol: true });
    expect(typed(typed({}, 'bière'), 'bière d’épinette')).toMatchObject({ taxCode: 'FP', alcohol: undefined });
    expect(typed({ description: 'Kriek', taxCode: 'P', alcohol: true }, 'Kriek cerise')).toMatchObject({ taxCode: 'P', alcohol: true }); // said by hand
  });

  it('a document that is changed or corrected keeps it, and its amounts are the same', () => {
    const stored = { ...BEER, kind: null, percent: null, ofLine: null, inPackage: false };
    const { items: again } = enteredSale([stored, { ...stored, ...line('Café', 275), alcohol: false }]);
    expect(again).toEqual([expect.objectContaining({ description: 'Bière blonde', taxCode: 'FP', alcohol: true }), expect.not.objectContaining({ alcohol: expect.anything() })]);
    expect(priceSale(again).totalCents).toBe(saleTotals({ lines: [BEER, line('Café', 275)] }).totalCents);
  });
});
