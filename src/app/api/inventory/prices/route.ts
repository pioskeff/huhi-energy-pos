import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";

const schema = z.object({
  productId: z.string().min(1),
  refillPrice: z.number().int().min(1).max(1_000_000),
  outrightPrice: z.number().int().min(1).max(1_000_000),
});

export async function PUT(request: Request) {
  const boss = await requireActiveOwner();
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter valid positive refill and outright prices." }, { status: 400 });

  try {
    const result = await writeTransaction(async tx => {
      const current = await tx.gasProduct.findUnique({ where: { id: parsed.data.productId } });
      if (!current) throw new Error("PRODUCT_NOT_FOUND");

      if (current.refillPrice === parsed.data.refillPrice && current.outrightPrice === parsed.data.outrightPrice) {
        return { product: await tx.gasProduct.findUniqueOrThrow({ where: { id: current.id }, include: { brand: true } }), changed: false };
      }

      const updated = await tx.gasProduct.updateMany({
        where: { id: current.id, refillPrice: current.refillPrice, outrightPrice: current.outrightPrice },
        data: {
          refillPrice: parsed.data.refillPrice,
          outrightPrice: parsed.data.outrightPrice,
          ...(current.refillPrice === 0 && current.outrightPrice === 0 && current.costVersion === 0 ? {
            refillCostMinor: parsed.data.refillPrice * 70,
            outrightCostMinor: parsed.data.outrightPrice * 70,
          } : {}),
        },
      });
      if (updated.count !== 1) throw new Error("PRICE_CHANGED");

      await tx.priceChange.create({ data: {
        productId: current.id,
        changedById: boss.id,
        previousRefillPrice: current.refillPrice,
        newRefillPrice: parsed.data.refillPrice,
        previousOutrightPrice: current.outrightPrice,
        newOutrightPrice: parsed.data.outrightPrice,
      } });

      return { product: await tx.gasProduct.findUniqueOrThrow({ where: { id: current.id }, include: { brand: true } }), changed: true };
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "PRODUCT_NOT_FOUND") return NextResponse.json({ error: "Product not found." }, { status: 404 });
    if (message === "PRICE_CHANGED") return NextResponse.json({ error: "Another price update was saved first. Refresh and try again." }, { status: 409 });
    throw error;
  }
}
