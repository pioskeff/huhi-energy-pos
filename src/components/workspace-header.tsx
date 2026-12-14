"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  Banknote, Boxes, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Ellipsis,
  History, LayoutDashboard, PackagePlus, PanelLeftClose, PanelLeftOpen, Settings,
  ShoppingBag, Tags, UsersRound, Wallet, X, type LucideIcon,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";

type Destination = {
  href: string;
  label: string;
  short?: string;
  icon: LucideIcon;
};

const ownerGroups = [
  { title: "Operations", links: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/pos", label: "Point of sale", short: "POS", icon: ShoppingBag },
    { href: "/sales", label: "Sales", icon: History },
    { href: "/dashboard/customers", label: "Customers", icon: UsersRound },
    { href: "/dashboard/payments", label: "Payments and cash", icon: Wallet },
    { href: "/dashboard/discounts", label: "Discounts", icon: Tags },
  ] },
  { title: "Stock and field", links: [
    { href: "/dashboard/inventory", label: "Inventory", icon: Boxes },
    { href: "/dashboard/purchases", label: "Purchases", icon: PackagePlus },
    { href: "/operations", label: "Daily operations", icon: CalendarDays },
  ] },
  { title: "Business", links: [
    { href: "/dashboard/expenses", label: "Expenses", icon: Banknote },
    { href: "/dashboard/reports", label: "Reports", icon: ChartNoAxesCombined },
    { href: "/dashboard/settings", label: "Settings", icon: Settings },
    { href: "/dashboard/staff", label: "Staff", icon: UsersRound },
  ] },
] satisfies { title: string; links: Destination[] }[];

const workerGroups = [
  { title: "Sales", links: [
    { href: "/pos/home", label: "Home", icon: LayoutDashboard },
    { href: "/pos", label: "Point of sale", short: "POS", icon: ShoppingBag },
    { href: "/sales", label: "My deliveries", short: "Deliveries", icon: History },
  ] },
  { title: "Operations", links: [
    { href: "/pos/cash", label: "My cash", icon: Wallet },
    { href: "/operations", label: "Daily operations", icon: CalendarDays },
    { href: "/pos/discounts", label: "My discounts", icon: Tags },
  ] },
] satisfies { title: string; links: Destination[] }[];

const managerGroups = [{ title: "Yard", links: [
  { href: "/operations", label: "Daily operations", short: "Operations", icon: CalendarDays },
  { href: "/pos", label: "Yard POS", short: "POS", icon: ShoppingBag },
  { href: "/sales", label: "Yard and worker sales", short: "Sales", icon: History },
  { href: "/dashboard/inventory", label: "Inventory", icon: Boxes },
  { href: "/dashboard/purchases", label: "Inventory entries", icon: PackagePlus },
  { href: "/stock-counts", label: "Stock counts", short: "Counts", icon: ClipboardCheck },
  { href: "/pos/discounts", label: "My discounts", icon: Tags },
  { href: "/pos/cash", label: "My cash", icon: Wallet },
] }] satisfies { title: string; links: Destination[] }[];

const ownerTabs = ["/dashboard", "/pos", "/dashboard/inventory"];
const workerTabs = ["/pos/home", "/pos", "/sales"];

export function WorkspaceHeader({ name, active, owner = false, manager = false }: { name: string; active: string; owner?: boolean; manager?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const more = useRef<HTMLDialogElement>(null);
  const groups = manager ? managerGroups : owner ? ownerGroups : workerGroups;
  const tabs = manager ? ["/operations", "/pos", "/sales"] : owner ? ownerTabs : workerTabs;
  const destinations = groups.flatMap<Destination>(group => group.links);
  const title = destinations.find(link => link.href === active)?.label ?? "Workspace";
  const role = manager ? "Manager" : owner ? "Owner" : "Worker";

  function navLink({ href, label, icon: Icon, short }: Destination, compact = false) {
    return <Link key={href} href={href} title={label} aria-label={label}
      aria-current={href === active ? "page" : undefined} onClick={() => more.current?.close()}>
      <Icon size={19} aria-hidden="true" />
      <span>{compact ? short ?? label : label}</span>
    </Link>;
  }

  return <header className="workspace-header" data-collapsed={collapsed}>
    <div className="workspace-bar">
      <div className="workspace-location">
        <div className="workspace-mobile-brand"><Brand /></div>
        <button className="workspace-rail-toggle icon-button" type="button"
          onClick={() => setCollapsed(!collapsed)} aria-controls="workspace-rail" aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}>
          {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
        </button>
        <span>{title}</span>
      </div>
      <div className="workspace-account"><span className="workspace-role">{role}</span><span className="workspace-name">{name}</span><LogoutButton /></div>
    </div>
    <nav id="workspace-rail" className="workspace-rail" aria-label={role + " navigation"}>
      <div className="workspace-rail-brand"><Brand /></div>
      {groups.map(group => <div className="workspace-nav-group" key={group.title}>
        <p>{group.title}</p>
        {group.links.map(link => navLink(link))}
      </div>)}
    </nav>
    <nav className="workspace-tabs" aria-label={role + " navigation"}>
      {tabs.map(href => navLink(destinations.find(link => link.href === href)!, true))}
      <button type="button" className={tabs.includes(active) ? undefined : "section-active"}
        aria-haspopup="dialog" onClick={() => more.current?.showModal()}>
        <Ellipsis size={21} aria-hidden="true" /><span>More</span>
      </button>
    </nav>
    <dialog className="workspace-more" ref={more} aria-labelledby="workspace-more-title">
      <div className="workspace-more-head">
        <h2 id="workspace-more-title">More</h2>
        <button className="icon-button" type="button" aria-label="Close menu" onClick={() => more.current?.close()}><X size={20} /></button>
      </div>
      {groups.map(group => {
        const links = group.links.filter(link => !tabs.includes(link.href));
        return links.length > 0 && <div className="workspace-nav-group" key={group.title}>
          <p>{group.title}</p>{links.map(link => navLink(link))}
        </div>;
      })}
    </dialog>
  </header>;
}
