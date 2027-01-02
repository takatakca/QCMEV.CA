-- Revised additions, estimates and quotes: how many earlier versions each one replaces. Additive: the previous release ignores it.
ALTER TABLE "Transaction" ADD COLUMN "replaces" INTEGER NOT NULL DEFAULT 0;
