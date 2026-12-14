import { createHmac, createHash, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, writeTransaction } from "@/lib/db";

const hour = 60 * 60 * 1000;
const lifetimeMinutes = 30;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export const recoveryEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const recoveryTarget = z.string().min(1).max(100);
export const newPassword = z.string().min(12).refine(value => Buffer.byteLength(value, "utf8") <= 72);
export const recoveryToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export function recoveryMailSettings() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const sender = process.env.RESET_MAIL_FROM?.trim();
  const origin = URL.parse(process.env.APP_URL ?? "");
  if (!apiKey || !sender || !origin || origin.username || origin.password) return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && !(local && origin.protocol === "http:" && process.env.NODE_ENV !== "production")) return null;
  return { apiKey, sender, origin: origin.origin };
}

export async function allowRecovery(scope: string, subject: string, limit: number) {
  const key = scope + ":" + createHmac("sha256", process.env.SESSION_SECRET ?? "").update(subject).digest("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + hour);
  const [result] = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "RecoveryRateLimit" AS rate (key, attempts, "expiresAt") VALUES (${key}, 1, ${expires})
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN rate."expiresAt" <= ${now} THEN 1 ELSE LEAST(rate.attempts + 1, ${limit + 1}::integer) END,
      "expiresAt" = CASE WHEN rate."expiresAt" <= ${now} THEN ${expires} ELSE rate."expiresAt" END
    RETURNING attempts
  `;
  return result.attempts <= limit;
}

export function recoverySource(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim().slice(0, 80) || "direct";
}

export function recoveryRequestIsJson(request: Request) {
  return request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

type IssueOutcome = "sent" | "limited" | "missing" | "forbidden" | "unavailable" | "failed";
export async function issuePasswordReset(target: { email: string } | { workerId: string; issuerId: string } | { staffId: string; ownerId: string }): Promise<IssueOutcome> {
  const mail = recoveryMailSettings();
  if (!mail) return "unavailable";
  const assisted = "workerId" in target;
  const ownerSetup = "staffId" in target;
  const issuerId = ownerSetup ? target.ownerId : assisted ? target.issuerId : null;
  const where: Prisma.UserWhereInput = ownerSetup ? { id: target.staffId, role: { in: ["WORKER", "MANAGER"] } }
    : assisted ? { id: target.workerId, role: "WORKER" } : { email: target.email };
  const user = await db.user.findFirst({ where: { ...where, isActive: true }, select: { id: true, email: true, sessionVersion: true } });
  if (!user) return "missing";
  if (!await allowRecovery("account", user.id, 3)) return "limited";

  const token = randomBytes(32).toString("base64url");
  const tokenHash = digest(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + lifetimeMinutes * 60_000);
  const issued = await writeTransaction(async tx => {
    if (issuerId) {
      const grant = await tx.user.findFirst({
        where: { id: issuerId, isActive: true, OR: ownerSetup ? [{ role: "BOSS" }] : [{ role: "BOSS" }, { canSendStaffResets: true }] },
        select: { id: true },
      });
      if (!grant) return false;
    }
    await tx.passwordReset.create({ data: {
      tokenHash, expiresAt, userId: user.id, version: user.sessionVersion, issuedById: issuerId,
    } });
    // Keep recovery metadata for 90 days and discard expired rate windows.
    await tx.passwordReset.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 90 * 24 * hour) } } });
    await tx.recoveryRateLimit.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 24 * hour) } } });
    return true;
  });
  if (!issued) return "forbidden";

  const link = new URL("/reset-password", mail.origin);
  link.hash = token;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${mail.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `huhi-recovery/${tokenHash}` },
    body: JSON.stringify({
      from: mail.sender, to: [user.email], subject: ownerSetup ? "Set up your HUHI Energy POS password" : "Reset your HUHI Energy POS password",
      text: `Open this link to reset your HUHI Energy POS password:\n\n${link.href}\n\nThis link expires in ${lifetimeMinutes} minutes. If you did not expect a password reset, you can ignore this email.`,
    }),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  }).catch(() => null);
  if (response?.ok) return "sent";
  // A network timeout leaves delivery uncertain. An explicitly rejected send can be revoked.
  if (response && response.status >= 400 && response.status < 500) {
    await db.passwordReset.update({ where: { tokenHash }, data: { revokedAt: new Date() } });
  }
  return "failed";
}

export async function resetPassword(token: string, password: string) {
  const tokenHash = digest(token);
  const eligible = { tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } };
  const active = await db.passwordReset.findFirst({ where: { ...eligible, user: { isActive: true } }, select: { version: true, userId: true, user: { select: { sessionVersion: true } } } });
  if (!active || active.version !== active.user.sessionVersion) return false;
  const passwordHash = await hash(password, 12);
  return writeTransaction(async tx => {
    const now = new Date();
    const claim = await tx.passwordReset.updateMany({ where: { ...eligible, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (!claim.count) return false;
    const account = await tx.user.updateMany({
      where: { id: active.userId, isActive: true, sessionVersion: active.version },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    if (!account.count) return false;
    await tx.passwordReset.updateMany({ where: { userId: active.userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    return true;
  });
}
