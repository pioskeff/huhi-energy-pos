import { z } from "zod";
import { activeBusinessDay, isTodaySession } from "@/lib/active-business-day";
import { requireRole } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { MAX_STOCK, recordStockMovement, stockIssue, stockReference } from "@/lib/stock-ledger";

const issueSchema = z.object({
  requestId: z.uuid(),
  dayId: z.string().min(1).max(100),
  workerId: z.string().min(1).max(100),
  items: z.array(z.object({
    productId: z.string().min(1).max(100),
    quantity: z.number().int().positive().max(MAX_STOCK),
  })).min(1).max(200),
});

export async function POST(request: Request) {
  const manager = await requireRole("MANAGER");
  if (!manager) return Response.json({ error: "Only a manager can issue field stock." }, { status: 403 });

  const parsed = issueSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Select a worker and enter whole cylinder quantities." }, { status: 400 });
  const { requestId, dayId, workerId, items } = parsed.data;
  if (new Set(items.map(item => item.productId)).size !== items.length) {
    return Response.json({ error: "Each SKU can appear only once." }, { status: 400 });
  }
  items.sort((a, b) => a.productId.localeCompare(b.productId));
  const requestHash = requestFingerprint({ dayId, workerId, items });

  async function previousIssue() {
    const issue = await db.fieldStockIssue.findUnique({
      where: { requestId }, select: { managerId: true, requestHash: true, referenceNo: true },
    });
    if (!issue) return null;
    if (issue.managerId !== manager?.id || issue.requestHash !== requestHash) {
      return Response.json({ error: "This stock issue ID was already used for a different request." }, { status: 409 });
    }
    return Response.json({ referenceNo: issue.referenceNo });
  }

  const previous = await previousIssue();
  if (previous) return previous;

  try {
    const result = await writeTransaction(async tx => {
      const day = await activeBusinessDay(tx);
      if (day?.id !== dayId) throw new Error("DAY_NOT_OPEN");
      if (!isTodaySession(day)) throw new Error("PREVIOUS_DAY_OPEN");
      if (await tx.fieldStockReturn.findUnique({ where: { dayId_workerId: { dayId, workerId } }, select: { requestId: true } })) {
        throw new Error("FIELD_ALREADY_RETURNED");
      }
      const worker = await tx.user.findFirst({
        where: { id: workerId, role: "WORKER", isActive: true }, select: { name: true },
      });
      if (!worker) throw new Error("WORKER_NOT_AVAILABLE");
      const products = await tx.gasProduct.count({
        where: { id: { in: items.map(item => item.productId) }, brand: { isActive: true } },
      });
      if (products !== items.length) throw new Error("PRODUCT_NOT_FOUND");

      const referenceNo = stockReference("ISSUE");
      await tx.fieldStockIssue.create({ data: { requestId, requestHash, referenceNo, dayId, workerId, managerId: manager.id, items } });
      for (const { productId, quantity } of items) {
        await recordStockMovement(tx, {
          productId, userId: manager.id, type: "FIELD_ISSUE", fullDelta: -quantity, emptyDelta: 0,
          referenceNo, notes: `Issued to ${worker.name}`,
        });
        await tx.fieldStockBalance.upsert({
          where: { dayId_workerId_productId: { dayId, workerId, productId } },
          create: { dayId, workerId, productId, issuedQty: quantity, fullQty: quantity },
          update: { issuedQty: { increment: quantity }, fullQty: { increment: quantity } },
        });
      }
      return { referenceNo };
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    const replay = await previousIssue();
    if (replay) return replay;
    const code = error instanceof Error ? error.message : "";
    if (code === "PREVIOUS_DAY_OPEN") return Response.json({ error: "Previous day still open. Close it and start today before issuing stock." }, { status: 409 });
    if (code === "DAY_NOT_OPEN") return Response.json({ error: "This yard session is no longer open. Refresh Daily Operations." }, { status: 409 });
    if (code === "FIELD_ALREADY_RETURNED") return Response.json({ error: "This worker already handed back stock for this session." }, { status: 409 });
    if (code === "WORKER_NOT_AVAILABLE") return Response.json({ error: "Select an active worker." }, { status: 409 });
    const message = stockIssue(error);
    if (message) return Response.json({ error: message }, { status: 409 });
    if (uniqueConflict(error)) return Response.json({ error: "Another stock update was saved at the same time. Retry this issue." }, { status: 409 });
    throw error;
  }
}
