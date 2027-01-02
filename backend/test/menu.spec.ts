/** The menu as the site uses it: a pasted list is read, an item is found, and it is added to a sale. */
import { categoriesOf, countOf, findItems, isGeneric, MenuItem, movedUp, parseMenu, priceCents, withItem } from '../../frontend/src/lib/menu';
import type { SaleLine } from '../../frontend/src/lib/price-changes';
import { AddToMenuDto } from '../src/menu/menu';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

const item = (name: string, unitPriceCents: number, extra: Partial<MenuItem> = {}): MenuItem => ({ id: name, name, unitPriceCents, contents: null, drinks: 0, category: null, tax: 'FP', alcohol: false, notCovered: false, available: true, ...extra });

describe('a name that does not say what is served', () => {
  it('in the words that restaurants use, in three languages; a buffet is exempted', () => {
    const generic = ['Menu du jour n° 1', "Table d'hôte no 2", 'Table d’hôte', 'Spécial du midi', 'Spécial #3', 'Combo 4', 'Trio', 'Soupe du jour', 'Assiette du chef', 'Formule midi', 'Menu dégustation', 'Brunch', 'Pizza no. 7', 'Numéro 12', 'Daily special No. 1', 'Soup of the day', 'Kids menu', 'Menú del día', 'Forfait banquet'];
    const plain = ['Poutine', 'Pizza spéciale', 'Café filtre', 'Casino 4', 'Steak frites 250 g', 'Jus d’orange', 'Nachos (1/3)', '', 'Buffet du jour', 'Menu buffet', 'Piano 7 octaves', 'Trois fromages', 'Spécialité de la maison'];
    expect(generic.filter((name) => !isGeneric(name))).toEqual([]);
    expect(plain.filter(isGeneric)).toEqual([]);
  });
});

describe('a pasted list', () => {
  it('the text of a menu: a line without a price is the category of what follows', () => {
    const { items, unread, twice } = parseMenu(`
      ENTRÉES
      Soupe du jour ........ 6,95 $
      • Salade César – 8.50
      Plats :
      Poutine classique\t12,99
      7 Up 2,50 $
      Ailes de poulet (12) $14
      Bière 473 ml  9 $
    `);
    expect(items).toEqual([
      { name: 'Soupe du jour', unitPriceCents: 695, category: 'ENTRÉES' },
      { name: 'Salade César', unitPriceCents: 850, category: 'ENTRÉES' },
      { name: 'Poutine classique', unitPriceCents: 1299, category: 'Plats' },
      { name: '7 Up', unitPriceCents: 250, category: 'Plats' },
      { name: 'Ailes de poulet (12)', unitPriceCents: 1400, category: 'Plats' },
      { name: 'Bière 473 ml', unitPriceCents: 900, category: 'Plats' },
    ]);
    expect([unread, twice]).toEqual([[], []]);
  });

  it('the cells of a spreadsheet: name, price, then category and tax in any order; titles say where the name is', () => {
    expect(parseMenu('Poutine\t12,99 $\tPlats\tTPS+TVQ\nPain\t4\tSans taxe\tÉpicerie\nJournal\t2,50\t\tTPS\nCarte\t10.00\r\n').items).toEqual([
      { name: 'Poutine', unitPriceCents: 1299, category: 'Plats', tax: 'FP' },
      { name: 'Pain', unitPriceCents: 400, category: 'Épicerie', tax: 'NON' },
      { name: 'Journal', unitPriceCents: 250, tax: 'F' },
      { name: 'Carte', unitPriceCents: 1000 },
    ]);
    expect(parseMenu('Catégorie;Article;Prix\nPlats;Poutine;12,99\nDesserts;Tarte au sucre;5,75').items).toEqual([
      { name: 'Poutine', unitPriceCents: 1299, category: 'Plats' },
      { name: 'Tarte au sucre', unitPriceCents: 575, category: 'Desserts' },
    ]);
  });

  it('a name that cannot go on an invoice is set apart', () => {
    expect(parseMenu('Plats\nPoutine 12,99\nArticles divers 5,00\nRabais étudiant 2,00')).toMatchObject({ items: [{ name: 'Poutine' }], unread: [], refused: ['Articles divers', 'Rabais étudiant'] });
  });

  it('what it cannot read is shown, never dropped in silence', () => {
    const long = 'x'.repeat(101);
    expect(parseMenu(`Poutine 12,99\npoutine 13,99\nServi avec frites\nAiles de poulet 12\n${long} 5,00\nUne longue description de plat, qui dépasse la longueur permise`)).toEqual({
      items: [{ name: 'Poutine', unitPriceCents: 1299 }],
      refused: [],
      twice: ['poutine'],
      unread: ['Servi avec frites', `${long} 5,00`, 'Une longue description de plat, qui dépasse la longueur permise', 'Ailes de poulet 12'],
    });
    expect(parseMenu('  \n\n')).toEqual({ items: [], unread: [], refused: [], twice: [] });
  });

  it('whatever it reads, the API accepts', () => {
    const { items } = parseMenu(`Plats\nPoutine 0,00\n${'y'.repeat(100)} 99999,99\nCafé   filtre 2,5 $\nThé\t2,25\t${'z'.repeat(40)}\tTVQ`);
    expect(items).toHaveLength(4);
    expect(validateSync(plainToInstance(AddToMenuDto, { items }))).toEqual([]);
  });

  it('a price, in the ways people write it', () => {
    expect(['12,99 $', '$12.99', '12', '12,5', '1 250,00 $', ' 0 '].map(priceCents)).toEqual([1299, 1299, 1200, 1250, 125000, 0]);
    expect(['', 'gratuit', '-5', '12,999', '1,250.00', '12 ou 15', '100000'].map(priceCents)).toEqual([null, null, null, null, null, null, null]);
  });
});

describe('the menu on a sale', () => {
  const MENU = [item('Crème brûlée', 795, { category: 'Desserts' }), item('Café filtre', 275, { category: 'Boissons' }), item('Café glacé', 450, { category: 'Boissons' }), item('Pain', 400, { tax: 'NON' })];
  const EMPTY: SaleLine = { description: '', quantity: 1, unitPrice: 0, taxCode: 'FP' };

  it('found without accents, by any of its words', () => {
    const found = (q: string) => findItems(MENU, q).map((i) => i.name);
    expect([found('creme'), found('CAFÉ'), found('glac caf'), found('thé'), found(' ')]).toEqual([['Crème brûlée'], ['Café filtre', 'Café glacé'], ['Café glacé'], [], MENU.map((i) => i.name)]);
    expect(categoriesOf(MENU)).toEqual(['Desserts', 'Boissons', '']);
  });

  it('moved up: an item in its category, or a whole category', () => {
    const order = (what: object) => movedUp([...MENU, item('Thé', 250, { category: 'Boissons' })], what).join(', ');
    expect(order({ id: 'Thé' })).toBe('Crème brûlée, Café filtre, Thé, Café glacé, Pain');
    expect(order({ category: 'Boissons' })).toBe('Café filtre, Café glacé, Thé, Crème brûlée, Pain');
    expect(order({ category: '' })).toBe('Crème brûlée, Pain, Café filtre, Café glacé, Thé');
    for (const first of [{ id: 'Café filtre' }, { category: 'Desserts' }, { id: 'inconnu' }]) expect(order(first)).toBe('Crème brûlée, Café filtre, Café glacé, Thé, Pain');
  });

  it('touched: in place of the empty line, then one more of the same; another price is another line', () => {
    const [creme, coffee, , bread] = MENU;
    let lines = [coffee, coffee, bread, creme, coffee].reduce(withItem, [EMPTY]);
    expect(lines).toEqual([
      { description: 'Café filtre', quantity: 3, unitPrice: 2.75, taxCode: 'FP' },
      { description: 'Pain', quantity: 1, unitPrice: 4, taxCode: '' },
      { description: 'Crème brûlée', quantity: 1, unitPrice: 7.95, taxCode: 'FP' },
    ]);
    expect([countOf(lines, coffee), countOf(lines, bread), countOf(lines, MENU[2])]).toEqual([3, 1, 0]);
    expect(withItem([{ ...lines[0], discount: { value: '10', unit: '%' } }, { ...lines[0], inPackage: true }], coffee)).toHaveLength(3); // a discount, or a package, was for those ones
    lines = withItem(lines.map((l) => (l.description === 'Café filtre' ? { ...l, unitPrice: 2 } : l)), coffee); // the first three were sold at $2
    expect(lines.filter((l) => l.description === 'Café filtre').map((l) => [l.quantity, l.unitPrice])).toEqual([[3, 2], [1, 2.75]]);
  });
});
