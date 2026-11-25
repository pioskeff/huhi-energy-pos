import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { MAX_STOCK, stockReference } from "@/lib/stock-ledger";

const count = z.number().int().min(0).max(MAX_STOCK);
const schema = z.object({
  requestId: z.uuid(),
  notes: z.string().trim().max(500),
  items: z.array(z.object({
    productId: z.string().min(1).max(100), expectedVersion: z.number().int().min(0).max(2_147_483_647), countedFull: count, countedEmpty: count,
  })).min(1).max(1000),
});

export async function POST(request: Request) {
  const worker = await getActiveSession();
  if (!worker) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a whole number for each physical stock count." }, { status: 400 });
  const { requestId, notes, items } = parsed.data;
  const submitted = new Map(items.map(item => [item.productId, item]));
  if (submitted.size !== items.length) return NextResponse.json({ error: "Each SKU can appear only once." }, { status: 400 });
  const requestHash = requestFingerprint({ notes, items });
  async function existing() {
    const stockTake = await db.stockTake.findUnique({ where: { requestId }, select: { conductedBy: true, requestHash: true, auditCode: true, status: true } });
    if (!stockTake) return null;
    if (stockTake.conductedBy !== worker?.id || stockTake.requestHash !== requestHash) {
      return NextResponse.json({ error: "This submission was already used with different counts." }, { status: 409 });
    }
    return NextResponse.json({ stockTake: { auditCode: stockTake.auditCode, status: stockTake.status } });
  }
  try {
    const previous = await existing();
    if (previous) return previous;
    const stockTake = await db.$transaction(async tx => {
      const products = await tx.gasProduct.findMany({ where: { brand: { isActive: true } } });
      if (products.length !== submitted.size || products.some(product => submitted.get(product.id)?.expectedVersion !== product.stockVersion)) {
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
        auditCode: stockReference("AUD"), conductedBy: worker.id, requestId, requestHash, notes: notes || null,
        status: requiresReview ? "PENDING" : "MATCHED", items: { create: lines },
      }, select: { auditCode: true, status: true } });
    });
    return NextResponse.json({ stockTake }, { status: 201 });
  } catch (error) {
    if (uniqueConflict(error)) {
      const previous = await existing();
      if (previous) return previous;
    }
    if (error instanceof Error && error.message === "COUNT_STALE") return NextResponse.json({ error: "Stock changed after this sheet was loaded. Reload it and recount." }, { status: 409 });
    if (error instanceof Error && error.message === "COUNT_REASON") return NextResponse.json({ error: "Enter what you observed for the variance." }, { status: 400 });
    throw error;
  }
}
