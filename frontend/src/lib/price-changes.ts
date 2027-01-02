/**
 * Ce que dit chaque ligne d'une vente, et ce qui change son prix : rabais, frais de service, forfait. Le même calcul que le
 * serveur (backend/src/transactions/descriptions.ts), pour montrer le montant avant d'émettre. Aucune dépendance :
 * backend/test/descriptions.spec.ts compare les deux.
 */

/** Tel que tapé : « 10 » et « % », ou « 5 » et « $ ». */
export interface Discount { value: string; unit: '%' | '$' }
/** Une ligne du formulaire de vente (pages/transactions/new.tsx) : prix en dollars, '' pour « sans taxe ». */
export interface SaleLine { description: string; quantity: number; unitPrice: number; taxCode: string; activity?: string; discount?: Discount; inPackage?: boolean }
/** Pour toute la vente. `service` : le pourcentage des frais de service. */
export interface PriceChanges { discount?: Discount; service?: string }
/** Une ligne d'un document déjà émis (GET /api/transactions/:id). */
export interface StoredLine { description: string; quantity: string; unitPriceCents: number; totalCents: number; tax: string; activity: string; kind: string | null; percent: string | null; ofLine: number | null; inPackage: boolean }

export type Problem = 'more_than_price' | 'several_taxes';
export interface PricedSale {
  subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number;
  /** Ce qui s'ajoute aux articles ou s'en enlève, dans l'ordre de la facture. `item` : l'article visé. */
  changes: Array<{ kind: 'DISCOUNT' | 'SERVICE' | 'PACKAGE'; description: string; cents: number; item?: number }>;
  problem: Problem | null;
}

/** « divers » est interdit par Revenu Québec ; un rabais n'est pas un article, qui ajouterait son prix. */
export function descriptionProblem(text: string): 'vague' | 'discount' | null {
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (/(^|[^a-z])(divers(es?)?|various)(?![a-z])/.test(plain)) return 'vague';
  return /^rabais(?![a-z])/.test(plain) ? 'discount' : null;
}

const ratio = (n: number, of: number) => Math.sign(n) * Math.floor((Math.abs(n) + of / 2) / of);
const percentOf = (cents: number, percent: number) => ratio(cents * Math.round(percent * 100), 10_000);
const shown = (percent: number) => ` ${String(percent).replace('.', ',')} %`;
/** Un nombre tapé, ou null tant qu'il n'est pas fini. */
const numberIn = (value?: string) => (value && Number(value) > 0 ? Number(value) : null);

export function priceSale(items: SaleLine[], whole: PriceChanges = {}, tip = 0): PricedSale {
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
  items.forEach((item, i) => {
    const unit = Math.round(Number(item.unitPrice) * 100);
    const thousandths = Math.round(Number(item.quantity) * 1000);
    if (!Number.isSafeInteger(unit) || !Number.isSafeInteger(thousandths) || unit < 0 || thousandths < 0) return;
    const line = { cents: ratio(unit * thousandths, 1000), tax: item.taxCode || 'NON', activity: item.activity ?? 'RES' };
    if (item.inPackage) { included.push(line); return; }
    lines.push(line);
    const cents = item.discount ? off(item.discount, line.cents) : 0;
    if (!cents) return;
    lines.push({ ...line, cents: -cents });
    changes.push({ kind: 'DISCOUNT', description: `${name(item.discount!)} : ${item.description.trim()}`, cents: -cents, item: i });
  });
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
  return { subtotalCents, tpsCents, tvqCents, totalCents: subtotalCents + tpsCents + tvqCents + (Number.isFinite(tip) ? Math.round(tip * 100) : 0), changes, problem };
}

/** Un document déjà émis, tel qu'il se retape dans le formulaire. Food Hub envoie un rabais comme une ligne négative, sans `kind`. */
export function enteredSale(lines: StoredLine[]): PriceChanges & { items: SaleLine[] } {
  const isDiscount = (l: StoredLine) => l.kind === 'DISCOUNT' || (!l.kind && l.totalCents < 0);
  const discountOf = (of: StoredLine[]): Discount | undefined => of.length ? (of[0].percent ? { value: of[0].percent, unit: '%' } : { value: String(-of.reduce((s, l) => s + l.totalCents, 0) / 100), unit: '$' }) : undefined;
  const items = lines.flatMap((l, i) => (l.kind || isDiscount(l) ? [] : [{
    description: l.description, quantity: Number(l.quantity), unitPrice: l.unitPriceCents / 100, taxCode: l.tax === 'NON' ? '' : l.tax, activity: l.activity,
    ...(l.inPackage ? { inPackage: true } : {}), discount: discountOf(lines.filter((d) => isDiscount(d) && d.ofLine === i)),
  }]));
  return { items, discount: discountOf(lines.filter((l) => isDiscount(l) && l.ofLine === null)), service: lines.find((l) => l.kind === 'SERVICE')?.percent ?? undefined };
}
