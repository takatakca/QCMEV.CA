-- The request that issued a transaction: sent again because its answer was lost, it gets the same transaction back, never a
-- second one. Additive only: two nullable columns, so the previous release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "requestHash" TEXT,
ADD COLUMN     "requestKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_operatorId_requestKey_key" ON "Transaction"("operatorId", "requestKey");
