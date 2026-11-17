import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { PosWorkspace } from "@/components/pos-workspace";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function PosPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const products = await db.gasProduct.findMany({ where: { brand: { isActive: true } }, include: { brand: { select: { id: true, name: true, colorHex: true } } }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] });
  return <main className="shell pos-shell">
    <header className="topbar"><Brand /><div className="user-chip"><span>Delivery terminal</span><span className="avatar">{session.name.slice(0, 1).toUpperCase()}</span><strong className="worker-name">{session.name}</strong><LogoutButton /></div></header>
    <PosWorkspace products={products} />
  </main>;
}
