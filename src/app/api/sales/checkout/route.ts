import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { nairobiDateCode } from "@/lib/business-time";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { amountMinorSchema, mpesaReferenceSchema, requestFingerprint, reservePaymentReference, uniqueConflict } from "@/lib/payment-records";
import { calculateDiscount } from "@/lib/discounts";
import { loadSaleOrder, orderSchema, saleOrderError } from "@/lib/sale-order";
import { recordStockMovement, stockIssue } from "@/lib/stock-ledger";
import { activeBusinessDay, isTodaySession, MAIN_YARD } from "@/lib/active-business-day";

const checkoutSchema = orderSchema.extend({
  requestId: z.uuid(),
  offlineDayId: z.string().min(1).max(100).optional(),
  emptyReturns: z.array(z.object({
    productId: z.string().min(1).max(100), quantity: z.number().int().positive().max(4950),
  })).max(50).optional(),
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

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  const parsed = z.uuid().safeParse(new URL(request.url).searchParams.get("requestId"));
  if (!parsed.success) return NextResponse.json({ error: "Invalid checkout ID." }, { status: 400, headers });
  const saved = await db.salePayment.findFirst({
    where: { requestId: parsed.data, sale: { workerId: session.id } },
    select: { sale: { select: { id: true, receiptNo: true } } },
  });
  return NextResponse.json({ sale: saved?.sale ?? null }, { headers });
}

export async function POST(request: Request) {
  const session = await getActiveSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const accountId = request.headers.get("X-Checkout-Account");
  if (accountId && accountId !== session.id) {
    return NextResponse.json({ error: "The signed-in account changed. Reopen the POS under the original account." }, { status: 403 });
  }
  const parsed = checkoutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the customer, order items, and payment details." }, { status: 400 });
  const { requestId, clientId, items, payment, discount, emptyReturns, offlineDayId } = parsed.data;
  if (offlineDayId && payment.method !== "CASH") return NextResponse.json({ error: "Paybill verification requires an online checkout." }, { status: 400 });
  const requestHash = requestFingerprint({ clientId, items, payment, ...(offlineDayId ? { offlineDayId } : {}), ...(discount ? { discount } : {}), ...(emptyReturns ? { emptyReturns } : {}) });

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
    const sale = await writeTransaction(async tx => {
      if (payment.method === "MPESA_PAYBILL") await reservePaymentReference(tx, payment.referenceCode);
      const { client, productMap, lines, subtotalMinor, orderHash } = await loadSaleOrder(tx, { clientId, items });
      const refillQuantity = lines.reduce((sum, line) => sum + (line.itemType === "REFILL_SWAP" ? line.quantity : 0), 0);
      const returns = emptyReturns ?? [];
      if ((refillQuantity > 0 && !emptyReturns) || new Set(returns.map(line => line.productId)).size !== returns.length ||
          returns.reduce((sum, line) => sum + line.quantity, 0) > refillQuantity) throw new Error("EMPTY_RETURNS_INVALID");
      if (returns.length && await tx.gasProduct.count({
        where: { id: { in: returns.map(line => line.productId) }, brand: { isActive: true } },
      }) !== returns.length) throw new Error("PRODUCT_NOT_FOUND");
      const day = await activeBusinessDay(tx);
      if (offlineDayId && day?.id !== offlineDayId) throw new Error("OFFLINE_DAY_CHANGED");
      const fieldDay = session.role === "WORKER" ? day : null;
      if (!day) throw new Error("DAY_NOT_OPEN");
      if (!isTodaySession(day)) throw new Error("PREVIOUS_DAY_OPEN");
      const active = await tx.businessDay.updateMany({ where: { id: day.id, activeYard: MAIN_YARD }, data: { activeYard: MAIN_YARD } });
      if (!active.count) throw new Error(offlineDayId ? "OFFLINE_DAY_CHANGED" : "DAY_NOT_OPEN");
      if (fieldDay && await tx.fieldStockReturn.findUnique({
        where: { dayId_workerId: { dayId: fieldDay.id, workerId: session.id } }, select: { requestId: true },
      })) throw new Error("FIELD_ALREADY_RETURNED");
      for (const [productId, quantity] of quantities) {
        if (fieldDay) {
          const stock = await tx.fieldStockBalance.updateMany({
            where: { dayId: fieldDay.id, workerId: session.id, productId, fullQty: { gte: quantity } },
            data: { fullQty: { decrement: quantity } },
          });
          if (!stock.count) throw new Error("INSUFFICIENT_FIELD_STOCK");
          continue;
        }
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
      const saleLines = lines.map(({ productId, itemType, quantity, unitPrice, subtotal }, index) => {
        const product = productMap.get(productId)!;
        return {
          productId, itemType, quantity, unitPrice, subtotal,
          discountMinor: appliedDiscount?.lineDiscounts[index] ?? 0,
          unitCostMinor: itemType === "REFILL_SWAP" ? product.refillCostMinor : product.outrightCostMinor,
          costEstimated: product.costEstimated,
        };
      });
      if (payment.method === "CASH" && payment.receivedMinor < amountMinor) throw new Error("INSUFFICIENT_TENDER");
      if (payment.method === "MPESA_PAYBILL" && payment.receivedMinor !== amountMinor) throw new Error("PAYBILL_AMOUNT_MISMATCH");
      const { businessName, receiptContact, receiptAddress } = await tx.businessSettings.findUniqueOrThrow({ where: { id: BUSINESS_SETTINGS_ID } });
      const receiptNo = receiptCode();
      const created = await tx.sale.create({
        data: {
          receiptNo, clientId: client.id, workerId: session.id, totalAmount: subtotalMinor / 100,
          paymentMethod: payment.method, status: "COMPLETED", completedAt: new Date(),
          businessDayId: day?.id,
          ...(fieldDay ? { fieldEmptyReturns: returns } : {}),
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

      if (fieldDay) {
        for (const { productId, quantity } of returns) {
          const keys = { dayId: fieldDay.id, workerId: session.id, productId };
          await tx.fieldStockBalance.upsert({
            where: { dayId_workerId_productId: keys },
            create: { ...keys, emptyQty: quantity },
            update: { emptyQty: { increment: quantity } },
          });
        }
        return created;
      }
      for (const [productId, quantity] of quantities) {
        const productLines = lines.filter(line => line.productId === productId);
        const refillQty = productLines.filter(line => line.itemType === "REFILL_SWAP").reduce((sum, line) => sum + line.quantity, 0);
        const base = { productId, userId: session.id, referenceNo: receiptNo, emptyDelta: 0 };
        await recordStockMovement(tx, { ...base, type: "SALE_REFILL", fullDelta: -refillQty });
        await recordStockMovement(tx, { ...base, type: "SALE_OUTRIGHT", fullDelta: -(quantity - refillQty) });
      }
      for (const { productId, quantity } of returns) {
        await recordStockMovement(tx, {
          productId, userId: session.id, referenceNo: receiptNo,
          type: "SALE_EMPTY_RETURN", fullDelta: 0, emptyDelta: quantity,
        });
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
    if (message === "OFFLINE_DAY_CHANGED") return NextResponse.json({ error: "The yard session changed before this sale synced. Reconcile the cash and stock with the manager." }, { status: 409 });
    if (message === "PREVIOUS_DAY_OPEN") return NextResponse.json({ error: "Previous day still open. Ask the manager to close it and start today before recording sales." }, { status: 409 });
    if (message === "DAY_NOT_OPEN") return NextResponse.json({ error: "Waiting for the manager to open the day." }, { status: 409 });
    if (message === "FIELD_ALREADY_RETURNED") return NextResponse.json({ error: "Your final stock handback is already recorded for this session." }, { status: 409 });
    if (message === "INSUFFICIENT_FIELD_STOCK") return NextResponse.json({ error: "This order exceeds your assigned field stock. Ask the manager for a top-up." }, { status: 409 });
    if (message === "INSUFFICIENT_STOCK") return NextResponse.json({ error: "There is not enough full stock to complete this order." }, { status: 409 });
    if (message === "EMPTY_RETURNS_INVALID") return NextResponse.json({ error: "Confirm the actual empty shells by brand and size. Their quantity cannot exceed the refills sold." }, { status: 400 });
    if (message === "INSUFFICIENT_TENDER") return NextResponse.json({ error: "Cash received is below the order total." }, { status: 400 });
    if (message === "PAYBILL_AMOUNT_MISMATCH") return NextResponse.json({ error: "The Paybill payment must match the order total." }, { status: 400 });
    if (message === "REFERENCE_ALREADY_USED" || (payment.method === "MPESA_PAYBILL" && uniqueConflict(error))) {
      return NextResponse.json({ error: "This M-Pesa reference has already been recorded." }, { status: 409 });
    }
    const movementIssue = stockIssue(error);
    if (movementIssue) return NextResponse.json({ error: movementIssue }, { status: 409 });
    throw error;
  }
}
