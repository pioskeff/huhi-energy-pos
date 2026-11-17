import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";

const schema = z.object({
  identifier: z.string().trim().min(1),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your email or phone and password." }, { status: 400 });
  const identifier = parsed.data.identifier.trim();
  const user = await db.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { phone: identifier }] } });
  if (!user || !user.isActive || !(await compare(parsed.data.password, user.passwordHash))) {
    return NextResponse.json({ error: "The sign-in details were not recognized." }, { status: 401 });
  }
  await createSession({ id: user.id, name: user.name, role: user.role });
  return NextResponse.json({ role: user.role, redirectTo: user.role === "BOSS" ? "/dashboard" : "/pos" });
}
