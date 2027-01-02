/**
 * Ce que dit chaque ligne d'une vente, et ce qui change son prix : rabais, frais de service, forfait. Le même calcul que le
 * serveur (backend/src/transactions/descriptions.ts), pour montrer le montant avant d'émettre. Aucune dépendance :
 * backend/test/descriptions.spec.ts compare les deux.
 */

/** Tel que tapé : « 10 » et « % », ou « 5 » et « $ ». */
export interface Discount { value: string; unit: '%' | '$' }
/**
 * Un contrat de traiteur ou d'événement de groupe, tel que tapé (components/ContractFields.tsx). Jours : AAAA-MM-JJ. `reference` : le
 * nom du client quand l'entente est verbale ; `payableOn` : vide si c'était le jour de l'entente.
 */
export interface Contract { reference: string; verbal?: boolean; about: string; suppliedOn: string; people: string; payableOn: string }
/**
 * Une ligne du formulaire de vente (pages/transactions/new.tsx) : prix en dollars, '' pour « sans taxe ». `details` : ce que la
 * facture dit sous l'article, un par ligne ; `drinks` : combien de boissons il comprend ; `alcohol` : son prix comprend la taxe
 * spécifique sur les boissons alcooliques ; `activity` : 'NON' pour ce que les mesures ne visent pas, sinon le sous-secteur de la
 * caisse, que le serveur met lui-même.
 */
export interface SaleLine { description: string; quantity: number; unitPrice: number; taxCode: string; alcohol?: boolean; activity?: string; discount?: Discount; inPackage?: boolean; details?: string; drinks?: number; contract?: Contract }
/** Pour toute la vente. `service` : le pourcentage des frais de service. */
export interface PriceChanges { discount?: Discount; service?: string }
/** Une ligne d'un document déjà émis (GET /api/transactions/:id). */
export interface StoredLine { description: string; quantity: string; unitPriceCents: number; totalCents: number; tax: string; alcohol?: boolean; activity: string; kind: string | null; percent: string | null; ofLine: number | null; inPackage: boolean; details?: string | null; drinks?: number | null; contract?: (Omit<Contract, 'people' | 'payableOn'> & { people: number; payableOn?: string | null }) | null }

export type Problem = 'more_than_price' | 'several_taxes';
export interface PricedSale {
  subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number;
  /** Ce qui s'ajoute aux articles ou s'en enlève, dans l'ordre de la facture. `item` : l'article visé. */
  changes: Array<{ kind: 'DISCOUNT' | 'SERVICE' | 'PACKAGE'; description: string; cents: number; item?: number }>;
  problem: Problem | null;
}

/** « divers » est interdit par Revenu Québec ; un rabais n'est pas un article, qui ajouterait son prix ; un contrat dit ses conditions. */
export function descriptionProblem(text: string): 'vague' | 'discount' | 'contract' | null {
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (/(^|[^a-z])(divers(es?)?|various)(?![a-z])/.test(plain)) return 'vague';
  return /^rabais(?![a-z])/.test(plain) ? 'discount' : /^contrats?(?![a-z])/.test(plain) ? 'contract' : null;
}
/** Quelque chose y est déjà tapé. Un contrat porte ce nom dès le début. */
export const isTyped = ({ description, unitPrice, contract }: SaleLine): boolean =>
  Number(unitPrice) > 0 || (contract ? [contract.reference, contract.about, contract.people].some((v) => v.trim()) : !!description.trim());
/** Le nom d'une ligne : tapé, ou écrit d'après le contrat. */
export const lineProblem = ({ description, contract }: Pick<SaleLine, 'description' | 'contract'>) =>
  contract ? (descriptionProblem(contract.about) === 'vague' ? 'vague' : null) : descriptionProblem(description);

const tidy = (text: string) => text.trim().replace(/\s+/g, ' ');
const linesOf = (text?: string) => (text ?? '').split('\n').map(tidy).filter(Boolean);
export const DETAIL_MAX = 90;
/** Ce qui ne va pas dans ce qui est écrit sous un article. */
export function detailsProblem({ details, drinks }: Pick<SaleLine, 'details' | 'drinks'>): 'vague' | 'long' | 'drinks' | null {
  const lines = linesOf(details);
  if (lines.some((l) => descriptionProblem(l) === 'vague')) return 'vague';
  return lines.some((l) => l.length > DETAIL_MAX) ? 'long' : drinks && !lines.length ? 'drinks' : null;
}

/** Comme le serveur l'écrit (contractName), une fois tout rempli. */
export const contractName = ({ reference, verbal, about }: Pick<Contract, 'reference' | 'verbal' | 'about'>): string =>
  `Contrat ${tidy(reference) && `${verbal ? 'avec ' : ''}${tidy(reference)}`}`.trim() + (tidy(about) && ` : ${tidy(about)}`);
export const isComplete = (c: Contract): boolean => [c.reference, c.about, c.suppliedOn].every((v) => v.trim()) && Number(c.people) >= 1;

/** Ce que la facture dira « Gratuit » : vendu à 0 $, hors d'un forfait ou d'un contrat (receipt-renderer.ts, isFree). */
export const freeItems = (items: SaleLine[]): string[] =>
  (items.some((i) => i.contract) ? [] : items.filter((i) => isTyped(i) && !Number(i.unitPrice) && !i.inPackage).map((i) => tidy(i.description)));

export const ratio = (n: number, of: number) => Math.sign(n) * Math.floor((Math.abs(n) + of / 2) / of);
export const percentOf = (cents: number, percent: number) => ratio(cents * Math.round(percent * 100), 10_000);
const shown = (percent: number) => ` ${String(percent).replace('.', ',')} %`;
/** Un nombre tapé, ou null tant qu'il n'est pas fini. */
const numberIn = (value?: string) => (value && Number(value) > 0 ? Number(value) : null);

/** Un article, en cents. `at` : sa place dans le formulaire. */
export interface PricedItem { name: string; cents: number; tax: string; activity?: string; discount?: Discount; inPackage?: boolean; at?: number }

/** Les lignes de la vente et leurs taxes, sans pourboire. */
export function priceLines(items: PricedItem[], whole: PriceChanges = {}): PricedSale {
  const lines: Array<{ cents: number; tax: string; activity: string }> = [];
  const changes: PricedSale['changes'] = [];
  let problem: Problem | null = null;
  const off = (d: Discount, base: number) => {
    const value = numberIn(d.value);
    const cents = value === null ? 0 : d.unit === '%' ? percentOf(base, value) : Math.round(value * 100);
    if (cents > base) problem = 'more_than_price';
    return cents > base ? 0 : cents;
  };
  const name = (d: Discount) => `Rabais${d.unit === '%' && numberIn(d.value) ? shown(Number(d.value)) : ''}`;
  const byTax = (list: typeof lines) => {
    const groups = new Map<string, { like: (typeof lines)[number]; cents: number }>();
    for (const like of list) groups.set(`${like.tax} ${like.activity}`, { like, cents: (groups.get(`${like.tax} ${like.activity}`)?.cents ?? 0) + like.cents });
    return Array.from(groups.values());
  };

  const included: typeof lines = [];
  for (const item of items) {
    const line = { cents: item.cents, tax: item.tax, activity: item.activity ?? 'RES' };
    if (item.inPackage) { included.push(line); continue; }
    lines.push(line);
    const cents = item.discount ? off(item.discount, line.cents) : 0;
    if (!cents) continue;
    lines.push({ ...line, cents: -cents });
    changes.push({ kind: 'DISCOUNT', description: `${name(item.discount!)} : ${item.name}`, cents: -cents, item: item.at });
  }
  if (whole.discount) {
    const sold = byTax(lines).filter((g) => g.cents > 0);
    if (whole.discount.unit === '$' && sold.length > 1) problem = 'several_taxes';
    else if (!sold.length) off(whole.discount, 0);
    else for (const { like, cents } of sold) {
      const less = off(whole.discount, cents);
      if (!less) continue;
      lines.push({ ...like, cents: -less });
      changes.push({ kind: 'DISCOUNT', description: name(whole.discount), cents: -less });
    }
  }
  const service = numberIn(whole.service);
  const fee = service === null ? 0 : percentOf(lines.reduce((s, l) => s + l.cents, 0), service);
  if (fee) {
    lines.push({ cents: fee, tax: 'FP', activity: 'RES' });
    changes.push({ kind: 'SERVICE', description: `Frais de service${shown(service!)}`, cents: fee });
  }
  for (const { cents } of byTax(included)) changes.push({ kind: 'PACKAGE', description: 'FORFAIT', cents: cents ? -cents : 0 });

  const base = (...codes: string[]) => lines.reduce((s, l) => (codes.includes(l.tax) ? s + l.cents : s), 0);
  const subtotalCents = lines.reduce((s, l) => s + l.cents, 0);
  const tpsCents = ratio(base('FP', 'F') * 5, 100);
  const tvqCents = ratio(base('FP', 'P') * 9975, 100_000);
  return { subtotalCents, tpsCents, tvqCents, totalCents: subtotalCents + tpsCents + tvqCents, changes, problem };
}

/** Ce que le formulaire va émettre, sur une caisse, donc dans un sous-secteur. Une ligne pas encore finie ne compte pas. */
export function priceSale(items: SaleLine[], whole: PriceChanges = {}, tip = 0): PricedSale {
  const sale = priceLines(items.flatMap((item, at) => {
    const unit = Math.round(Number(item.unitPrice) * 100);
    const thousandths = Math.round(Number(item.quantity) * 1000);
    if (!Number.isSafeInteger(unit) || !Number.isSafeInteger(thousandths) || unit < 0 || thousandths < 0) return [];
    return [{ name: item.description.trim(), cents: ratio(unit * thousandths, 1000), tax: item.taxCode || 'NON', activity: item.activity === 'NON' ? 'NON' : 'RES', discount: item.discount, inPackage: item.inPackage, at }];
  }), whole);
  return { ...sale, totalCents: sale.totalCents + (Number.isFinite(tip) ? Math.round(tip * 100) : 0) };
}

/** Des lignes de rabais, telles que tapées : un pourcentage, ou leur somme en dollars. */
export const typedDiscount = (found: Array<{ percent?: string | null; totalCents: number }>): Discount | undefined =>
  found.length ? (found[0].percent ? { value: found[0].percent, unit: '%' } : { value: String(-found.reduce((s, l) => s + l.totalCents, 0) / 100), unit: '$' }) : undefined;

/** Un document déjà émis, tel qu'il se retape dans le formulaire. Food Hub envoie un rabais comme une ligne négative, sans `kind`. */
export function enteredSale(lines: StoredLine[]): PriceChanges & { items: SaleLine[] } {
  const isDiscount = (l: StoredLine) => l.kind === 'DISCOUNT' || (!l.kind && l.totalCents < 0);
  const items = lines.flatMap((l, i) => (l.kind || isDiscount(l) ? [] : [{
    description: l.description, quantity: Number(l.quantity), unitPrice: l.unitPriceCents / 100, taxCode: l.tax === 'NON' ? '' : l.tax, activity: l.activity,
    ...(l.alcohol ? { alcohol: true } : {}), ...(l.inPackage ? { inPackage: true } : {}), ...(l.details ? { details: l.details } : {}), ...(l.drinks ? { drinks: l.drinks } : {}),
    ...(l.contract ? { contract: { ...l.contract, people: String(l.contract.people), payableOn: l.contract.payableOn ?? '' } } : {}), discount: typedDiscount(lines.filter((d) => isDiscount(d) && d.ofLine === i)),
  }]));
  return { items, discount: typedDiscount(lines.filter((l) => isDiscount(l) && l.ofLine === null)), service: lines.find((l) => l.kind === 'SERVICE')?.percent ?? undefined };
}
