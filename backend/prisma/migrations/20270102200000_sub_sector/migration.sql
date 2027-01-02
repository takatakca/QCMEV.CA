-- The sub-sector of what is sold: a register under a bar permit, and an item of the menu that the measures do not cover. Additive
-- only: columns with a default that the previous release does not read (rollback).

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "barPermit" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "notCovered" BOOLEAN NOT NULL DEFAULT false;
