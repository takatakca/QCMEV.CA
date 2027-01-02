-- Discounts, service charges, packages and cancellations: lines of a sale that Revenu Québec wants described the same way by
-- everyone (transactions/descriptions.ts). Additive only: empty for every line already issued, and the previous release does not
-- read them (rollback).

-- CreateEnum
CREATE TYPE "LineKind" AS ENUM ('DISCOUNT', 'SERVICE', 'PACKAGE', 'CANCELLATION');

-- AlterTable
ALTER TABLE "TransactionItem" ADD COLUMN     "inPackage" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" "LineKind",
ADD COLUMN     "ofLine" INTEGER,
ADD COLUMN     "percent" TEXT;
