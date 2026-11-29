-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

BEGIN;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('BOSS', 'WORKER');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('MPESA_STK', 'MPESA_PAYBILL', 'CASH', 'CREDIT');

-- CreateEnum
CREATE TYPE "PaybillSource" AS ENUM ('BUSINESS', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "DiscountStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'INVALIDATED', 'USED');

-- CreateEnum
CREATE TYPE "DepositStatus" AS ENUM ('RECORDED', 'VERIFIED', 'DISPUTED', 'VOIDED');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('PENDING_STK', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaleItemType" AS ENUM ('REFILL_SWAP', 'OUTRIGHT_PURCHASE');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('SALE_REFILL', 'SALE_OUTRIGHT', 'SUPPLIER_REFILL', 'SUPPLIER_NEW_STOCK', 'STOCK_TAKE_VARIANCE', 'SALE_EMPTY_RETURN', 'SUPPLIER_EMPTY_SENT', 'CUSTOMER_RETURN', 'SUPPLIER_RETURN', 'DAMAGED', 'AUTHORIZED_ADJUSTMENT', 'OPENING_STOCK');

-- CreateEnum
CREATE TYPE "InventoryEntryType" AS ENUM ('PURCHASE', 'EXCHANGE', 'CUSTOMER_RETURN', 'SUPPLIER_RETURN', 'DAMAGED', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "StockTakeStatus" AS ENUM ('MATCHED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'WORKER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "canSendStaffResets" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordReset" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "issuedById" TEXT,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PasswordReset_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "RecoveryRateLimit" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecoveryRateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "StaffRecoveryChange" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffRecoveryChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessSettings" (
    "discountMinimumCylinders" INTEGER,
    "id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "businessName" TEXT NOT NULL,
    "receiptContact" TEXT NOT NULL,
    "receiptAddress" TEXT NOT NULL,
    "paybillNumber" TEXT NOT NULL,
    "paybillAccount" TEXT NOT NULL,
    "cashDepositDestination" TEXT NOT NULL,

    CONSTRAINT "BusinessSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessSettingsChange" (
    "version" INTEGER NOT NULL,
    "changedById" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessSettingsChange_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "GasBrand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colorHex" TEXT NOT NULL DEFAULT '#0F172A',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GasBrand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GasProduct" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "sizeKg" INTEGER NOT NULL,
    "refillPrice" INTEGER NOT NULL,
    "outrightPrice" INTEGER NOT NULL,
    "fullQty" INTEGER NOT NULL DEFAULT 0,
    "reservedQty" INTEGER NOT NULL DEFAULT 0,
    "emptyQty" INTEGER NOT NULL DEFAULT 0,
    "damagedFullQty" INTEGER NOT NULL DEFAULT 0,
    "damagedEmptyQty" INTEGER NOT NULL DEFAULT 0,
    "stockVersion" INTEGER NOT NULL DEFAULT 0,
    "refillCostMinor" INTEGER NOT NULL DEFAULT 0,
    "outrightCostMinor" INTEGER NOT NULL DEFAULT 0,
    "costEstimated" BOOLEAN NOT NULL DEFAULT true,
    "costVersion" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GasProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "location" TEXT,
    "clientType" TEXT NOT NULL DEFAULT 'HOUSEHOLD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sale" (
    "id" TEXT NOT NULL,
    "receiptNo" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "status" "SaleStatus" NOT NULL DEFAULT 'PENDING_STK',
    "cancelReason" TEXT,
    "businessDayId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountRequest" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "submissionHash" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "orderHash" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "weightKg" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DiscountStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 0,
    "rateMinor" INTEGER,
    "discountMinor" INTEGER,
    "saleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountDecision" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "status" "DiscountStatus" NOT NULL,
    "version" INTEGER NOT NULL,
    "rateMinor" INTEGER,
    "discountMinor" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReference" (
    "code" TEXT NOT NULL,

    CONSTRAINT "PaymentReference_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "SalePayment" (
    "saleId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "receivedMinor" INTEGER NOT NULL,
    "changeMinor" INTEGER NOT NULL,
    "referenceCode" TEXT,
    "source" "PaybillSource",
    "payerPhone" TEXT,
    "notes" TEXT,
    "reconciledAt" TIMESTAMP(3),
    "reconciledById" TEXT,
    "receiptSnapshot" JSONB NOT NULL,

    CONSTRAINT "SalePayment_pkey" PRIMARY KEY ("saleId")
);

-- CreateTable
CREATE TABLE "CashDeposit" (
    "id" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "depositedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "evidence" BYTEA,
    "evidenceType" TEXT,
    "status" "DepositStatus" NOT NULL DEFAULT 'RECORDED',
    "businessDayId" TEXT,

    CONSTRAINT "CashDeposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashDepositReview" (
    "id" TEXT NOT NULL,
    "depositId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "fromStatus" "DepositStatus" NOT NULL,
    "toStatus" "DepositStatus" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashDepositReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleItem" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "itemType" "SaleItemType" NOT NULL DEFAULT 'REFILL_SWAP',
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL DEFAULT 0,
    "unitCostMinor" INTEGER,
    "costEstimated" BOOLEAN,

    CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MpesaLog" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "merchantRequestId" TEXT NOT NULL,
    "checkoutRequestId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "mpesaReceiptNo" TEXT,
    "resultCode" INTEGER,
    "resultDesc" TEXT,
    "rawCallback" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MpesaLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "MovementType" NOT NULL,
    "fullDelta" INTEGER NOT NULL,
    "emptyDelta" INTEGER NOT NULL,
    "referenceNo" TEXT,
    "notes" TEXT,
    "fullBefore" INTEGER,
    "fullAfter" INTEGER,
    "emptyBefore" INTEGER,
    "emptyAfter" INTEGER,
    "damagedFullDelta" INTEGER NOT NULL DEFAULT 0,
    "damagedEmptyDelta" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "businessDayId" TEXT,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockTake" (
    "id" TEXT NOT NULL,
    "auditCode" TEXT NOT NULL,
    "conductedBy" TEXT NOT NULL,
    "notes" TEXT,
    "status" "StockTakeStatus",
    "requestId" TEXT,
    "requestHash" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockTake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessDay" (
    "id" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "activeYard" TEXT,
    "openedById" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "openingId" TEXT NOT NULL,
    "closingId" TEXT,
    "openRequestId" TEXT NOT NULL,
    "openHash" TEXT NOT NULL,
    "closeRequestId" TEXT,
    "closeHash" TEXT,
    "openingCash" JSONB NOT NULL,
    "closeSnapshot" JSONB,
    "exceptionNote" TEXT,

    CONSTRAINT "BusinessDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DayCashCount" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "expectedMinor" INTEGER NOT NULL,
    "actualMinor" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DayCashCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashVariance" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "expectedMinor" INTEGER NOT NULL,
    "actualMinor" INTEGER,
    "varianceMinor" INTEGER,
    "explanation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolutionNote" TEXT,

    CONSTRAINT "CashVariance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashOutflow" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "externalReference" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "refundSaleId" TEXT,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashOutflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockTakeItem" (
    "id" TEXT NOT NULL,
    "stockTakeId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "expectedFull" INTEGER NOT NULL,
    "countedFull" INTEGER NOT NULL,
    "varianceFull" INTEGER NOT NULL,
    "expectedEmpty" INTEGER NOT NULL,
    "countedEmpty" INTEGER NOT NULL,
    "varianceEmpty" INTEGER NOT NULL,
    "expectedVersion" INTEGER,
    "estimatedFullUnitCostMinor" INTEGER,
    "costEstimated" BOOLEAN,

    CONSTRAINT "StockTakeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryEntry" (
    "id" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "type" "InventoryEntryType" NOT NULL,
    "party" TEXT,
    "externalReference" TEXT,
    "sourceKey" TEXT,
    "notes" TEXT,
    "extraCostMinor" INTEGER NOT NULL DEFAULT 0,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryEntryLine" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "fullQuantity" INTEGER NOT NULL,
    "emptyQuantity" INTEGER NOT NULL,
    "unitCostMinor" INTEGER,
    "costEstimated" BOOLEAN,

    CONSTRAINT "InventoryEntryLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCostChange" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "oldRefillMinor" INTEGER NOT NULL,
    "newRefillMinor" INTEGER NOT NULL,
    "oldOutrightMinor" INTEGER NOT NULL,
    "newOutrightMinor" INTEGER NOT NULL,
    "oldEstimated" BOOLEAN NOT NULL,
    "newEstimated" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockCostChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceChange" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "previousRefillPrice" INTEGER NOT NULL,
    "newRefillPrice" INTEGER NOT NULL,
    "previousOutrightPrice" INTEGER NOT NULL,
    "newOutrightPrice" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "PasswordReset_userId_createdAt_idx" ON "PasswordReset"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "RecoveryRateLimit_expiresAt_idx" ON "RecoveryRateLimit"("expiresAt");

-- CreateIndex
CREATE INDEX "StaffRecoveryChange_userId_createdAt_idx" ON "StaffRecoveryChange"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GasBrand_name_key" ON "GasBrand"("name");

-- CreateIndex
CREATE UNIQUE INDEX "GasProduct_brandId_sizeKg_key" ON "GasProduct"("brandId", "sizeKg");

-- CreateIndex
CREATE UNIQUE INDEX "Client_phone_key" ON "Client"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_receiptNo_key" ON "Sale"("receiptNo");

-- CreateIndex
CREATE INDEX "Sale_status_createdAt_idx" ON "Sale"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Sale_workerId_createdAt_idx" ON "Sale"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "Sale_businessDayId_idx" ON "Sale"("businessDayId");

-- CreateIndex
CREATE UNIQUE INDEX "DiscountRequest_submissionId_key" ON "DiscountRequest"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "DiscountRequest_saleId_key" ON "DiscountRequest"("saleId");

-- CreateIndex
CREATE INDEX "DiscountRequest_workerId_createdAt_idx" ON "DiscountRequest"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "DiscountRequest_status_createdAt_idx" ON "DiscountRequest"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiscountDecision_requestId_version_key" ON "DiscountDecision"("requestId", "version");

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
CREATE INDEX "CashDeposit_businessDayId_idx" ON "CashDeposit"("businessDayId");

-- CreateIndex
CREATE INDEX "CashDepositReview_depositId_createdAt_idx" ON "CashDepositReview"("depositId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MpesaLog_saleId_key" ON "MpesaLog"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "MpesaLog_merchantRequestId_key" ON "MpesaLog"("merchantRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "MpesaLog_checkoutRequestId_key" ON "MpesaLog"("checkoutRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "MpesaLog_mpesaReceiptNo_key" ON "MpesaLog"("mpesaReceiptNo");

-- CreateIndex
CREATE INDEX "StockMovement_productId_createdAt_idx" ON "StockMovement"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_businessDayId_idx" ON "StockMovement"("businessDayId");

-- CreateIndex
CREATE UNIQUE INDEX "StockTake_auditCode_key" ON "StockTake"("auditCode");

-- CreateIndex
CREATE UNIQUE INDEX "StockTake_requestId_key" ON "StockTake"("requestId");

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
CREATE INDEX "CashOutflow_refundSaleId_idx" ON "CashOutflow"("refundSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "CashOutflow_workerId_kind_externalReference_key" ON "CashOutflow"("workerId", "kind", "externalReference");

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

-- CreateIndex
CREATE INDEX "PriceChange_productId_createdAt_idx" ON "PriceChange"("productId", "createdAt");

-- AddForeignKey
ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRecoveryChange" ADD CONSTRAINT "StaffRecoveryChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRecoveryChange" ADD CONSTRAINT "StaffRecoveryChange_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessSettingsChange" ADD CONSTRAINT "BusinessSettingsChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GasProduct" ADD CONSTRAINT "GasProduct_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "GasBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountDecision" ADD CONSTRAINT "DiscountDecision_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DiscountRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountDecision" ADD CONSTRAINT "DiscountDecision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_referenceCode_fkey" FOREIGN KEY ("referenceCode") REFERENCES "PaymentReference"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_reconciledById_fkey" FOREIGN KEY ("reconciledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDeposit" ADD CONSTRAINT "CashDeposit_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDeposit" ADD CONSTRAINT "CashDeposit_referenceCode_fkey" FOREIGN KEY ("referenceCode") REFERENCES "PaymentReference"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDeposit" ADD CONSTRAINT "CashDeposit_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDepositReview" ADD CONSTRAINT "CashDepositReview_depositId_fkey" FOREIGN KEY ("depositId") REFERENCES "CashDeposit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDepositReview" ADD CONSTRAINT "CashDepositReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MpesaLog" ADD CONSTRAINT "MpesaLog_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTake" ADD CONSTRAINT "StockTake_conductedBy_fkey" FOREIGN KEY ("conductedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTake" ADD CONSTRAINT "StockTake_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_openingId_fkey" FOREIGN KEY ("openingId") REFERENCES "StockTake"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDay" ADD CONSTRAINT "BusinessDay_closingId_fkey" FOREIGN KEY ("closingId") REFERENCES "StockTake"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayCashCount" ADD CONSTRAINT "DayCashCount_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayCashCount" ADD CONSTRAINT "DayCashCount_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayCashCount" ADD CONSTRAINT "DayCashCount_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashVariance" ADD CONSTRAINT "CashVariance_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashVariance" ADD CONSTRAINT "CashVariance_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashVariance" ADD CONSTRAINT "CashVariance_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashOutflow" ADD CONSTRAINT "CashOutflow_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashOutflow" ADD CONSTRAINT "CashOutflow_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashOutflow" ADD CONSTRAINT "CashOutflow_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "BusinessDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashOutflow" ADD CONSTRAINT "CashOutflow_refundSaleId_fkey" FOREIGN KEY ("refundSaleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTakeItem" ADD CONSTRAINT "StockTakeItem_stockTakeId_fkey" FOREIGN KEY ("stockTakeId") REFERENCES "StockTake"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTakeItem" ADD CONSTRAINT "StockTakeItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryEntryLine" ADD CONSTRAINT "InventoryEntryLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "InventoryEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryEntryLine" ADD CONSTRAINT "InventoryEntryLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostChange" ADD CONSTRAINT "StockCostChange_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostChange" ADD CONSTRAINT "StockCostChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BusinessSettings" ADD CONSTRAINT "BusinessSettings_singleton" CHECK ("id" = 1);

INSERT INTO "BusinessSettings" (
    "id", "businessName", "receiptContact", "receiptAddress",
    "paybillNumber", "paybillAccount", "cashDepositDestination"
) VALUES (1, 'HUHI Energy', '', '', '', '', '');

COMMIT;
