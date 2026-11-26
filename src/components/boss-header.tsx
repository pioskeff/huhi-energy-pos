import Link from "next/link";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";

const links = [
  { key: "dashboard", href: "/dashboard", label: "Dashboard" },
  { key: "inventory", href: "/dashboard/inventory", label: "Inventory" },
  { key: "reports", href: "/dashboard/reports", label: "Reports" },
  { key: "payments", href: "/dashboard/payments", label: "Payments" },
  { key: "discounts", href: "/dashboard/discounts", label: "Discounts" },
  { key: "operations", href: "/operations", label: "Operations" },
  { key: "settings", href: "/dashboard/settings", label: "Settings" },
] as const;

export function BossHeader({ name, active }: { name: string; active: typeof links[number]["key"] }) {
  return (
    <header className="topbar boss-topbar">
      <Brand />
      <nav className="boss-nav" aria-label="Owner navigation">
        {links.map(({ key, href, label }) => (
          <Link key={key} href={href} className={active === key ? "active" : undefined} aria-current={active === key ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="user-chip">
        <span className="boss-role">Owner workspace</span>
        <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
        <strong className="worker-name">{name}</strong>
        <LogoutButton />
      </div>
    </header>
  );
}
