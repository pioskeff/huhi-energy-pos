import { NextResponse } from "next/server";
import { getActiveSession } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { discountStatusSelect, isCurrentDiscount } from "@/lib/discounts";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const user = await getActiveSession();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await params;
  const record = await db.discountRequest.findFirst({
    where: { id, workerId: user.id },
    select: { ...discountStatusSelect, clientId: true, orderHash: true, lines: true },
  });
  if (!record) return NextResponse.json({ error: "Discount request not found." }, { status: 404 });
  const { clientId, orderHash, lines, ...quote } = record;
  if ((quote.status === "APPROVED" || quote.status === "PENDING") &&
      !(await isCurrentDiscount(db, { clientId, orderHash, lines }))) {
    quote.status = "INVALIDATED";
  }
  return NextResponse.json({ quote });
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await getActiveSession();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await params;
  await writeTransaction(async tx => {
    const current = await tx.discountRequest.findFirst({
      where: { id, workerId: user.id, status: { in: ["PENDING", "APPROVED"] } },
      select: { version: true, rateMinor: true, discountMinor: true },
    });
    if (!current) return;
    const version = current.version + 1;
    const updated = await tx.discountRequest.updateMany({
      where: { id, workerId: user.id, version: current.version },
      data: { status: "INVALIDATED", version },
    });
    if (!updated.count) throw new Error("Discount changed while being withdrawn. Retry withdrawal.");
    await tx.discountDecision.create({
      data: {
        requestId: id, actorId: user.id, version, status: "INVALIDATED",
        rateMinor: current.rateMinor, discountMinor: current.discountMinor,
        note: "Order changed or request withdrawn.",
      },
    });
  });
  return new Response(null, { status: 204 });
}
