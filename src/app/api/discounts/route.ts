import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { db, writeTransaction } from "@/lib/db";
import { calculateDiscount, discountError, discountStatusSelect } from "@/lib/discounts";
import { amountMinorSchema, requestFingerprint, uniqueConflict } from "@/lib/payment-records";
import { loadSaleOrder, orderSchema, saleOrderError } from "@/lib/sale-order";

const schema = orderSchema.extend({
  submissionId: z.uuid(),
  reason: z.string().trim().min(1).max(500),
  ownerRateMinor: amountMinorSchema.optional(),
});

export async function POST(request: Request) {
  const user = await getActiveSession();
  if (user?.role === "MANAGER") return NextResponse.json({ error: "Managers do not request sales discounts." }, { status: 403 });
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select a customer, add products and enter a discount reason." }, { status: 400 });
  const { submissionId, reason, clientId, items, ownerRateMinor } = parsed.data;
  if (new Set(items.map(item => JSON.stringify([item.productId, item.itemType]))).size !== items.length) {
    return NextResponse.json({ error: "Combine duplicate lines before requesting a discount." }, { status: 400 });
  }
  if (ownerRateMinor !== undefined && user.role !== "BOSS") {
    return NextResponse.json({ error: "Only the owner can set a discount rate." }, { status: 403 });
  }
  const submissionHash = requestFingerprint({ clientId, items, reason, ownerRateMinor });
  const findPrevious = () => db.discountRequest.findUnique({
    where: { submissionId, workerId: user.id, submissionHash }, select: discountStatusSelect,
  });
  const previous = await findPrevious();
  if (previous) return NextResponse.json({ quote: previous });
  try {
    const result = await writeTransaction(async tx => {
      if (user.role === "WORKER") {
        const { discountMinimumCylinders: minimum } = await tx.businessSettings.findUniqueOrThrow({
          where: { id: BUSINESS_SETTINGS_ID }, select: { discountMinimumCylinders: true },
        });
        if (minimum !== null && items.reduce((count, item) => count + item.quantity, 0) < minimum) {
          return { minimum };
        }
      }
      const { client, lines, subtotalMinor, orderHash } = await loadSaleOrder(tx, { clientId, items });
      const direct = ownerRateMinor === undefined ? null : calculateDiscount(lines, ownerRateMinor);
      const quote = await tx.discountRequest.create({
        data: {
          submissionId, submissionHash, reason, workerId: user.id, clientId, clientName: client.name,
          subtotalMinor, orderHash, weightKg: lines.reduce((sum, line) => sum + line.quantity * line.sizeKg, 0),
          lines: lines.map(({ productId, itemType, quantity, expectedUnitPrice, brandName, sizeKg }) => ({
            productId, itemType, quantity, expectedUnitPrice, brandName, sizeKg,
          })),
          ...(direct ? {
            status: "APPROVED", version: 1, rateMinor: ownerRateMinor, discountMinor: direct.discountMinor,
            decisions: { create: {
              actorId: user.id, status: "APPROVED", version: 1,
              rateMinor: ownerRateMinor, discountMinor: direct.discountMinor,
            } },
          } : {}),
        },
        select: discountStatusSelect,
      });
      return { quote };
    });
    if (!result.quote) {
      return NextResponse.json({ error: `Discount requests require at least ${result.minimum} cylinders per order.` }, { status: 400 });
    }
    return NextResponse.json({ quote: result.quote }, { status: 201 });
  } catch (error) {
    if (uniqueConflict(error)) {
      const quote = await findPrevious();
      if (quote) return NextResponse.json({ quote });
      return NextResponse.json({ error: "This discount request was already submitted." }, { status: 409 });
    }
    const issue = error instanceof Error && saleOrderError(error.message);
    if (issue) return NextResponse.json({ error: issue.message }, { status: issue.status });
    if (error instanceof Error && discountError(error.message)) return NextResponse.json({ error: discountError(error.message) }, { status: 400 });
    throw error;
  }
}
