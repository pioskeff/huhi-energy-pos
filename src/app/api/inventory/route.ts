import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [products, movements, stockTakes, priceChanges] = await Promise.all([
    db.gasProduct.findMany({ where: { brand: { isActive: true } }, include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] }),
    db.stockMovement.findMany({ include: { product: { include: { brand: true } }, user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.stockTake.findMany({ include: { user: { select: { name: true } }, items: true }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.priceChange.findMany({ include: { product: { include: { brand: true } }, changedBy: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  return NextResponse.json({ products, movements, stockTakes, priceChanges });
}
