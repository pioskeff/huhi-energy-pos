import Link from "next/link";
import { redirect } from "next/navigation";
import { DepositForm } from "@/components/deposit-form";
import { DepositHistory } from "@/components/deposit-history";
import { DateFilter } from "@/components/date-filter";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkerHeader } from "@/components/worker-header";
import { activeBusinessDay } from "@/lib/active-business-day";
import { getActiveSession } from "@/lib/auth";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { depositHistorySelect, workerCashTotals } from "@/lib/worker-cash";
import { nairobiDateParts } from "@/lib/business-time";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

export default async function WorkerCashPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  const filters = await searchParams;
  const page = readPage(filters.page);
  const scope = recordDateFilter(filters);
  const [sessionDay, totals, settings, deposits] = await Promise.all([
    activeBusinessDay(db),
    workerCashTotals(session.id),
    db.businessSettings.findUniqueOrThrow({
      where: { id: BUSINESS_SETTINGS_ID },
      select: { cashDepositDestination: true },
    }),
    db.cashDeposit.findMany({
      where: { workerId: session.id, depositedAt: scope.range }, select: depositHistorySelect,
      orderBy: [{ depositedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    }),
  ]);
  const now = new Date();
  const { year, month, day, hour } = nairobiDateParts(now);
  const initialDate = new Date(Date.UTC(year, month, day, hour, now.getUTCMinutes())).toISOString().slice(0, 16);
  return (
    <main className="shell">
      {session.role === "MANAGER" && <WorkspaceHeader name={session.name} active="/pos/cash" manager />}
      {session.role === "WORKER" && <WorkerHeader name={session.name} active="/pos/cash" />}
      <div className="content cash-workspace">
      <div className="page-title-row">
        <div><h1 className="page-title">My cash</h1><p className="subtle">Cash collected, deposited, and still in your care.</p></div>
        <div className="inventory-actions"><Link className="secondary" href="/operations">Daily operations</Link><Link className="secondary" href="/pos">Back to POS</Link></div>
      </div>
      <div className="stat-grid">
        <article className="card stat"><div className="stat-label">Cash collected</div><div className="stat-value">{formatMinor(totals.collectedMinor)}</div></article>
        <article className="card stat"><div className="stat-label">Recorded deposits</div><div className="stat-value">{formatMinor(totals.depositedMinor)}</div></article>
        <article className="card stat"><div className="stat-label">Verified deposits</div><div className="stat-value">{formatMinor(totals.verifiedMinor)}</div></article><article className="card stat"><div className="stat-label">Authorized outflows</div><div className="stat-value">{formatMinor(totals.outflowMinor)}</div></article>
        <article className="card stat"><div className="stat-label">Outstanding cash</div><div className="stat-value">{formatMinor(totals.outstandingMinor)}</div></article>
      </div>
      <div className="cash-layout">
        <DepositForm canCountZero={session.role === "WORKER" && !!sessionDay} destination={settings.cashDepositDestination} balance={totals.outstandingMinor} initialDate={initialDate} />
        <section className="card cash-list">
          <h2>My deposits</h2>
          <DateFilter action="/pos/cash" period={scope.period} filters={filters} invalid={scope.invalid} />
          {deposits.length ? deposits.slice(0, RECORD_PAGE_SIZE).map(deposit => (
            <article className="cash-record" key={deposit.id}><DepositHistory deposit={deposit} /></article>
          )) : <p className="subtle">No deposits on this page.</p>}
          <RecordPagination page={page} hasMore={deposits.length > RECORD_PAGE_SIZE} href={next => dateHref("/pos/cash", scope.params, { page: String(next) })} />
        </section>
      </div>
      </div>
    </main>
  );
}
