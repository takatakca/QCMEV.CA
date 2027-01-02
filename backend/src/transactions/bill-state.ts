/**
 * A bill: an addition, an estimate or a quote, and its revisions. Each revision references the first version and replaces
 * every one before it (Transaction.replaces), so only the latest counts, until a closing receipt ends the bill. What MEV-WEB
 * refused does not count. All of them are signed by the same device: its row is locked while anything below is decided.
 * The rules are in bills.ts.
 */
import { ConflictException } from '@nestjs/common';
import { DocumentKind, MevStatus, Prisma, PrintMode, Transaction, TransactionMode, TransactionType } from '@prisma/client';

/** A quote asks for nothing when it is refused. A training document is no sale. */
const MUST_CLOSE: TransactionType[] = [TransactionType.ADDI, TransactionType.ESTM];

/** What a page needs to lead to a document. */
const LINK = { id: true, noTrans: true, datTrans: true, documentKind: true, printMode: true, mevStatus: true } as const;
export const linkTo = ({ id, noTrans, datTrans, documentKind, printMode, mevStatus }: Transaction) => ({ id, noTrans, datTrans, documentKind, printMode, mevStatus });
export type Member = Pick<Transaction, 'id' | 'replaces' | 'relatedTransactionId'>;
/** The initial transaction of the bill: the one that every revision references. */
export const firstOf = (version: Member): string => (version.replaces ? (version.relatedTransactionId as string) : version.id);

/** A version of a bill, not a copy of one. */
export const isVersion = (t: Pick<Transaction, 'transactionType' | 'printMode'>): boolean => t.transactionType !== TransactionType.RFER && t.printMode === PrintMode.FAC;

/** The versions in order, the one that counts, and the receipt that closed the bill. `issuing`: leave out this one. */
export async function readBill(db: Prisma.TransactionClient, member: Member, issuing?: string) {
  const first = firstOf(member);
  const versions = await db.transaction.findMany({
    where: { OR: [{ id: first }, { relatedTransactionId: first, replaces: { gt: 0 } }], id: { not: issuing } },
    orderBy: { deviceSeq: 'asc' },
    select: { ...LINK, transactionType: true, transactionMode: true },
  });
  const closedBy = await db.transaction.findFirst({
    where: {
      relatedTransactionId: { in: versions.map((v) => v.id) },
      id: { not: issuing },
      transactionType: TransactionType.RFER,
      documentKind: DocumentKind.RECEIPT,
      printMode: { in: [PrintMode.FAC, PrintMode.PSP, PrintMode.ANN] },
      mevStatus: { not: MevStatus.REJECTED },
    },
    orderBy: { deviceSeq: 'asc' },
    select: LINK,
  });
  return { versions, latest: versions.filter((v) => v.mevStatus !== MevStatus.REJECTED).at(-1) ?? null, closedBy };
}

/** Before `issuing` closes or revises this version: another screen may have done either since it was read. */
export async function assertOpen(db: Prisma.TransactionClient, version: Member, issuing: string): Promise<void> {
  const { latest, closedBy } = await readBill(db, version, issuing);
  if (closedBy) throw new ConflictException({ statusCode: 409, error: 'bill_closed', message: `Already closed by transaction ${closedBy.noTrans}`, closedBy: closedBy.id });
  if (latest?.id !== version.id) throw new ConflictException({ statusCode: 409, error: 'bill_replaced', message: latest ? `Transaction ${latest.noTrans} is the version in force` : 'Refused by MEV-WEB', replacedBy: latest?.id });
}

/** Transaction.awaitsClosing, worked out again after `id` was issued or refused. Nothing to do when it belongs to no bill. */
export async function refreshBill(db: Prisma.TransactionClient, id: string): Promise<void> {
  const changed = await db.transaction.findUniqueOrThrow({ where: { id }, include: { related: true } });
  const member = [changed, changed.related].find((t) => t && isVersion(t));
  if (!member) return;
  const { versions, latest, closedBy } = await readBill(db, member);
  const waiting = latest && !closedBy && MUST_CLOSE.includes(latest.transactionType) && latest.transactionMode === TransactionMode.OPE ? latest.id : undefined;
  await db.transaction.updateMany({ where: { id: { in: versions.map((v) => v.id) }, awaitsClosing: true }, data: { awaitsClosing: false } });
  if (waiting) await db.transaction.update({ where: { id: waiting }, data: { awaitsClosing: true } });
}
