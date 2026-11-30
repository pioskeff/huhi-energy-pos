import { z } from "zod";
import { MAIN_YARD } from "@/lib/active-business-day";
import { requireActiveOwner, requireRole } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { type FieldReturnLine } from "@/lib/field-stock-returns";
import { requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { MAX_STOCK, recordStockMovement, stockIssue, stockReference } from "@/lib/stock-ledger";

const quantity = z.number().int().min(0).max(2_147_483_647);
const returnSchema = z.object({
  requestId: z.uuid(),
  dayId: z.string().min(1).max(100),
  workerId: z.string().min(1).max(100),
  note: z.string().trim().max(500),
  items: z.array(z.object({
    productId: z.string().min(1).max(100),
    expectedFull: quantity,
    expectedEmpty: quantity,
    countedFull: quantity.max(MAX_STOCK),
    countedEmpty: quantity.max(MAX_STOCK),
  })).min(1).max(200),
});
const reviewSchema = z.object({ requestId: z.uuid(), note: z.string().trim().min(1).max(500) });

export async function POST(request: Request) {
  const manager = await requireRole("MANAGER");
  if (!manager) return Response.json({ error: "Only a manager can receive field stock." }, { status: 403 });
  const parsed = returnSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter whole numbers for the full cylinders and empty shells received." }, { status: 400 });
  const { requestId, dayId, workerId, note, items } = parsed.data;
  const submitted = new Map(items.map(item => [item.productId, item]));
  if (submitted.size !== items.length) return Response.json({ error: "Each SKU can appear only once." }, { status: 400 });
  items.sort((a, b) => a.productId.localeCompare(b.productId));
  const requestHash = requestFingerprint({ dayId, workerId, note, items });

  async function replay() {
    const record = await db.fieldStockReturn.findUnique({
      where: { requestId }, select: { managerId: true, requestHash: true, referenceNo: true, hasVariance: true },
    });
    if (!record) return null;
    if (record.managerId !== manager?.id || record.requestHash !== requestHash) {
      return Response.json({ error: "This return ID was already used for different details." }, { status: 409 });
    }
    return Response.json({ referenceNo: record.referenceNo, hasVariance: record.hasVariance });
  }

  const previous = await replay();
  if (previous) return previous;
  try {
    const result = await writeTransaction(async tx => {
      const claim = await tx.businessDay.updateMany({ where: { id: dayId, activeYard: MAIN_YARD }, data: { activeYard: MAIN_YARD } });
      if (!claim.count) throw new Error("DAY_CLOSED");
      if (await tx.fieldStockReturn.findUnique({ where: { dayId_workerId: { dayId, workerId } }, select: { requestId: true } })) {
        throw new Error("FIELD_ALREADY_RETURNED");
      }
      const balances = await tx.fieldStockBalance.findMany({
        where: { dayId, workerId },
        select: { productId: true, issuedQty: true, fullQty: true, emptyQty: true, worker: { select: { name: true } } },
      });
      if (!balances.length) throw new Error("FIELD_NOT_ASSIGNED");
      if (balances.some(row => !submitted.has(row.productId))) throw new Error("FIELD_STOCK_CHANGED");
      const balancesByProduct = new Map(balances.map(row => [row.productId, row]));
      const products = await tx.gasProduct.findMany({
        where: { id: { in: items.map(item => item.productId) } },
        select: { id: true, sizeKg: true, brand: { select: { name: true, isActive: true } } },
      });
      const productMap = new Map(products.map(product => [product.id, product]));
      const lines: FieldReturnLine[] = items.map(item => {
        const balance = balancesByProduct.get(item.productId);
        const product = productMap.get(item.productId);
        if (!product || (!balance && !product.brand.isActive)) throw new Error("PRODUCT_NOT_FOUND");
        if ((balance?.fullQty ?? 0) !== item.expectedFull || (balance?.emptyQty ?? 0) !== item.expectedEmpty) {
          throw new Error("FIELD_STOCK_CHANGED");
        }
        return { ...item, label: `${product.brand.name} ${product.sizeKg} kg`, issued: balance?.issuedQty ?? 0 };
      }).filter(line => balancesByProduct.has(line.productId) || line.countedFull || line.countedEmpty);
      const hasVariance = lines.some(line => line.expectedFull !== line.countedFull || line.expectedEmpty !== line.countedEmpty);
      if (hasVariance && !note) throw new Error("FIELD_VARIANCE_NOTE");

      const referenceNo = stockReference("RETURN");
      await tx.fieldStockReturn.create({
        data: { requestId, requestHash, referenceNo, dayId, workerId, managerId: manager.id, items: lines, hasVariance, note },
      });
      await tx.fieldStockBalance.updateMany({ where: { dayId, workerId }, data: { fullQty: 0, emptyQty: 0 } });
      for (const { productId, countedFull, countedEmpty } of lines) {
        await recordStockMovement(tx, {
          productId, userId: manager.id, type: "FIELD_RETURN", fullDelta: countedFull, emptyDelta: countedEmpty,
          referenceNo, notes: `Received from ${balances[0].worker.name}`,
        });
      }
      return { referenceNo, hasVariance };
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    const previous = await replay();
    if (previous) return previous;
    const code = error instanceof Error ? error.message : "";
    switch (code) {
      case "DAY_CLOSED": return Response.json({ error: "This yard session is no longer open." }, { status: 409 });
      case "FIELD_ALREADY_RETURNED": return Response.json({ error: "This worker’s final handback is already recorded." }, { status: 409 });
      case "FIELD_NOT_ASSIGNED": return Response.json({ error: "This worker has no field stock to reconcile." }, { status: 409 });
      case "FIELD_STOCK_CHANGED": return Response.json({ error: "The worker’s expected stock changed. Refresh and count again." }, { status: 409 });
      case "FIELD_VARIANCE_NOTE": return Response.json({ error: "Explain the shortage or excess before saving this handback." }, { status: 400 });
    }
    const message = stockIssue(error);
    if (message) return Response.json({ error: message }, { status: 409 });
    if (uniqueConflict(error)) return Response.json({ error: "This worker’s final handback is already recorded." }, { status: 409 });
    throw error;
  }
}

export async function PATCH(request: Request) {
  const owner = await requireActiveOwner();
  if (!owner) return Response.json({ error: "Only the owner can review field stock differences." }, { status: 403 });
  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a review note." }, { status: 400 });
  const { requestId, note } = parsed.data;
  const reviewed = await db.fieldStockReturn.updateMany({
    where: { requestId, hasVariance: true, reviewedAt: null },
    data: { reviewedAt: new Date(), reviewedById: owner.id, reviewNote: note },
  });
  if (!reviewed.count && !await db.fieldStockReturn.findFirst({
    where: { requestId, reviewedById: owner.id, reviewNote: note }, select: { requestId: true },
  })) return Response.json({ error: "This field stock difference is unavailable or already reviewed." }, { status: 409 });
  return Response.json({ reviewed: true });
}
