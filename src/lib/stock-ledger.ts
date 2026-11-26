import { randomBytes } from "node:crypto";
import type { MovementType, Prisma } from "@prisma/client";
import { nairobiDateCode } from "@/lib/business-time";
import { activeBusinessDay } from "@/lib/active-business-day";

export const MAX_STOCK = 1_000_000;

export function stockReference(prefix: string) {
  return `${prefix}-${nairobiDateCode()}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

type StockChange = {
  productId: string;
  userId: string;
  type: MovementType;
  fullDelta: number;
  emptyDelta: number;
  referenceNo: string;
  notes?: string | null;
};

export async function recordStockMovement(tx: Prisma.TransactionClient, movement: StockChange) {
  const { productId, fullDelta, emptyDelta } = movement;
  if (!fullDelta && !emptyDelta) return;
  const current = await tx.gasProduct.findUnique({ where: { id: productId }, select: {
    fullQty: true, emptyQty: true, reservedQty: true, stockVersion: true,
    damagedFullQty: true, damagedEmptyQty: true,
  } });
  if (!current) throw new Error("PRODUCT_NOT_FOUND");
  const fullAfter = current.fullQty + fullDelta;
  const emptyAfter = current.emptyQty + emptyDelta;
  const damagedFullDelta = movement.type === "DAMAGED" ? -fullDelta : 0;
  const damagedEmptyDelta = movement.type === "DAMAGED" ? -emptyDelta : 0;
  if (fullAfter < current.reservedQty || emptyAfter < 0) throw new Error("INSUFFICIENT_STOCK");
  if (Math.max(fullAfter, emptyAfter, current.damagedFullQty + damagedFullDelta, current.damagedEmptyQty + damagedEmptyDelta) > MAX_STOCK) {
    throw new Error("STOCK_LIMIT");
  }
  const updated = await tx.gasProduct.updateMany({
    where: { id: productId, stockVersion: current.stockVersion, reservedQty: current.reservedQty },
    data: {
      fullQty: fullAfter, emptyQty: emptyAfter, stockVersion: { increment: 1 },
      damagedFullQty: { increment: damagedFullDelta }, damagedEmptyQty: { increment: damagedEmptyDelta },
    },
  });
  if (!updated.count) throw new Error("STOCK_CHANGED");
  const day = await activeBusinessDay(tx);
  await tx.stockMovement.create({ data: {
    ...movement, fullBefore: current.fullQty, fullAfter, emptyBefore: current.emptyQty, emptyAfter,
    damagedFullDelta, damagedEmptyDelta,
    businessDayId: day?.id,
  } });
}

export function stockIssue(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "INSUFFICIENT_STOCK": return "There is not enough available full stock or empty stock to record this movement.";
    case "STOCK_LIMIT": return "That movement exceeds the supported stock quantity.";
    case "PRODUCT_NOT_FOUND": return "A product is no longer available.";
    case "STOCK_CHANGED": return "Stock changed while saving. Refresh and review the quantities.";
    default: return null;
  }
}
