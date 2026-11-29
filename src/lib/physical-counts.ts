import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { MAX_STOCK, stockReference } from "@/lib/stock-ledger";

const count = z.number().int().min(0).max(MAX_STOCK);
export const physicalCountSchema = z.object({
  notes: z.string().trim().max(500).default(""),
  items: z.array(z.object({
    productId: z.string().min(1).max(100), expectedVersion: z.number().int().min(0).max(2_147_483_647),
    countedFull: count, countedEmpty: count,
  })).min(1).max(1000),
});

export async function savePhysicalCount(tx: Prisma.TransactionClient, input: z.infer<typeof physicalCountSchema>, actorId: string,
  request?: { requestId: string; requestHash: string }) {
  const { items, notes } = input;
  const submitted = new Map(items.map(item => [item.productId, item]));
  const products = await tx.gasProduct.findMany({ where: { brand: { isActive: true } } });
  if (items.length !== submitted.size || products.length !== submitted.size ||
      products.some(product => submitted.get(product.id)?.expectedVersion !== product.stockVersion)) {
    throw new Error("COUNT_STALE");
  }
  const lines = products.map(product => {
    const { countedFull, countedEmpty } = submitted.get(product.id)!;
    return {
      productId: product.id, expectedFull: product.fullQty, countedFull, varianceFull: countedFull - product.fullQty,
      expectedEmpty: product.emptyQty, countedEmpty, varianceEmpty: countedEmpty - product.emptyQty,
      expectedVersion: product.stockVersion, estimatedFullUnitCostMinor: product.outrightCostMinor,
      costEstimated: product.costEstimated,
    };
  });
  const requiresReview = lines.some(line => line.varianceFull !== 0 || line.varianceEmpty !== 0);
  if (requiresReview && !notes) throw new Error("COUNT_REASON");
  return tx.stockTake.create({ data: {
    auditCode: stockReference("AUD"), conductedBy: actorId, ...request, notes: notes || null,
    status: requiresReview ? "PENDING" : "MATCHED", items: { create: lines },
  }, select: { id: true, auditCode: true, status: true } });
}

export function countIssue(error: unknown) {
  if (!(error instanceof Error)) return null;
  if (error.message === "COUNT_STALE") return { status: 409, error: "Stock changed after this sheet was loaded. Reload it and recount." };
  if (error.message === "COUNT_REASON") return { status: 400, error: "Enter what you observed for the stock variance." };
  return null;
}
