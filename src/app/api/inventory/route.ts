import { NextResponse } from "next/server";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(request: Request) {
  const boss = await requireActiveOwner();
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const requestedPage = Number(new URL(request.url).searchParams.get("page"));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 1_000_000 ? requestedPage : 1;
  const [products, movements, priceChanges, costChanges, pendingCounts] = await Promise.all([
    db.gasProduct.findMany({ where: { brand: { isActive: true } }, include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] }),
    db.stockMovement.findMany({
      include: { product: { include: { brand: true } }, user: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 50, take: 51,
    }),
    db.priceChange.findMany({ include: { product: { include: { brand: true } }, changedBy: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.stockCostChange.findMany({ include: { product: { include: { brand: true } }, changedBy: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.stockTake.count({ where: { status: "PENDING" } }),
  ]);
  return NextResponse.json({ products, movements: movements.slice(0, 50), hasMore: movements.length > 50, priceChanges, costChanges, pendingCounts, page });
}
