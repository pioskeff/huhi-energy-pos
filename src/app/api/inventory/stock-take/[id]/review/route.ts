import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";
import { recordStockMovement, stockIssue } from "@/lib/stock-ledger";

const schema = z.object({ status: z.enum(["APPROVED", "REJECTED"]), note: z.string().trim().max(500).default("") });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Only the owner can review stock variances." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select a decision and limit notes to 500 characters." }, { status: 400 });
  const { status, note } = parsed.data;
  if (status === "REJECTED" && !note) return NextResponse.json({ error: "Enter a reason for rejecting the count." }, { status: 400 });
  const { id } = await params;
  try {
    await writeTransaction(async tx => {
      const review = await tx.stockTake.updateMany({
        where: { id, status: "PENDING" },
        data: { status, reviewedById: owner.id, reviewedAt: new Date(), reviewNote: note || null },
      });
      if (!review.count) throw new Error("COUNT_REVIEWED");
      if (status === "REJECTED") return;
      const audit = await tx.stockTake.findUniqueOrThrow({ where: { id }, include: {
        items: { include: { product: { select: { stockVersion: true, brand: { select: { isActive: true } } } } } },
      } });
      for (const item of audit.items) {
        if (!item.varianceFull && !item.varianceEmpty) continue;
        if (item.expectedVersion !== item.product.stockVersion || !item.product.brand.isActive) throw new Error("COUNT_STALE");
        await recordStockMovement(tx, {
          productId: item.productId, userId: owner.id, type: "STOCK_TAKE_VARIANCE", referenceNo: audit.auditCode,
          fullDelta: item.varianceFull, emptyDelta: item.varianceEmpty, notes: note || audit.notes,
        });
      }
    });
    return NextResponse.json({ status });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "COUNT_REVIEWED") return NextResponse.json({ error: "This count was already reviewed. Refresh the page." }, { status: 409 });
    if (code === "COUNT_STALE") return NextResponse.json({ error: "A counted SKU changed after submission. Reject this count and ask for a fresh one." }, { status: 409 });
    const issue = stockIssue(error);
    if (issue) return NextResponse.json({ error: issue }, { status: 409 });
    throw error;
  }
}
