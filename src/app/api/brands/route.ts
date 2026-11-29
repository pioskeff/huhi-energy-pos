import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";
import { recordStockMovement, stockReference } from "@/lib/stock-ledger";

const skuSchema = z.object({ sizeKg: z.union([z.literal(6), z.literal(13)]), refillPrice: z.number().int().positive().max(1_000_000), outrightPrice: z.number().int().positive().max(1_000_000), fullQty: z.number().int().min(0).max(10000), emptyQty: z.number().int().min(0).max(10000) });
const schema = z.object({ name: z.string().trim().min(2).max(60), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0F172A"), products: z.array(skuSchema).length(2) });

export async function POST(request: Request) {
  const boss = await requireActiveOwner();
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || new Set(parsed.data?.products.map(product => product.sizeKg)).size !== 2) {
    return NextResponse.json({ error: "Enter the brand name and exactly one price/stock row each for 6 kg and 13 kg." }, { status: 400 });
  }
  try {
    const { name, colorHex, products } = parsed.data;
    const catalog = products.map(({ sizeKg, refillPrice, outrightPrice }) => ({
      sizeKg, refillPrice, outrightPrice, refillCostMinor: refillPrice * 70, outrightCostMinor: outrightPrice * 70,
    }));
    const brandKey = name.toLowerCase().replaceAll(" ", "");
    const largeCylinder = brandKey === "progas" || brandKey === "seagas"
      ? [{ sizeKg: 50, refillPrice: 0, outrightPrice: 0 }]
      : [];
    const brand = await writeTransaction(async tx => {
      const created = await tx.gasBrand.create({ data: {
        name, colorHex,
        products: { create: [...catalog, ...largeCylinder] },
      }, include: { products: true } });
      const referenceNo = stockReference("OPEN");
      for (const product of created.products) {
        const opening = products.find(row => row.sizeKg === product.sizeKg);
        if (!opening) continue;
        await recordStockMovement(tx, {
          productId: product.id, userId: boss.id, type: "OPENING_STOCK", referenceNo,
          fullDelta: opening.fullQty, emptyDelta: opening.emptyQty,
        });
      }
      return tx.gasBrand.findUniqueOrThrow({ where: { id: created.id }, include: { products: true } });
    });
    return NextResponse.json({ brand }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ error: "A brand with that name already exists." }, { status: 409 });
    throw error;
  }
}
