import type { Prisma } from "@prisma/client";
import { nairobiDateCode } from "@/lib/business-time";

export function isTodaySession(day: { dayKey: string } | null) {
  return day?.dayKey === nairobiDateCode();
}

export const MAIN_YARD = "MAIN";

export function activeBusinessDay(tx: Prisma.TransactionClient) {
  return tx.businessDay.findUnique({
    where: { activeYard: MAIN_YARD },
    select: { id: true, dayKey: true, referenceNo: true },
  });
}
