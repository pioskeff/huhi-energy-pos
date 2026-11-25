CREATE TABLE "BusinessSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
    "version" INTEGER NOT NULL DEFAULT 0,
    "businessName" TEXT NOT NULL,
    "receiptContact" TEXT NOT NULL,
    "receiptAddress" TEXT NOT NULL,
    "paybillNumber" TEXT NOT NULL,
    "paybillAccount" TEXT NOT NULL,
    "cashDepositDestination" TEXT NOT NULL
);

INSERT INTO "BusinessSettings" (
    "id", "businessName", "receiptContact", "receiptAddress",
    "paybillNumber", "paybillAccount", "cashDepositDestination"
) VALUES (1, 'HUHI Energy', '', '', '', '', '');

CREATE TABLE "BusinessSettingsChange" (
    "version" INTEGER NOT NULL PRIMARY KEY,
    "changedById" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BusinessSettingsChange_changedById_fkey"
        FOREIGN KEY ("changedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
