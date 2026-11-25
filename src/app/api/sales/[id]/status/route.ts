import { NextResponse } from "next/server";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  const sale = await db.sale.findFirst({ where: { id, ...(session.role === "WORKER" ? { workerId: session.id } : {}) }, include: { client: true, mpesaLog: true, items: { include: { product: { include: { brand: true } } } } } });
  if (!sale) return NextResponse.json({ error: "Sale not found." }, { status: 404 });

  return NextResponse.json({
    saleId: sale.id, receiptNo: sale.receiptNo, status: sale.status,
    totalAmount: sale.totalAmount, client: sale.client,
    paymentMethod: sale.paymentMethod, items: sale.items,
    mpesaReceiptNo: sale.mpesaLog?.mpesaReceiptNo ?? null,
    resultDesc: sale.mpesaLog?.resultDesc ?? sale.cancelReason ?? null,
  });
}
