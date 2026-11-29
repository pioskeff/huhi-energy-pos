import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";

const schema = z.object({
  fromStatus: z.enum(["RECORDED", "VERIFIED", "DISPUTED"]),
  status: z.enum(["VERIFIED", "DISPUTED", "VOIDED"]),
  reason: z.string().trim().max(500),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid deposit review." }, { status: 400 });
  const { fromStatus, status, reason } = parsed.data;
  if (fromStatus === status || (status === "VOIDED" && fromStatus !== "DISPUTED")) {
    return NextResponse.json({ error: "Dispute a deposit before voiding it." }, { status: 400 });
  }
  if (status !== "VERIFIED" && !reason) {
    return NextResponse.json({ error: "Enter a reason for disputing or voiding the deposit." }, { status: 400 });
  }
  const { id } = await params;
  const updated = await writeTransaction(async tx => {
    const result = await tx.cashDeposit.updateMany({ where: { id, status: fromStatus }, data: { status } });
    if (!result.count) return false;
    await tx.cashDepositReview.create({
      data: { depositId: id, reviewerId: owner.id, fromStatus, toStatus: status, reason: reason || null },
    });
    return true;
  });
  if (!updated) return NextResponse.json({ error: "This deposit has already changed. Refresh and check its status." }, { status: 409 });
  return NextResponse.json({ status });
}
