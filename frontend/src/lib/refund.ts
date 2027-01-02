/**
 * Ce qu'une note de crédit rendra au client, calculé comme le fait le serveur (backend/src/transactions/refunds.ts) pour le
 * montrer avant d'envoyer. Aucune dépendance : backend/test/refunds.spec.ts compare les deux.
 */
interface Line { id: string; quantity: string; totalCents: number }
/** Ce qui reste d'une vente, article par article (GET /api/transactions/:id, `left`). */
export interface Left { items: Line[]; subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number }
export interface Sale { items: Array<Line & { tax: string }>; tpsCents: number; tvqCents: number }

/** En millièmes : une quantité a trois décimales au plus. */
const thousandths = (quantity: string) => Math.round(Number(quantity) * 1000);
const ratio = (n: number, of: number) => Math.sign(n) * Math.floor((Math.abs(n) + of / 2) / of);

/**
 * Le tout en cents, et ce que rend chaque article, ou null si une quantité n'est pas possible. `chosen` : la quantité à rendre
 * de chaque article coché.
 */
export function refundPreview(sale: Sale, left: Left, chosen: Record<string, string>): { items: Record<string, number>; subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number } | null {
  const items: Record<string, number> = {};
  let [subtotal, tpsBase, tvqBase, everything] = [0, 0, 0, true];
  for (let i = 0; i < sale.items.length; i++) {
    const [item, rest] = [sale.items[i], left.items[i]];
    const available = thousandths(rest.quantity);
    const asked = item.id in chosen ? thousandths(chosen[item.id]) : 0;
    if (item.id in chosen && !(asked > 0 && asked <= available)) return null;
    if (asked < available) everything = false;
    const back = asked ? rest.totalCents - ratio(item.totalCents * (available - asked), thousandths(item.quantity)) : 0;
    if (asked) items[item.id] = back;
    subtotal += back;
    const since = item.totalCents - rest.totalCents + back; // rendu depuis le début, cette fois comprise
    if (item.tax === 'FP' || item.tax === 'F') tpsBase += since;
    if (item.tax === 'FP' || item.tax === 'P') tvqBase += since;
  }
  const tax = (computed: number, charged: number, rest: number) => (everything ? rest : Math.min(rest, Math.max(0, computed - (charged - rest))));
  const tpsCents = tax(ratio(tpsBase * 5, 100), sale.tpsCents, left.tpsCents);
  const tvqCents = tax(ratio(tvqBase * 9975, 100_000), sale.tvqCents, left.tvqCents);
  return { items, subtotalCents: subtotal, tpsCents, tvqCents, totalCents: subtotal + tpsCents + tvqCents };
}
