/**
 * Le menu du restaurant : chercher un article, l'ajouter à une vente, et lire une liste collée, qui vient d'un tableur ou du
 * texte d'un menu. Vérifié par backend/test/menu.spec.ts.
 */
import { descriptionProblem, SaleLine } from './price-changes';

export type Tax = 'FP' | 'F' | 'P' | 'NON';
/** Dans une liste « Taxe » : la lettre S, en plus, pour une boisson alcoolique, dont le prix comprend la taxe spécifique. */
export type TaxChoice = Tax | 'FPS' | 'PS';
export const taxChoice = ({ tax, alcohol }: { tax: Tax; alcohol?: boolean }): TaxChoice => `${tax}${alcohol ? 'S' : ''}` as TaxChoice;
export const isAlcohol = (choice: string) => choice.endsWith('S');
/** Une boisson alcoolique est toujours taxable : TPS et TVQ, ou TVQ seule quand le restaurant n'a pas à percevoir la TPS. */
export const asAlcohol = (tax?: string) => ({ tax: (tax === 'P' ? 'P' : 'FP') as Tax, alcohol: true });
/**
 * `contents` : ce que comprend un article dont le nom ne le dit pas, un plat ou une boisson par ligne. `drinks` : combien de boissons
 * il donne droit à prendre ; la facture les dit alors, avec `contents`. `alcohol` : une boisson alcoolique, ou ce qui en comprend une.
 * `notCovered` : ni un repas ni une boisson, « Fourniture non visée par les mesures » (un chandail, une nuitée).
 */
export interface MenuItem { id: string; name: string; contents: string | null; drinks: number; category: string | null; unitPriceCents: number; tax: Tax; alcohol: boolean; notCovered: boolean; available: boolean }
/** Un article à ajouter au menu. Ce qui n'est pas dit ici (catégorie, taxe, alcool) : ce qu'il a déjà, s'il y est. */
export interface MenuDraft { name: string; unitPriceCents: number; category?: string; tax?: Tax; alcohol?: boolean; notCovered?: boolean; contents?: string; drinks?: number }

const NAME_MAX = 100;
const CATEGORY_MAX = 40;
/** Sans accents ni majuscules : « Crème brûlée » se trouve avec « creme ». Un clavier de téléphone écrit ’ pour '. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase().trim();

/** Dans l'ordre du menu. '' : les articles sans catégorie. */
export const categoriesOf = (items: ReadonlyArray<{ category?: string | null }>): string[] => Array.from(new Set(items.map((i) => i.category ?? '')));

/** Le nouvel ordre du menu, où un article passe devant celui d'avant dans sa catégorie, ou une catégorie entière devant la précédente. */
export function movedUp(items: MenuItem[], what: { id?: string; category?: string }): string[] {
  const up = <T>(list: T[], at: number) => { if (at > 0) list.splice(at - 1, 2, list[at], list[at - 1]); };
  const categories = categoriesOf(items);
  if (what.category !== undefined) up(categories, categories.indexOf(what.category));
  return categories.flatMap((c) => {
    const ids = items.filter((i) => (i.category ?? '') === c).map((i) => i.id);
    if (what.id) up(ids, ids.indexOf(what.id));
    return ids;
  });
}

export function findItems<T extends { name: string }>(items: T[], query: string): T[] {
  const words = plain(query).split(/\s+/);
  return items.filter((i) => words.every((w) => plain(i.name).includes(w)));
}

const GENERIC = [/\b(menu|table d.?hote|special|combo|trio|formule|forfait|brunch|degustation|daily)s?\b/, /\b(du jour|du chef|of the day|del dia)\b/, /(\bn[o°]\.?|\bnumero|#) ?\d/];
/**
 * Un nom qui ne dit pas ce qui est servi : « Menu du jour n° 1 », « Table d'hôte », « Combo 3 ». Revenu Québec veut alors que le
 * restaurant garde ce que le nom désigne, avec le prix de chaque date (backend/src/menu/menu-history.ts). Un buffet en est exempté.
 */
export function isGeneric(name: string): boolean {
  const text = plain(name);
  return !/\bbuffet/.test(text) && GENERIC.some((words) => words.test(text));
}

const ALCOHOL = '(bieres?|beers?|cervezas?|ipa|stouts?|lagers?|pilsners?|vins?|wines?|vinos?|champagnes?|prosecco|mousseux|cidres?|ciders?|sidras?|sangrias?|portos?|cocktails?|cocteles|mimosas?|mojitos?|daiquiris?|martinis?|negronis?|spritz|kirs?|pina colada|bloody (caesar|cesar|mary)|gins?|vodkas?|rhums?|rums?|whiske?ys?|scotchs?|bourbons?|tequilas?|cognacs?|brandys?|liqueurs?|licores|digestifs?|spiritueux|spirits|alcools?|alcohol|boissons? alcooli(ques?|sees?))';
const GLASS = '(verres?|bouteilles?|pichets?|pintes?|bocks?|carafes?|canettes?|shooters?|shots?|double|grande?|petite?|glass|bottle|pitcher|pint|can|copa|botella|jarra|\\d+ ?(ml|cl|oz|l))';
const DRINK = new RegExp(`^(${GLASS} (de |d'|of )?)*${ALCOHOL}\\b`);
const DRINKS = new RegExp(`^(nos |les |our |carte des? |liste des? )?${ALCOHOL}\\b(?!.*(fromage|cheese|queso|tapas))`);
/**
 * Une boisson alcoolique, à en juger par son nom (« Verre de vin maison », pas « Coq au vin ») ou par sa catégorie (« Bières »). Pour
 * le demander au gérant, jamais pour décider à sa place : la facture doit dire que le prix comprend la taxe spécifique.
 */
export function looksAlcoholic(name: string, category?: string | null): boolean {
  const [text, kind] = [plain(name).replace(/\s+/g, ' '), plain(category ?? '').replace(/\s+/g, ' ')];
  if ([text, kind].some((s) => /sans alcool|(non|des)[ -]?alcool|alcohol[ -]?free|sin alcohol|virgin|mocktail|epinette|gingembre|\b0[.,]?[05]? ?%/.test(s))) return false;
  return DRINK.test(text) || DRINKS.test(kind);
}

const isSame = (line: SaleLine, item: MenuItem) => line.description === item.name && Math.round(Number(line.unitPrice) * 100) === item.unitPriceCents && (line.taxCode || 'NON') === item.tax && !line.alcohol === !item.alcohol && (line.activity === 'NON') === item.notCovered;
/** Combien de cet article sur la vente. */
export const countOf = (lines: SaleLine[], item: MenuItem) => lines.filter((l) => isSame(l, item)).reduce((n, l) => n + Number(l.quantity), 0);

/** Ce que la facture dit sous un article qui donne droit à des boissons. */
export const drinksOf = (item?: MenuItem): Pick<SaleLine, 'details' | 'drinks'> => (item?.drinks ? { drinks: item.drinks, details: item.contents ?? '' } : {});
/** Un article écrit à la main. Sous le nom qu'il a au menu, il prend ce que le menu en dit : ses boissons, l'alcool, non visé. Sous un autre, il le perd. */
export function renamed(menu: MenuItem[], line: SaleLine, description: string): SaleLine {
  const [before, now] = [line.description, description].map((name) => menu.find((i) => plain(i.name) === plain(name)));
  const ofMenu = !line.details || (!!before?.drinks && line.details === before.contents);
  return {
    ...line, description,
    ...(now?.alcohol ? { taxCode: now.tax, alcohol: true } : before?.alcohol ? { alcohol: undefined } : {}),
    ...(now?.notCovered ? { activity: 'NON' } : before?.notCovered ? { activity: undefined } : {}),
    ...(ofMenu ? { details: undefined, drinks: undefined, ...drinksOf(now) } : {}),
  };
}

/** Un article touché : un de plus s'il est déjà sur la vente au même prix, sans rien de particulier ; sinon une ligne, à la place d'une ligne vide s'il y en a une. */
export function withItem(lines: SaleLine[], item: MenuItem): SaleLine[] {
  const usual = drinksOf(item);
  const same = lines.findIndex((l) => isSame(l, item) && !l.discount && !l.inPackage && l.details === usual.details && l.drinks === usual.drinks);
  if (same >= 0) return lines.map((l, i) => (i === same ? { ...l, quantity: Number(l.quantity) + 1 } : l));
  const line = { description: item.name, quantity: 1, unitPrice: item.unitPriceCents / 100, taxCode: item.tax === 'NON' ? '' : item.tax, ...(item.alcohol ? { alcohol: true } : {}), ...(item.notCovered ? { activity: 'NON' } : {}), ...usual };
  const empty = lines.findIndex((l) => !l.description.trim() && !(Number(l.unitPrice) > 0));
  return empty >= 0 ? lines.map((l, i) => (i === empty ? line : l)) : [...lines, line];
}

/** « 12,99 $ », « $12.99 », « 1 250 » → en cents ; null si ce n'est pas un prix. */
export function priceCents(text: string): number | null {
  const m = /^\$?(\d{1,5})(?:[.,](\d{1,2}))?\$?$/.exec(text.replace(/\s/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

function taxOf(cell: string): Pick<MenuDraft, 'tax' | 'alcohol'> | undefined {
  const text = plain(cell);
  const [tps, tvq] = [/\b(tps|gst|fps?|f)\b/.test(text), /\b(tvq|qst|fps?|ps?)\b/.test(text)];
  if (tvq && /\b(f?ps|alcool|alcohol|specifi\w+|especific\w+)\b/.test(text)) return asAlcohol(tps ? 'FP' : 'P');
  if (tps || tvq) return { tax: tps && tvq ? 'FP' : tps ? 'F' : 'P' };
  if (/^(taxable|oui|yes|si)$/.test(text)) return { tax: 'FP' };
  return /^(non|no|sans|aucune|detaxe|exempt|exonere)/.test(text) ? { tax: 'NON' } : undefined;
}

/** À la fin d'une ligne de texte : deux décimales ou le signe $, pour ne pas lire « Ailes de poulet 12 » comme un prix. */
const PRICE_AT_END = /^(.*?\S)[\s.…·:–—-]+(\$\s?\d{1,5}(?:[.,]\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?\s?\$|\d{1,5}[.,]\d{2})$/;
const HEADER = /^(nom|article|produit|plat|description|item|name|product)s?$/;

export interface ParsedMenu {
  items: MenuDraft[];
  /** Ce qui n'a pas pu être lu, tel qu'écrit : à corriger, ou à laisser de côté. */
  unread: string[];
  /** Un nom qui ne peut pas aller sur une facture. */
  refused: string[];
  /** Écrits plus d'une fois : seul le premier est gardé. */
  twice: string[];
}

/**
 * Une ligne par article : son nom, puis son prix. Dans des colonnes (tabulations d'un tableur, ou points-virgules), la catégorie
 * et la taxe peuvent suivre ; le nom est dans la première colonne, sauf si un titre de colonne dit où il est. Une ligne sans
 * prix est le nom d'une catégorie, pour les articles qui la suivent.
 */
export function parseMenu(text: string): ParsedMenu {
  const items = new Map<string, MenuDraft>();
  const [unread, refused, twice]: [string[], string[], string[]] = [[], [], []];
  let category: string | undefined;
  let waiting: string | null = null; // a category that no item has followed yet
  let nameAt = 0;
  text.normalize('NFC').split(/\r?\n/).forEach((raw) => {
    const line = raw.replace(/^[\s•·*–—-]+/, '').trim();
    if (!line) return;
    const cells = raw.split(/\t|;/).map((c) => c.trim());
    const columns = cells.filter(Boolean).length > 1;
    if (columns && !items.size) {
      const at = cells.findIndex((c) => HEADER.test(plain(c)));
      if (at >= 0 && cells.every((c) => priceCents(c) === null)) { nameAt = at; return; }
    }
    const [name, price, others] = columns
      ? [cells[nameAt] ?? '', cells.find((c, i) => i !== nameAt && priceCents(c) !== null), cells.filter((c, i) => c && i !== nameAt && priceCents(c) === null)]
      : [PRICE_AT_END.exec(line)?.[1] ?? line, PRICE_AT_END.exec(line)?.[2], []];
    if (price === undefined && !columns && line.length <= CATEGORY_MAX) {
      if (waiting !== null) unread.push(waiting);
      waiting = category = line.replace(/\s*:$/, '');
      return;
    }
    const tax = others.map(taxOf).find(Boolean);
    const own = others.find((c) => !taxOf(c)) ?? category;
    if (price === undefined || !name || name.length > NAME_MAX || (own?.length ?? 0) > CATEGORY_MAX) { unread.push(line); return; }
    const tidy = name.replace(/\s+/g, ' ');
    waiting = null;
    if (descriptionProblem(tidy)) refused.push(tidy);
    else if (items.has(tidy.toLowerCase())) twice.push(tidy);
    else items.set(tidy.toLowerCase(), { name: tidy, unitPriceCents: priceCents(price)!, ...(own ? { category: own } : {}), ...tax });
  });
  if (waiting !== null) unread.push(waiting);
  return { items: Array.from(items.values()), unread, refused, twice };
}
