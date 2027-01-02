-- What MEV-WEB refused stays on the dashboard until someone settles it; a document issued again says which one it does again;
-- a document sent once without an answer may be at Revenu Québec already; and when someone last looked for the errors of the
-- batches in « Mon dossier pour les entreprises ». Additive only: nullable columns and one with a default, so the previous
-- release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Operator" ADD COLUMN     "batchesCheckedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "maybeReceived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "redoOfId" TEXT,
ADD COLUMN     "settledAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_redoOfId_key" ON "Transaction"("redoOfId");

-- CreateIndex
CREATE INDEX "Transaction_operatorId_mevStatus_idx" ON "Transaction"("operatorId", "mevStatus");

-- CreateIndex
CREATE INDEX "AuditLog_operatorId_eventType_createdAt_idx" ON "AuditLog"("operatorId", "eventType", "createdAt");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_redoOfId_fkey" FOREIGN KEY ("redoOfId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
