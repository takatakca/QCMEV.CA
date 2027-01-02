-- The invoice that a customer brings back, found by its QR code (transactions/sales.ts, scanned). An index, and nothing else.
CREATE INDEX "Transaction_qrContent_idx" ON "Transaction" USING HASH ("qrContent");
