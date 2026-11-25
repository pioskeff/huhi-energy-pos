import type { Prisma } from "@prisma/client";
import { discountLinesSchema, loadSaleOrder, saleOrderError } from "@/lib/sale-order";

type WeightedLine = { quantity: number; sizeKg: number; expectedUnitPrice: number };

export function calculateDiscount(lines: WeightedLine[], rateMinor: number) {
  if (!Number.isSafeInteger(rateMinor) || rateMinor < 1 || !lines.length) throw new Error("INVALID_DISCOUNT_RATE");
  const lineDiscounts = lines.map(line => {
    const weight = line.quantity * line.sizeKg;
    const amount = weight * rateMinor;
    if (!Number.isSafeInteger(weight) || weight < 1 || !Number.isSafeInteger(amount) ||
        amount > line.expectedUnitPrice * line.quantity * 100) {
      throw new Error("DISCOUNT_EXCEEDS_LINE");
    }
    return amount;
  });
  const subtotalMinor = lines.reduce((sum, line) => sum + line.expectedUnitPrice * line.quantity * 100, 0);
  const discountMinor = lineDiscounts.reduce((sum, value) => sum + value, 0);
  if (discountMinor >= subtotalMinor) throw new Error("DISCOUNT_ZERO_TOTAL");
  return { discountMinor, lineDiscounts, payableMinor: subtotalMinor - discountMinor };
}

export function discountError(code: string) {
  if (code === "INVALID_DISCOUNT_RATE") return "Enter a positive rate per kilogram.";
  if (code === "DISCOUNT_EXCEEDS_LINE") return "That rate exceeds the value of at least one order line.";
  if (code === "DISCOUNT_ZERO_TOTAL") return "The order must retain a positive payable total.";
  return null;
}

export async function isCurrentDiscount(tx: Prisma.TransactionClient, request: {
  clientId: string; orderHash: string; lines: Prisma.JsonValue;
}) {
  const lines = discountLinesSchema.safeParse(request.lines);
  if (!lines.success) return false;
  try {
    const { orderHash } = await loadSaleOrder(tx, { clientId: request.clientId, items: lines.data });
    return orderHash === request.orderHash;
  } catch (error) {
    if (error instanceof Error && saleOrderError(error.message)) return false;
    throw error;
  }
}

export const discountStatusSelect = {
  id: true, status: true, version: true, rateMinor: true, discountMinor: true,
  subtotalMinor: true, weightKg: true,
} satisfies Prisma.DiscountRequestSelect;

export type DiscountQuote = Prisma.DiscountRequestGetPayload<{ select: typeof discountStatusSelect }>;
