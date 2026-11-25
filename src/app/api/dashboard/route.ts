import { NextResponse } from "next/server";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { completedSalesTotals } from "@/lib/sale-totals";

export async function GET() {
  const boss = await requireActiveOwner();
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [revenue, products] = await Promise.all([
    completedSalesTotals(),
    db.gasProduct.findMany({ include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] }),
  ]);
  return NextResponse.json({ revenue: revenue.revenueMinor / 100, completedSales: revenue.completedSales, products });
}
