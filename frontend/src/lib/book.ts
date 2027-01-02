/**
 * Le livre des ventes, tel que la page le montre (pages/reports/book.tsx). Tous les montants viennent du serveur
 * (backend/src/reports/sales-book.ts), un jour par ligne ; ici, seulement leurs sommes, par mois et pour la période.
 */
export interface BookLine {
  day: string;
  receipts: number;
  creditNotes: number;
  salesCents: number;
  refundsCents: number;
  netCents: number;
  byTax: Record<string, number>;
  tpsCents: number;
  tvqCents: number;
  tipCents: number;
  roundingCents: number;
  payments: Record<string, number>;
  depositCents: number | null;
  differenceCents: number | null;
}
export interface SalesBook { business: string; from: string; to: string; until: string | null; lines: BookLine[] }

/** Les mêmes mots que dans le fichier CSV. */
export const TAX_LABEL: Record<string, string> = { FP: 'Ventes avec TPS et TVQ', F: 'Ventes avec TPS seulement', P: 'Ventes avec TVQ seulement', NON: 'Ventes sans taxe' };

const AMOUNTS = ['receipts', 'creditNotes', 'salesCents', 'refundsCents', 'netCents', 'tpsCents', 'tvqCents', 'tipCents', 'roundingCents'] as const;
const merged = (list: Array<Record<string, number>>) => list.reduce<Record<string, number>>((all, one) => { for (const [k, v] of Object.entries(one)) all[k] = (all[k] ?? 0) + v; return all; }, {});

/** Several lines in one. A register that nobody closed leaves no deposit, which is not a deposit of zero. */
export function sumOf(lines: BookLine[], day = lines[0]?.day ?? ''): BookLine {
  const sum = (of: (l: BookLine) => number | null) => lines.reduce<number | null>((s, l) => { const v = of(l); return v === null ? s : (s ?? 0) + v; }, null);
  return {
    day,
    ...(Object.fromEntries(AMOUNTS.map((k) => [k, sum((l) => l[k]) ?? 0])) as Pick<BookLine, (typeof AMOUNTS)[number]>),
    byTax: merged(lines.map((l) => l.byTax)),
    payments: merged(lines.map((l) => l.payments)),
    depositCents: sum((l) => l.depositCents),
    differenceCents: sum((l) => l.differenceCents),
  };
}

/** What came in, tips included, less what went back: each line balances with soldOf. */
export const receivedOf = (l: BookLine) => Object.values(l.payments).reduce((s, c) => s + c, 0);
export const soldOf = (l: BookLine) => l.netCents + l.tpsCents + l.tvqCents + l.tipCents + l.roundingCents;

const MOST_DAYS = 62;
/** One month of the period: its days that are in it. */
export interface BookRow extends BookLine { last: string }
/** A line a day for two months at most; for a longer period, a line a month. */
export function rowsOf(book: Pick<SalesBook, 'from' | 'to' | 'lines'>): { unit: 'day' | 'month'; rows: BookRow[] } {
  const days = Math.round((Date.parse(book.to) - Date.parse(book.from)) / 86_400_000) + 1;
  if (days <= MOST_DAYS) return { unit: 'day', rows: book.lines.map((l) => ({ ...l, last: l.day })) };
  const months = Array.from(new Set(book.lines.map((l) => l.day.slice(0, 7))));
  return {
    unit: 'month',
    rows: months.map((m) => {
      const [first, last] = [`${m}-01`, new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)];
      const inside = first < book.from ? book.from : first;
      return { ...sumOf(book.lines.filter((l) => l.day.startsWith(m)), inside), last: last > book.to ? book.to : last };
    }),
  };
}
