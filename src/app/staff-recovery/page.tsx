import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { StaffRecoveryForm } from "@/components/staff-recovery-form";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { recoveryMailSettings } from "@/lib/password-recovery";

export default async function StaffRecoveryPage() {
  const actor = await getActiveSession();
  if (!actor) redirect("/login");
  const owner = actor.role === "BOSS";
  if (!owner && !actor.canSendStaffResets) redirect("/pos/home");
  const configured = Boolean(recoveryMailSettings());
  const staff = await db.user.findMany({
    where: { role: "WORKER", isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, email: owner, canSendStaffResets: true },
  });
  return <main className="shell">
    {owner && <BossHeader name={actor.name} active="settings" />}
    <section className="content">
      <div className="page-title-row"><h1 className="page-title">Staff password recovery</h1>
        <Link className="secondary" href={owner ? "/dashboard/settings" : "/pos/home"}>Back to workspace</Link></div>
      <p className="subtle">Email a reset link to a worker’s registered account. Links expire after 30 minutes.</p>
      {!configured && <p className="business-pending">Password recovery email has not been configured.</p>}
      <section className="card cash-list" aria-label="Active workers">
        {!staff.length && <p className="subtle">No active worker accounts.</p>}
        {staff.map(worker => <article className="cash-record" key={worker.id}>
          <h2>{worker.name}</h2>
          {owner && <p className="subtle">{worker.email}{worker.canSendStaffResets && " · Staff recovery enabled"}</p>}
          <StaffRecoveryForm workerId={worker.id} enabled={worker.canSendStaffResets} canGrant={owner} emailConfigured={configured} />
        </article>)}
      </section>
    </section>
  </main>;
}
