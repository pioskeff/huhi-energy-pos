import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { MAX_MONEY_MINOR } from "@/lib/money";

export const amountMinorSchema = z.number().int().positive().max(MAX_MONEY_MINOR);
export const mpesaReferenceSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,24}$/);

export function requestFingerprint(data: object) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export function uniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function reservePaymentReference(tx: Prisma.TransactionClient, code: string) {
  // Taking the write lock first also serializes this check against other new payments and deposits.
  await tx.paymentReference.create({ data: { code } });
  const legacy = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM MpesaLog WHERE UPPER(TRIM(mpesaReceiptNo)) = ${code} LIMIT 1
  `;
  if (legacy.length) throw new Error("REFERENCE_ALREADY_USED");
}
