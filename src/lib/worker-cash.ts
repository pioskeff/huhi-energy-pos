import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export const depositHistorySelect = {
  id: true, referenceNo: true, referenceCode: true, amountMinor: true, destination: true,
  depositedAt: true, createdAt: true, status: true, notes: true, evidenceType: true,
  worker: { select: { name: true } },
  reviews: {
    orderBy: { createdAt: "desc" },
    select: { reviewer: { select: { name: true } }, toStatus: true, reason: true, createdAt: true },
  },
} satisfies Prisma.CashDepositSelect;

export async function workerCashTotals(workerId: string, tx: Prisma.TransactionClient = db) {
  const [totals] = await tx.$queryRaw<{
    collected: bigint; deposited: bigint; verified: bigint; outflows: bigint;
  }[]>`
    SELECT
      (SELECT COALESCE(SUM(p."amountMinor"), 0)
       FROM "SalePayment" p JOIN "Sale" s ON s.id = p."saleId"
       WHERE s."workerId" = ${workerId} AND s."paymentMethod" = 'CASH' AND s.status = 'COMPLETED') AS collected,
      COALESCE(SUM(CASE WHEN status <> 'VOIDED' THEN "amountMinor" ELSE 0 END), 0) AS deposited,
      COALESCE(SUM(CASE WHEN status = 'VERIFIED' THEN "amountMinor" ELSE 0 END), 0) AS verified,
      (SELECT COALESCE(SUM("amountMinor"), 0) FROM "CashOutflow" WHERE "workerId" = ${workerId}) AS outflows
    FROM "CashDeposit" WHERE "workerId" = ${workerId}
  `;
  const collectedMinor = Number(totals.collected);
  const depositedMinor = Number(totals.deposited);
  const verifiedMinor = Number(totals.verified);
  const outflowMinor = Number(totals.outflows);
  return {
    collectedMinor, depositedMinor, verifiedMinor, outflowMinor,
    outstandingMinor: collectedMinor - depositedMinor - outflowMinor,
  };
}

export function parseNairobiDepositTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+03:00`);
  if (!Number.isFinite(date.getTime())) return null;
  const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
  return shifted === value && date.getUTCFullYear() >= 2000 && date.getTime() <= Date.now() ? date : null;
}
