-- Account life cycle (Loi 25): cut, close, retain. Additive only: nullable columns or constant defaults, one index.
-- Nothing is rewritten or removed, so the previous release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Operator" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "contactErasedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SEVUser" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "deactivatedAt" TIMESTAMP(3),
ADD COLUMN     "erasedAt" TIMESTAMP(3),
ADD COLUMN     "mevRemovalPendingAt" TIMESTAMP(3),
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3),
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "AuditLog_operatorId_createdAt_idx" ON "AuditLog"("operatorId", "createdAt");
