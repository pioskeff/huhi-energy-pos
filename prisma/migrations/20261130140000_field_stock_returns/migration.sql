ALTER TYPE "MovementType" ADD VALUE 'FIELD_RETURN';

CREATE TABLE "FieldStockReturn" (
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "dayId" TEXT NOT NULL REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "workerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "managerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "items" JSONB NOT NULL,
    "hasVariance" BOOLEAN NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "reviewNote" TEXT,
    CONSTRAINT "FieldStockReturn_pkey" PRIMARY KEY ("requestId")
);
CREATE UNIQUE INDEX "FieldStockReturn_referenceNo_key" ON "FieldStockReturn"("referenceNo");
CREATE UNIQUE INDEX "FieldStockReturn_dayId_workerId_key" ON "FieldStockReturn"("dayId", "workerId");
CREATE INDEX "FieldStockReturn_hasVariance_reviewedAt_createdAt_idx" ON "FieldStockReturn"("hasVariance", "reviewedAt", "createdAt");
