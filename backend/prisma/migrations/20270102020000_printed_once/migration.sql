-- When the dashboard printed a document: an invoice is printed once, a further copy is a reproduction. Additive only: one
-- nullable column, so the previous release keeps working on the migrated database (rollback).

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "printedAt" TIMESTAMP(3);
