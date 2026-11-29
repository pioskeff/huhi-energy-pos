import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";
import { calculateDiscount, discountError, discountStatusSelect, isCurrentDiscount } from "@/lib/discounts";
import { amountMinorSchema } from "@/lib/payment-records";
import { discountLinesSchema } from "@/lib/sale-order";

const version = z.number().int().min(0).max(2_147_483_646);
const schema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("APPROVED"), version, rateMinor: amountMinorSchema, note: z.string().trim().max(500) }),
  z.strictObject({ status: z.literal("REJECTED"), version, note: z.string().trim().min(1).max(500) }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Only the owner can decide discount requests." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a positive rate or a reason for rejecting the request." }, { status: 400 });
  const input = parsed.data;
  const { id } = await params;
  try {
    const quote = await writeTransaction(async tx => {
      const current = await tx.discountRequest.findUnique({ where: { id } });
      if (!current || (current.status !== "PENDING" && current.status !== "APPROVED") || current.version !== input.version) {
        throw new Error("DISCOUNT_CHANGED");
      }
      const nextVersion = current.version + 1;
      const rateMinor = input.status === "APPROVED" ? input.rateMinor : null;
      if (input.status === "APPROVED" && !(await isCurrentDiscount(tx, current))) {
        throw new Error("DISCOUNT_ORDER_CHANGED");
      }
      const discountMinor = rateMinor === null ? null : calculateDiscount(discountLinesSchema.parse(current.lines), rateMinor).discountMinor;
      const updated = await tx.discountRequest.updateMany({
        where: { id, status: current.status, version: current.version, saleId: null },
        data: { status: input.status, version: nextVersion, rateMinor, discountMinor },
      });
      if (!updated.count) throw new Error("DISCOUNT_CHANGED");
      await tx.discountDecision.create({
        data: {
          requestId: id, actorId: owner.id, version: nextVersion,
          status: input.status, rateMinor, discountMinor, note: input.note || null,
        },
      });
      return tx.discountRequest.findUniqueOrThrow({ where: { id }, select: discountStatusSelect });
    });
    return NextResponse.json({ quote });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "DISCOUNT_CHANGED") return NextResponse.json({ error: "This request changed. Refresh before reviewing it again." }, { status: 409 });
    if (code === "DISCOUNT_ORDER_CHANGED") return NextResponse.json({ error: "The order prices or products changed. Ask for a new request." }, { status: 409 });
    const validationError = discountError(code);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    throw error;
  }
}
