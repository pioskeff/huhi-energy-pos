import Link from "next/link";
import { redirect } from "next/navigation";
import { AndroidInstall } from "@/components/android-install";
import { DashboardTasks, MetricCards } from "@/components/dashboard-metrics";
import { DateFilter } from "@/components/date-filter";
import { WorkerHeader } from "@/components/worker-header";
import { activeBusinessDay } from "@/lib/active-business-day";
import { getActiveSession } from "@/lib/auth";
import { nairobiDateCode } from "@/lib/business-time";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { reportPeriod, saleDateFilter, type ReportFilters } from "@/lib/report-period";
import { saleNetMinor } from "@/lib/sale-totals";
import { workerCashTotals } from "@/lib/worker-cash";

export default async function WorkerDashboardPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const worker = await getActiveSession();
  if (!worker) redirect("/login");
  if (worker.role !== "WORKER") redirect("/dashboard");
  const filters = await searchParams;
  const validated = reportPeriod(filters);
  const period = validated ?? reportPeriod({})!;
  const range = { gte: period.from, lt: period.effectiveEnd };
  const [day, today, sales, deposited, cash, paybill, pending, approved, counts, variances] = await Promise.all([
    activeBusinessDay(db),
    db.businessDay.findUnique({ where: { dayKey: nairobiDateCode(period.now) }, select: { closedAt: true } }),
    db.sale.findMany({ where: { workerId: worker.id, status: "COMPLETED", ...saleDateFilter(range) }, select: {
      totalAmount: true, paymentMethod: true, payment: { select: { amountMinor: true } },
      items: { select: { quantity: true, product: { select: { sizeKg: true } } } },
    } }),
    db.cashDeposit.aggregate({ where: { workerId: worker.id, status: { not: "VOIDED" }, depositedAt: range }, _sum: { amountMinor: true } }),
    workerCashTotals(worker.id),
    db.salePayment.count({ where: { sale: { workerId: worker.id }, source: "CUSTOMER", reconciledAt: null } }),
    db.discountRequest.count({ where: { workerId: worker.id, status: "PENDING" } }),
    db.discountRequest.count({ where: { workerId: worker.id, status: "APPROVED" } }),
    db.stockTake.count({ where: { conductedBy: worker.id, status: "PENDING" } }),
    db.cashVariance.count({ where: { workerId: worker.id, resolvedAt: null } }),
  ]);
  const amounts = sales.reduce((total, sale) => ({
    sold: total.sold + saleNetMinor(sale),
    cash: total.cash + (sale.paymentMethod === "CASH" ? sale.payment?.amountMinor ?? 0 : 0),
    kg: total.kg + sale.items.reduce((kg, item) => kg + item.quantity * item.product.sizeKg, 0),
  }), { sold: 0, cash: 0, kg: 0 });
  return <main className="shell">
    <WorkerHeader name={worker.name} active="/pos/home" />
    <section className="content dashboard-content phase7-dashboard">
      <div className="page-title-row"><div><h1 className="page-title">Worker dashboard</h1>
        <p className="subtle">{period.start}{period.end !== period.start && ` to ${period.end}`} · Africa/Nairobi</p>
      </div><Link className="primary phase7-action" href="/pos">New sale</Link></div>
      <nav className="phase7-actions" aria-label="Quick actions">
        <Link className="secondary" href="/pos/cash">Record deposit</Link>
        <Link className="secondary" href="/operations">{day ? "View or close day" : "Start or view day"}</Link>
        <Link className="secondary" href="/stock-counts">Record physical count</Link>
        <Link className="secondary" href="/pos">Request a discount in POS</Link>
        {worker.canSendStaffResets && <Link className="secondary" href="/staff-recovery">Staff password recovery</Link>}
      </nav>
      <AndroidInstall />
      <DateFilter action="/pos/home" period={period} filters={filters} allDates={false} invalid={!validated} />
      {period.pending && <p className="business-pending">Future dates in this period are pending.</p>}
      {period.from < period.effectiveEnd && <MetricCards entries={[
        { label: "My completed sales", value: formatMinor(amounts.sold), note: `${sales.length} sales · ${amounts.kg} kg` },
        { label: "Cash I collected", value: formatMinor(amounts.cash), note: "Selected period" },
        { label: "My recorded deposits", value: formatMinor(deposited._sum.amountMinor ?? 0), note: "Selected period" },
        { label: "My outstanding cash", value: formatMinor(cash.outstandingMinor), note: "Current balance across all sessions" },
      ]} />}
      <div className="phase7-grid">
        <DashboardTasks title="My current tasks" rows={[
          { label: "Yard session", value: day ? day.referenceNo : today?.closedAt ? "Closed today" : "Awaiting opening", href: "/operations" },
          { label: "Paybill checks awaiting owner review", value: paybill, href: "/sales?view=pending" },
          { label: "Discount requests awaiting owner", value: pending, href: "/pos/discounts" },
          { label: "Approved discount requests", value: approved, href: "/pos/discounts" },
          { label: "My stock counts awaiting review", value: counts, href: "/stock-counts" },
          { label: "My unresolved cash variances", value: variances, href: "/operations#cash-discrepancies" },
        ]} />
        <DashboardTasks title="My sales and cash" rows={[
          { label: "Sales in this period", value: sales.length, href: `/sales?${period.query}` },
          { label: "Total verified deposits", value: formatMinor(cash.verifiedMinor), href: "/pos/cash" },
        ]} />
      </div>
    </section>
  </main>;
}
