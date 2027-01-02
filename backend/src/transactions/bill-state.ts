/**
 * A bill: an addition, an estimate or a quote, and its revisions. Each revision references the first version and replaces
 * every one before it (Transaction.replaces), so only the latest counts, until a closing receipt ends the bill, or another
 * addition takes it in (groupedIntoId, on the first version). What MEV-WEB refused does not count. All versions of a bill are
 * signed by the same device: its row is locked while anything below is decided. The rules are in bills.ts, split.ts, group.ts.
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

const versionsOf = (first: string) => ({ OR: [{ id: first }, { relatedTransactionId: first, replaces: { gt: 0 } }] }) satisfies Prisma.TransactionWhereInput;

/** The versions in order, the one that counts, and what ended the bill: its receipt, or the addition that took it in. `issuing`: leave out this one. */
export async function readBill(db: Prisma.TransactionClient, member: Member, issuing?: string) {
  const first = firstOf(member);
  const versions = await db.transaction.findMany({
    where: { ...versionsOf(first), id: { not: issuing } },
    orderBy: { deviceSeq: 'asc' },
    select: { ...LINK, transactionType: true, transactionMode: true, groupedInto: { select: LINK } },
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
  const into = versions.find((v) => v.id === first)?.groupedInto;
  const groupedInto = into && into.id !== issuing && into.mevStatus !== MevStatus.REJECTED ? into : null;
  return { versions, latest: versions.filter((v) => v.mevStatus !== MevStatus.REJECTED).at(-1) ?? null, closedBy, groupedInto };
}

/** Before `issuing` closes, revises or takes in this version: another screen may have done any of them since it was read. */
export async function assertOpen(db: Prisma.TransactionClient, version: Member, issuing: string): Promise<void> {
  const { latest, closedBy, groupedInto } = await readBill(db, version, issuing);
  if (closedBy) throw new ConflictException({ statusCode: 409, error: 'bill_closed', message: `Already closed by transaction ${closedBy.noTrans}`, closedBy: closedBy.id });
  if (groupedInto) throw new ConflictException({ statusCode: 409, error: 'bill_grouped', message: `Already grouped into transaction ${groupedInto.noTrans}`, groupedInto: groupedInto.id });
  if (latest?.id !== version.id) throw new ConflictException({ statusCode: 409, error: 'bill_replaced', message: latest ? `Transaction ${latest.noTrans} is the version in force` : 'Refused by MEV-WEB', replacedBy: latest?.id });
}

/** The additions that this bill took in, by their first version, in the order in which they were opened. */
export const groupedIn = (db: Prisma.TransactionClient, member: Member): Promise<Transaction[]> =>
  db.transaction.findMany({ where: { groupedInto: { mevStatus: { not: MevStatus.REJECTED }, ...versionsOf(firstOf(member)) } }, orderBy: [{ createdAt: 'asc' }, { deviceSeq: 'asc' }] });

/**
 * What every new version of a bill refers to. PROVEN (« Utilisation de références »): the initial transaction, and a reference
 * can link more than two transactions. So, when it took in other additions, the initial transaction of each of them too.
 */
export async function revisionOf(db: Prisma.TransactionClient, bill: Member): Promise<{ relatedTransactionId: string; alsoRefersTo: Transaction[] }> {
  const initials = async (m: Member): Promise<Transaction[]> => (await Promise.all((await groupedIn(db, m)).map(async (g) => [g, ...(await initials(g))]))).flat();
  return { relatedTransactionId: firstOf(bill), alsoRefersTo: await initials(bill) };
}

/** Transaction.awaitsClosing, worked out again after `id` was issued or refused, for its bill and for those that it took in. Nothing to do when it belongs to none. */
export async function refreshBill(db: Prisma.TransactionClient, id: string): Promise<void> {
  const changed = await db.transaction.findUniqueOrThrow({ where: { id }, include: { related: true, groups: true } });
  const member = [changed, changed.related].find((t) => t && isVersion(t));
  if (changed.groups.length && changed.mevStatus === MevStatus.REJECTED) {
    // Another version was made from it before anyone knew: that one bills what it had taken in.
    const later = await db.transaction.findFirst({ where: { ...versionsOf(firstOf(changed)), deviceSeq: { gt: changed.deviceSeq }, mevStatus: { not: MevStatus.REJECTED } }, orderBy: { deviceSeq: 'asc' } });
    if (later) await db.transaction.updateMany({ where: { groupedIntoId: id }, data: { groupedIntoId: later.id } });
  }
  for (const bill of [member, ...changed.groups]) {
    if (!bill) continue;
    const { versions, latest, closedBy, groupedInto } = await readBill(db, bill);
    const waiting = latest && !closedBy && !groupedInto && MUST_CLOSE.includes(latest.transactionType) && latest.transactionMode === TransactionMode.OPE ? latest.id : undefined;
    await db.transaction.updateMany({ where: { id: { in: versions.map((v) => v.id) }, awaitsClosing: true }, data: { awaitsClosing: false } });
    if (waiting) await db.transaction.update({ where: { id: waiting }, data: { awaitsClosing: true } });
  }
}
