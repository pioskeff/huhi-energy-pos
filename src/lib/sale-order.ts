import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { MAX_MONEY_MINOR } from "@/lib/money";
import { requestFingerprint } from "@/lib/payment-records";

export const orderSchema = z.object({
  clientId: z.string().min(1).max(100),
  items: z.array(z.object({
    productId: z.string().min(1).max(100),
    itemType: z.enum(["REFILL_SWAP", "OUTRIGHT_PURCHASE"]),
    quantity: z.number().int().min(1).max(99),
    expectedUnitPrice: z.number().int().positive(),
  })).min(1).max(50),
});

export type SaleOrder = z.infer<typeof orderSchema>;

export const discountLinesSchema = z.array(orderSchema.shape.items.element.extend({
  brandName: z.string(),
  sizeKg: z.number().int().positive(),
}));

export async function loadSaleOrder(tx: Prisma.TransactionClient, { clientId, items }: SaleOrder) {
  const [client, products] = await Promise.all([
    tx.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } }),
    tx.gasProduct.findMany({
      where: { id: { in: [...new Set(items.map(item => item.productId))] }, brand: { isActive: true } },
      include: {
        brand: { select: { name: true } },
        priceChanges: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { id: true } },
      },
    }),
  ]);
  if (!client) throw new Error("CLIENT_NOT_FOUND");
  const productMap = new Map(products.map(product => [product.id, product]));
  const lines = items.map(item => {
    const product = productMap.get(item.productId);
    if (!product) throw new Error("PRODUCT_NOT_FOUND");
    const unitPrice = item.itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
    if (unitPrice !== item.expectedUnitPrice) throw new Error("PRICE_CHANGED");
    return {
      ...item, unitPrice, subtotal: unitPrice * item.quantity,
      brandName: product.brand.name, sizeKg: product.sizeKg,
      priceVersion: product.priceChanges[0]?.id ?? null,
    };
  });
  const subtotalMinor = lines.reduce((sum, item) => sum + item.subtotal * 100, 0);
  if (subtotalMinor > MAX_MONEY_MINOR) throw new Error("ORDER_TOO_LARGE");
  const orderHash = requestFingerprint({
    clientId,
    lines: lines.map(({ productId, itemType, unitPrice, quantity, sizeKg, priceVersion }) =>
      JSON.stringify([productId, itemType, unitPrice, quantity, sizeKg, priceVersion])).sort(),
  });
  return { client, productMap, lines, subtotalMinor, orderHash };
}

export function saleOrderError(code: string) {
  switch (code) {
    case "CLIENT_NOT_FOUND": return { status: 404, message: "Choose a registered client." };
    case "PRODUCT_NOT_FOUND": return { status: 409, message: "A selected product is no longer available." };
    case "PRICE_CHANGED": return { status: 409, message: "A catalog price changed. Refresh the POS and review the new total." };
    case "ORDER_TOO_LARGE": return { status: 400, message: "This order exceeds the supported total." };
    default: return null;
  }
}
