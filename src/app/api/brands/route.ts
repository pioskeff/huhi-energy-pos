import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

const skuSchema = z.object({ sizeKg: z.union([z.literal(6), z.literal(13)]), refillPrice: z.number().int().positive(), outrightPrice: z.number().int().positive(), fullQty: z.number().int().min(0), emptyQty: z.number().int().min(0) });
const schema = z.object({ name: z.string().trim().min(2).max(60), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0F172A"), products: z.array(skuSchema).length(2) });

export async function POST(request: Request) {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || new Set(parsed.data?.products.map(product => product.sizeKg)).size !== 2) {
    return NextResponse.json({ error: "Enter the brand name and exactly one price/stock row each for 6 kg and 13 kg." }, { status: 400 });
  }
  try {
    const brand = await db.gasBrand.create({ data: { name: parsed.data.name, colorHex: parsed.data.colorHex, products: { create: parsed.data.products } }, include: { products: true } });
    return NextResponse.json({ brand }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ error: "A brand with that name already exists." }, { status: 409 });
    throw error;
  }
}
