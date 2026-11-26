-- CreateTable
CREATE TABLE "BusinessDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "referenceNo" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "activeYard" TEXT,
    "openedById" TEXT NOT NULL,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT,
    "closedAt" DATETIME,
    "openingId" TEXT NOT NULL,
    "closingId" TEXT,
    "openRequestId" TEXT NOT NULL,
    "openHash" TEXT NOT NULL,
    "closeRequestId" TEXT,
    "closeHash" TEXT,
    "openingCash" JSONB NOT NULL,
    "closeSnapshot" JSONB,
    "exceptionNote" TEXT,
    CONSTRAINT "BusinessDay_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BusinessDay_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BusinessDay_openingId_fkey" FOREIGN KEY ("openingId") REFERENCES "StockTake" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BusinessDay_closingId_fkey" FOREIGN KEY ("closingId") REFERENCES "StockTake" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DayCashCount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "expectedMinor" INTEGER NOT NULL,
    "actualMinor" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DayCashCount_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DayCashCount_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DayCashCount_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashVariance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dayId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "expectedMinor" INTEGER NOT NULL,
    "actualMinor" INTEGER,
    "varianceMinor" INTEGER,
    "explanation" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    "resolvedById" TEXT,
    "resolutionNote" TEXT,
    CONSTRAINT "CashVariance_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashVariance_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashVariance_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashOutflow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "externalReference" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashOutflow_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashOutflow_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashOutflow_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "Sale" ADD COLUMN "businessDayId" TEXT REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashDeposit" ADD COLUMN "businessDayId" TEXT REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD COLUMN "businessDayId" TEXT REFERENCES "BusinessDay" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Sale_businessDayId_idx" ON "Sale"("businessDayId");
CREATE INDEX "CashDeposit_businessDayId_idx" ON "CashDeposit"("businessDayId");
CREATE INDEX "StockMovement_businessDayId_idx" ON "StockMovement"("businessDayId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_referenceNo_key" ON "BusinessDay"("referenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_dayKey_key" ON "BusinessDay"("dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_activeYard_key" ON "BusinessDay"("activeYard");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_openingId_key" ON "BusinessDay"("openingId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_closingId_key" ON "BusinessDay"("closingId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_openRequestId_key" ON "BusinessDay"("openRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDay_closeRequestId_key" ON "BusinessDay"("closeRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "DayCashCount_requestId_key" ON "DayCashCount"("requestId");

-- CreateIndex
CREATE INDEX "DayCashCount_dayId_workerId_createdAt_idx" ON "DayCashCount"("dayId", "workerId", "createdAt");

-- CreateIndex
CREATE INDEX "CashVariance_resolvedAt_idx" ON "CashVariance"("resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CashVariance_dayId_workerId_key" ON "CashVariance"("dayId", "workerId");

-- CreateIndex
CREATE UNIQUE INDEX "CashOutflow_requestId_key" ON "CashOutflow"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "CashOutflow_referenceNo_key" ON "CashOutflow"("referenceNo");

-- CreateIndex
CREATE INDEX "CashOutflow_dayId_idx" ON "CashOutflow"("dayId");

-- CreateIndex
CREATE UNIQUE INDEX "CashOutflow_workerId_kind_externalReference_key" ON "CashOutflow"("workerId", "kind", "externalReference");
