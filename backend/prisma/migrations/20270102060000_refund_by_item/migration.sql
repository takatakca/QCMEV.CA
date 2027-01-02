-- Each line of a credit note says which item of the sale it gives back, so that an item is never refunded twice; and the
-- customer's name on a credit note. Additive only: two nullable columns, so the previous release keeps working on the
-- migrated database (rollback).

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "creditedTo" TEXT;

-- AlterTable
ALTER TABLE "TransactionItem" ADD COLUMN     "refundsItemId" TEXT;

-- AddForeignKey
ALTER TABLE "TransactionItem" ADD CONSTRAINT "TransactionItem_refundsItemId_fkey" FOREIGN KEY ("refundsItemId") REFERENCES "TransactionItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The credit notes already issued: each line gives back the item of the sale that says the same thing; among identical ones,
-- the first line gives back the first item, and so on. A line that matches none (an amount entered in Food Hub) stays empty.
WITH "note" AS (
    SELECT "id", "relatedTransactionId" AS "saleId", "createdAt"
    FROM "Transaction"
    WHERE "documentKind" = 'CREDIT_NOTE' AND "printMode" = 'FAC' AND "mevStatus" <> 'REJECTED' AND "relatedTransactionId" IS NOT NULL
), "sold" AS (
    SELECT i.*, row_number() OVER (PARTITION BY i."transactionId", i."description", i."quantity", i."unitPriceCents", i."totalCents", i."tax" ORDER BY i."sortOrder", i."id") AS "rank"
    FROM "TransactionItem" i
    WHERE i."transactionId" IN (SELECT "saleId" FROM "note")
), "back" AS (
    SELECT i.*, n."saleId", row_number() OVER (PARTITION BY n."saleId", i."description", i."quantity", i."unitPriceCents", i."totalCents", i."tax" ORDER BY n."createdAt", i."sortOrder", i."id") AS "rank"
    FROM "TransactionItem" i JOIN "note" n ON n."id" = i."transactionId"
)
UPDATE "TransactionItem" i
SET "refundsItemId" = "sold"."id"
FROM "back" JOIN "sold"
    ON "sold"."transactionId" = "back"."saleId" AND "sold"."description" = "back"."description" AND "sold"."quantity" = "back"."quantity"
    AND "sold"."unitPriceCents" = -"back"."unitPriceCents" AND "sold"."totalCents" = -"back"."totalCents" AND "sold"."tax" = "back"."tax" AND "sold"."rank" = "back"."rank"
WHERE i."id" = "back"."id";

-- A credit note refused by MEV-WEB gave nothing back: its sale can be refunded again.
UPDATE "Transaction" s
SET "status" = 'ISSUED'
WHERE s."status" <> 'ISSUED'
    AND EXISTS (SELECT 1 FROM "Transaction" n WHERE n."relatedTransactionId" = s."id" AND n."documentKind" = 'CREDIT_NOTE' AND n."printMode" = 'FAC' AND n."mevStatus" = 'REJECTED')
    AND NOT EXISTS (SELECT 1 FROM "Transaction" n WHERE n."relatedTransactionId" = s."id" AND n."documentKind" = 'CREDIT_NOTE' AND n."printMode" = 'FAC' AND n."mevStatus" <> 'REJECTED');
