import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { applyStkResult } from "@/lib/mpesa-settlement";

const schema = z.object({ saleId: z.string().min(1), outcome: z.enum(["success", "cancel"]) });

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || process.env.DARAJA_ENV === "production") {
    return NextResponse.json({ error: "Sandbox simulation is disabled." }, { status: 404 });
  }
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a test outcome." }, { status: 400 });
  const log = await db.mpesaLog.findFirst({ where: { saleId: parsed.data.saleId, sale: { is: { workerId: session.id } }, checkoutRequestId: { startsWith: "LOCAL-CO-" } } });
  if (!log) return NextResponse.json({ error: "Local sandbox order not found." }, { status: 404 });
  const success = parsed.data.outcome === "success";
  const result = await applyStkResult({
    checkoutRequestId: log.checkoutRequestId,
    resultCode: success ? 0 : 1032,
    resultDesc: success ? "Sandbox: customer PIN accepted." : "Sandbox: customer cancelled the request.",
    ...(success ? { receiptNo: `SIM${Date.now().toString().slice(-7)}${randomInt(0, 10)}` } : {}),
    raw: { simulator: true, outcome: parsed.data.outcome, simulatedAt: new Date().toISOString() },
  });
  return NextResponse.json({ result, message: "Local simulation only. No M-Pesa prompt or funds movement occurred." });
}
