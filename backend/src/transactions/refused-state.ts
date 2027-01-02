/** What MEV-WEB refused: still to settle, or no longer to be counted (Transaction.settledAt). The gestures are in refused.ts. */
import { ConflictException } from '@nestjs/common';
import { DocumentKind, MevStatus, Prisma, PrintMode, Transaction, TransactionType } from '@prisma/client';
import { firstOf, isVersion, readBill } from './bill-state';

export const TO_SETTLE = { mevStatus: MevStatus.REJECTED, settledAt: null } satisfies Prisma.TransactionWhereInput;

/** For every total. A refused sale took place, so it counts until another document says it again, or it was nothing. */
export const COUNTS = { settledAt: null } satisfies Prisma.TransactionWhereInput;

/** What ends a bill: paid, left without paying, turned down. */
const CLOSING = { transactionType: TransactionType.RFER, documentKind: DocumentKind.RECEIPT, printMode: { in: [PrintMode.FAC, PrintMode.PSP, PrintMode.ANN] } } satisfies Prisma.TransactionWhereInput;
export const isClosing = (t: Transaction, related: Transaction): boolean =>
  isVersion(related) && t.transactionType === CLOSING.transactionType && t.documentKind === CLOSING.documentKind && CLOSING.printMode.in.some((m) => m === t.printMode);

/** Once, whoever asks first: another screen may have settled it since it was read. */
export async function settle(db: Prisma.TransactionClient, id: string, data: Prisma.TransactionUpdateManyMutationInput = { settledAt: new Date() }): Promise<void> {
  const { count } = await db.transaction.updateMany({ where: { id, ...TO_SETTLE }, data });
  if (!count) throw new ConflictException({ statusCode: 409, error: 'already_settled', message: 'This refused document is already settled' });
}

/** Not its total: the taxes of the same refund can differ by a cent, after another one (refunds.ts). */
const contentOf = (items: Array<{ refundsItemId: string | null; description: string; quantity: string; totalCents: number; tax: string }>) =>
  items.map((i) => JSON.stringify([i.refundsItemId, i.description, i.quantity, i.totalCents, i.tax])).sort().join();

/**
 * `done` was issued by the usual way. If MEV-WEB had refused the same document of the same sale, with the same items, this is
 * the one that does it again: one settles one. However a bill is closed, it is closed.
 */
export async function settleDoneAgain(db: Prisma.TransactionClient, done: Transaction, related: Transaction): Promise<void> {
  const { documentKind, printMode } = done;
  const same = isClosing(done, related)
    ? { ...CLOSING, relatedTransactionId: { in: (await readBill(db, related)).versions.map((v) => v.id) } }
    : { documentKind, printMode, relatedTransactionId: related.id };
  const refused = await db.transaction.findMany({ where: { ...TO_SETTLE, ...same }, include: { items: true }, orderBy: { createdAt: 'asc' } });
  if (!refused.length) return;
  const content = contentOf(await db.transactionItem.findMany({ where: { transactionId: done.id } }));
  const match = refused.find((t) => contentOf(t.items) === content);
  if (!match) return;
  await settle(db, match.id);
  if (match.printMode === printMode) await db.transaction.update({ where: { id: done.id }, data: { redoOfId: match.id } });
}

/**
 * To run once the refusal is written. A version of a bill from which another one was already made, or its receipt, before
 * anyone knew: nothing to do again, because that one says it all, and is itself to settle if it is refused too.
 */
export async function settleIfReplaced(db: Prisma.TransactionClient, refusedId: string): Promise<void> {
  const refused = await db.transaction.findUniqueOrThrow({ where: { id: refusedId } });
  if (!isVersion(refused)) return;
  const { groupedInto } = await readBill(db, refused);
  const madeFromIt = groupedInto ? 1 : await db.transaction.count({ where: { OR: [{ relatedTransactionId: firstOf(refused), replaces: { gt: 0 }, deviceSeq: { gt: refused.deviceSeq } }, { relatedTransactionId: refusedId, ...CLOSING }] } });
  if (madeFromIt) await settle(db, refusedId);
}
