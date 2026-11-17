import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

const checkoutSchema = z.object({
  clientId: z.string().min(1),
  items: z.array(z.object({
    productId: z.string().min(1),
    itemType: z.enum(["REFILL_SWAP", "OUTRIGHT_PURCHASE"]),
    quantity: z.number().int().min(1).max(99),
    expectedUnitPrice: z.number().int().positive(),
  })).min(1).max(50),
});

function receiptCode() {
  const now = new Date();
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `HUHI-${date}-${String(randomInt(0, 10000)).padStart(4, "0")}`;
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = checkoutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a client and at least one valid order item." }, { status: 400 });

  const quantities = new Map<string, number>();
  for (const item of parsed.data.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);

  try {
    const sale = await db.$transaction(async tx => {
      const client = await tx.client.findUnique({ where: { id: parsed.data.clientId } });
      if (!client) throw new Error("CLIENT_NOT_FOUND");
      const productIds = [...quantities.keys()];
      const products = await tx.gasProduct.findMany({ where: { id: { in: productIds }, brand: { isActive: true } }, include: { brand: true } });
      if (products.length !== productIds.length) throw new Error("PRODUCT_NOT_FOUND");
      const productMap = new Map(products.map(product => [product.id, product]));
      for (const [productId, quantity] of quantities) {
        const product = productMap.get(productId)!;
        if (product.fullQty - product.reservedQty < quantity) throw new Error("INSUFFICIENT_STOCK");
      }

      const lines = parsed.data.items.map(item => {
        const product = productMap.get(item.productId)!;
        const unitPrice = item.itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
        if (item.expectedUnitPrice !== unitPrice) throw new Error("PRICE_CHANGED");
        return { ...item, unitPrice, subtotal: unitPrice * item.quantity, brandName: product.brand.name, sizeKg: product.sizeKg };
      });
      const totalAmount = lines.reduce((sum, item) => sum + item.subtotal, 0);
      const receiptNo = receiptCode();
      const created = await tx.sale.create({
        data: {
          receiptNo, clientId: client.id, workerId: session.id, totalAmount,
          paymentMethod: "CASH", status: "COMPLETED", completedAt: new Date(),
          items: { create: lines.map(({ productId, itemType, quantity, unitPrice, subtotal }) => ({ productId, itemType, quantity, unitPrice, subtotal })) },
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
      return tx.sale.findUniqueOrThrow({ where: { id: created.id }, include: { client: true, items: { include: { product: { include: { brand: true } } } } } });
    });
    return NextResponse.json({ sale }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "CLIENT_NOT_FOUND") return NextResponse.json({ error: "Choose a registered client." }, { status: 404 });
    if (message === "PRODUCT_NOT_FOUND") return NextResponse.json({ error: "A selected product is no longer available." }, { status: 404 });
    if (message === "PRICE_CHANGED") return NextResponse.json({ error: "A catalog price changed after this POS was opened. Refresh the POS and review the new total before completing the sale." }, { status: 409 });
    if (message === "INSUFFICIENT_STOCK") return NextResponse.json({ error: "There is not enough full stock to complete this order." }, { status: 409 });
    throw error;
  }
}
