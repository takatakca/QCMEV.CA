-- The trade name and the address on an invoice: a device may have its own, and each document keeps what it says, so that a
-- move changes only the next ones. Additive: nullable columns and a default, so the previous release keeps working on the
-- migrated database (rollback).

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "address" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "foodTruck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "tradeName" TEXT;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "establishment" JSONB;

-- The documents already issued keep what they show today.
UPDATE "Transaction" AS t
SET "establishment" = jsonb_build_object('name', o."name", 'address', o."address", 'city', o."city", 'postalCode', o."postalCode")
FROM "Operator" AS o
WHERE o."id" = t."operatorId";
