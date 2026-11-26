import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeKenyanPhone } from "@/lib/phone";

export async function GET(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) return NextResponse.json({ clients: [] });
  const digits = query.replace(/\D/g, "");
  const phonePrefix = digits.startsWith("0") ? `254${digits.slice(1)}`
    : digits.startsWith("254") ? digits
    : digits.startsWith("7") || digits.startsWith("1") ? `254${digits}`
    : digits;
  const clients = await db.client.findMany({
    where: { OR: [{ name: { contains: query } }, ...(phonePrefix ? [{ phone: { contains: phonePrefix } }] : [])] },
    select: { id: true, name: true, phone: true, location: true, clientType: true },
    orderBy: [{ clientType: "desc" }, { name: "asc" }, { id: "asc" }], take: 8,
  });
  return NextResponse.json({ clients });
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().min(8).max(20),
  location: z.string().trim().max(120).optional().default(""),
  clientType: z.enum(["HOUSEHOLD", "RETAIL"]).default("HOUSEHOLD"),
});

export async function POST(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a client name and valid Kenyan mobile number." }, { status: 400 });
  let phone: string;
  try { phone = normalizeKenyanPhone(parsed.data.phone); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid phone number." }, { status: 400 }); }

  try {
    const client = await db.client.create({ data: { ...parsed.data, phone, location: parsed.data.location || null }, select: { id: true, name: true, phone: true, location: true, clientType: true } });
    return NextResponse.json({ client }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const existing = await db.client.findUnique({ where: { phone }, select: { id: true, name: true, phone: true, location: true, clientType: true } });
      return NextResponse.json({ error: "That phone number is already registered.", client: existing }, { status: 409 });
    }
    throw error;
  }
}
