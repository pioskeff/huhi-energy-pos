import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DateFilter } from "@/components/date-filter";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { WorkspaceHeader } from "@/components/workspace-header";
import { requireInventoryOperator } from "@/lib/auth";
import { productName, reportDate } from "@/lib/business-report";
import { db } from "@/lib/db";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

export default async function StockMovementsPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const operator = await requireInventoryOperator();
  if (!operator) redirect("/");
  const filters = await searchParams;
  const scope = recordDateFilter(filters);
  const page = readPage(filters.page);
  const rows = await db.stockMovement.findMany({
    where: { createdAt: scope.range },
    include: { product: { select: { sizeKg: true, brand: { select: { name: true } } } }, user: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
  });
  return <main className="shell">
    {operator.role === "BOSS" ? <BossHeader name={operator.name} active="inventory" /> : <WorkspaceHeader name={operator.name} active="/dashboard/inventory" manager />}
    <section className="content">
      <div className="page-title-row"><h1 className="page-title">Stock movement history</h1><Link className="secondary" href="/dashboard/inventory">Back to inventory</Link></div>
      <DateFilter action="/dashboard/inventory/movements" period={scope.period} filters={filters} invalid={scope.invalid} />
      <section className="card">
        {rows.length ? <div className="table-wrap" role="region" tabIndex={0} aria-label="Stock movements"><table>
          <thead><tr><th>Time</th><th>Product</th><th>Movement</th><th>Full</th><th>Empty</th><th>Damaged full</th><th>Damaged empty</th><th>Recorded by</th><th>Reference</th></tr></thead>
          <tbody>{rows.slice(0, RECORD_PAGE_SIZE).map(row => <tr key={row.id}>
            <td>{reportDate(row.createdAt)}</td><td>{productName(row.product)}</td><td>{row.type.replaceAll("_", " ")}</td>
            <td>{row.fullDelta}</td><td>{row.emptyDelta}</td><td>{row.damagedFullDelta}</td><td>{row.damagedEmptyDelta}</td>
            <td>{row.user.name}</td><td>{row.referenceNo ?? "—"}</td>
          </tr>)}</tbody>
        </table></div> : <p className="business-empty subtle">No stock movements in the selected period.</p>}
        <RecordPagination page={page} hasMore={rows.length > RECORD_PAGE_SIZE} href={next => dateHref("/dashboard/inventory/movements", scope.params, { page: String(next) })} />
      </section>
    </section>
  </main>;
}
