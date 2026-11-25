import type { Prisma } from "@prisma/client";

// Worker-facing history omits acquisition costs and owner-only inventory details.
export const saleHistoryItems = {
  select: {
    id: true, productId: true, itemType: true, quantity: true, unitPrice: true, subtotal: true, discountMinor: true,
    product: { select: { id: true, sizeKg: true, brand: { select: { name: true } } } },
  },
} satisfies Prisma.Sale$itemsArgs;
