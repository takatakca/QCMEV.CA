-- Closing an account and its retention period (Loi 25). Additive only: nullable columns and one index. Nothing is
-- rewritten or removed, so the previous release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Operator" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "contactErasedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SEVUser" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "erasedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "AuditLog_operatorId_createdAt_idx" ON "AuditLog"("operatorId", "createdAt");
