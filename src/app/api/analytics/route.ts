import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { assertPeriod, getAnalytics } from "@/lib/analytics";

export async function GET(request: Request) {
  const boss = await requireRole("BOSS");
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const period = assertPeriod(new URL(request.url).searchParams.get("period"));
  const analytics = await getAnalytics(period);
  return NextResponse.json(analytics);
}
