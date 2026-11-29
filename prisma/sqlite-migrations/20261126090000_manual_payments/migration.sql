-- CreateTable
CREATE TABLE "PaymentReference" (
    "code" TEXT NOT NULL PRIMARY KEY
);

-- CreateTable
CREATE TABLE "SalePayment" (
    "saleId" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "receivedMinor" INTEGER NOT NULL,
    "changeMinor" INTEGER NOT NULL,
    "referenceCode" TEXT,
    "source" TEXT,
    "payerPhone" TEXT,
    "notes" TEXT,
    "reconciledAt" DATETIME,
    "reconciledById" TEXT,
    "receiptSnapshot" JSONB NOT NULL,
    CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_referenceCode_fkey" FOREIGN KEY ("referenceCode") REFERENCES "PaymentReference" ("code") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SalePayment_reconciledById_fkey" FOREIGN KEY ("reconciledById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashDeposit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "referenceNo" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "depositedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "evidence" BLOB,
    "evidenceType" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    CONSTRAINT "CashDeposit_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashDeposit_referenceCode_fkey" FOREIGN KEY ("referenceCode") REFERENCES "PaymentReference" ("code") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CashDepositReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "depositId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashDepositReview_depositId_fkey" FOREIGN KEY ("depositId") REFERENCES "CashDeposit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashDepositReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SalePayment_requestId_key" ON "SalePayment"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SalePayment_referenceCode_key" ON "SalePayment"("referenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "CashDeposit_referenceNo_key" ON "CashDeposit"("referenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "CashDeposit_requestId_key" ON "CashDeposit"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "CashDeposit_referenceCode_key" ON "CashDeposit"("referenceCode");

-- CreateIndex
CREATE INDEX "CashDeposit_workerId_status_idx" ON "CashDeposit"("workerId", "status");

-- CreateIndex
CREATE INDEX "CashDepositReview_depositId_createdAt_idx" ON "CashDepositReview"("depositId", "createdAt");

