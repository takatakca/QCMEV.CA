-- When an electronic document was sent to the customer, and to whom (masked: the address itself is not kept). Additive only:
-- two nullable columns, so the previous release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sentTo" TEXT;
