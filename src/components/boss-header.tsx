import Link from "next/link";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";

export function BossHeader({ name, active }: { name: string; active: "dashboard" | "inventory" | "reports" }) {
  return <header className="topbar boss-topbar"><Brand /><nav className="boss-nav"><Link className={active === "dashboard" ? "active" : ""} href="/dashboard">Dashboard</Link><Link className={active === "inventory" ? "active" : ""} href="/dashboard/inventory">Inventory</Link><Link className={active === "reports" ? "active" : ""} href="/dashboard/reports">Reports</Link></nav><div className="user-chip"><span className="boss-role">Owner workspace</span><span className="avatar">{name.slice(0, 1).toUpperCase()}</span><strong className="worker-name">{name}</strong><LogoutButton /></div></header>;
}
