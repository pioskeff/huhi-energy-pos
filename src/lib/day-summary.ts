import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { workerCashTotals } from "@/lib/worker-cash";

export const cashOpeningSchema = z.array(z.object({ id: z.string(), amountMinor: z.number().int() }));
const cashRowSchema = z.object({
  workerId: z.string(), name: z.string(), openingMinor: z.number().int(),
  salesMinor: z.number().int(), paybillMinor: z.number().int(), depositedMinor: z.number().int(),
  unverifiedDepositMinor: z.number().int(), pendingPaybill: z.number().int(), outflowMinor: z.number().int(),
  carryCorrectionsMinor: z.number().int(), expectedMinor: z.number().int(),
  actualMinor: z.number().int().nullable(), countNote: z.string().nullable(),
});
export const closeReportSchema = z.object({
  businessName: z.string(), receiptContact: z.string(), receiptAddress: z.string(),
  cash: z.array(cashRowSchema),
  movements: z.array(z.object({
    productId: z.string(), label: z.string(), type: z.string(), fullDelta: z.number(), emptyDelta: z.number(),
  })),
});

export async function openingCash(tx: Prisma.TransactionClient) {
  const actors = await tx.user.findMany({ select: { id: true } });
  const amounts = await Promise.all(actors.map(async ({ id }) => ({ id, amountMinor: (await workerCashTotals(id, tx)).outstandingMinor })));
  return amounts.filter(row => row.amountMinor !== 0);
}

export async function dayCashSummary(tx: Prisma.TransactionClient, day: { id: string; openingCash: Prisma.JsonValue }, includeId?: string) {
  const opening = new Map(cashOpeningSchema.parse(day.openingCash).map(row => [row.id, row.amountMinor]));
  const [users, sales, deposits, outflows, counted] = await Promise.all([
    tx.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    tx.sale.findMany({
      where: { businessDayId: day.id, status: "COMPLETED" },
      select: { workerId: true, paymentMethod: true, payment: { select: { amountMinor: true, source: true, reconciledAt: true } } },
    }),
    tx.cashDeposit.findMany({
      where: { businessDayId: day.id, status: { not: "VOIDED" } },
      select: { workerId: true, status: true, amountMinor: true },
    }),
    tx.cashOutflow.groupBy({ where: { dayId: day.id }, by: ["workerId"], _sum: { amountMinor: true } }),
    tx.dayCashCount.findMany({
      where: { dayId: day.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { workerId: true, expectedMinor: true, actualMinor: true, note: true },
    }),
  ]);
  const involved = new Set([...opening.keys(), ...sales.map(row => row.workerId), ...deposits.map(row => row.workerId),
    ...counted.map(row => row.workerId), ...outflows.map(row => row.workerId), includeId]);
  return Promise.all(users.filter(user => involved.has(user.id)).map(async user => {
    const ownSales = sales.filter(row => row.workerId === user.id);
    const amounts = ownSales.reduce((sum, row) => {
      if (row.paymentMethod === "CASH") sum.salesMinor += row.payment?.amountMinor ?? 0;
      if (row.paymentMethod === "MPESA_PAYBILL") sum.paybillMinor += row.payment?.amountMinor ?? 0;
      if (row.payment?.source === "CUSTOMER" && !row.payment.reconciledAt) sum.pendingPaybill++;
      return sum;
    }, { salesMinor: 0, paybillMinor: 0, pendingPaybill: 0 });
    const ownDeposits = deposits.filter(row => row.workerId === user.id);
    const depositedMinor = ownDeposits.reduce((sum, row) => sum + row.amountMinor, 0);
    const unverifiedDepositMinor = ownDeposits.reduce((sum, row) => sum + (row.status === "VERIFIED" ? 0 : row.amountMinor), 0);
    const openingMinor = opening.get(user.id) ?? 0;
    const outflowMinor = outflows.find(row => row.workerId === user.id)?._sum.amountMinor ?? 0;
    const { outstandingMinor: expectedMinor } = await workerCashTotals(user.id, tx);
    const lastCount = counted.find(row => row.workerId === user.id);
    const count = lastCount?.expectedMinor === expectedMinor ? lastCount : null;
    return {
      workerId: user.id, name: user.name, openingMinor, ...amounts, depositedMinor, unverifiedDepositMinor, outflowMinor,
      carryCorrectionsMinor: expectedMinor - (openingMinor + amounts.salesMinor - depositedMinor - outflowMinor),
      expectedMinor, actualMinor: count?.actualMinor ?? null, countNote: count?.note ?? null,
      requiresCount: Boolean(openingMinor || amounts.salesMinor || depositedMinor || outflowMinor || expectedMinor || lastCount || includeId === user.id),
    };
  }));
}

export async function dayMovements(tx: Prisma.TransactionClient, dayId: string) {
  const groups = await tx.stockMovement.groupBy({
    where: { businessDayId: dayId }, by: ["productId", "type"], _sum: { fullDelta: true, emptyDelta: true },
  });
  const products = await tx.gasProduct.findMany({
    where: { id: { in: groups.map(row => row.productId) } },
    select: { id: true, sizeKg: true, brand: { select: { name: true } } },
  });
  const names = new Map(products.map(product => [product.id, `${product.brand.name} ${product.sizeKg} kg`]));
  return groups.map(row => ({
    productId: row.productId, label: names.get(row.productId) ?? row.productId, type: row.type,
    fullDelta: row._sum.fullDelta ?? 0, emptyDelta: row._sum.emptyDelta ?? 0,
  }));
}
export function needsCashResolutionNote(issue: { actualMinor: number | null; explanation: string | null }) {
  return issue.actualMinor === null || !issue.explanation?.trim();
}
