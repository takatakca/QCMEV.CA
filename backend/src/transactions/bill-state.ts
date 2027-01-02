/** Transaction.awaitsClosing: the additions and estimates that still wait for their closing receipt (rules: bills.ts). */
import { DocumentKind, MevStatus, Prisma, PrintMode, TransactionMode, TransactionType } from '@prisma/client';
import type { SaleDraft } from './trans-builder';

/** A quote asks for nothing when it is refused. A training document is no sale. */
const MUST_CLOSE: TransactionType[] = [TransactionType.ADDI, TransactionType.ESTM];

export const awaitsClosing = (d: Pick<SaleDraft, 'typTrans' | 'modImpr' | 'modTrans'>): boolean => MUST_CLOSE.includes(d.typTrans) && d.modImpr === 'FAC' && d.modTrans === 'OPE';

/** What closes a bill: a receipt that references it and that MEV-WEB has not refused. */
export const CLOSING = {
  transactionType: TransactionType.RFER,
  documentKind: DocumentKind.RECEIPT,
  printMode: { in: [PrintMode.FAC, PrintMode.PSP, PrintMode.ANN] },
  mevStatus: { not: MevStatus.REJECTED },
} satisfies Prisma.TransactionWhereInput;

/** MEV-WEB refused this document: if it was the closing receipt of a bill, the bill waits again. */
export function reopenBillAfterRefusal(db: Prisma.TransactionClient, refusedId: string): Prisma.PrismaPromise<Prisma.BatchPayload> {
  return db.transaction.updateMany({
    where: {
      transactionType: { in: MUST_CLOSE },
      printMode: PrintMode.FAC,
      transactionMode: TransactionMode.OPE,
      mevStatus: { not: MevStatus.REJECTED },
      referencedBy: { some: { ...CLOSING, id: refusedId } },
    },
    data: { awaitsClosing: true },
  });
}
