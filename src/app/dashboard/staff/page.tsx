import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { StaffForm } from "@/components/staff-form";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { recoveryMailSettings } from "@/lib/password-recovery";

export default async function StaffPage() {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const staff = await db.user.findMany({
    where: { role: { in: ["WORKER", "MANAGER"] } },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, role: true, email: true, phone: true, isActive: true },
  });
  const emailEnabled = Boolean(recoveryMailSettings());
  return <main className="shell">
    <BossHeader name={owner.name} active="staff" />
    <section className="content">
      <h1 className="page-title">Staff</h1>
      <StaffForm emailEnabled={emailEnabled} />
      <h2>Employees</h2>
      {staff.map(person => <StaffForm key={person.id} person={person} emailEnabled={emailEnabled} />)}
    </section>
  </main>;
}
