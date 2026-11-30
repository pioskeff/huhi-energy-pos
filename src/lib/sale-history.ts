import type { Prisma, Role } from "@prisma/client";

export function saleVisibility({ id, role }: { id: string; role: Role }): Prisma.SaleWhereInput {
  if (role === "BOSS") return {};
  if (role === "MANAGER") return { OR: [{ workerId: id }, { worker: { role: "WORKER" } }] };
  return { workerId: id };
}

// Worker-facing history omits acquisition costs and owner-only inventory details.
export const saleHistoryItems = {
  select: {
    id: true, productId: true, itemType: true, quantity: true, unitPrice: true, subtotal: true, discountMinor: true,
    product: { select: { id: true, sizeKg: true, brand: { select: { name: true } } } },
  },
} satisfies Prisma.Sale$itemsArgs;
