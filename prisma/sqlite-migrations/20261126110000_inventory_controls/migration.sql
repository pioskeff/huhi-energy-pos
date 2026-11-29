-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN "costEstimated" BOOLEAN;
ALTER TABLE "SaleItem" ADD COLUMN "unitCostMinor" INTEGER;

-- AlterTable
ALTER TABLE "StockTakeItem" ADD COLUMN "costEstimated" BOOLEAN;
ALTER TABLE "StockTakeItem" ADD COLUMN "estimatedFullUnitCostMinor" INTEGER;
ALTER TABLE "StockTakeItem" ADD COLUMN "expectedVersion" INTEGER;

-- CreateTable
CREATE TABLE "InventoryEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "referenceNo" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "party" TEXT,
    "externalReference" TEXT,
    "sourceKey" TEXT,
    "notes" TEXT,
    "extraCostMinor" INTEGER NOT NULL DEFAULT 0,
    "recordedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryEntry_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InventoryEntryLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entryId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "fullQuantity" INTEGER NOT NULL,
    "emptyQuantity" INTEGER NOT NULL,
    "unitCostMinor" INTEGER,
    "costEstimated" BOOLEAN,
    CONSTRAINT "InventoryEntryLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "InventoryEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryEntryLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockCostChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "oldRefillMinor" INTEGER NOT NULL,
    "newRefillMinor" INTEGER NOT NULL,
    "oldOutrightMinor" INTEGER NOT NULL,
    "newOutrightMinor" INTEGER NOT NULL,
    "oldEstimated" BOOLEAN NOT NULL,
    "newEstimated" BOOLEAN NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockCostChange_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockCostChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "GasProduct" ADD COLUMN "damagedFullQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GasProduct" ADD COLUMN "damagedEmptyQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GasProduct" ADD COLUMN "stockVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GasProduct" ADD COLUMN "refillCostMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GasProduct" ADD COLUMN "outrightCostMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GasProduct" ADD COLUMN "costEstimated" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "GasProduct" ADD COLUMN "costVersion" INTEGER NOT NULL DEFAULT 0;

UPDATE "GasProduct"
SET "refillCostMinor" = MIN(2147483647, "refillPrice" * 70),
    "outrightCostMinor" = MIN(2147483647, "outrightPrice" * 70);

ALTER TABLE "StockMovement" ADD COLUMN "fullBefore" INTEGER;
ALTER TABLE "StockMovement" ADD COLUMN "fullAfter" INTEGER;
ALTER TABLE "StockMovement" ADD COLUMN "emptyBefore" INTEGER;
ALTER TABLE "StockMovement" ADD COLUMN "emptyAfter" INTEGER;
ALTER TABLE "StockMovement" ADD COLUMN "damagedFullDelta" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "StockMovement" ADD COLUMN "damagedEmptyDelta" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "StockTake" ADD COLUMN "status" TEXT;
ALTER TABLE "StockTake" ADD COLUMN "requestId" TEXT;
ALTER TABLE "StockTake" ADD COLUMN "requestHash" TEXT;
ALTER TABLE "StockTake" ADD COLUMN "reviewedById" TEXT REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockTake" ADD COLUMN "reviewedAt" DATETIME;
ALTER TABLE "StockTake" ADD COLUMN "reviewNote" TEXT;
CREATE UNIQUE INDEX "StockTake_requestId_key" ON "StockTake"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryEntry_referenceNo_key" ON "InventoryEntry"("referenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryEntry_requestId_key" ON "InventoryEntry"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryEntry_sourceKey_key" ON "InventoryEntry"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryEntryLine_entryId_productId_key" ON "InventoryEntryLine"("entryId", "productId");

-- CreateIndex
CREATE INDEX "StockCostChange_productId_createdAt_idx" ON "StockCostChange"("productId", "createdAt");
