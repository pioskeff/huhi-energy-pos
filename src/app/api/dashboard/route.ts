import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [revenue, products] = await Promise.all([
    db.sale.aggregate({ where: { status: "COMPLETED" }, _sum: { totalAmount: true }, _count: true }),
    db.gasProduct.findMany({ include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] }),
  ]);
  return NextResponse.json({ revenue: revenue._sum.totalAmount ?? 0, completedSales: revenue._count, products });
}
