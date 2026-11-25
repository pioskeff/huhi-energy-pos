import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getActiveSession();
  if (!session) return new Response(null, { status: 401 });
  const { id } = await params;
  const deposit = await db.cashDeposit.findFirst({
    where: { id, ...(session.role === "BOSS" ? {} : { workerId: session.id }) },
    select: { evidence: true, evidenceType: true },
  });
  if (!deposit?.evidence || !deposit.evidenceType) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(deposit.evidence).buffer, {
    headers: {
      "Content-Type": deposit.evidenceType,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
