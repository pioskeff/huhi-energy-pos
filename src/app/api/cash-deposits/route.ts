import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { nairobiDateCode } from "@/lib/business-time";
import { db, writeTransaction } from "@/lib/db";
import { amountMinorSchema, mpesaReferenceSchema, requestFingerprint, reservePaymentReference, uniqueConflict } from "@/lib/payment-records";
import { parseNairobiDepositTime, workerCashTotals } from "@/lib/worker-cash";
import { activeBusinessDay } from "@/lib/active-business-day";

const schema = z.object({
  requestId: z.uuid(),
  amountMinor: amountMinorSchema,
  referenceCode: mpesaReferenceSchema,
  depositedAt: z.string(),
  destination: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(500),
  evidence: z.object({
    type: z.enum(["image/png", "image/jpeg"]),
    base64: z.string().max(1_398_104).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).optional(),
});

function evidenceBytes(input: z.infer<typeof schema>["evidence"]) {
  if (!input) return null;
  const bytes = Buffer.from(input.base64, "base64");
  const signature = input.type === "image/png" ? "89504e470d0a1a0a" : "ffd8ff";
  if (bytes.length > 1_048_576 || bytes.toString("base64") !== input.base64 ||
      !bytes.subarray(0, signature.length / 2).equals(Buffer.from(signature, "hex"))) {
    throw new Error("INVALID_EVIDENCE");
  }
  return bytes;
}

export async function POST(request: Request) {
  const worker = await getActiveSession();
  if (!worker) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the amount, reference, date, and optional image (PNG or JPEG up to 1 MB)." }, { status: 400 });
  const { requestId, depositedAt, evidence, ...fields } = parsed.data;
  const date = parseNairobiDepositTime(depositedAt);
  if (!date) return NextResponse.json({ error: "Enter a valid deposit date and time in Nairobi that has already occurred." }, { status: 400 });

  let bytes: Buffer | null;
  try {
    bytes = evidenceBytes(evidence);
  } catch {
    return NextResponse.json({ error: "Use a valid PNG or JPEG image up to 1 MB." }, { status: 400 });
  }
  const requestHash = requestFingerprint({
    ...fields, depositedAt, evidenceType: evidence?.type,
    evidenceHash: bytes ? createHash("sha256").update(bytes).digest("hex") : undefined,
  });

  async function previousDeposit() {
    const saved = await db.cashDeposit.findUnique({
      where: { requestId },
      select: { workerId: true, requestHash: true, referenceNo: true },
    });
    if (!saved) return null;
    if (saved.workerId !== worker?.id || saved.requestHash !== requestHash) {
      return NextResponse.json({ error: "This deposit was already submitted with different details." }, { status: 409 });
    }
    return NextResponse.json({ referenceNo: saved.referenceNo });
  }

  try {
    const previous = await previousDeposit();
    if (previous) return previous;
    const referenceNo = await writeTransaction(async tx => {
      await reservePaymentReference(tx, fields.referenceCode);
      const { cashDepositDestination } = await tx.businessSettings.findUniqueOrThrow({ where: { id: BUSINESS_SETTINGS_ID } });
      if (cashDepositDestination !== fields.destination) throw new Error("DEPOSIT_DESTINATION_CHANGED");
      const { outstandingMinor } = await workerCashTotals(worker.id, tx);
      if (fields.amountMinor > outstandingMinor) throw new Error("DEPOSIT_EXCEEDS_BALANCE");
      const day = await activeBusinessDay(tx);

      const deposit = await tx.cashDeposit.create({
        data: {
          ...fields, depositedAt: date, requestId, requestHash, workerId: worker.id,
          referenceNo: `DEP-${nairobiDateCode(date)}-${randomBytes(5).toString("hex").toUpperCase()}`,
          evidence: bytes ? new Uint8Array(bytes) : null, evidenceType: evidence?.type,
          businessDayId: day?.id,
        },
        select: { referenceNo: true },
      });
      return deposit.referenceNo;
    });
    return NextResponse.json({ referenceNo }, { status: 201 });
  } catch (error) {
    const previous = await previousDeposit();
    if (previous) return previous;
    const message = error instanceof Error ? error.message : "";
    if (message === "DEPOSIT_DESTINATION_CHANGED") return NextResponse.json({ error: "The owner changed the deposit destination. Reload and confirm the account used." }, { status: 409 });
    if (message === "DEPOSIT_EXCEEDS_BALANCE") return NextResponse.json({ error: "This deposit exceeds your outstanding cash. Ask the owner to review the balance." }, { status: 409 });
    if (message === "REFERENCE_ALREADY_USED" || uniqueConflict(error)) {
      return NextResponse.json({ error: "This M-Pesa reference has already been recorded." }, { status: 409 });
    }
    throw error;
  }
}
