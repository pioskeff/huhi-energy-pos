import { NextResponse } from "next/server";
import { z } from "zod";
import { requireInventoryOperator } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { MAX_MONEY_MINOR } from "@/lib/money";
import { requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { recordStockMovement, stockIssue, stockReference } from "@/lib/stock-ledger";

const quantity = z.number().int().min(-10000).max(10000);
const money = z.number().int().min(0).max(MAX_MONEY_MINOR);
const schema = z.object({
  requestId: z.uuid(),
  type: z.enum(["PURCHASE", "EXCHANGE", "CUSTOMER_RETURN", "SUPPLIER_RETURN", "DAMAGED", "ADJUSTMENT"]),
  party: z.string().trim().max(120),
  externalReference: z.string().trim().max(80),
  notes: z.string().trim().max(500),
  extraCostMinor: money.default(0),
  lines: z.array(z.object({
    productId: z.string().min(1).max(100),
    fullQuantity: quantity, emptyQuantity: quantity,
    unitCostMinor: money.optional(),
    costEstimated: z.boolean().optional(),
  })).min(1).max(50),
});

export async function POST(request: Request) {
  const operator = await requireInventoryOperator();
  if (!operator) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const account = request.headers.get("X-Offline-Account");
  if (account && account !== operator.id) return NextResponse.json({ error: "Sign in with the account that created this record." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the inventory entry and quantities." }, { status: 400 });
  const { requestId, type, party, notes, externalReference, extraCostMinor, lines } = parsed.data;
  if (type === "ADJUSTMENT" && operator.role !== "BOSS") {
    return NextResponse.json({ error: "Only the owner can make direct stock adjustments. Record a physical count for review." }, { status: 403 });
  }
  const acquisition = type === "PURCHASE" || type === "EXCHANGE";
  const validLines = lines.every(line => {
    if (!line.fullQuantity && !line.emptyQuantity) return false;
    if (type !== "ADJUSTMENT" && (line.fullQuantity < 0 || line.emptyQuantity < 0)) return false;
    if (type === "PURCHASE" && line.emptyQuantity !== 0) return false;
    if (!acquisition || !line.fullQuantity) return line.unitCostMinor === undefined && line.costEstimated === undefined;
    return (line.unitCostMinor === undefined) === (line.costEstimated === undefined);
  });
  if (!validLines || new Set(lines.map(line => line.productId)).size !== lines.length ||
      (acquisition && (!party || !lines.some(line => line.fullQuantity > 0))) ||
      (type === "EXCHANGE" && !lines.some(line => line.emptyQuantity > 0)) ||
      (!acquisition && extraCostMinor) ||
      ((type === "DAMAGED" || type === "ADJUSTMENT") && !notes) ||
      ((type === "CUSTOMER_RETURN" || type === "SUPPLIER_RETURN") && (!party || !externalReference))) {
    return NextResponse.json({ error: "Use one line per SKU. Enter the supplier for purchases, full and empty quantities for exchanges, a party and reference for returns, or a reason for damage and adjustments." }, { status: 400 });
  }

  const requestHash = requestFingerprint({ type, party, notes, externalReference, extraCostMinor, lines });
  async function previousEntry() {
    const saved = await db.inventoryEntry.findUnique({ where: { requestId }, select: { requestHash: true, recordedById: true, referenceNo: true } });
    if (!saved) return null;
    if (saved.requestHash !== requestHash || saved.recordedById !== operator?.id) {
      return NextResponse.json({ error: "This submission was already used with different details." }, { status: 409 });
    }
    return NextResponse.json({ referenceNo: saved.referenceNo });
  }

  try {
    const previous = await previousEntry();
    if (previous) return previous;
    const referenceNo = await writeTransaction(async tx => {
      const products = await tx.gasProduct.findMany({ where: { id: { in: lines.map(line => line.productId) }, brand: { isActive: true } } });
      const byId = new Map(products.map(product => [product.id, product]));
      if (products.length !== lines.length) throw new Error("PRODUCT_NOT_FOUND");
      const code = stockReference("INV");
      const sourceKey = acquisition && externalReference
        ? JSON.stringify([party.toLowerCase(), externalReference.toUpperCase()]) : null;
      await tx.inventoryEntry.create({ data: {
        referenceNo: code, requestId, requestHash, type, party: party || null,
        externalReference: externalReference || null, sourceKey, notes: notes || null,
        extraCostMinor, recordedById: operator.id,
        lines: { create: lines.map(({ productId, fullQuantity, emptyQuantity, unitCostMinor, costEstimated }) => {
          const product = byId.get(productId)!;
          return {
            productId, fullQuantity, emptyQuantity,
            ...(acquisition && fullQuantity ? {
              unitCostMinor: unitCostMinor ?? (type === "EXCHANGE" ? product.refillCostMinor : product.outrightCostMinor),
              costEstimated: costEstimated ?? product.costEstimated,
            } : {}),
          };
        }) },
      } });
      for (const line of lines) {
        const base = { productId: line.productId, userId: operator.id, referenceNo: code, notes: notes || null };
        if (type === "EXCHANGE") {
          await recordStockMovement(tx, { ...base, type: "SUPPLIER_REFILL", fullDelta: line.fullQuantity, emptyDelta: 0 });
          await recordStockMovement(tx, { ...base, type: "SUPPLIER_EMPTY_SENT", fullDelta: 0, emptyDelta: -line.emptyQuantity });
          continue;
        }
        const direction = type === "SUPPLIER_RETURN" || type === "DAMAGED" ? -1 : 1;
        await recordStockMovement(tx, {
          ...base, type: type === "PURCHASE" ? "SUPPLIER_NEW_STOCK" : type === "ADJUSTMENT" ? "AUTHORIZED_ADJUSTMENT" : type,
          fullDelta: direction * line.fullQuantity, emptyDelta: direction * line.emptyQuantity,
        });
      }
      return code;
    });
    return NextResponse.json({ referenceNo }, { status: 201 });
  } catch (error) {
    const previous = await previousEntry();
    if (previous) return previous;
    if (uniqueConflict(error)) return NextResponse.json({ error: "This supplier document reference was already recorded." }, { status: 409 });
    const issue = stockIssue(error);
    if (issue) return NextResponse.json({ error: issue }, { status: 409 });
    throw error;
  }
}
