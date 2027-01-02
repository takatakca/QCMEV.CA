-- CreateIndex
CREATE INDEX "Transaction_operatorId_civilDate_datTrans_idx" ON "Transaction"("operatorId", "civilDate", "datTrans");
