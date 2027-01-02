-- An alcoholic drink, whose price includes the specific tax: on a sale, on the menu and in the menus that are kept. Additive only:
-- columns with a default that the previous release does not read (rollback).

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "alcohol" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MenuItemVersion" ADD COLUMN     "alcohol" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TransactionItem" ADD COLUMN     "alcohol" BOOLEAN NOT NULL DEFAULT false;
