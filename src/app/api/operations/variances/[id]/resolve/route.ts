import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";

const schema = z.object({ note: z.string().trim().min(1).max(500) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Only the owner can resolve cash discrepancies." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a resolution note." }, { status: 400 });
  const { id } = await params;
  const result = await db.cashVariance.updateMany({
    where: { id, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedById: owner.id, resolutionNote: parsed.data.note },
  });
  if (!result.count) return NextResponse.json({ error: "This discrepancy was already resolved or is unavailable." }, { status: 409 });
  return NextResponse.json({ resolved: true });
}
