import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";
import { MAX_MONEY_MINOR } from "@/lib/money";

const schema = z.object({
  productId: z.string().min(1).max(100),
  version: z.number().int().nonnegative(),
  refillCostMinor: z.number().int().min(0).max(MAX_MONEY_MINOR),
  outrightCostMinor: z.number().int().min(0).max(MAX_MONEY_MINOR),
  costEstimated: z.boolean(),
});

export async function PUT(request: Request) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter valid unit costs." }, { status: 400 });
  const { productId, version, ...costs } = parsed.data;
  const result = await writeTransaction(async tx => {
    const product = await tx.gasProduct.findUnique({ where: { id: productId } });
    if (!product || product.costVersion !== version) return null;
    if (product.refillCostMinor === costs.refillCostMinor && product.outrightCostMinor === costs.outrightCostMinor &&
        product.costEstimated === costs.costEstimated) return { changed: false };
    const updated = await tx.gasProduct.updateMany({
      where: { id: productId, costVersion: version }, data: { ...costs, costVersion: { increment: 1 } },
    });
    if (!updated.count) return null;
    await tx.stockCostChange.create({ data: {
      productId, changedById: owner.id,
      oldRefillMinor: product.refillCostMinor, newRefillMinor: costs.refillCostMinor,
      oldOutrightMinor: product.outrightCostMinor, newOutrightMinor: costs.outrightCostMinor,
      oldEstimated: product.costEstimated, newEstimated: costs.costEstimated,
    } });
    return { changed: true };
  });
  return result
    ? NextResponse.json(result)
    : NextResponse.json({ error: "This cost was changed or the product is missing. Refresh before saving." }, { status: 409 });
}
