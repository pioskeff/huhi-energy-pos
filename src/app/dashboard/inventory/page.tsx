import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { InventoryWorkspace } from "@/components/inventory-workspace";
import { WorkspaceHeader } from "@/components/workspace-header";
import { requireInventoryOperator } from "@/lib/auth";

export default async function InventoryPage() {
  const session = await requireInventoryOperator();
  if (!session) redirect("/");
  const owner = session.role === "BOSS";
  return <main className="shell">
    {owner ? <BossHeader name={session.name} active="inventory" /> : <WorkspaceHeader name={session.name} active="/dashboard/inventory" manager />}
    <InventoryWorkspace owner={owner} />
  </main>;
}
