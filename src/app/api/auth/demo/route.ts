import { NextResponse } from "next/server";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const role = body?.role === "BOSS" ? "BOSS" : "WORKER";
  if (process.env.NODE_ENV === "production" || process.env.ALLOW_DEMO_LOGIN !== "true") {
    return NextResponse.json({ error: "Demo sign-in is disabled." }, { status: 404 });
  }
  const user = await db.user.findFirst({ where: { role, isActive: true }, orderBy: { createdAt: "asc" } });
  if (!user) return NextResponse.json({ error: "Run the database seed before using demo sign-in." }, { status: 503 });
  await createSession({ id: user.id, name: user.name, role: user.role });
  return NextResponse.json({ redirectTo: role === "BOSS" ? "/dashboard" : "/pos" });
}
