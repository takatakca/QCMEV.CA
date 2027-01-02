/**
 * Une addition partagée entre les clients d'une table qui paient à part : qui prend quoi, et ce que chacun paiera, calculé
 * comme le fait le serveur (backend/src/transactions/split.ts) pour le montrer avant d'émettre. La part de chacun est une vente
 * comme une autre (lib/price-changes.ts) : les rabais, les frais de service et le forfait suivent ce qu'il prend.
 * backend/test/split.spec.ts compare les deux.
 */
import { Discount, PricedItem, priceLines, typedDiscount } from './price-changes';

export const MAX_CUSTOMERS = 20;
const MAX_UNITS = 30;

/** Une ligne de l'addition. Seules celles sans `kind` se donnent. */
export interface BillItem { id: string; description: string; quantity: string; unitPriceCents: number; totalCents: number; tax: string; activity?: string; kind?: string | null; percent?: string | null; ofLine?: number | null; inPackage?: boolean }
/** Pour chaque article, et chacune de ses unités : les clients qui la prennent, à partir de 1. Aucun : elle reste à donner. */
export type Takers = Record<string, number[][]>;

/** « 6 x Bière » se donne bière par bière ; un poids, ou une plus longue liste, se partage en un morceau. */
export function unitsOf(item: BillItem): number {
  const n = Number(item.quantity);
  return Number.isInteger(n) && n <= MAX_UNITS && n * item.unitPriceCents === item.totalCents ? n : 1;
}
export const unitPrice = (item: BillItem): number => (unitsOf(item) > 1 ? item.unitPriceCents : item.totalCents);

const each = (takers: Takers, change: (who: number[]) => number[]): Takers => Object.fromEntries(Object.entries(takers).map(([id, units]) => [id, units.map(change)]));
const inOrder = (who: number[]) => Array.from(new Set(who)).sort((a, b) => a - b);

export const nobody = (lines: BillItem[]): Takers => Object.fromEntries(lines.filter((i) => !i.kind).map((i) => [i.id, Array.from({ length: unitsOf(i) }, () => [])]));
/** Un client prend cette unité, ou la laisse. */
export const touched = (takers: Takers, id: string, unit: number, customer: number): Takers => ({
  ...takers,
  [id]: takers[id].map((who, u) => (u !== unit ? who : who.includes(customer) ? who.filter((c) => c !== customer) : inOrder([...who, customer]))),
});
/** Ce que personne n'a pris. */
export const restTo = (takers: Takers, customers: number[]): Takers => each(takers, (who) => (who.length ? who : inOrder(customers)));
export const everyone = (customers: number): number[] => Array.from({ length: customers }, (_, i) => i + 1);
/** Un client de moins : ce qu'il était seul à prendre reste à donner. */
export const without = (takers: Takers, customers: number): Takers => each(takers, (who) => who.filter((c) => c <= customers));

/** Ce que paie chacun, et ce qui reste à donner (à son prix, avant rabais et frais). */
export function splitPreview(lines: BillItem[], takers: Takers, customers: number) {
  const parts = [0, ...everyone(customers)].map((): PricedItem[] => []); // 0 : personne encore
  const extra = parts.map(() => 0);
  const left = { units: 0, cents: 0 };
  /** Ce que chacun paie de `cents`, au prorata. Les cents qui ne se divisent pas vont à ceux qui en ont eu le moins jusqu'ici. */
  const share = (cents: number, among: Array<{ customer: number; weight: number }>): number[] => {
    const all = among.reduce((s, a) => s + a.weight, 0);
    const shares = among.map((a) => Math.floor((cents * a.weight) / all));
    const rest = cents - shares.reduce((s, c) => s + c, 0);
    const unfinished = among.flatMap(({ customer, weight }, at) => ((cents * weight) % all ? [{ customer, at }] : []));
    for (const { customer, at } of unfinished.sort((a, b) => extra[a.customer] - extra[b.customer] || a.customer - b.customer).slice(0, rest)) {
      shares[at]++;
      extra[customer]++;
    }
    return shares;
  };
  /** Le même pourcentage pour chacun ; un montant se partage. `of` : la place de l'article, ou null pour toute la facture. */
  const discounts = (of: number | null, among: Array<{ customer: number; weight: number }>): Array<Discount | undefined> => {
    const discount = typedDiscount(lines.filter((l) => l.kind === 'DISCOUNT' && (l.ofLine ?? null) === of));
    if (discount?.unit !== '$') return among.map(() => discount);
    return share(-Math.round(Number(discount.value) * 100), among).map((cents) => (cents ? { value: String(-cents / 100), unit: '$' } : undefined));
  };

  lines.forEach((item, at) => {
    if (item.kind) return;
    const price = unitPrice(item);
    /** Même part du même article, au même prix : une seule ligne. */
    const taken: Array<{ customer: number; weight: number; sharers: number; unit: number }> = [];
    for (const who of takers[item.id]) {
      if (!who.length) {
        left.units++;
        left.cents += price;
      }
      const among = who.length ? who : [0];
      share(price, among.map((customer) => ({ customer, weight: 1 }))).forEach((unit, k) => {
        const same = taken.find((t) => t.customer === among[k] && t.sharers === among.length && t.unit === unit);
        if (same) same.weight += unit;
        else taken.push({ customer: among[k], weight: unit, sharers: among.length, unit });
      });
    }
    const less = discounts(at, taken);
    taken.forEach((t, k) => parts[t.customer].push({ name: item.description, cents: t.weight, tax: item.tax, activity: item.activity, inPackage: item.inPackage, discount: less[k] }));
  });
  const less = discounts(null, parts.map((p, customer) => ({ customer, weight: priceLines(p).subtotalCents })));
  const service = lines.find((l) => l.kind === 'SERVICE')?.percent ?? undefined;
  return {
    parts: parts.map((p, customer) => {
      const { subtotalCents, tpsCents, tvqCents, totalCents } = priceLines(p, { discount: less[customer], service });
      return { empty: !p.length, subtotalCents, tpsCents, tvqCents, totalCents };
    }).slice(1),
    left,
  };
}
