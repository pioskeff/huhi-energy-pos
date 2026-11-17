import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

const schema = z.object({
  productId: z.string().min(1),
  mode: z.enum(["SUPPLIER_REFILL", "SUPPLIER_NEW_STOCK"]),
  quantity: z.number().int().positive().max(10000),
  referenceNo: z.string().trim().max(80).optional().default(""),
  notes: z.string().trim().max(300).optional().default(""),
});

export async function POST(request: Request) {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a product and a positive delivery quantity." }, { status: 400 });
  try {
    const product = await db.$transaction(async tx => {
      const current = await tx.gasProduct.findUnique({ where: { id: parsed.data.productId } });
      if (!current) throw new Error("PRODUCT_NOT_FOUND");
      if (parsed.data.mode === "SUPPLIER_REFILL" && current.emptyQty < parsed.data.quantity) throw new Error("NOT_ENOUGH_EMPTIES");
      const changed = await tx.gasProduct.updateMany({
        where: { id: current.id, fullQty: current.fullQty, emptyQty: current.emptyQty, reservedQty: current.reservedQty },
        data: parsed.data.mode === "SUPPLIER_REFILL"
          ? { fullQty: { increment: parsed.data.quantity }, emptyQty: { decrement: parsed.data.quantity } }
          : { fullQty: { increment: parsed.data.quantity } },
      });
      if (changed.count !== 1) throw new Error("STOCK_CHANGED");
      await tx.stockMovement.create({ data: {
        productId: current.id, userId: boss.id, type: parsed.data.mode,
        fullDelta: parsed.data.quantity, emptyDelta: parsed.data.mode === "SUPPLIER_REFILL" ? -parsed.data.quantity : 0,
        referenceNo: parsed.data.referenceNo || null, notes: parsed.data.notes || null,
      } });
      return tx.gasProduct.findUniqueOrThrow({ where: { id: current.id }, include: { brand: true } });
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "PRODUCT_NOT_FOUND") return NextResponse.json({ error: "Product not found." }, { status: 404 });
    if (message === "NOT_ENOUGH_EMPTIES") return NextResponse.json({ error: "There are not enough empty shells for this supplier exchange." }, { status: 409 });
    if (message === "STOCK_CHANGED") return NextResponse.json({ error: "Stock changed while saving. Refresh and try again." }, { status: 409 });
    throw error;
  }
}
