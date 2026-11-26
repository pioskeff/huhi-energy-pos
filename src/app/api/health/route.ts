import { NextResponse } from "next/server";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { db } from "@/lib/db";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const [settings] = await Promise.all([
      db.businessSettings.findUnique({ where: { id: BUSINESS_SETTINGS_ID }, select: { id: true } }),
      db.user.findFirst({ select: { sessionVersion: true } }),
    ]);
    if (!settings) throw new Error("Business settings are missing.");
    return NextResponse.json({ status: "ok", database: "connected" }, { headers });
  } catch {
    return NextResponse.json({ status: "error", database: "unavailable" }, { status: 503, headers });
  }
}
