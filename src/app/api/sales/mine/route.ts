import { NextResponse } from "next/server";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { saleNetMinor } from "@/lib/sale-totals";
import { saleHistoryItems } from "@/lib/sale-history";

export async function GET(request: Request) {
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const receipt = new URL(request.url).searchParams.get("receipt")?.trim().toUpperCase().slice(0, 64);
  const sales = await db.sale.findMany({ where: { workerId: session.id, status: "COMPLETED", ...(receipt ? { receiptNo: { contains: receipt } } : {}) }, include: { client: true, payment: { select: { amountMinor: true } }, items: saleHistoryItems }, orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({ sales: sales.map(({ payment, ...sale }) => ({ ...sale, totalAmount: saleNetMinor({ ...sale, payment }) / 100 })) });
}
