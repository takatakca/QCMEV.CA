-- The drawer of a register, counted at the end of a shift. Additive only: a new table, which the previous release does not read
-- (rollback).

-- CreateTable
CREATE TABLE "RegisterClosing" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "fromSeq" INTEGER NOT NULL,
    "toSeq" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "floatCents" INTEGER NOT NULL,
    "paidOutCents" INTEGER NOT NULL DEFAULT 0,
    "expectedCents" INTEGER NOT NULL,
    "countedCents" INTEGER NOT NULL,
    "leftCents" INTEGER NOT NULL,
    "note" TEXT,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recountedAt" TIMESTAMP(3),
    "firstCountedCents" INTEGER,

    CONSTRAINT "RegisterClosing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegisterClosing_operatorId_closedAt_idx" ON "RegisterClosing"("operatorId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RegisterClosing_deviceId_number_key" ON "RegisterClosing"("deviceId", "number");

-- AddForeignKey
ALTER TABLE "RegisterClosing" ADD CONSTRAINT "RegisterClosing_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegisterClosing" ADD CONSTRAINT "RegisterClosing_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegisterClosing" ADD CONSTRAINT "RegisterClosing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "SEVUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
