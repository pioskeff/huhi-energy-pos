import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { CashVarianceReview } from "@/components/cash-variance-review";
import { DayCashBreakdown, DayStockMovements } from "@/components/day-breakdown";
import { DateFilter } from "@/components/date-filter";
import { FieldStockReturnForm } from "@/components/field-stock-return-form";
import { FieldStockReturns, fieldReturnSelect } from "@/components/field-stock-returns";
import { FieldStockIssueForm } from "@/components/field-stock-issue-form";
import { OperationsCashForm } from "@/components/operations-cash-form";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { OfflineActivity } from "@/components/offline-activity";
import { StockCountForm } from "@/components/stock-count-form";
import { WorkerHeader } from "@/components/worker-header";
import { WorkspaceHeader } from "@/components/workspace-header";
import { isTodaySession, MAIN_YARD } from "@/lib/active-business-day";
import { getActiveSession } from "@/lib/auth";
import { nairobiDateCode } from "@/lib/business-time";
import { dayCashSummary, dayMovements, needsCashResolutionNote } from "@/lib/day-summary";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

const stamp = (date: Date) => date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

export default async function OperationsPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const user = await getActiveSession();
  if (!user) redirect("/login");
  const owner = user.role === "BOSS";
  const manager = user.role === "MANAGER";
  const canOversee = owner || manager;
  const filters = await searchParams;
  const scope = recordDateFilter(filters);
  const page = readPage(filters.page);
  const [active, today, products, days, issues, openStock, openPaybill] = await Promise.all([
    db.businessDay.findUnique({
      where: { activeYard: MAIN_YARD },
      include: { openedBy: { select: { name: true } }, opening: { select: { auditCode: true, items: {
        select: { id: true, expectedFull: true, countedFull: true, expectedEmpty: true, countedEmpty: true,
          product: { select: { sizeKg: true, brand: { select: { name: true } } } } },
      } } } },
    }),
    db.businessDay.findUnique({ where: { dayKey: nairobiDateCode() }, select: { id: true, closedAt: true } }),
    db.gasProduct.findMany({
      where: { brand: { isActive: true } },
      select: { id: true, sizeKg: true, fullQty: true, reservedQty: true, emptyQty: true, stockVersion: true, brand: { select: { name: true } } },
      orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }],
    }),
    db.businessDay.findMany({
      where: { closedAt: { not: null }, ...(scope.period ? {
        dayKey: { gte: scope.period.start.replaceAll("-", ""), lte: scope.period.end.replaceAll("-", "") },
        openedAt: { lt: scope.period.effectiveEnd },
      } : {}) }, orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      select: { id: true, referenceNo: true, openedAt: true, closedAt: true, exceptionNote: true },
      skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    }),
    db.cashVariance.findMany({
      where: { resolvedAt: null, ...(canOversee ? {} : { workerId: user.id }) },
      include: { worker: { select: { name: true } }, day: { select: { referenceNo: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.stockTake.count({ where: { status: "PENDING", ...(canOversee ? {} : { conductedBy: user.id }) } }),
    db.salePayment.count({ where: { source: "CUSTOMER", reconciledAt: null, ...(canOversee ? {} : { sale: { workerId: user.id } }) } }),
  ]);
  const [cash, movements, staff] = active ? await Promise.all([
    dayCashSummary(db, active, user.id),
    dayMovements(db, active.id),
    owner ? db.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [user],
  ]) : [[], [], []];
  const [fieldBalances, fieldIssues, fieldWorkers, fieldReturns] = active && canOversee ? await Promise.all([
    db.fieldStockBalance.findMany({
      where: { dayId: active.id },
      include: { worker: { select: { name: true } }, product: { select: { sizeKg: true, brand: { select: { name: true } } } } },
      orderBy: [{ worker: { name: "asc" } }, { product: { sizeKg: "asc" } }],
    }),
    db.fieldStockIssue.findMany({
      where: { dayId: active.id }, orderBy: [{ createdAt: "desc" }, { requestId: "desc" }], take: 15,
      select: { referenceNo: true, createdAt: true, worker: { select: { name: true } }, manager: { select: { name: true } } },
    }),
    manager ? db.user.findMany({
      where: { role: "WORKER", isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" },
    }) : [],
    db.fieldStockReturn.findMany({
      where: { dayId: active.id }, select: { ...fieldReturnSelect, workerId: true }, orderBy: { createdAt: "desc" },
    }),
  ]) : [[], [], [], []];
  const returnedWorkers = new Set(fieldReturns.map(record => record.workerId));
  const awaitingReturn = fieldBalances.filter(row => !returnedWorkers.has(row.workerId));
  const fieldWorkersAwaitingReturn = Map.groupBy(awaitingReturn, row => row.workerId);
  const pendingPastReturns = owner ? await db.fieldStockReturn.findMany({
    where: { hasVariance: true, reviewedAt: null, dayId: { not: active?.id } },
    select: fieldReturnSelect, orderBy: { createdAt: "asc" }, take: 20,
  }) : [];
  const previousDay = !!active && !isTodaySession(active);
  const visibleCash = canOversee ? cash : cash.filter(row => row.workerId === user.id);
  const cashiers = new Map(staff.map(row => [row.id, { id: row.id, name: row.name, expectedMinor: 0 }]));
  for (const row of visibleCash) cashiers.set(row.workerId, { id: row.workerId, name: row.name, expectedMinor: row.expectedMinor });
  const stockSheet = products.map(({ brand, sizeKg, ...row }) => ({ ...row, label: `${brand.name} ${sizeKg} kg` }));

  return (
    <main className="shell">
      {owner ? <BossHeader name={user.name} active="operations" /> : manager ? <WorkspaceHeader name={user.name} active="/operations" manager /> : <WorkerHeader name={user.name} active="/operations" />}
      <div className="content cash-workspace">
      {!owner && <OfflineActivity accountId={user.id} />}
      <div className="page-title-row"><h1 className="page-title">Daily operations</h1>{!manager && <Link className="secondary" href={owner ? "/dashboard" : "/pos/home"}>Back to workspace</Link>}</div>
      <section className="card cash-list">
        <h2>{previousDay ? "Previous day still open" : active ? "Yard session open" : today?.closedAt ? "Today’s session is closed" : "Yard session not started"}</h2>
        {active && <p>{active.referenceNo} · Opened by {active.openedBy.name} · {stamp(active.openedAt)} · Opening count {active.opening.auditCode}</p>}
        {previousDay && <p role="status">Finish handbacks and cash reconciliation for this session, close it, then start today. New sales, stock issues and inventory entries are paused.</p>}
        {!active && today?.closedAt && <Link className="table-link" href={`/operations/${today.id}`}>Open today’s closing report</Link>}
        {!active && !today?.closedAt && <p className="subtle" role="status">{manager ? "Start Day to record the opening yard count and enable worker checkout." : "Waiting for the manager to open the day."}</p>}
        <nav className="payment-filters" aria-label="Open operations issues">
          {manager && <Link href="/dashboard/purchases">Record inventory entry</Link>}
          {canOversee && <Link href="/stock-counts?view=pending">Stock counts awaiting review ({openStock})</Link>}
          {owner ? <Link href="/dashboard/payments?view=pending">Paybill awaiting review ({openPaybill})</Link> : <span>{manager ? "Paybill awaiting owner review" : "Your Paybill awaiting review"} ({openPaybill})</span>}
          <a href="#cash-discrepancies">Open cash issues ({issues.length})</a>
        </nav>
      </section>
      {active ? <>
        {canOversee && <section className="card cash-list">
          <h2>Field stock</h2>
          {manager && !previousDay && <FieldStockIssueForm key={active.id} dayId={active.id} workers={fieldWorkers.filter(worker => !returnedWorkers.has(worker.id))}
            products={products.map(product => ({ id: product.id, label: `${product.brand.name} ${product.sizeKg} kg`, available: product.fullQty - product.reservedQty }))} />}
          {awaitingReturn.length ? <div className="table-wrap"><table>
            <thead><tr><th>Worker</th><th>SKU</th><th>Issued full</th><th>Sold</th><th>Full in field</th><th>Empty in field</th></tr></thead>
            <tbody>{awaitingReturn.map(row => <tr key={`${row.workerId}:${row.productId}`}>
              <td>{row.worker.name}</td><td>{row.product.brand.name} {row.product.sizeKg} kg</td>
              <td>{row.issuedQty}</td><td>{row.issuedQty - row.fullQty}</td><td>{row.fullQty}</td><td>{row.emptyQty}</td>
            </tr>)}</tbody>
          </table></div> : <p className="subtle">No workers are awaiting field stock handback.</p>}
          {manager && [...fieldWorkersAwaitingReturn].map(([workerId, rows]) => {
            const productsExpected = new Set(rows.map(row => row.productId));
            return <FieldStockReturnForm key={workerId} dayId={active.id} worker={{ id: workerId, name: rows[0].worker.name }}
              expected={rows.map(row => ({
                productId: row.productId, label: `${row.product.brand.name} ${row.product.sizeKg} kg`,
                issued: row.issuedQty, expectedFull: row.fullQty, expectedEmpty: row.emptyQty,
              }))}
              extras={products.filter(product => !productsExpected.has(product.id)).map(product => ({
                productId: product.id, label: `${product.brand.name} ${product.sizeKg} kg`,
              }))} />;
          })}
          <FieldStockReturns records={fieldReturns} canReview={owner} />
          {fieldIssues.length > 0 && <details><summary>Recent stock issues</summary><ul>{fieldIssues.map(issue =>
            <li key={issue.referenceNo}>{issue.referenceNo} · {issue.worker.name} · {issue.manager.name} · {stamp(issue.createdAt)}</li>
          )}</ul></details>}
        </section>}
        <section className="card cash-list"><h2>Session cash and payments</h2><DayCashBreakdown rows={visibleCash} /></section>
        {manager && <section className="card cash-list"><h2>Before closing</h2><ul>
          <li>{fieldWorkersAwaitingReturn.size} worker handback(s) outstanding. A final handback is required for each issued worker.</li>
          {cash.filter(row => row.expectedMinor > 0 || (row.requiresCount && row.actualMinor === null) || row.pendingPaybill || row.unverifiedDepositMinor).map(row => <li key={row.workerId}>
            {row.name}{row.expectedMinor > 0 && ` · ${formatMinor(row.expectedMinor)} cash outstanding`}{row.requiresCount && row.actualMinor === null && " · cash count missing or stale"}{row.pendingPaybill > 0 && ` · ${row.pendingPaybill} pending Paybill check(s)`}{row.unverifiedDepositMinor > 0 && ` · ${formatMinor(row.unverifiedDepositMinor)} in deposits awaiting verification`}
          </li>)}
        </ul><p>Confirm actual returns and cash. If a worker is absent, escalate unconfirmed stock to the Owner. Explain unresolved cash or payment checks in the closing exception.</p></section>}
        <section className="card cash-list"><h2>Session stock activity</h2>
          <details><summary>Opening stock balances</summary><div className="table-wrap"><table>
            <thead><tr><th>SKU</th><th>Full expected / counted</th><th>Empty expected / counted</th></tr></thead>
            <tbody>{active.opening.items.map(item => <tr key={item.id}><td>{item.product.brand.name} {item.product.sizeKg} kg</td>
              <td>{item.expectedFull} / {item.countedFull}</td><td>{item.expectedEmpty} / {item.countedEmpty}</td></tr>)}</tbody>
          </table></div></details>
          <DayStockMovements rows={movements} />
        </section>
        <div className="cash-layout" id="closing-cash">
          <OperationsCashForm key={active.id} dayId={active.id} actorId={user.id} cashiers={[...cashiers.values()]} owner={owner} canRecordExpense={user.role === "WORKER" && !previousDay} />
          {manager && (fieldWorkersAwaitingReturn.size ? <p className="subtle" role="status">Record a final field stock handback for every assigned worker before closing.</p> : <StockCountForm key={`close:${active.id}`} products={stockSheet} operation={{ action: "CLOSE", dayId: active.id }} />)}
        </div>
      </> : manager && !today?.closedAt && <StockCountForm key="open" products={stockSheet} operation={{ action: "OPEN" }} />}
      {pendingPastReturns.length > 0 && <section className="card cash-list">
        <h2>Field stock differences awaiting owner review</h2>
        <FieldStockReturns records={pendingPastReturns} canReview />
      </section>}
      <section id="cash-discrepancies" className="card cash-list">
        <h2>Unresolved cash discrepancies</h2>
        {issues.length ? issues.map(issue => (
          <article className="cash-record" key={issue.id}>
            <h3>{issue.worker.name} · {issue.day.referenceNo}</h3>
            <p>{issue.actualMinor === null ? "Physical cash count missing" : issue.varianceMinor !== null && issue.varianceMinor < 0 ? "Cash shortage" : "Cash excess"}</p>
            <p>Expected {formatMinor(issue.expectedMinor)}{issue.actualMinor !== null && ` · Counted ${formatMinor(issue.actualMinor)}`}{issue.varianceMinor !== null && ` · Variance ${formatMinor(issue.varianceMinor)}`}</p>
            {issue.explanation && <p>{issue.explanation}</p>}
            {owner && <CashVarianceReview id={issue.id} noteRequired={needsCashResolutionNote(issue)} />}
          </article>
        )) : <p className="subtle">No unresolved cash discrepancies.</p>}
      </section>
      <section className="card cash-list">
        <h2>Closing reports</h2>
        <DateFilter action="/operations" period={scope.period} filters={filters} invalid={scope.invalid} />
        {days.length ? days.slice(0, RECORD_PAGE_SIZE).map(day => (
          <article className="cash-record" key={day.id}>
            <Link className="table-link" href={`/operations/${day.id}`}>{day.referenceNo}</Link> · {stamp(day.openedAt)}
            {day.exceptionNote && <p>Closed with an exception</p>}
          </article>
        )) : <p className="subtle">No closing reports on this page.</p>}
        <RecordPagination page={page} hasMore={days.length > RECORD_PAGE_SIZE} href={next => dateHref("/operations", scope.params, { page: String(next) })} />
      </section>
      </div>
    </main>
  );
}
