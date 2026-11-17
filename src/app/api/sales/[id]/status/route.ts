import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { queryStkPush } from "@/lib/daraja";
import { applyStkResult } from "@/lib/mpesa-settlement";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  const sale = await db.sale.findFirst({ where: { id, ...(session.role === "WORKER" ? { workerId: session.id } : {}) }, include: { client: true, mpesaLog: true, items: { include: { product: { include: { brand: true } } } } } });
  if (!sale) return NextResponse.json({ error: "Sale not found." }, { status: 404 });

  const log = sale.mpesaLog;
  if (sale.status === "PENDING_STK" && log && !log.checkoutRequestId.startsWith("LOCAL-") && Date.now() - log.updatedAt.getTime() >= 30_000) {
    try {
      const query = await queryStkPush(log.checkoutRequestId);
      const hasResultCode = typeof query.ResultCode === "number" || (typeof query.ResultCode === "string" && /^\d+$/.test(query.ResultCode));
      const code = hasResultCode ? Number(query.ResultCode) : Number.NaN;
      if (Number.isFinite(code)) {
        await applyStkResult({ checkoutRequestId: log.checkoutRequestId, resultCode: code, resultDesc: typeof query.ResultDesc === "string" ? query.ResultDesc : "Daraja STK query result", raw: query });
      } else {
        await db.mpesaLog.update({ where: { id: log.id }, data: { resultDesc: typeof query.ResponseDescription === "string" ? query.ResponseDescription : "Waiting for Safaricom callback." } });
      }
    } catch {
      // A delayed or unavailable status query leaves the order pending; callback remains authoritative.
      await db.mpesaLog.update({ where: { id: log.id }, data: { resultDesc: "Daraja status query unavailable; waiting for callback." } }).catch(() => undefined);
    }
  }
  const current = await db.sale.findUnique({ where: { id: sale.id }, include: { mpesaLog: true, items: { include: { product: { include: { brand: true } } } } } });
  return NextResponse.json({
    saleId: current!.id, receiptNo: current!.receiptNo, status: current!.status,
    totalAmount: current!.totalAmount, client: sale.client,
    paymentMethod: current!.paymentMethod, items: current!.items,
    mpesaReceiptNo: current!.mpesaLog?.mpesaReceiptNo ?? null,
    resultDesc: current!.mpesaLog?.resultDesc ?? current!.cancelReason ?? null,
  });
}
