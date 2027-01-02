-- Additions and estimates that still wait for their closing receipt. Additive: the previous release ignores the column.
ALTER TABLE "Transaction" ADD COLUMN "awaitsClosing" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Transaction_relatedTransactionId_idx" ON "Transaction"("relatedTransactionId");
CREATE INDEX "Transaction_operatorId_awaitsClosing_idx" ON "Transaction"("operatorId", "awaitsClosing");

-- Nothing could close them before this release.
UPDATE "Transaction" SET "awaitsClosing" = true
WHERE "transactionType" IN ('ADDI', 'ESTM') AND "printMode" = 'FAC' AND "transactionMode" = 'OPE' AND "mevStatus" <> 'REJECTED';
