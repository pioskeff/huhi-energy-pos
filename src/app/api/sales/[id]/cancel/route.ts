import { NextResponse } from "next/server";
import { getActiveSession } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  const sale = await db.sale.findFirst({ where: { id, ...(session.role === "WORKER" ? { workerId: session.id } : {}) }, include: { items: true } });
  if (!sale) return NextResponse.json({ error: "Sale not found." }, { status: 404 });
  if (sale.status === "COMPLETED") return NextResponse.json({ error: "A completed sale cannot be cancelled here." }, { status: 409 });
  if (sale.status === "CANCELLED") return NextResponse.json({ status: "CANCELLED" });
  const cancelled = await writeTransaction(async tx => {
    const result = await tx.sale.updateMany({ where: { id: sale.id, status: { in: ["PENDING_STK", "FAILED"] } }, data: { status: "CANCELLED", cancelReason: "Cancelled by worker before payment confirmation." } });
    if (!result.count) return false;
    if (sale.status === "PENDING_STK") {
      const reserved = new Map<string, number>();
      for (const item of sale.items) reserved.set(item.productId, (reserved.get(item.productId) ?? 0) + item.quantity);
      for (const [productId, quantity] of reserved) await tx.gasProduct.updateMany({ where: { id: productId, reservedQty: { gte: quantity } }, data: { reservedQty: { decrement: quantity } } });
    }
    return true;
  });
  if (!cancelled) return NextResponse.json({ error: "The payment has already completed." }, { status: 409 });
  return NextResponse.json({ status: "CANCELLED" });
}
