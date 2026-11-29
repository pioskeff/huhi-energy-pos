import { z } from "zod";
import { getActiveSession } from "@/lib/auth";
import { writeTransaction } from "@/lib/db";
import { allowRecovery, issuePasswordReset, recoveryRequestIsJson, recoveryTarget } from "@/lib/password-recovery";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), workerId: recoveryTarget }),
  z.object({ action: z.literal("permission"), workerId: recoveryTarget, enabled: z.boolean() }),
]);

export async function POST(request: Request) {
  if (!recoveryRequestIsJson(request)) return Response.json({ error: "Use the staff recovery form." }, { status: 415 });
  const actor = await getActiveSession();
  if (!actor || (actor.role !== "BOSS" && !actor.canSendStaffResets)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Select an active worker." }, { status: 400 });
  const { workerId } = parsed.data;
  if (parsed.data.action === "permission") {
    if (actor.role !== "BOSS") return Response.json({ error: "Only the owner can manage recovery permissions." }, { status: 403 });
    const enabled = parsed.data.enabled;
    const valid = await writeTransaction(async tx => {
      const owner = await tx.user.findFirst({ where: { id: actor.id, role: "BOSS", isActive: true }, select: { id: true } });
      if (!owner) return false;
      const target = await tx.user.updateMany({ where: { id: workerId, isActive: true, role: "WORKER", canSendStaffResets: !enabled }, data: { canSendStaffResets: enabled } });
      if (target.count) await tx.staffRecoveryChange.create({ data: { userId: workerId, ownerId: actor.id, enabled } });
      return target.count > 0 || !!await tx.user.findFirst({ where: { id: workerId, isActive: true, role: "WORKER", canSendStaffResets: enabled }, select: { id: true } });
    });
    return valid ? Response.json({ message: "Recovery permission saved." }) : Response.json({ error: "Worker unavailable." }, { status: 404 });
  }

  if (!await allowRecovery("staff-source", actor.id, 12)) return Response.json({ error: "Too many requests. Try again later." }, { status: 429 });
  const outcome = await issuePasswordReset({ workerId, issuerId: actor.id });
  if (outcome === "sent") return Response.json({ message: "Reset link emailed to the worker." });
  const failures = {
    missing: [404, "Worker unavailable."], forbidden: [403, "Forbidden."], limited: [429, "Too many requests. Try again later."],
    unavailable: [503, "Password recovery email needs to be configured."], failed: [502, "Email delivery could not be confirmed."],
  } as const;
  const [status, error] = failures[outcome];
  return Response.json({ error }, { status });
}
