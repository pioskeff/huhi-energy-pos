import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DateFilter } from "@/components/date-filter";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { requireActiveOwner } from "@/lib/auth";
import { reportDate } from "@/lib/business-report";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const filters = await searchParams;
  const scope = recordDateFilter(filters);
  const page = readPage(filters.page);
  const rows = await db.cashOutflow.findMany({
    where: { createdAt: scope.range },
    select: { id: true, referenceNo: true, createdAt: true, kind: true, note: true, amountMinor: true, externalReference: true,
      approvedBy: { select: { name: true } }, worker: { select: { name: true } }, refundSale: { select: { id: true, receiptNo: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
  });
  return <main className="shell">
    <BossHeader name={owner.name} active="expenses" />
    <section className="content cash-workspace">
      <div className="page-title-row"><h1 className="page-title">Expenses and cash refunds</h1><Link className="secondary" href="/operations#closing-cash">Record a cash outflow</Link></div>
      <DateFilter action="/dashboard/expenses" period={scope.period} filters={filters} invalid={scope.invalid} />
      <section className="card cash-list">
        {!rows.length && <p className="subtle">No cash outflows in the selected period.</p>}
        {rows.slice(0, RECORD_PAGE_SIZE).map(row => <article className="cash-record" key={row.id}>
          <div className="cash-record-heading"><h2>{row.kind === "EXPENSE" ? "Expense" : "Cash refund"} · {row.referenceNo}</h2><strong>{formatMinor(row.amountMinor)}</strong></div>
          <p className="subtle">{reportDate(row.createdAt)} · Cashier {row.worker.name} · Approved by {row.approvedBy.name}</p>
          <p>{row.note} · {row.externalReference}
            {row.refundSale && <> · <Link className="table-link" href={`/receipts/${row.refundSale.id}`}>{row.refundSale.receiptNo}</Link></>}
          </p>
        </article>)}
        <RecordPagination page={page} hasMore={rows.length > RECORD_PAGE_SIZE} href={next => dateHref("/dashboard/expenses", scope.params, { page: String(next) })} />
      </section>
    </section>
  </main>;
}
