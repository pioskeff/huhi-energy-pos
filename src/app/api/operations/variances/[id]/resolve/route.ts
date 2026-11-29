import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { needsCashResolutionNote } from "@/lib/day-summary";
import { db } from "@/lib/db";

const schema = z.object({ note: z.string().trim().max(500).default("") });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Only the owner can resolve cash discrepancies." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Limit the resolution note to 500 characters." }, { status: 400 });
  const { id } = await params;
  if (!parsed.data.note) {
    const issue = await db.cashVariance.findFirst({ where: { id, resolvedAt: null }, select: { actualMinor: true, explanation: true } });
    if (issue && needsCashResolutionNote(issue)) {
      return NextResponse.json({ error: "Explain how you resolved the missing or undocumented cash count." }, { status: 400 });
    }
  }
  const result = await db.cashVariance.updateMany({
    where: { id, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedById: owner.id, resolutionNote: parsed.data.note || null },
  });
  if (!result.count) return NextResponse.json({ error: "This discrepancy was already resolved or is unavailable." }, { status: 409 });
  return NextResponse.json({ resolved: true });
}
