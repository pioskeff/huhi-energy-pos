import { NextResponse } from "next/server";
import { z } from "zod";
import { nairobiDateCode } from "@/lib/business-time";
import { MAIN_YARD } from "@/lib/active-business-day";
import { getActiveSession } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { MAX_MONEY_MINOR } from "@/lib/money";
import { amountMinorSchema, requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { saleNetMinor } from "@/lib/sale-totals";
import { stockReference } from "@/lib/stock-ledger";
import { workerCashTotals } from "@/lib/worker-cash";

const common = {
  requestId: z.uuid(),
  dayId: z.string().min(1).max(100),
  workerId: z.string().min(1).max(100),
};
const schema = z.discriminatedUnion("action", [
  z.object({ ...common, action: z.literal("COUNT"), expectedMinor: z.number().int().min(0).max(MAX_MONEY_MINOR), actualMinor: z.number().int().min(0).max(MAX_MONEY_MINOR), note: z.string().trim().max(500) }),
  z.object({ ...common, action: z.literal("OUTFLOW"), amountMinor: amountMinorSchema, kind: z.enum(["EXPENSE", "REFUND"]),
    note: z.string().trim().min(1).max(500), externalReference: z.string().trim().toUpperCase().min(1).max(80),
    receiptNo: z.string().trim().toUpperCase().min(1).max(80).optional() }),
]);

export async function POST(request: Request) {
  const actor = await getActiveSession();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the cash amounts, reference and notes." }, { status: 400 });
  const { requestId, ...input } = parsed.data;
  const ownFieldExpense = actor.role === "WORKER" && input.action === "OUTFLOW" && input.kind === "EXPENSE" && input.workerId === actor.id;
  if (actor.role !== "BOSS" && (input.workerId !== actor.id || (input.action === "OUTFLOW" && !ownFieldExpense))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const requestHash = requestFingerprint(input);
  async function replay() {
    const existing = input.action === "COUNT"
      ? await db.dayCashCount.findUnique({ where: { requestId }, select: { recordedById: true, requestHash: true } })
      : await db.cashOutflow.findUnique({ where: { requestId }, select: { approvedById: true, requestHash: true } });
    if (!existing) return null;
    const recordedBy = "recordedById" in existing ? existing.recordedById : existing.approvedById;
    return recordedBy === actor?.id && existing.requestHash === requestHash
      ? NextResponse.json({ saved: true })
      : NextResponse.json({ error: "This submission was already used." }, { status: 409 });
  }

  const previous = await replay();
  if (previous) return previous;
  try {
    await writeTransaction(async tx => {
      const lock = await tx.businessDay.updateMany({ where: { id: input.dayId, activeYard: MAIN_YARD, ...(ownFieldExpense ? { dayKey: nairobiDateCode() } : {}) }, data: { activeYard: MAIN_YARD } });
      if (!lock.count) throw new Error("DAY_CLOSED");
      if (!await tx.user.findUnique({ where: { id: input.workerId }, select: { id: true } })) throw new Error("CASHIER_NOT_FOUND");
      const { outstandingMinor } = await workerCashTotals(input.workerId, tx);
      const base = { requestId, requestHash, dayId: input.dayId, workerId: input.workerId };
      if (input.action === "COUNT") {
        if (outstandingMinor !== input.expectedMinor) throw new Error("CASH_CHANGED");
        if ((input.actualMinor !== outstandingMinor || actor.id !== input.workerId) && !input.note) throw new Error("CASH_NOTE");
        await tx.dayCashCount.create({ data: {
          ...base, recordedById: actor.id, expectedMinor: outstandingMinor, actualMinor: input.actualMinor,
          note: input.note || null,
        } });
        return;
      }
      if (input.amountMinor > outstandingMinor) throw new Error("CASH_EXCEEDED");
      let refundSaleId: string | undefined;
      if (input.kind === "REFUND") {
        const original = input.receiptNo && await tx.sale.findUnique({
          where: { receiptNo: input.receiptNo },
          select: { id: true, status: true, paymentMethod: true, totalAmount: true, payment: { select: { amountMinor: true } } },
        });
        if (!original || original.status !== "COMPLETED" || original.paymentMethod === "CREDIT") throw new Error("REFUND_RECEIPT");
        const prior = await tx.cashOutflow.aggregate({
          where: { refundSaleId: original.id }, _sum: { amountMinor: true },
        });
        if ((prior._sum.amountMinor ?? 0) + input.amountMinor > saleNetMinor(original)) throw new Error("REFUND_EXCEEDED");
        refundSaleId = original.id;
      }
      await tx.cashOutflow.create({ data: {
        ...base, approvedById: actor.id, referenceNo: stockReference("OUT"),
        amountMinor: input.amountMinor, kind: input.kind, note: input.note, externalReference: input.externalReference, refundSaleId,
      } });
    });
    return NextResponse.json({ saved: true }, { status: 201 });
  } catch (error) {
    const retry = await replay();
    if (retry) return retry;
    const messages: Record<string, string> = {
      DAY_CLOSED: ownFieldExpense ? "Open today’s yard session before recording a field expense." : "The business day has closed. Reload operations.",
      CASHIER_NOT_FOUND: "This cashier account could not be found.",
      CASH_CHANGED: "The expected cash changed. Reload and recount.",
      CASH_NOTE: "Enter an explanation for the discrepancy or the cash count recorded on another cashier’s behalf.",
      CASH_EXCEEDED: "The authorized outflow exceeds this worker’s outstanding cash.",
      REFUND_RECEIPT: "Enter the receipt number for a completed, paid sale.",
      REFUND_EXCEEDED: "The refund exceeds the amount still refundable on that sale.",
    };
    const message = error instanceof Error ? messages[error.message] : undefined;
    if (message) return NextResponse.json({ error: message }, { status: 409 });
    if (uniqueConflict(error)) return NextResponse.json({ error: "That outflow reference was already used for this cashier and category." }, { status: 409 });
    throw error;
  }
}
