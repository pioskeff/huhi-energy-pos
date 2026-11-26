import Link from "next/link";
import { redirect } from "next/navigation";
import { AndroidInstall } from "@/components/android-install";
import { BossHeader } from "@/components/boss-header";
import { DashboardTasks, MetricCards, RevenueTrend } from "@/components/dashboard-metrics";
import { DateFilter } from "@/components/date-filter";
import { activeBusinessDay } from "@/lib/active-business-day";
import { requireActiveOwner } from "@/lib/auth";
import { nairobiDateCode } from "@/lib/business-time";
import { loadBusinessReport, reportSelections } from "@/lib/business-report";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { reportPeriod, type ReportFilters } from "@/lib/report-period";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const filters = await searchParams;
  const validated = reportPeriod(filters);
  const period = validated ?? reportPeriod({})!;
  const [report, yard, today, stock, paybill, discounts, countIssues, cashIssues, approved] = await Promise.all([
    loadBusinessReport(period, reportSelections({}), true),
    activeBusinessDay(db),
    db.businessDay.findUnique({ where: { dayKey: nairobiDateCode(period.now) }, select: { closedAt: true } }),
    db.gasProduct.aggregate({ _sum: { fullQty: true, emptyQty: true } }),
    db.salePayment.count({ where: { source: "CUSTOMER", reconciledAt: null } }),
    db.discountRequest.count({ where: { status: "PENDING" } }),
    db.stockTake.count({ where: { status: "PENDING" } }),
    db.cashVariance.count({ where: { resolvedAt: null } }),
    db.discountDecision.count({ where: { status: "APPROVED", createdAt: { gte: period.from, lt: period.effectiveEnd } } }),
  ]);
  const { insights, summary } = report;
  const reportHref = `/dashboard/reports?${period.query}`;
  const money = (value: number | null) => value === null ? "Unavailable" : formatMinor(value);
  return <main className="shell">
    <BossHeader name={owner.name} active="dashboard" />
    <section className="content dashboard-content phase7-dashboard">
      <div className="page-title-row"><div><h1 className="page-title">Owner dashboard</h1>
        <p className="subtle">{period.start}{period.end !== period.start && ` to ${period.end}`} · Africa/Nairobi</p></div>
        <Link className="secondary" href={reportHref}>Open business report</Link>
      </div>
      <AndroidInstall />
      <DateFilter action="/dashboard" period={period} filters={filters} allDates={false} invalid={!validated} />
      {period.pending && <p className="business-pending">Future dates in this period are pending.</p>}
      {period.from < period.effectiveEnd && <MetricCards entries={[
        { label: "Net sales", value: money(insights.net), note: `${insights.orders} completed sales` },
        { label: "Gross profit", value: money(insights.grossProfit), note: insights.costBasis },
        { label: "Operating profit", value: money(insights.operatingProfit), note: insights.costBasis },
        { label: "LPG sold", value: `${insights.kg} kg`, note: `${insights.units} cylinders` },
        { label: "Cash sales", value: money(insights.cash) },
        { label: "Direct Paybill sales", value: money(insights.paybill) },
        { label: "Staff deposits", value: money(insights.deposits) },
        { label: "Discounts applied", value: money(insights.discount), note: `${approved} owner approvals in period` },
      ]} />}
      <div className="phase7-grid">
        <RevenueTrend values={summary.trend} />
        <DashboardTasks title="Current operations" rows={[
          { label: "Yard session", value: yard ? yard.referenceNo : today?.closedAt ? "Closed today" : "Awaiting opening", href: "/operations" },
          { label: "Full cylinders on hand", value: stock._sum.fullQty ?? 0, href: "/dashboard/inventory" },
          { label: "Empty shells on hand", value: stock._sum.emptyQty ?? 0, href: "/dashboard/inventory" },
          { label: "Paybill checks pending", value: paybill, href: "/dashboard/payments?view=pending" },
          { label: "Discount requests pending", value: discounts, href: "/dashboard/discounts" },
          { label: "Stock counts awaiting review", value: countIssues, href: "/stock-counts?view=pending" },
          { label: "Unresolved cash variances", value: cashIssues, href: "/operations#cash-discrepancies" },
        ]} />
        <DashboardTasks title="Top customers by net revenue" rows={summary.topCustomers.map(row => ({
          label: row.name, value: money(row.revenue), href: `/dashboard/customers/${row.id}?${period.query}`,
        }))} />
        <DashboardTasks title="Leading brands by net revenue" rows={summary.topBrands.map(row => ({
          label: row.name, value: `${money(row.revenue)} · ${row.units} sold`, href: `${reportHref}#brands`,
        }))} />
        <DashboardTasks title="Worker cash outstanding at period cutoff" rows={summary.cashiers.map(row => ({
          label: row.name, value: money(row.outstanding), href: `${reportHref}#cash`,
        }))} />
      </div>
    </section>
  </main>;
}
