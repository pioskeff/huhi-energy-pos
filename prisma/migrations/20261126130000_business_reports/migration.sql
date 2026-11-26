ALTER TABLE "CashOutflow" ADD COLUMN "refundSaleId" TEXT REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "CashOutflow_refundSaleId_idx" ON "CashOutflow"("refundSaleId");
