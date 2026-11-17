import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const sales = await db.sale.findMany({ where: { workerId: session.id, status: "COMPLETED" }, include: { client: true, items: { include: { product: { include: { brand: true } } } } }, orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({ sales });
}
