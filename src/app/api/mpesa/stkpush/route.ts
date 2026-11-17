import { randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasDarajaCredentials, initiateStkPush } from "@/lib/daraja";
import { normalizeKenyanPhone } from "@/lib/phone";

const bodySchema = z.object({
  clientId: z.string().min(1),
  phone: z.string().min(8).max(20),
  items: z.array(z.object({ productId: z.string().min(1), itemType: z.enum(["REFILL_SWAP", "OUTRIGHT_PURCHASE"]), quantity: z.number().int().min(1).max(99), expectedUnitPrice: z.number().int().positive() })).min(1).max(50),
});

function receiptNo() {
  const now = new Date();
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `HUHI-${date}-${String(randomInt(0, 10000)).padStart(4, "0")}`;
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (process.env.DARAJA_ENV === "production") {
    return NextResponse.json({ error: "Live M-Pesa checkout is disabled until HUHI confirms its merchant shortcode and settlement setup." }, { status: 503 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a client, a Kenyan phone number, and at least one order item." }, { status: 400 });
  let phone: string;
  try { phone = normalizeKenyanPhone(parsed.data.phone); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid Kenyan phone number." }, { status: 400 }); }

  const quantities = new Map<string, number>();
  parsed.data.items.forEach(item => quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity));
  let sale: { id: string; receiptNo: string; totalAmount: number };
  try {
    sale = await db.$transaction(async tx => {
      const client = await tx.client.findUnique({ where: { id: parsed.data.clientId } });
      if (!client) throw new Error("CLIENT_NOT_FOUND");
      const products = await tx.gasProduct.findMany({ where: { id: { in: [...quantities.keys()] }, brand: { isActive: true } } });
      if (products.length !== quantities.size) throw new Error("PRODUCT_NOT_FOUND");
      const byId = new Map(products.map(product => [product.id, product]));
      for (const [productId, quantity] of quantities) {
        const product = byId.get(productId);
        if (!product || product.fullQty - product.reservedQty < quantity) throw new Error("INSUFFICIENT_STOCK");
      }
      const items = parsed.data.items.map(item => {
        const product = byId.get(item.productId)!;
        const unitPrice = item.itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
        if (item.expectedUnitPrice !== unitPrice) throw new Error("PRICE_CHANGED");
        return { ...item, unitPrice, subtotal: unitPrice * item.quantity };
      });
      const created = await tx.sale.create({
        data: {
          receiptNo: receiptNo(), clientId: client.id, workerId: session.id,
          totalAmount: items.reduce((sum, item) => sum + item.subtotal, 0), paymentMethod: "MPESA_STK", status: "PENDING_STK",
          items: { create: items.map(({ productId, itemType, quantity, unitPrice, subtotal }) => ({ productId, itemType, quantity, unitPrice, subtotal })) },
        },
        select: { id: true, receiptNo: true, totalAmount: true },
      });
      for (const [productId, quantity] of quantities) {
        const product = byId.get(productId)!;
        const reservation = await tx.gasProduct.updateMany({
          where: { id: productId, fullQty: product.fullQty, reservedQty: product.reservedQty },
          data: { reservedQty: { increment: quantity } },
        });
        if (reservation.count !== 1) throw new Error("STOCK_CHANGED");
      }
      return created;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "CLIENT_NOT_FOUND") return NextResponse.json({ error: "Choose a registered client." }, { status: 404 });
    if (message === "PRODUCT_NOT_FOUND") return NextResponse.json({ error: "A selected product is no longer available." }, { status: 404 });
    if (message === "INSUFFICIENT_STOCK") return NextResponse.json({ error: "There is not enough full stock to request this payment." }, { status: 409 });
    if (message === "PRICE_CHANGED") return NextResponse.json({ error: "A catalog price changed after this POS was opened. Refresh the POS and review the new total before requesting payment." }, { status: 409 });
    if (message === "STOCK_CHANGED") return NextResponse.json({ error: "Stock changed while this order was being created. Refresh and try again." }, { status: 409 });
    throw error;
  }

  if (!hasDarajaCredentials()) {
    if (process.env.DARAJA_ENV === "production") {
      await db.$transaction(async tx => {
        const pending = await tx.sale.findUnique({ where: { id: sale.id }, include: { items: true } });
        if (pending?.status === "PENDING_STK") {
          const reserved = new Map<string, number>();
          for (const item of pending.items) reserved.set(item.productId, (reserved.get(item.productId) ?? 0) + item.quantity);
          for (const [productId, quantity] of reserved) await tx.gasProduct.updateMany({ where: { id: productId, reservedQty: { gte: quantity } }, data: { reservedQty: { decrement: quantity } } });
          await tx.sale.update({ where: { id: sale.id }, data: { status: "FAILED", cancelReason: "Production Daraja credentials are not configured." } });
        }
      });
      return NextResponse.json({ error: "Daraja is not configured." }, { status: 503 });
    }
    const suffix = randomUUID();
    await db.mpesaLog.create({ data: { saleId: sale.id, merchantRequestId: `LOCAL-MER-${suffix}`, checkoutRequestId: `LOCAL-CO-${suffix}`, phoneNumber: phone, resultDesc: "Local sandbox simulation; no M-Pesa funds were moved." } });
    return NextResponse.json({ saleId: sale.id, receiptNo: sale.receiptNo, checkoutRequestId: `LOCAL-CO-${suffix}`, mode: "local-sandbox", message: "Local sandbox order created. Simulate success or cancellation to finish this test." }, { status: 201 });
  }

  try {
    const response = await initiateStkPush({ phone, amount: sale.totalAmount, accountReference: sale.receiptNo, description: "HUHI LPG order" });
    await db.mpesaLog.create({ data: { saleId: sale.id, merchantRequestId: response.merchantRequestId, checkoutRequestId: response.checkoutRequestId, phoneNumber: phone, resultDesc: response.responseDescription ?? "STK prompt accepted." } });
    return NextResponse.json({ saleId: sale.id, receiptNo: sale.receiptNo, checkoutRequestId: response.checkoutRequestId, mode: "daraja-sandbox", message: response.customerMessage ?? "STK prompt request accepted." }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daraja could not start the payment.";
    await db.$transaction(async tx => {
      const pending = await tx.sale.findUnique({ where: { id: sale.id }, include: { items: true } });
      if (pending?.status === "PENDING_STK") {
        const released = new Map<string, number>();
        for (const item of pending.items) released.set(item.productId, (released.get(item.productId) ?? 0) + item.quantity);
        for (const [productId, quantity] of released) await tx.gasProduct.updateMany({ where: { id: productId, reservedQty: { gte: quantity } }, data: { reservedQty: { decrement: quantity } } });
        await tx.sale.update({ where: { id: sale.id }, data: { status: "FAILED", cancelReason: message.slice(0, 180) } });
      }
    });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
