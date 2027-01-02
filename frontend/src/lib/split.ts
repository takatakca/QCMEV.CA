/**
 * Une addition partagée entre les clients d'une table qui paient à part : qui prend quoi, et ce que chacun paiera, calculé
 * comme le fait le serveur (backend/src/transactions/split.ts) pour le montrer avant d'émettre. backend/test/split.spec.ts
 * compare les deux.
 */
import { taxesOf } from './sale-preview';

export const MAX_CUSTOMERS = 20;
const MAX_UNITS = 30;

export interface BillItem { id: string; description: string; quantity: string; unitPriceCents: number; totalCents: number; tax: string }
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

export const nobody = (items: BillItem[]): Takers => Object.fromEntries(items.map((i) => [i.id, Array.from({ length: unitsOf(i) }, () => [])]));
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

/** Ce que paie chacun, et ce qui reste à donner. */
export function splitPreview(items: BillItem[], takers: Takers, customers: number) {
  const parts = everyone(customers).map((): Array<{ cents: number; tax: string }> => []);
  const extra = parts.map(() => 0);
  const left = { units: 0, cents: 0 };
  for (const item of items) {
    const price = unitPrice(item);
    for (const who of takers[item.id]) {
      if (!who.length) {
        left.units++;
        left.cents += price;
        continue;
      }
      const share = Math.floor(price / who.length);
      // Les cents qui ne se divisent pas vont à ceux qui en ont eu le moins jusqu'ici.
      const more = [...who].sort((a, b) => extra[a - 1] - extra[b - 1] || a - b).slice(0, price - share * who.length);
      for (const c of more) extra[c - 1]++;
      for (const c of who) parts[c - 1].push({ cents: share + (more.includes(c) ? 1 : 0), tax: item.tax });
    }
  }
  return { parts: parts.map((lines) => ({ empty: !lines.length, ...taxesOf(lines) })), left };
}
