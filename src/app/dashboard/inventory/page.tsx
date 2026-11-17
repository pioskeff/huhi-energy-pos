import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { InventoryWorkspace } from "@/components/inventory-workspace";
import { getSession } from "@/lib/auth";

export default async function InventoryPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "BOSS") redirect("/pos");
  return <main className="shell"><BossHeader name={session.name} active="inventory" /><InventoryWorkspace /></main>;
}
