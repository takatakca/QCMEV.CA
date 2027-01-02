-- An addition shared between the customers of a table who pay apart (transactions/split.ts). Additive: the version before reads
-- these additions like any other one.
ALTER TABLE "Transaction" ADD COLUMN "splitFromId" TEXT;

CREATE INDEX "Transaction_splitFromId_idx" ON "Transaction"("splitFromId");

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
