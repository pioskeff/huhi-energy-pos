import { WorkspaceHeader } from "@/components/workspace-header";

const routes = {
  dashboard: "/dashboard",
  pos: "/pos",
  sales: "/sales",
  customers: "/dashboard/customers",
  payments: "/dashboard/payments",
  discounts: "/dashboard/discounts",
  inventory: "/dashboard/inventory",
  purchases: "/dashboard/purchases",
  operations: "/operations",
  expenses: "/dashboard/expenses",
  reports: "/dashboard/reports",
  settings: "/dashboard/settings",
  staff: "/dashboard/staff",
} as const;

export function BossHeader({ name, active = "dashboard" }: { name: string; active?: keyof typeof routes }) {
  return <WorkspaceHeader name={name} active={routes[active]} owner />;
}
