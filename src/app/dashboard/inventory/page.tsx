import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { InventoryWorkspace } from "@/components/inventory-workspace";
import { requireActiveOwner } from "@/lib/auth";

export default async function InventoryPage() {
  const session = await requireActiveOwner();
  if (!session) redirect("/");
  return <main className="shell"><BossHeader name={session.name} active="inventory" /><InventoryWorkspace /></main>;
}
