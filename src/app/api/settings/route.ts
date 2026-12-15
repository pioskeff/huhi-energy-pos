import { NextResponse } from "next/server";
import { requireActiveOwner } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID, businessSettingsSchema } from "@/lib/business-settings";
import { writeTransaction } from "@/lib/db";

export async function PUT(request: Request) {
  const owner = await requireActiveOwner();
  if (!owner) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = businessSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the business name, Paybill digits and minimum discount weight." }, { status: 400 });
  }

  const { version, ...settings } = parsed.data;
  const nextVersion = version + 1;
  const saved = await writeTransaction(async tx => {
    const result = await tx.businessSettings.updateMany({
      where: { id: BUSINESS_SETTINGS_ID, version },
      data: { ...settings, version: nextVersion },
    });
    if (result.count !== 1) return false;

    await tx.businessSettingsChange.create({
      data: { version: nextVersion, changedById: owner.id, settings },
    });
    return true;
  });

  if (!saved) {
    return NextResponse.json({ error: "Settings changed in another session. Reload the page before saving again." }, { status: 409 });
  }
  return NextResponse.json({ settings: { ...settings, version: nextVersion } });
}
