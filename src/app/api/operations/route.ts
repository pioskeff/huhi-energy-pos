import { NextResponse } from "next/server";
import { z } from "zod";
import { activeBusinessDay, isTodaySession, MAIN_YARD } from "@/lib/active-business-day";
import { getActiveSession } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { nairobiDateCode } from "@/lib/business-time";
import { dayCashSummary, dayMovements, openingCash } from "@/lib/day-summary";
import { db, writeTransaction } from "@/lib/db";
import { MAX_MONEY_MINOR } from "@/lib/money";
import { requestFingerprint } from "@/lib/payment-records";
import { countIssue, physicalCountSchema, savePhysicalCount } from "@/lib/physical-counts";
import { stockReference } from "@/lib/stock-ledger";

const base = physicalCountSchema.extend({ requestId: z.uuid() });
const schema = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("OPEN") }),
  base.extend({ action: z.literal("CLOSE"), dayId: z.string().min(1).max(100), exceptionNote: z.string().trim().max(500) }),
]);

export async function GET() {
  if (!await getActiveSession()) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const day = await activeBusinessDay(db);
  return NextResponse.json({ day: day && { ...day, isToday: isTodaySession(day) } }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const actor = await getActiveSession();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (actor.role !== "MANAGER") return NextResponse.json({ error: "Only a manager can open or close the yard session." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Complete the stock count before saving the day." }, { status: 400 });
  const { requestId, ...input } = parsed.data;
  const hash = requestFingerprint(input);

  async function replay() {
    const opening = input.action === "OPEN";
    const existing = await db.businessDay.findUnique({
      where: opening ? { openRequestId: requestId } : { closeRequestId: requestId },
      select: { id: true, openedById: true, closedById: true, openHash: true, closeHash: true, referenceNo: true },
    });
    if (!existing) return null;
    if ((opening ? existing.openedById : existing.closedById) !== actor?.id || (opening ? existing.openHash : existing.closeHash) !== hash) {
      return NextResponse.json({ error: "This submission was already used." }, { status: 409 });
    }
    return NextResponse.json({ id: existing.id, referenceNo: existing.referenceNo });
  }
  const previous = await replay();
  if (previous) return previous;

  try {
    const result = await writeTransaction(async tx => {
      if (input.action === "OPEN") {
        const dayKey = nairobiDateCode();
        if (await activeBusinessDay(tx) || await tx.businessDay.findUnique({ where: { dayKey }, select: { id: true } })) throw new Error("DAY_EXISTS");
        const count = await savePhysicalCount(tx, input, actor.id);
        return tx.businessDay.create({
          data: {
            dayKey, activeYard: MAIN_YARD, referenceNo: stockReference("DAY"), openedById: actor.id,
            openingId: count.id, openingCash: await openingCash(tx), openRequestId: requestId, openHash: hash,
          },
          select: { id: true, referenceNo: true },
        });
      }

      // A conditional write serializes the close against sales, deposits, and new cash counts.
      const claim = await tx.businessDay.updateMany({
        where: { id: input.dayId, activeYard: MAIN_YARD },
        data: { activeYard: MAIN_YARD },
      });
      if (!claim.count) throw new Error("DAY_CLOSED");
      const day = await tx.businessDay.findUniqueOrThrow({ where: { id: input.dayId }, select: { id: true, openingCash: true } });
      const outstanding = await tx.fieldStockBalance.findFirst({
        where: { dayId: day.id, OR: [
          { fullQty: { gt: 0 } }, { emptyQty: { gt: 0 } }, { worker: { fieldReturns: { none: { dayId: day.id } } } },
        ] }, select: { dayId: true },
      });
      if (outstanding) throw new Error("FIELD_STOCK_OUTSTANDING");
      const count = await savePhysicalCount(tx, input, actor.id);
      const allCash = await dayCashSummary(tx, day);
      const cash = allCash.map(({ requiresCount, ...row }) => ({
        ...row,
        actualMinor: requiresCount ? row.actualMinor : 0,
      }));
      const workersStillHoldingCash = await tx.user.count({ where: { role: "WORKER", id: { in: cash.filter(row => row.expectedMinor > 0 || (row.actualMinor ?? 0) > 0).map(row => row.workerId) } } });
      const variances = cash.filter(row => row.actualMinor !== row.expectedMinor);
      const pendingFieldReview = await tx.fieldStockReturn.findFirst({
        where: { dayId: day.id, hasVariance: true, reviewedAt: null }, select: { requestId: true },
      });
      if ((workersStillHoldingCash || pendingFieldReview || count.status === "PENDING" || variances.length || cash.some(row => row.pendingPaybill || row.unverifiedDepositMinor)) && !input.exceptionNote) {
        throw new Error("EXCEPTION_NOTE");
      }
      if (cash.some(row => Math.abs(row.expectedMinor) > MAX_MONEY_MINOR ||
          (row.actualMinor !== null && Math.abs(row.actualMinor - row.expectedMinor) > MAX_MONEY_MINOR))) {
        throw new Error("CASH_LIMIT");
      }
      if (variances.length) await tx.cashVariance.createMany({ data: variances.map(row => ({
        dayId: day.id, workerId: row.workerId, expectedMinor: row.expectedMinor, actualMinor: row.actualMinor,
        varianceMinor: row.actualMinor === null ? null : row.actualMinor - row.expectedMinor,
        explanation: row.countNote,
      })) });
      const settings = await tx.businessSettings.findUniqueOrThrow({
        where: { id: BUSINESS_SETTINGS_ID }, select: { businessName: true, receiptContact: true, receiptAddress: true },
      });
      return tx.businessDay.update({
        where: { id: day.id },
        data: {
          activeYard: null, closedAt: new Date(), closedById: actor.id,
          closingId: count.id, closeHash: hash, closeRequestId: requestId,
          exceptionNote: input.exceptionNote || null,
          closeSnapshot: { ...settings, cash, movements: await dayMovements(tx, day.id) },
        },
        select: { id: true, referenceNo: true },
      });
    }, { timeout: 15000 });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const retry = await replay();
    if (retry) return retry;
    const issue = countIssue(error);
    if (issue) return NextResponse.json({ error: issue.error }, { status: issue.status });
    const code = error instanceof Error ? error.message : "";
    if (code === "DAY_EXISTS" || (input.action === "OPEN" && await db.businessDay.findFirst({
      where: { OR: [{ activeYard: MAIN_YARD }, { dayKey: nairobiDateCode() }] }, select: { id: true },
    }))) return NextResponse.json({ error: "A yard session is already open or this Nairobi business date has already closed." }, { status: 409 });
    if (code === "FIELD_STOCK_OUTSTANDING") return NextResponse.json({ error: "Record a final field stock handback for every assigned worker before closing." }, { status: 409 });
    if (code === "DAY_CLOSED") return NextResponse.json({ error: "This day is already closed. Reload the operations page." }, { status: 409 });
    if (code === "EXCEPTION_NOTE") return NextResponse.json({ error: "Explain the closing exception for unresolved stock differences, missing cash counts, staff cash still held, or pending payment checks." }, { status: 409 });
    if (code === "CASH_LIMIT") return NextResponse.json({ error: "A cash balance exceeds the supported amount for closing." }, { status: 409 });
    throw error;
  }
}
