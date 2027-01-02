/**
 * Ce qu'une note de crédit rendra au client, calculé comme le fait le serveur (backend/src/transactions/refunds.ts) pour le
 * montrer avant d'envoyer. Un rabais ou des frais de service suivent ce à quoi ils s'appliquent : le client reçoit ce qu'il avait
 * payé. Aucune dépendance : backend/test/refunds.spec.ts compare les deux.
 */
interface Line { id: string; quantity: string; totalCents: number }
/** Ce qui reste d'une vente, ligne par ligne (GET /api/transactions/:id, `left`). */
export interface Left { items: Line[]; subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number }
/** Une ligne de la vente ; `ofLine` : la place de l'article visé par un rabais (lib/price-changes.ts). */
export interface SoldLine extends Line { tax: string; kind?: string | null; ofLine?: number | null; inPackage?: boolean }
export interface Sale { items: SoldLine[]; tpsCents: number; tvqCents: number }

/** En millièmes : une quantité a trois décimales au plus. */
const thousandths = (quantity: string) => Math.round(Number(quantity) * 1000);
const ratio = (n: number, of: number) => Math.sign(n) * Math.floor((Math.abs(n) + of / 2) / of);
/** Un article acheté ici, qui peut se rendre : ni un rabais, ni des frais, ni ce qui est payé dans un forfait. */
export const isSold = (i: SoldLine) => !i.kind && !i.inPackage;

/** Ce que vaut chaque ligne quand le client garde `kept` de chaque article (en millièmes), et rien de plus. */
function worthOf(items: SoldLine[], kept: number[]): number[] {
  const worth = items.map((item, i) => {
    const on = item.ofLine ?? i;
    return isSold(items[on]) ? ratio(item.totalCents * kept[on], thousandths(items[on].quantity)) : item.totalCents;
  });
  items.forEach((item, i) => {
    if (typeof item.ofLine === 'number' || (item.kind !== 'DISCOUNT' && item.kind !== 'SERVICE')) return;
    const applies = (x: SoldLine) => (isSold(x) || typeof x.ofLine === 'number') && (item.kind === 'SERVICE' || x.tax === item.tax);
    const all = items.reduce((s, x) => (applies(x) ? s + x.totalCents : s), 0);
    const stays = items.reduce((s, x, k) => (applies(x) ? s + worth[k] : s), 0);
    worth[i] = all && ratio(item.totalCents * stays, all);
  });
  return worth;
}

/**
 * Le tout en cents, et ce que rend chaque ligne, ou null si une quantité n'est pas possible. `chosen` : la quantité à rendre de
 * chaque article coché.
 */
export function refundPreview(sale: Sale, left: Left, chosen: Record<string, string>): { items: Record<string, number>; subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number } | null {
  const kept = sale.items.map((item, i) => thousandths(left.items[i].quantity) - (isSold(item) && item.id in chosen ? thousandths(chosen[item.id]) : 0));
  if (sale.items.some((item, i) => isSold(item) && item.id in chosen && !(kept[i] >= 0 && kept[i] < thousandths(left.items[i].quantity)))) return null;
  const worth = worthOf(sale.items, kept);
  const items: Record<string, number> = {};
  let [subtotal, tpsBase, tvqBase] = [0, 0, 0];
  sale.items.forEach((item, i) => {
    const rest = left.items[i].totalCents;
    const given = isSold(item) ? item.id in chosen : Boolean(item.kind) && rest !== worth[i];
    const back = given ? rest - worth[i] : 0;
    if (given) items[item.id] = back;
    subtotal += back;
    const since = item.totalCents - rest + back; // rendu depuis le début, cette fois comprise
    if (item.tax === 'FP' || item.tax === 'F') tpsBase += since;
    if (item.tax === 'FP' || item.tax === 'P') tvqBase += since;
  });
  const everything = sale.items.every((item, i) => !isSold(item) || !kept[i]);
  const tax = (computed: number, charged: number, rest: number) => (everything ? rest : Math.min(rest, Math.max(0, computed - (charged - rest))));
  const tpsCents = tax(ratio(tpsBase * 5, 100), sale.tpsCents, left.tpsCents);
  const tvqCents = tax(ratio(tvqBase * 9975, 100_000), sale.tvqCents, left.tvqCents);
  return { items, subtotalCents: subtotal, tpsCents, tvqCents, totalCents: subtotal + tpsCents + tvqCents };
}
