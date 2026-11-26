import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { BusinessReportFilters } from "@/components/business-report-filters";
import { BusinessReportTable } from "@/components/business-report-table";
import { PrintButton } from "@/components/print-button";
import { requireActiveOwner } from "@/lib/auth";
import { loadBusinessReport, reportDate, reportSelections } from "@/lib/business-report";
import { formatMinor } from "@/lib/money";
import { dateField, reportPeriod, type ReportFilters } from "@/lib/report-period";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const filters = await searchParams;
  const validated = reportPeriod(filters);
  const period = validated ?? reportPeriod({})!;
  const { rank, share } = reportSelections(filters);
  const report = await loadBusinessReport(period, { rank, share });
  const { insights } = report;
  const params = new URLSearchParams(period.query);
  params.set("rank", rank);
  params.set("share", share);
  params.set("generated", period.now.toISOString());
  const money = (value: number | null) => value === null ? "Unavailable" : formatMinor(value);
  const cards = [
    { label: "Net sales", value: money(insights.net) },
    { label: "Gross profit", value: money(insights.grossProfit), foot: insights.costBasis },
    { label: "Operating profit", value: money(insights.operatingProfit), foot: insights.costBasis },
    { label: "LPG sold", value: `${insights.kg.toLocaleString("en-KE")} kg`, foot: `${insights.units} cylinders` },
  ];

  return <main className="shell business-report-shell">
    <BossHeader name={owner.name} active="reports" />
    <div className="content business-report">
      <div className="business-masthead">
        <div>
          <div className="business-identity">
            <Image src="/brand/huhi-emblem.png" alt="" width={48} height={48} priority />
            <div><strong>{report.businessName}</strong>
              {(report.contact || report.address) && <p>{[report.contact, report.address].filter(Boolean).join(" · ")}</p>}
            </div>
          </div>
          <h1 className="page-title">Business performance report</h1>
          <p className="business-period">{period.start}{period.end !== period.start && ` to ${period.end}`} · Africa/Nairobi</p>
          <p className="subtle">Generated {reportDate(period.now)} by {owner.name}</p>
          {period.pending && <p className="business-pending">Dates after {dateField(period.now)} are pending. Figures reflect records available at the cutoff.</p>}
        </div>
        <div className="report-actions business-actions">
          <Link href="/dashboard/customers" className="secondary">Customers</Link>
          <Link href="/operations" className="secondary">Expenses &amp; refunds</Link>
          <a href={`/api/reports/business.xlsx?${params}`} className="secondary">Download Excel</a>
          <PrintButton />
        </div>
      </div>
      <BusinessReportFilters key={String(period.query)} type={period.type} date={period.query.get("date")!}
        from={period.start} to={period.end} rank={rank} share={share} />
      {!validated && <p className="error" role="alert">The dates were invalid. Showing today’s report.</p>}
      {period.from <= period.now && <div className="stat-grid business-stats">
        {cards.map(card => <div className="card stat" key={card.label}>
          <div className="stat-label">{card.label}</div><div className="stat-value">{card.value}</div>
          {card.foot && <div className="subtle">{card.foot}</div>}
        </div>)}
      </div>}
      <nav className="business-index report-actions" aria-label="Report sections">
        {report.tables.map(table => <a key={table.id} href={`#${table.id}`}>{table.title}</a>)}
      </nav>
      {report.tables.map(table => <div key={table.id} className="business-report-block">
        <BusinessReportTable table={table} />
        {table.id === "brands" && report.shares.some(row => row.percent !== null) && <div className="business-chart" aria-label="Internal brand share chart">
          {report.shares.map(row => row.percent !== null && <div className="business-chart-row" key={row.name}>
            <span>{row.name}</span>
            <span className="business-chart-track" aria-hidden="true"><span style={{
              width: `${Math.min(100, Math.abs(row.percent))}%`, background: row.percent < 0 ? "var(--huhi-red)" : undefined,
            }} /></span>
            <strong>{row.percent.toLocaleString("en-KE", { maximumFractionDigits: 2 })}%</strong>
          </div>)}
        </div>}
      </div>)}
    </div>
  </main>;
}
