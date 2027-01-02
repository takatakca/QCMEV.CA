/**
 * What the kitchen has of a bill, and what it does not have yet. It is counted in dishes (« Nachos (1/3) », the part of one
 * customer, is a third of one), by name and by what is said under it: « Burger » and « Burger, sans oignon » are two dishes.
 * Transaction.kitchen keeps it on the version of the bill that is in force; transactions.service.ts hands it on, in the same
 * database transaction, to the version or versions that replace it. So whatever happens to the additions of a table (added to,
 * split, grouped, an item moved to another table), a dish is asked for once, and asked back once. Nothing here is fiscal: no
 * amount, and nothing for Revenu Québec.
 */
import { PART } from './descriptions';
import { detailLines, ItemDetails } from './item-details';

type Line = { description: string; quantity: string; kind?: string | null; isModifier?: boolean } & ItemDetails;
/** How many of each dish. */
export type Dishes = Record<string, number>;
export interface SlipLine { quantity: string; name: string; details: string[] }
/** `more`: the kitchen already had something of this bill. `by`: the user who printed it. */
export interface Slip { at: string; by: string; more: boolean; add: SlipLine[]; cancel: SlipLine[] }
export interface Kitchen { has: Dishes; last: Slip | null }

/** Thirds do not add up to one on a computer. */
const near = (n: number) => Math.round(n * 1e6) / 1e6;
const shown = (n: number) => String(Math.round(n * 1000) / 1000);
const sharers = (l: Line) => Number(PART.exec(l.description)?.[1] ?? 1);
const dishOf = (l: Line) => [l.description.replace(PART, ''), ...detailLines(l, '1')].join('\n');
/** A discount or a service charge is not cooked. */
const cooked = (lines: Line[]) => lines.filter((l) => !l.kind && !l.isModifier && Number(l.quantity) > 0);

function add(to: Dishes, more: Dishes): Dishes {
  for (const [dish, n] of Object.entries(more)) to[dish] = near((to[dish] ?? 0) + n);
  return to;
}
/** Takes out of `from` what `wanted` asks for, as far as there is some. */
function take(from: Dishes, wanted: Dishes): Dishes {
  const taken: Dishes = {};
  for (const [dish, n] of Object.entries(wanted)) {
    const got = Math.min(from[dish] ?? 0, n);
    if (got <= 0) continue;
    taken[dish] = got;
    from[dish] = near(from[dish] - got);
    if (!from[dish]) delete from[dish];
  }
  return taken;
}
export const dishesOf = (lines: Line[]): Dishes => cooked(lines).reduce((all, l) => add(all, { [dishOf(l)]: near(Number(l.quantity) / sharers(l)) }), {} as Dishes);

/**
 * What the kitchen has of each new document, from what it had of those that they replace. `had[i]` is that of the bill that
 * `orders[i]` goes on with. Each one keeps what is still on it, then takes what left another one for it. What nobody orders any
 * more stays where it was: the kitchen is still to be told. All null: nobody uses the slips.
 */
export function handOn(had: Array<Kitchen | null>, orders: Line[][]): Array<Kitchen | null> {
  if (!had.some(Boolean)) return orders.map(() => null);
  const left = had.map((k) => ({ ...k?.has }));
  const wanted = orders.map(dishesOf);
  const has = wanted.map((w, i) => take(left[i] ?? {}, w));
  const lacking = (i: number) => Object.fromEntries(Object.entries(wanted[i]).map(([dish, n]) => [dish, near(n - (has[i][dish] ?? 0))]));
  for (const from of left) has.forEach((h, i) => add(h, take(from, lacking(i))));
  left.forEach((from, i) => add(has[Math.min(i, has.length - 1)], from));
  return has.map((h, i) => ({ has: h, last: had[i]?.last ?? null }));
}

/** What the next slip says: the dishes to make, as the bill names them, and those not to make any more. */
export function toTell(kitchen: Kitchen | null, lines: Line[]): Pick<Slip, 'add' | 'cancel'> {
  const has = { ...kitchen?.has };
  const more = cooked(lines).flatMap((l) => {
    const { [dishOf(l)]: known = 0 } = take(has, { [dishOf(l)]: Number(l.quantity) / sharers(l) });
    const missing = shown(Number(l.quantity) - known * sharers(l));
    return Number(missing) > 0 ? [{ quantity: missing, name: l.description, details: detailLines(l, missing) }] : [];
  });
  const cancel = Object.entries(has).map(([dish, n]) => { const [name, ...details] = dish.split('\n'); return { quantity: shown(n), name, details }; });
  return { add: more, cancel: cancel.filter((l) => Number(l.quantity) > 0) };
}
