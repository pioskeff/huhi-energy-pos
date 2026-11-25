import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { nairobiDateCode } from "@/lib/business-time";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { MAX_MONEY_MINOR } from "@/lib/money";
import { amountMinorSchema, mpesaReferenceSchema, requestFingerprint, reservePaymentReference, uniqueConflict } from "@/lib/payment-records";

const checkoutSchema = z.object({
  requestId: z.uuid(),
  clientId: z.string().min(1),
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
  items: z.array(z.object({
    productId: z.string().min(1),
    itemType: z.enum(["REFILL_SWAP", "OUTRIGHT_PURCHASE"]),
    quantity: z.number().int().min(1).max(99),
    expectedUnitPrice: z.number().int().positive(),
  })).min(1).max(50),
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
  const { requestId, clientId, items, payment } = parsed.data;
  const requestHash = requestFingerprint({ clientId, items, payment });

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
      const client = await tx.client.findUnique({ where: { id: clientId } });
      if (!client) throw new Error("CLIENT_NOT_FOUND");
      const productIds = [...quantities.keys()];
      const products = await tx.gasProduct.findMany({ where: { id: { in: productIds }, brand: { isActive: true } }, include: { brand: true } });
      if (products.length !== productIds.length) throw new Error("PRODUCT_NOT_FOUND");
      const productMap = new Map(products.map(product => [product.id, product]));
      for (const [productId, quantity] of quantities) {
        const product = productMap.get(productId)!;
        if (product.fullQty - product.reservedQty < quantity) throw new Error("INSUFFICIENT_STOCK");
      }

      const lines = items.map(item => {
        const product = productMap.get(item.productId)!;
        const unitPrice = item.itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
        if (item.expectedUnitPrice !== unitPrice) throw new Error("PRICE_CHANGED");
        return { ...item, unitPrice, subtotal: unitPrice * item.quantity, brandName: product.brand.name, sizeKg: product.sizeKg };
      });
      const totalAmount = lines.reduce((sum, item) => sum + item.subtotal, 0);
      const amountMinor = totalAmount * 100;
      if (amountMinor > MAX_MONEY_MINOR) throw new Error("ORDER_TOO_LARGE");
      if (payment.method === "CASH" && payment.receivedMinor < amountMinor) throw new Error("INSUFFICIENT_TENDER");
      if (payment.method === "MPESA_PAYBILL" && payment.receivedMinor !== amountMinor) throw new Error("PAYBILL_AMOUNT_MISMATCH");
      const { businessName, receiptContact, receiptAddress } = await tx.businessSettings.findUniqueOrThrow({ where: { id: BUSINESS_SETTINGS_ID } });
      const receiptNo = receiptCode();
      const created = await tx.sale.create({
        data: {
          receiptNo, clientId: client.id, workerId: session.id, totalAmount,
          paymentMethod: payment.method, status: "COMPLETED", completedAt: new Date(),
          items: { create: lines.map(({ productId, itemType, quantity, unitPrice, subtotal }) => ({ productId, itemType, quantity, unitPrice, subtotal })) },
        },
        select: { id: true, receiptNo: true },
      });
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
            items: lines.map(({ brandName, sizeKg, itemType, quantity, unitPrice, subtotal }) => ({
              brandName, sizeKg, itemType, quantity, unitPrice, subtotal,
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
    if (message === "CLIENT_NOT_FOUND") return NextResponse.json({ error: "Choose a registered client." }, { status: 404 });
    if (message === "PRODUCT_NOT_FOUND") return NextResponse.json({ error: "A selected product is no longer available." }, { status: 404 });
    if (message === "PRICE_CHANGED") return NextResponse.json({ error: "A catalog price changed after this POS was opened. Refresh the POS and review the new total before completing the sale." }, { status: 409 });
    if (message === "INSUFFICIENT_STOCK") return NextResponse.json({ error: "There is not enough full stock to complete this order." }, { status: 409 });
    if (message === "INSUFFICIENT_TENDER") return NextResponse.json({ error: "Cash received is below the order total." }, { status: 400 });
    if (message === "PAYBILL_AMOUNT_MISMATCH") return NextResponse.json({ error: "The Paybill payment must match the order total." }, { status: 400 });
    if (message === "ORDER_TOO_LARGE") return NextResponse.json({ error: "This order exceeds the supported total." }, { status: 400 });
    if (message === "REFERENCE_ALREADY_USED" || (payment.method === "MPESA_PAYBILL" && uniqueConflict(error))) {
      return NextResponse.json({ error: "This M-Pesa reference has already been recorded." }, { status: 409 });
    }
    throw error;
  }
}
