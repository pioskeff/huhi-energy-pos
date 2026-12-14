import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";
import { requireActiveOwner } from "@/lib/auth";
import { db, writeTransaction } from "@/lib/db";
import { activeBusinessDay } from "@/lib/active-business-day";
import { allowRecovery, issuePasswordReset, newPassword, recoveryEmail, recoveryMailSettings, recoveryRequestIsJson } from "@/lib/password-recovery";
import { uniqueConflict } from "@/lib/payment-records";
import { normalizeKenyanPhone } from "@/lib/phone";

const details = z.object({
  name: z.string().trim().min(1).max(100), email: recoveryEmail,
  phone: z.string().trim().min(8).max(30),
});
const id = z.string().min(1).max(100);
const schema = z.discriminatedUnion("action", [
  details.extend({ action: z.literal("create"), role: z.enum(["WORKER", "MANAGER"]), password: newPassword.optional() }),
  details.extend({ action: z.literal("edit"), id }),
  z.object({ action: z.literal("active"), id, active: z.boolean() }),
  z.object({ action: z.literal("invite"), id }),
]);

export async function POST(request: Request) {
  if (!recoveryRequestIsJson(request)) return Response.json({ error: "Use the staff form." }, { status: 415 });
  const owner = await requireActiveOwner();
  if (!owner) return Response.json({ error: "Only the owner can manage staff." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the staff details. Initial passwords need 12 characters and at most 72 UTF-8 bytes." }, { status: 400 });
  const input = parsed.data;
  const staffRoles = { in: ["WORKER", "MANAGER"] as ("WORKER" | "MANAGER")[] };
  if (input.action === "invite") {
    if (!await allowRecovery("staff-source", owner.id, 12)) return Response.json({ error: "Too many invitations. Try again later." }, { status: 429 });
    const outcome = await issuePasswordReset({ staffId: input.id, ownerId: owner.id });
    if (outcome === "sent") return Response.json({ message: "Setup link emailed to the employee." });
    return Response.json({ error: outcome === "unavailable" ? "Recovery email is unavailable. Use an initial password or configure email delivery." : "The setup email could not be sent. Check the account and try again later." }, { status: outcome === "limited" ? 429 : 409 });
  }
  try {
    if (input.action === "active") {
      const result = await writeTransaction(async tx => {
        const staff = await tx.user.findFirst({ where: { id: input.id, role: staffRoles }, select: { isActive: true, role: true } });
        if (!staff) return "missing";
        if (staff.isActive === input.active) return "saved";
        if (!input.active) {
          const day = await activeBusinessDay(tx);
          if (day && staff.role === "WORKER" && await tx.fieldStockBalance.findFirst({ where: { dayId: day.id, workerId: input.id, day: { fieldReturns: { none: { workerId: input.id } } } }, select: { productId: true } })) return "handback";
          if (day && staff.role === "MANAGER" && !await tx.user.findFirst({ where: { id: { not: input.id }, role: "MANAGER", isActive: true }, select: { id: true } })) return "manager";
        }
        await tx.user.update({ where: { id: input.id }, data: { isActive: input.active, sessionVersion: { increment: 1 } } });
        return "saved";
      });
      if (result === "missing") return Response.json({ error: "Employee not found." }, { status: 404 });
      if (result === "handback" || result === "manager") return Response.json({ error: result === "handback" ? "Complete this worker’s field stock handback first." : "Close the yard session or activate another manager first." }, { status: 409 });
      return Response.json({ message: input.active ? "Employee reactivated." : "Employee deactivated." });
    }
    let phone: string;
    try { phone = normalizeKenyanPhone(input.phone); }
    catch { return Response.json({ error: "Enter a valid Kenyan mobile number." }, { status: 400 }); }
    const data = { name: input.name, email: input.email, phone };
    if (input.action === "create") {
      if (!input.password && !recoveryMailSettings()) return Response.json({ error: "Set an initial password because recovery email is unavailable." }, { status: 400 });
      const account = await db.user.create({
        data: { ...data, role: input.role, passwordHash: await hash(input.password ?? randomBytes(32).toString("base64url"), 12) },
        select: { id: true },
      });
      return Response.json({ id: account.id, message: input.password ? "Employee added. Share the initial password privately." : "Employee added. Use Email setup link to give them access." }, { status: 201 });
    }
    const saved = await writeTransaction(async tx => {
      const staff = await tx.user.findFirst({ where: { id: input.id, role: staffRoles }, select: { email: true } });
      if (!staff) return false;
      await tx.user.update({ where: { id: input.id }, data: { ...data, ...(staff.email !== input.email ? { sessionVersion: { increment: 1 } } : {}) } });
      return true;
    });
    return saved ? Response.json({ message: "Employee details saved." }) : Response.json({ error: "Employee not found." }, { status: 404 });
  } catch (error) {
    if (uniqueConflict(error)) return Response.json({ error: "That email or phone number is already used by a staff account." }, { status: 409 });
    throw error;
  }
}
