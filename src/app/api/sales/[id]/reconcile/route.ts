import { NextResponse } from "next/server";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const { id } = await params;
  const result = await db.salePayment.updateMany({
    where: { saleId: id, source: "CUSTOMER", reconciledAt: null, sale: { status: "COMPLETED", paymentMethod: "MPESA_PAYBILL" } },
    data: { reconciledAt: new Date(), reconciledById: owner.id },
  });
  if (!result.count) {
    return NextResponse.json({ error: "This payment has already been reconciled or does not need review." }, { status: 409 });
  }
  return NextResponse.json({ reconciled: true });
}
