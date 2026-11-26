import type { Prisma } from "@prisma/client";

export const MAIN_YARD = "MAIN";

export function activeBusinessDay(tx: Prisma.TransactionClient) {
  return tx.businessDay.findUnique({
    where: { activeYard: MAIN_YARD },
    select: { id: true, dayKey: true, referenceNo: true },
  });
}
