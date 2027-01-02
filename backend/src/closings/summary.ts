/**
 * What a register took in between two counts of its drawer, from the documents it issued. No database here.
 *
 *  - What counts: closing receipts and their credit notes, never an addition, a copy, a training document, or a customer who left
 *    without paying.
 *  - What MEV-WEB refused counts like the rest: its money moved. Done again, it counts once, with the first one, in the shift
 *    where that money moved; settled as nothing to send, not at all (closings.ts, transactions/refused-state.ts).
 *  - Cash is paid to the nearest five cents since the penny is gone: each payment and each refund is rounded, not the invoice.
 *  - A receipt that was corrected went back to the customer with its tip, which the credit note does not say: that tip is taken off
 *    with the receipt that corrects it (transactions/corrections.ts).
 *  - How a mixed payment was split is not recorded: its cash part is unknown, and the closing says so.
 *  - A refund and a correction belong to the person of the sale, not to the manager who issued them.
 */
import { DocumentKind, LineKind, PaymentMode, Prisma, PrintMode, TransactionMode, TransactionStatus, TransactionType } from '@prisma/client';

export const COUNTED = {
  transactionType: TransactionType.RFER,
  printMode: PrintMode.FAC,
  transactionMode: TransactionMode.OPE,
} satisfies Prisma.TransactionWhereInput;

export const ROW = {
  userId: true, documentKind: true, paymentMode: true, subtotalCents: true, tpsCents: true, tvqCents: true, totalCents: true, tipCents: true,
  related: { select: { userId: true, documentKind: true, paymentMode: true, tipCents: true, status: true } },
  items: { where: { kind: LineKind.DISCOUNT }, select: { totalCents: true } },
} satisfies Prisma.TransactionSelect;
export type Row = Prisma.TransactionGetPayload<{ select: typeof ROW }>;

/** Money in, tips included, and money back (negative): the two amounts that a payment terminal reports. */
export interface ModeTotal { receipts: number; inCents: number; creditNotes: number; backCents: number }
export interface PersonTotal { userId: string; receipts: number; cents: number; tipCents: number }
export interface Summary {
  receipts: number;
  creditNotes: number;
  /** Credit notes deducted. */
  subtotalCents: number;
  tpsCents: number;
  tvqCents: number;
  totalCents: number;
  tipCents: number;
  /** The credit notes alone (negative). */
  refundedCents: number;
  /** What the discounts took off the sales (negative). Not in a closing made before there were any. */
  discountCents?: number;
  modes: Partial<Record<PaymentMode, ModeTotal>>;
  /** What the drawer gained: cash received minus cash given back, each one to the nearest five cents. */
  cashCents: number;
  people: PersonTotal[];
}

/** 12,42 $ → 12,40 $; 12,43 $ → 12,45 $; the same way for a refund. */
export const roundCash = (cents: number): number => Math.sign(cents) * Math.round(Math.abs(cents) / 5) * 5;

export function summarize(rows: Row[]): Summary {
  const s: Summary = { receipts: 0, creditNotes: 0, subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0, tipCents: 0, refundedCents: 0, discountCents: 0, modes: {}, cashCents: 0, people: [] };
  const mode = (m: PaymentMode): ModeTotal => (s.modes[m] ??= { receipts: 0, inCents: 0, creditNotes: 0, backCents: 0 });
  const person = (userId: string): PersonTotal => {
    const known = s.people.find((p) => p.userId === userId);
    if (known) return known;
    const added = { userId, receipts: 0, cents: 0, tipCents: 0 };
    s.people.push(added);
    return added;
  };
  const drawer = (m: PaymentMode, cents: number) => { if (m === PaymentMode.ARG) s.cashCents += roundCash(cents); };

  for (const r of rows) {
    for (const k of ['subtotalCents', 'tpsCents', 'tvqCents', 'totalCents'] as const) s[k] += r[k];
    s.discountCents = r.items.reduce((sum, i) => sum + i.totalCents, s.discountCents ?? 0);
    if (r.documentKind === DocumentKind.CREDIT_NOTE) {
      s.creditNotes += 1;
      s.refundedCents += r.totalCents;
      const m = mode(r.paymentMode);
      m.creditNotes += 1;
      m.backCents += r.totalCents;
      drawer(r.paymentMode, r.totalCents);
      person(r.related?.userId ?? r.userId).cents += r.totalCents;
      continue;
    }
    const wrong = r.related?.documentKind === DocumentKind.RECEIPT && r.related.status === TransactionStatus.CREDITED ? r.related : null;
    const [tip, tipBack] = [r.tipCents ?? 0, wrong?.tipCents ?? 0];
    const m = mode(r.paymentMode);
    m.receipts += 1;
    m.inCents += r.totalCents + tip;
    drawer(r.paymentMode, r.totalCents + tip);
    if (wrong && tipBack) {
      mode(wrong.paymentMode).backCents -= tipBack;
      drawer(wrong.paymentMode, -tipBack);
    }
    s.receipts += 1;
    s.tipCents += tip - tipBack;
    const by = person(wrong?.userId ?? r.userId);
    by.receipts += 1;
    by.cents += r.totalCents;
    by.tipCents += tip - tipBack;
  }
  return s;
}
