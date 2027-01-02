-- What an invoice says under an item: details, the drinks that it includes, the terms of a contract. Additive only: columns that
-- may be empty, or 0, and that the previous release does not read (rollback).

-- AlterTable
ALTER TABLE "TransactionItem" ADD COLUMN     "contract" JSONB,
ADD COLUMN     "details" TEXT,
ADD COLUMN     "drinks" INTEGER;

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "drinks" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MenuItemVersion" ADD COLUMN     "drinks" INTEGER NOT NULL DEFAULT 0;
