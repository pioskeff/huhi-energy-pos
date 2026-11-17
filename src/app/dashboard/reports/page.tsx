import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { ReportsWorkspace } from "@/components/reports-workspace";
import { getSession } from "@/lib/auth";

export default async function ReportsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "BOSS") redirect("/pos");
  return <main className="shell"><BossHeader name={session.name} active="reports" /><ReportsWorkspace /></main>;
}
