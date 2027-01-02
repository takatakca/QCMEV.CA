-- Additions grouped into another one (transactions/group.ts). Additive. Going back to the version before: an addition that was
-- grouped is no longer waiting (awaitsClosing is already false), and the one that bills it is an addition like any other.
ALTER TABLE "Transaction" ADD COLUMN "groupedIntoId" TEXT;

CREATE INDEX "Transaction_groupedIntoId_idx" ON "Transaction"("groupedIntoId");

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_groupedIntoId_fkey" FOREIGN KEY ("groupedIntoId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
