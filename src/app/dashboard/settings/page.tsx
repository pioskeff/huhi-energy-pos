import { redirect } from "next/navigation";
import Link from "next/link";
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
      discountMinimumCylinders: true,
    },
  });

  return (
    <main className="shell">
      <BossHeader name={owner.name} active="settings" />
      <section className="content">
        <div className="page-title-row"><h1 className="page-title">Business settings</h1><Link className="secondary" href="/staff-recovery">Staff password recovery</Link></div>
        <BusinessSettingsForm initial={settings} />
      </section>
    </main>
  );
}
