-- CreateTable
CREATE TABLE "PriceChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "previousRefillPrice" INTEGER NOT NULL,
    "newRefillPrice" INTEGER NOT NULL,
    "previousOutrightPrice" INTEGER NOT NULL,
    "newOutrightPrice" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceChange_productId_fkey" FOREIGN KEY ("productId") REFERENCES "GasProduct" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PriceChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PriceChange_productId_createdAt_idx" ON "PriceChange"("productId", "createdAt");
