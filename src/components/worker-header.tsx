import Link from "next/link";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";

const links = [
  { href: "/pos/home", label: "Dashboard" }, { href: "/pos", label: "New sale" }, { href: "/sales", label: "My sales" },
  { href: "/pos/cash", label: "My cash" }, { href: "/operations", label: "Daily operations" },
  { href: "/stock-counts", label: "Stock counts" }, { href: "/pos/discounts", label: "My discounts" },
];

export function WorkerHeader({ name, active }: { name: string; active: string }) {
  return <header className="topbar boss-topbar workspace-topbar">
    <Brand />
    <div className="user-chip"><span className="avatar">{name.slice(0, 1).toUpperCase()}</span><strong className="worker-name">{name}</strong><LogoutButton /></div>
    <nav className="boss-nav" aria-label="Worker navigation">
      {links.map(({ href, label }) => <Link key={href} href={href} className={href === active ? "active" : undefined}
        aria-current={href === active ? "page" : undefined}>{label}</Link>)}
    </nav>
  </header>;
}
