import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { countIssue, physicalCountSchema, savePhysicalCount } from "@/lib/physical-counts";

const schema = physicalCountSchema.extend({ requestId: z.uuid() });

export async function POST(request: Request) {
  const worker = await getActiveSession();
  if (!worker) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (worker.role === "WORKER") return NextResponse.json({ error: "Only the manager or owner can record physical stock counts." }, { status: 403 });
  const account = request.headers.get("X-Offline-Account");
  if (account && account !== worker.id) return NextResponse.json({ error: "Sign in with the account that created this record." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a whole number for each physical stock count." }, { status: 400 });
  const { requestId, notes, items } = parsed.data;
  const submitted = new Map(items.map(item => [item.productId, item]));
  if (submitted.size !== items.length) return NextResponse.json({ error: "Each SKU can appear only once." }, { status: 400 });
  const requestHash = requestFingerprint({ notes, items });
  async function existing() {
    const stockTake = await db.stockTake.findUnique({ where: { requestId }, select: { conductedBy: true, requestHash: true, auditCode: true, status: true } });
    if (!stockTake) return null;
    if (stockTake.conductedBy !== worker?.id || stockTake.requestHash !== requestHash) {
      return NextResponse.json({ error: "This submission was already used with different counts." }, { status: 409 });
    }
    return NextResponse.json({ stockTake: { auditCode: stockTake.auditCode, status: stockTake.status } });
  }
  try {
    const previous = await existing();
    if (previous) return previous;
    const stockTake = await writeTransaction(tx => savePhysicalCount(tx, { notes, items }, worker.id, { requestId, requestHash }));
    return NextResponse.json({ stockTake }, { status: 201 });
  } catch (error) {
    if (uniqueConflict(error)) {
      const previous = await existing();
      if (previous) return previous;
    }
    const issue = countIssue(error);
    if (issue) return NextResponse.json({ error: issue.error }, { status: issue.status });
    throw error;
  }
}
