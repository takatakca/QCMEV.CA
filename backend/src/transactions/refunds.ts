/**
 * Refunds: what a sale still has to give back, item by item, and a credit note for a part of it. Each item is given back once:
 * a line of a credit note says which one (TransactionItem.refundsItemId). Nobody chooses a discount or a service charge: it
 * follows what it applies to, so that the customer gets back what they had paid. What was paid in a package is not given back
 * here. Amounts are positive; a credit note is their negative. The site shows the same amount before sending
 * (frontend/src/lib/refund.ts, compared in test/refunds.spec.ts).
 */
import { ConflictException } from '@nestjs/common';
import { DocumentKind, LineKind, MevStatus, Prisma, PrintMode, TransactionStatus, TransactionType } from '@prisma/client';
import { computeTaxes, quantityText, shareOf, TaxableLine, TaxCode, thousandths } from '../common/money';

/** A credit note counts unless MEV-WEB refused it. A copy of it gives nothing back. */
export const REFUNDING = { documentKind: DocumentKind.CREDIT_NOTE, printMode: PrintMode.FAC, mevStatus: { not: MevStatus.REJECTED } } satisfies Prisma.TransactionWhereInput;

/** The receipt that corrects another one: the one that references it, and that MEV-WEB has not refused. */
export const CORRECTING = { transactionType: TransactionType.RFER, documentKind: DocumentKind.RECEIPT, printMode: PrintMode.FAC, mevStatus: { not: MevStatus.REJECTED } } satisfies Prisma.TransactionWhereInput;

interface Amounts { subtotalCents: number; tpsCents: number; tvqCents: number; totalCents: number }
/** In the order of the sale: `ofLine` is a place in this list (descriptions.ts). */
export interface SoldItem { id: string; quantity: string; totalCents: number; tax: TaxCode; kind?: LineKind | null; ofLine?: number | null; inPackage?: boolean }
export interface Sold extends Amounts { items: SoldItem[] }
/** A credit note as stored: negative amounts. */
export interface GivenBack extends Amounts { items: Array<{ refundsItemId: string | null; quantity: string; totalCents: number }> }

/** What is left, for each item of the sale and for its taxes. */
export interface Left extends Amounts { items: Array<{ id: string; quantity: string; totalCents: number }> }

const sum = <T>(list: T[], of: (x: T, i: number) => number) => list.reduce((s, x, i) => s + of(x, i), 0);
/** Something that the customer bought here, and can be given back. */
const isSold = (i: SoldItem) => !i.kind && !i.inPackage;

/** What each line is worth when the customer keeps `kept` of each item (thousandths), and no more. */
function worthOf(items: SoldItem[], kept: number[]): number[] {
  const worth = items.map((item, i) => {
    const on = item.ofLine ?? i;
    return isSold(items[on]) ? shareOf(item.totalCents, kept[on], thousandths(items[on].quantity)) : item.totalCents;
  });
  items.forEach((item, i) => {
    if (typeof item.ofLine === 'number' || (item.kind !== LineKind.DISCOUNT && item.kind !== LineKind.SERVICE)) return;
    // On the whole sale: in proportion to what is kept of it. A discount has one line for each tax.
    const applies = (x: SoldItem) => (isSold(x) || typeof x.ofLine === 'number') && (item.kind === LineKind.SERVICE || x.tax === item.tax);
    const all = sum(items, (x) => (applies(x) ? x.totalCents : 0));
    worth[i] = all && shareOf(item.totalCents, sum(items, (x, k) => (applies(x) ? worth[k] : 0)), all);
  });
  return worth;
}

/** Null when a credit note gave back an amount that is not an item of the sale (Food Hub): which item is left is not known. */
export function leftToRefund(sale: Sold, notes: GivenBack[]): Left | null {
  const given = notes.flatMap((n) => n.items);
  if (given.some((g) => !g.refundsItemId)) return null;
  const left = (field: keyof Amounts) => sale[field] + sum(notes, (n) => n[field]);
  return {
    items: sale.items.map(({ id, quantity, totalCents, kind }) => {
      const back = given.filter((g) => g.refundsItemId === id);
      const rest = totalCents + sum(back, (g) => g.totalCents);
      return { id, quantity: kind ? (rest ? '1' : '0') : quantityText(thousandths(quantity) - sum(back, (g) => thousandths(g.quantity))), totalCents: rest };
    }),
    subtotalCents: left('subtotalCents'), tpsCents: left('tpsCents'), tvqCents: left('tvqCents'), totalCents: left('totalCents'),
  };
}

export const alreadyRefunded = () => new ConflictException({ statusCode: 409, error: 'already_refunded', message: 'One of these items was already refunded, or less of it is left' });

/** Two credit notes of the same instant: read again once the sale is locked, with the new one. */
export function assertRefundedOnce(sale: Sold, notes: GivenBack[]): void {
  if (leftToRefund(sale, notes)?.items.some((i) => Number(i.quantity) < 0)) throw alreadyRefunded();
}

/**
 * The refund of these items: all that is left of each one, or the quantity given. Roundings are made on what has been given
 * back in all, so that refunding a sale piece by piece ends on exactly what the customer had paid, taxes included.
 */
export function refundOf<I extends SoldItem>(sale: Amounts & { items: I[] }, left: Left, chosen: Array<{ id: string; quantity?: string }>): { lines: I[]; tpsCents: number; tvqCents: number } {
  const kept = sale.items.map((item, i) => {
    const available = thousandths(left.items[i].quantity);
    const choice = chosen.find((c) => c.id === item.id);
    if (!choice) return available;
    const asked = thousandths(choice.quantity ?? left.items[i].quantity);
    if (asked <= 0 || asked > available) throw alreadyRefunded();
    return available - asked;
  });
  const worth = worthOf(sale.items, kept);
  const lines: I[] = [];
  sale.items.forEach((item, i) => {
    const totalCents = left.items[i].totalCents - worth[i];
    const asked = thousandths(left.items[i].quantity) - kept[i];
    if (isSold(item) ? asked : item.kind && totalCents) lines.push({ ...item, quantity: isSold(item) ? quantityText(asked) : '1', totalCents });
  });
  const before: TaxableLine[] = sale.items.map((item, i) => ({ tax: item.tax, totalCents: item.totalCents - left.items[i].totalCents }));
  const taxes = computeTaxes([...before, ...lines]);
  const everything = sale.items.every((item, i) => !isSold(item) || !kept[i]);
  const tax = (field: 'tpsCents' | 'tvqCents') => (everything ? left[field] : Math.min(left[field], Math.max(0, taxes[field] - (sale[field] - left[field]))));
  return { lines, tpsCents: tax('tpsCents'), tvqCents: tax('tvqCents') };
}

/** A refused credit note is at Revenu Québec after all (refused.ts): what it gives back is given back. To run once that is written. */
export async function refundAccepted(db: Prisma.TransactionClient, id: string): Promise<void> {
  const { documentKind, printMode, relatedTransactionId: saleId } = await db.transaction.findUniqueOrThrow({ where: { id } });
  if (documentKind !== DocumentKind.CREDIT_NOTE || printMode !== PrintMode.FAC || !saleId) return;
  await db.$queryRaw`SELECT id FROM "Transaction" WHERE id = ${saleId} FOR UPDATE`;
  const sale = await db.transaction.findUniqueOrThrow({ where: { id: saleId }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  const notes = await db.transaction.findMany({ where: { relatedTransactionId: saleId, ...REFUNDING }, include: { items: true } });
  const left = sale.subtotalCents + sum(notes, (n) => n.subtotalCents);
  if (left < 0) throw alreadyRefunded();
  assertRefundedOnce(sale, notes);
  await db.transaction.update({ where: { id: saleId }, data: { status: left ? TransactionStatus.PARTIALLY_CREDITED : TransactionStatus.CREDITED } });
}

/** MEV-WEB refused this document: if it was a credit note, it gave nothing back. To run once the refusal is written. */
export async function restoreSaleAfterRefusal(db: Prisma.TransactionClient, refusedId: string): Promise<void> {
  const { documentKind, printMode, relatedTransactionId: saleId } = await db.transaction.findUniqueOrThrow({ where: { id: refusedId } });
  if (documentKind !== DocumentKind.CREDIT_NOTE || printMode !== PrintMode.FAC || !saleId) return;
  const others = await db.transaction.count({ where: { relatedTransactionId: saleId, ...REFUNDING } });
  await db.transaction.update({ where: { id: saleId }, data: { status: others ? TransactionStatus.PARTIALLY_CREDITED : TransactionStatus.ISSUED } });
}
