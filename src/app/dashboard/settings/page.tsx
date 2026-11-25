import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { BusinessSettingsForm } from "@/components/business-settings-form";
import { requireActiveOwner } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { db } from "@/lib/db";

export default async function BusinessSettingsPage() {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");

  const settings = await db.businessSettings.findUniqueOrThrow({
    where: { id: BUSINESS_SETTINGS_ID },
    select: {
      version: true,
      businessName: true,
      receiptContact: true,
      receiptAddress: true,
      paybillNumber: true,
      paybillAccount: true,
      cashDepositDestination: true,
    },
  });

  return (
    <main className="shell">
      <BossHeader name={owner.name} active="settings" />
      <section className="content">
        <h1 className="page-title">Business settings</h1>
        <BusinessSettingsForm initial={settings} />
      </section>
    </main>
  );
}
