ALTER TYPE "MovementType" ADD VALUE 'FIELD_ISSUE';
ALTER TABLE "Sale" ADD COLUMN "fieldEmptyReturns" JSONB;
CREATE TABLE "FieldStockBalance" (
    "dayId" TEXT NOT NULL REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "workerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "productId" TEXT NOT NULL REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "issuedQty" INTEGER NOT NULL DEFAULT 0 CHECK ("issuedQty" >= 0),
    "fullQty" INTEGER NOT NULL DEFAULT 0 CHECK ("fullQty" >= 0 AND "fullQty" <= "issuedQty"),
    "emptyQty" INTEGER NOT NULL DEFAULT 0 CHECK ("emptyQty" >= 0),
    CONSTRAINT "FieldStockBalance_pkey" PRIMARY KEY ("dayId", "workerId", "productId")
);
CREATE TABLE "FieldStockIssue" (
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "dayId" TEXT NOT NULL REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "workerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "managerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FieldStockIssue_pkey" PRIMARY KEY ("requestId")
);
CREATE UNIQUE INDEX "FieldStockIssue_referenceNo_key" ON "FieldStockIssue"("referenceNo");
CREATE INDEX "FieldStockIssue_dayId_createdAt_idx" ON "FieldStockIssue"("dayId", "createdAt");
