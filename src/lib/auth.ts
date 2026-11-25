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

export type SessionUser = { id: string; name: string; role: Role };

export async function createSession(user: SessionUser) {
  const token = await new SignJWT({ name: user.name, role: user.role })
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
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.sub !== "string" || typeof payload.name !== "string" ||
      (payload.role !== "BOSS" && payload.role !== "WORKER")) return null;
    return { id: payload.sub, name: payload.name, role: payload.role };
  } catch {
    return null;
  }
}

export async function requireRole(role: Role): Promise<SessionUser | null> {
  const session = await getSession();
  return session?.role === role ? session : null;
}

export async function requireActiveOwner() {
  const session = await requireRole("BOSS");
  if (!session) return null;

  return db.user.findFirst({
    where: { id: session.id, role: "BOSS", isActive: true },
    select: { id: true, name: true },
  });
}

export async function getActiveSession(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session) return null;
  return db.user.findFirst({
    where: { id: session.id, isActive: true },
    select: { id: true, name: true, role: true },
  });
}
