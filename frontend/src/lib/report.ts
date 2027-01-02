/**
 * Le rapport des ventes, tel que la page le montre (pages/reports/sales.tsx). Tous les montants viennent du serveur
 * (backend/src/reports/sales-report.ts) ; ici, seulement les colonnes, l'échelle et les mots.
 */
export interface SalesReport {
  business: string;
  from: string;
  to: string;
  /** Today is in it, and is not over: the time it was read, « 0905 ». */
  until: string | null;
  totals: {
    receipts: number; creditNotes: number; salesCents: number; refundsCents: number; netCents: number; tpsCents: number; tvqCents: number; totalCents: number; tipCents: number;
    discountCents: number; serviceCents: number; packageCents: number;
  };
  /** The same days of the week before, for a week at most. `sameTime`: today is not over, and neither was that day. */
  before: { from: string; to: string; sameTime: boolean; receipts: number; netCents: number } | null;
  byDay: Array<{ day: string; receipts: number; netCents: number }>;
  byHour: Array<{ hour: number; receipts: number; salesCents: number }>;
  items: Array<{ name: string; quantity: number; cents: number }>;
  byPayment: Array<{ mode: string; receipts: number; totalCents: number; tipCents: number }>;
  byPerson: Array<{ id: string; name: string; receipts: number; salesCents: number; refundsCents: number; tipCents: number }>;
  byService: Array<{ type: string | null; receipts: number; salesCents: number }>;
  byRegister: Array<{ id: string; name: string; receipts: number; salesCents: number; netCents: number }>;
}

/** One column of a chart. `label`: what it is, in full; `short`: under it. */
export interface Column { key: string; label: string; short: string; cents: number; receipts: number }

const DAY_MS = 86_400_000;
const add = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
export const inFrench = (day: string, options: Intl.DateTimeFormatOptions) => new Date(Date.parse(day)).toLocaleDateString('fr-CA', { ...options, timeZone: 'UTC' });
const FULL = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const SHORT = { day: 'numeric', month: 'short' } as const;

const MOST_DAYS = 45;
const MOST_WEEKS = 27;
/** A column a day; for a longer period, a week (from Monday), then a month. What had no sale is there, at zero. */
export function byDate(days: SalesReport['byDay'], from: string, to: string): { unit: 'day' | 'week' | 'month'; columns: Column[] } {
  const count = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  const unit = count <= MOST_DAYS ? 'day' : count <= 7 * MOST_WEEKS ? 'week' : 'month';
  const sold = new Map(days.map((d) => [d.day, d]));
  const columns: Column[] = [];
  let first = from;
  while (first <= to) {
    const weekday = (new Date(Date.parse(first)).getUTCDay() + 6) % 7; // Monday: 0
    const monthEnd = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const end = unit === 'day' ? first : unit === 'week' ? add(first, 6 - weekday) : monthEnd;
    const last = end < to ? end : to;
    const column: Column = {
      key: first,
      label: unit === 'day' ? inFrench(first, FULL) : unit === 'month' ? inFrench(first, { month: 'long', year: 'numeric' }) : first === last ? inFrench(first, FULL) : `du ${inFrench(first, SHORT)} au ${inFrench(last, SHORT)}`,
      short: unit === 'month' ? inFrench(first, { month: 'short' }) : count <= 7 ? inFrench(first, { weekday: 'short', day: 'numeric' }) : inFrench(first, SHORT),
      cents: 0, receipts: 0,
    };
    for (let day = first; day <= last; day = add(day, 1)) {
      column.cents += sold.get(day)?.netCents ?? 0;
      column.receipts += sold.get(day)?.receipts ?? 0;
    }
    columns.push(column);
    first = add(last, 1);
  }
  return { unit, columns };
}

/** From the first hour that sold to the last one. */
export function byHour(hours: SalesReport['byHour']): Column[] {
  if (!hours.length) return [];
  const [first, last] = [hours[0].hour, hours[hours.length - 1].hour];
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const sold = hours.find((h) => h.hour === first + i);
    return { key: String(first + i), label: `de ${first + i} h à ${first + i + 1} h`, short: `${first + i}\u00a0h`, cents: sold?.salesCents ?? 0, receipts: sold?.receipts ?? 0 };
  });
}

/** Round amounts for the lines behind the columns: three to five of them, and zero. */
export function ticksOf(values: number[]): number[] {
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const rough = Math.max(100, (high - low) / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  const [first, last] = [Math.floor(low / step), Math.max(1, Math.ceil(high / step))];
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

/** Under so many columns, which ones have room for a word: about eight, the first one always. */
export const labelled = (count: number, room = 8): ((i: number) => boolean) => { const every = Math.ceil(count / room); return (i) => i % every === 0; };

/** « 12 % de plus » than before; null when a percentage would say nothing (no sale then, or more given back than sold). */
export function changeOf(now: number, before: number): { up: boolean | null; words: string } | null {
  if (before <= 0 || now < 0) return null;
  const percent = Math.round(((now - before) / before) * 100);
  return percent === 0 ? { up: null, words: 'Autant' } : { up: percent > 0, words: `${Math.abs(percent).toLocaleString('fr-CA')} % de ${percent > 0 ? 'plus' : 'moins'}` };
}
