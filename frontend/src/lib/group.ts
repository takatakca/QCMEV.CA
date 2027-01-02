/**
 * Ce que seront deux additions qu'on groupe, ou entre lesquelles passe un article, calculé comme le fait le serveur
 * (backend/src/transactions/group.ts) pour le montrer avant d'émettre. Un rabais reste sur ce à quoi il a été donné ; les frais de
 * service sont ceux de l'addition qui prend les autres. backend/test/group.spec.ts compare les deux.
 */
import { Discount, percentOf, PricedSale, priceLines, ratio, typedDiscount } from './price-changes';
import { BillItem, unitPrice, unitsOf } from './split';

/** Une addition en bref : ses articles par taxe, leurs propres rabais déduits, puis ce qui s'applique à toute l'addition. */
export interface BillSum {
  byTax: Array<{ tax: string; activity?: string; cents: number }>;
  discount?: { percent?: string; cents?: number } | null;
  servicePercent?: string | null;
}

const typed = (d: BillSum['discount']): Discount | undefined => (d?.percent ? { value: d.percent, unit: '%' } : d?.cents ? { value: String(d.cents / 100), unit: '$' } : undefined);
const byTax = (list: BillSum['byTax']): BillSum['byTax'] => {
  const groups = new Map<string, { tax: string; activity: string; cents: number }>();
  for (const { tax, activity = 'RES', cents } of list) groups.set(`${tax} ${activity}`, { tax, activity, cents: (groups.get(`${tax} ${activity}`)?.cents ?? 0) + cents });
  return Array.from(groups.values());
};

/** Ce qui part d'une addition, et ce qui y reste. `goes` : combien d'unités de chaque article partent. */
export function parted(lines: BillItem[], goes: (item: BillItem) => number): { moved: BillSum; left: BillSum } {
  const discountOn = (of: number | null) => typedDiscount(lines.filter((l) => l.kind === 'DISCOUNT' && (l.ofLine ?? null) === of));
  const whole = discountOn(null);
  const [moved, left]: Array<BillSum['byTax']> = [[], []];
  lines.forEach((item, at) => {
    if (item.kind || item.inPackage) return;
    const [units, out, own] = [unitsOf(item), goes(item), discountOn(at)];
    const amount = own?.unit === '$' ? Math.round(Number(own.value) * 100) : 0;
    const gone = ratio(amount * out, units); // un rabais en dollars suit les unités pour lesquelles il a été donné
    const worth = (n: number, less: number) => {
      const cents = n === units ? item.totalCents : n * unitPrice(item);
      return { tax: item.tax, activity: item.activity, cents: cents - (own?.unit === '%' ? percentOf(cents, Number(own.value)) : less) };
    };
    if (out) moved.push(worth(out, gone));
    if (out < units) left.push(worth(units - out, amount - gone));
  });
  return {
    moved: { byTax: byTax(moved) },
    left: {
      byTax: byTax(left),
      discount: whole && (whole.unit === '%' ? { percent: whole.value } : { cents: Math.round(Number(whole.value) * 100) }),
      servicePercent: lines.find((l) => l.kind === 'SERVICE')?.percent,
    },
  };
}
export const sumOf = (lines: BillItem[]): BillSum => parted(lines, () => 0).left;

/** Le montant d'une addition, avec ce qui s'y ajoute. */
export const priceOf = (bill: BillSum, more: BillSum['byTax'] = []): PricedSale =>
  priceLines([...bill.byTax, ...more].map((t) => ({ name: '', ...t })), { discount: typed(bill.discount), service: bill.servicePercent ?? undefined });

/** Plusieurs additions en une seule ; la première prend les autres. */
export function together(bills: BillSum[]): PricedSale {
  const { discount, servicePercent } = bills[0];
  const all = bills.flatMap((b) => b.byTax);
  if (bills.every((b) => b.discount?.percent === discount?.percent && !b.discount?.cents)) return priceOf({ byTax: all, discount, servicePercent });
  // Pas le même rabais partout : chacun garde son montant.
  const less = bills.flatMap((b) => b.byTax.map((t) => ({ ...t, cents: t.cents > 0 && b.discount ? t.cents - (b.discount.percent ? percentOf(t.cents, Number(b.discount.percent)) : b.discount.cents ?? 0) : t.cents })));
  return priceOf({ byTax: less, servicePercent });
}
