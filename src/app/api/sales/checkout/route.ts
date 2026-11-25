import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { nairobiDateCode } from "@/lib/business-time";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { amountMinorSchema, mpesaReferenceSchema, requestFingerprint, reservePaymentReference, uniqueConflict } from "@/lib/payment-records";
import { calculateDiscount } from "@/lib/discounts";
import { loadSaleOrder, orderSchema, saleOrderError } from "@/lib/sale-order";

const checkoutSchema = orderSchema.extend({
  requestId: z.uuid(),
  discount: z.strictObject({
    id: z.string().min(1).max(100),
    version: z.number().int().positive().max(2_147_483_646),
  }).optional(),
  payment: z.discriminatedUnion("method", [
    z.object({ method: z.literal("CASH"), receivedMinor: amountMinorSchema }),
    z.object({
      method: z.literal("MPESA_PAYBILL"),
      receivedMinor: amountMinorSchema,
      referenceCode: mpesaReferenceSchema,
      source: z.enum(["BUSINESS", "CUSTOMER"]),
      payerPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,22}$/).or(z.literal("")).optional(),
      notes: z.string().trim().max(500).optional(),
    }),
  ]),
});

function receiptCode() {
  const date = nairobiDateCode();
  return `HUHI-${date}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

export async function POST(request: Request) {
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = checkoutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the customer, order items, and payment details." }, { status: 400 });
  const { requestId, clientId, items, payment, discount } = parsed.data;
  const requestHash = requestFingerprint({ clientId, items, payment, ...(discount ? { discount } : {}) });

  async function previousSale() {
    const saved = await db.salePayment.findUnique({
      where: { requestId },
      select: { requestHash: true, sale: { select: { id: true, receiptNo: true, workerId: true } } },
    });
    if (!saved) return null;
    if (saved.sale.workerId !== session?.id || saved.requestHash !== requestHash) {
      return NextResponse.json({ error: "This checkout was already submitted with different details." }, { status: 409 });
    }
    return NextResponse.json({ sale: { id: saved.sale.id, receiptNo: saved.sale.receiptNo } });
  }

  const quantities = new Map<string, number>();
  for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);

  try {
    const previous = await previousSale();
    if (previous) return previous;
    const sale = await db.$transaction(async tx => {
      if (payment.method === "MPESA_PAYBILL") await reservePaymentReference(tx, payment.referenceCode);
      const { client, productMap, lines, subtotalMinor, orderHash } = await loadSaleOrder(tx, { clientId, items });
      for (const [productId, quantity] of quantities) {
        const product = productMap.get(productId)!;
        if (product.fullQty - product.reservedQty < quantity) throw new Error("INSUFFICIENT_STOCK");
      }

      const approval = discount ? await tx.discountRequest.findFirst({
        where: {
          id: discount.id, version: discount.version, workerId: session.id, clientId,
          orderHash, status: "APPROVED", saleId: null,
        },
      }) : null;
      if (discount && !approval?.rateMinor) throw new Error("DISCOUNT_UNAVAILABLE");
      const appliedDiscount = approval?.rateMinor ? calculateDiscount(lines, approval.rateMinor) : null;
      const amountMinor = appliedDiscount?.payableMinor ?? subtotalMinor;
      const saleLines = lines.map(({ productId, itemType, quantity, unitPrice, subtotal }, index) => ({
        productId, itemType, quantity, unitPrice, subtotal,
        discountMinor: appliedDiscount?.lineDiscounts[index] ?? 0,
      }));
      if (payment.method === "CASH" && payment.receivedMinor < amountMinor) throw new Error("INSUFFICIENT_TENDER");
      if (payment.method === "MPESA_PAYBILL" && payment.receivedMinor !== amountMinor) throw new Error("PAYBILL_AMOUNT_MISMATCH");
      const { businessName, receiptContact, receiptAddress } = await tx.businessSettings.findUniqueOrThrow({ where: { id: BUSINESS_SETTINGS_ID } });
      const receiptNo = receiptCode();
      const created = await tx.sale.create({
        data: {
          receiptNo, clientId: client.id, workerId: session.id, totalAmount: subtotalMinor / 100,
          paymentMethod: payment.method, status: "COMPLETED", completedAt: new Date(),
          items: { create: saleLines },
        },
        select: { id: true, receiptNo: true },
      });
      if (approval && appliedDiscount) {
        const version = approval.version + 1;
        const claimed = await tx.discountRequest.updateMany({
          where: { id: approval.id, version: approval.version, status: "APPROVED", saleId: null },
          data: { saleId: created.id, status: "USED", version },
        });
        if (!claimed.count) throw new Error("DISCOUNT_UNAVAILABLE");
        await tx.discountDecision.create({
          data: {
            requestId: approval.id, actorId: session.id, status: "USED", version,
            rateMinor: approval.rateMinor, discountMinor: appliedDiscount.discountMinor,
          },
        });
      }
      await tx.salePayment.create({
        data: {
          saleId: created.id, requestId, requestHash, amountMinor,
          receivedMinor: payment.receivedMinor, changeMinor: payment.receivedMinor - amountMinor,
          ...(payment.method === "MPESA_PAYBILL" ? {
            referenceCode: payment.referenceCode, source: payment.source,
            payerPhone: payment.payerPhone || null, notes: payment.notes || null,
          } : {}),
          receiptSnapshot: {
            businessName, receiptContact, receiptAddress, clientName: client.name,
            items: lines.map(({ brandName, sizeKg, itemType, quantity, unitPrice, subtotal }, index) => ({
              brandName, sizeKg, itemType, quantity, unitPrice, subtotal, discountMinor: saleLines[index].discountMinor,
            })),
          },
        },
      });

      for (const [productId, quantity] of quantities) {
        const product = productMap.get(productId)!;
        const reserved = await tx.gasProduct.updateMany({ where: { id: productId, fullQty: product.fullQty, reservedQty: product.reservedQty }, data: { fullQty: { decrement: quantity } } });
        if (reserved.count !== 1) throw new Error("INSUFFICIENT_STOCK");
        const productLines = lines.filter(line => line.productId === productId);
        const refillQty = productLines.filter(line => line.itemType === "REFILL_SWAP").reduce((sum, line) => sum + line.quantity, 0);
        if (refillQty) await tx.gasProduct.update({ where: { id: productId }, data: { emptyQty: { increment: refillQty } } });
        const fullDelta = -quantity;
        const emptyDelta = refillQty;
        const type = refillQty === quantity ? "SALE_REFILL" : productLines.every(line => line.itemType === "OUTRIGHT_PURCHASE") ? "SALE_OUTRIGHT" : "SALE_REFILL";
        await tx.stockMovement.create({ data: { productId, userId: session.id, type, fullDelta, emptyDelta, referenceNo: receiptNo } });
      }
      return created;
    });
    return NextResponse.json({ sale }, { status: 201 });
  } catch (error) {
    const previous = await previousSale();
    if (previous) return previous;
    const message = error instanceof Error ? error.message : "";
    const orderIssue = saleOrderError(message);
    if (orderIssue) return NextResponse.json({ error: orderIssue.message }, { status: orderIssue.status });
    if (message === "DISCOUNT_UNAVAILABLE") return NextResponse.json({ error: "This approval no longer matches the order. Return to the cart and check its discount status." }, { status: 409 });
    if (message === "INSUFFICIENT_STOCK") return NextResponse.json({ error: "There is not enough full stock to complete this order." }, { status: 409 });
    if (message === "INSUFFICIENT_TENDER") return NextResponse.json({ error: "Cash received is below the order total." }, { status: 400 });
    if (message === "PAYBILL_AMOUNT_MISMATCH") return NextResponse.json({ error: "The Paybill payment must match the order total." }, { status: 400 });
    if (message === "REFERENCE_ALREADY_USED" || (payment.method === "MPESA_PAYBILL" && uniqueConflict(error))) {
      return NextResponse.json({ error: "This M-Pesa reference has already been recorded." }, { status: 409 });
    }
    throw error;
  }
}
