import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DateFilter } from "@/components/date-filter";
import { OfflineActivity } from "@/components/offline-activity";
import { StockCountForm } from "@/components/stock-count-form";
import { StockCountReview } from "@/components/stock-count-review";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { WorkspaceHeader } from "@/components/workspace-header";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

const statuses = { MATCHED: "Matched", PENDING: "Awaiting review", APPROVED: "Adjusted", REJECTED: "Rejected" };
const sign = (value: number) => value > 0 ? `+${value}` : String(value);
const stamp = (date: Date) => date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

export default async function StockCountsPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const user = await getActiveSession();
  if (!user) redirect("/login");
  if (user.role === "WORKER") redirect("/pos/home");
  const owner = user.role === "BOSS";
  const query = await searchParams;
  const scope = recordDateFilter(query);
  const page = readPage(query.page);
  const pending = query.view === "pending";
  const [products, audits] = await Promise.all([
    db.gasProduct.findMany({
      where: { brand: { isActive: true } },
      select: { id: true, sizeKg: true, fullQty: true, emptyQty: true, stockVersion: true, brand: { select: { name: true } } },
      orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }],
    }),
    db.stockTake.findMany({
      where: { ...(pending ? { status: "PENDING" } : {}), createdAt: scope.range },
      include: { user: { select: { name: true } }, reviewedBy: { select: { name: true } }, items: {
        include: { product: { select: { sizeKg: true, brand: { select: { name: true } } } } },
      } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    }),
  ]);
  return (
    <main className="shell">
      {owner ? <BossHeader name={user.name} active="inventory" /> : <WorkspaceHeader name={user.name} active="/stock-counts" manager />}
      <div className="content cash-workspace">
      <div className="page-title-row">
        <h1 className="page-title">Stock counts</h1>
        <Link className="secondary" href="/dashboard/inventory">Back to inventory</Link>
      </div>
      {user.role === "MANAGER" && <OfflineActivity accountId={user.id} />}
      <StockCountForm offlineAccountId={user.role === "MANAGER" ? user.id : undefined} products={products.map(({ brand, sizeKg, ...counts }) => ({ ...counts, label: `${brand.name} ${sizeKg} kg` }))} />
      <section className="card cash-list">
        <h2>Count history and variances</h2>
        <DateFilter action="/stock-counts" period={scope.period} filters={query} invalid={scope.invalid} keep={["view"]} />
        <nav className="payment-filters" aria-label="Count history">
          <Link href={dateHref("/stock-counts", scope.params)} aria-current={!pending ? "page" : undefined}>All counts</Link>
          <Link href={dateHref("/stock-counts", scope.params, { view: "pending" })} aria-current={pending ? "page" : undefined}>Awaiting review</Link>
        </nav>
        {!audits.length && <p className="subtle">No counts on this page.</p>}
        {audits.slice(0, RECORD_PAGE_SIZE).map(audit => (
          <article className="cash-record" key={audit.id}>
            <div className="cash-record-heading"><h3>{audit.auditCode}</h3><strong>{audit.status ? statuses[audit.status] : "Legacy count"}</strong></div>
            <p>{audit.user.name} · {stamp(audit.createdAt)}</p>
            {audit.notes && <p>{audit.notes}</p>}
            {audit.reviewedBy && audit.reviewedAt && <p>Reviewed by {audit.reviewedBy.name} · {stamp(audit.reviewedAt)}{audit.reviewNote && ` · ${audit.reviewNote}`}</p>}
            <details open={audit.status === "PENDING"}>
              <summary>Full and empty count details</summary>
              <div className="table-wrap"><table>
                <thead><tr><th>SKU</th><th>Full expected / counted</th><th>Full variance</th><th>Empty expected / counted</th><th>Empty variance</th>{owner && <th>Full variance value</th>}</tr></thead>
                <tbody>{audit.items.map(item => (
                  <tr key={item.id}>
                    <td>{item.product.brand.name} {item.product.sizeKg} kg</td>
                    <td>{item.expectedFull} / {item.countedFull}</td><td>{sign(item.varianceFull)}</td>
                    <td>{item.expectedEmpty} / {item.countedEmpty}</td><td>{sign(item.varianceEmpty)}</td>
                    {owner && <td>{item.estimatedFullUnitCostMinor === null ? "—" : `${formatMinor(item.varianceFull * item.estimatedFullUnitCostMinor)}${item.costEstimated ? " (sample)" : ""}`}</td>}
                  </tr>
                ))}</tbody>
              </table></div>
            </details>
            {owner && audit.status === "PENDING" && <StockCountReview id={audit.id} />}
          </article>
        ))}
        <RecordPagination page={page} hasMore={audits.length > RECORD_PAGE_SIZE} href={next => dateHref("/stock-counts", scope.params, { page: String(next), view: pending ? "pending" : "" })} />
      </section>
      </div>
    </main>
  );
}
