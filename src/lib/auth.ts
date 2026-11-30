import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";

const COOKIE = "huhi_session";
const secretValue = process.env.SESSION_SECRET;

function secret() {
  if (!secretValue || secretValue.length < 32) {
    throw new Error("SESSION_SECRET must be configured with at least 32 characters.");
  }
  return new TextEncoder().encode(secretValue);
}

export type SessionUser = { id: string; name: string; role: Role; canSendStaffResets: boolean };

export async function createSession(user: Pick<SessionUser, "id"> & { sessionVersion: number }) {
  const token = await new SignJWT({ version: user.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret());

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function getSession(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const verified = await jwtVerify(token, secret(), { algorithms: ["HS256"] }).catch(() => null);
  if (typeof verified?.payload.sub !== "string") return null;
  const version = verified.payload.version ?? 0;
  if (typeof version !== "number" || !Number.isSafeInteger(version)) return null;
  return db.user.findFirst({
    where: { id: verified.payload.sub, isActive: true, sessionVersion: version },
    select: { id: true, name: true, role: true, canSendStaffResets: true },
  });
}

export async function requireRole(role: Role): Promise<SessionUser | null> {
  const session = await getSession();
  return session?.role === role ? session : null;
}

export async function requireActiveOwner() {
  return requireRole("BOSS");
}

export async function requireInventoryOperator() {
  const session = await getSession();
  return session?.role === "BOSS" || session?.role === "MANAGER" ? session : null;
}

export function workspaceHome(role: Role) {
  if (role === "BOSS") return "/dashboard";
  return role === "MANAGER" ? "/operations" : "/pos/home";
}

export const getActiveSession = getSession;
