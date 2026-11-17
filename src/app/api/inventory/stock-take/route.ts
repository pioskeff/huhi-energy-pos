import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

const schema = z.object({
  notes: z.string().trim().max(300).optional().default(""),
  items: z.array(z.object({ productId: z.string().min(1), countedFull: z.number().int().min(0), countedEmpty: z.number().int().min(0) })).min(1),
});

function auditCode() {
  const now = new Date();
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `AUD-${date}-${String(randomInt(1, 100)).padStart(2, "0")}`;
}

export async function POST(request: Request) {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter full and empty counts for every active SKU." }, { status: 400 });
  const submitted = new Map(parsed.data.items.map(item => [item.productId, item]));
  if (submitted.size !== parsed.data.items.length) return NextResponse.json({ error: "Each SKU can appear only once in a stock-take." }, { status: 400 });
  try {
    const audit = await db.$transaction(async tx => {
      const products = await tx.gasProduct.findMany({ where: { brand: { isActive: true } }, include: { brand: true } });
      if (products.length !== submitted.size || products.some(product => !submitted.has(product.id))) throw new Error("SKU_SET_CHANGED");
      const items = products.map(product => {
        const count = submitted.get(product.id)!;
        if (count.countedFull < product.reservedQty) throw new Error("COUNT_BELOW_RESERVED");
        return {
          productId: product.id, product, countedFull: count.countedFull, countedEmpty: count.countedEmpty,
          varianceFull: count.countedFull - product.fullQty, varianceEmpty: count.countedEmpty - product.emptyQty,
        };
      });
      for (const item of items) {
        const changed = await tx.gasProduct.updateMany({
          where: { id: item.productId, fullQty: item.product.fullQty, emptyQty: item.product.emptyQty, reservedQty: item.product.reservedQty },
          data: { fullQty: item.countedFull, emptyQty: item.countedEmpty },
        });
        if (changed.count !== 1) throw new Error("STOCK_CHANGED");
      }
      const code = auditCode();
      const created = await tx.stockTake.create({ data: {
        auditCode: code, conductedBy: boss.id, notes: parsed.data.notes || null,
        items: { create: items.map(({ productId, product, countedFull, countedEmpty, varianceFull, varianceEmpty }) => ({
          productId, expectedFull: product.fullQty, countedFull, varianceFull,
          expectedEmpty: product.emptyQty, countedEmpty, varianceEmpty,
        })) },
      }, include: { items: true } });
      for (const item of items) {
        if (item.varianceFull || item.varianceEmpty) await tx.stockMovement.create({ data: {
          productId: item.productId, userId: boss.id, type: "STOCK_TAKE_VARIANCE",
          fullDelta: item.varianceFull, emptyDelta: item.varianceEmpty,
          referenceNo: code, notes: parsed.data.notes || "Physical stock-take reconciliation",
        } });
      }
      return created;
    });
    return NextResponse.json({ stockTake: audit }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "SKU_SET_CHANGED") return NextResponse.json({ error: "The active SKU list changed. Refresh the sheet and recount." }, { status: 409 });
    if (message === "COUNT_BELOW_RESERVED") return NextResponse.json({ error: "A counted full balance cannot be below pending STK reservations." }, { status: 409 });
    if (message === "STOCK_CHANGED") return NextResponse.json({ error: "Stock changed while saving. Refresh and recount." }, { status: 409 });
    throw error;
  }
}
