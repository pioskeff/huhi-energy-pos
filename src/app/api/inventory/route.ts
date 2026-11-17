import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const products = await db.gasProduct.findMany({ include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] });
  return NextResponse.json({ products });
}
