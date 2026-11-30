import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DateFilter } from "@/components/date-filter";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkerHeader } from "@/components/worker-header";
import { getActiveSession } from "@/lib/auth";
import { productName, reportDate } from "@/lib/business-report";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { dateHref, recordDateFilter, saleDateFilter, type ReportFilters } from "@/lib/report-period";
import { saleVisibility } from "@/lib/sale-history";
import { saleNetMinor } from "@/lib/sale-totals";

const method = { CASH: "Cash", MPESA_PAYBILL: "Direct Paybill", MPESA_STK: "Legacy M-Pesa STK", CREDIT: "Legacy credit" };

export default async function SalesPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const actor = await getActiveSession();
  if (!actor) redirect("/login");
  const owner = actor.role === "BOSS";
  const manager = actor.role === "MANAGER";
  const filters = await searchParams;
  const scope = recordDateFilter(filters);
  const page = readPage(filters.page);
  const pending = filters.view === "pending";
  const receipt = typeof filters.receipt === "string" ? filters.receipt.trim().slice(0, 80) : "";
  const sales = await db.sale.findMany({
    where: {
      status: "COMPLETED", AND: [saleDateFilter(scope.range), saleVisibility(actor)],
      receiptNo: receipt ? { contains: receipt } : undefined,
      payment: pending ? { is: { source: "CUSTOMER", reconciledAt: null } } : undefined,
    },
    select: {
      id: true, receiptNo: true, createdAt: true, completedAt: true, totalAmount: true, paymentMethod: true,
      client: { select: { name: true } }, worker: { select: { name: true } },
      payment: { select: { amountMinor: true, source: true, reconciledAt: true } },
      items: { select: { quantity: true, product: { select: { sizeKg: true, brand: { select: { name: true } } } } } },
    },
    orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
  });
  const view = pending ? "pending" : "";
  return <main className="shell">
    {owner ? <BossHeader name={actor.name} active="sales" /> : manager ? <WorkspaceHeader name={actor.name} active="/sales" manager /> : <WorkerHeader name={actor.name} active="/sales" />}
    <section className="content">
      <div className="page-title-row"><h1 className="page-title">{owner ? "Sales" : manager ? "Yard and worker sales" : "My sales"}</h1>
        {!owner && <Link className="secondary" href="/pos">New sale</Link>}
      </div>
      <DateFilter action="/sales" period={scope.period} filters={filters} invalid={scope.invalid} keep={["view"]}>
        <label className="form-label">Receipt number<input name="receipt" maxLength={80} defaultValue={receipt} /></label>
      </DateFilter>
      <div className="payment-filters">
        <Link href={dateHref("/sales", scope.params, { receipt })} aria-current={!pending ? "page" : undefined}>All completed sales</Link>
        <Link href={dateHref("/sales", scope.params, { view: "pending", receipt })} aria-current={pending ? "page" : undefined}>Paybill awaiting review</Link>
      </div>
      <section className="card">
        {sales.length ? <div className="table-wrap" role="region" aria-label="Completed sales" tabIndex={0}><table>
          <thead><tr><th>Receipt</th><th>Time</th><th>Customer</th>{(owner || manager) && <th>Recorded by</th>}<th>Products</th><th>Payment</th><th>Amount</th></tr></thead>
          <tbody>{sales.slice(0, RECORD_PAGE_SIZE).map(sale => <tr key={sale.id}>
            <td><Link className="table-link" href={`/receipts/${sale.id}`}>{sale.receiptNo}</Link></td>
            <td>{reportDate(sale.completedAt ?? sale.createdAt)}</td><td>{sale.client.name}</td>{(owner || manager) && <td>{sale.worker.name}</td>}
            <td>{sale.items.map(item => `${productName(item.product)} ×${item.quantity}`).join(", ")}</td>
            <td>{method[sale.paymentMethod]}{sale.payment?.source === "CUSTOMER" && (sale.payment.reconciledAt ? " · Verified" : " · Awaiting review")}</td>
            <td>{formatMinor(saleNetMinor(sale))}</td>
          </tr>)}</tbody>
        </table></div> : <p className="business-empty subtle">No completed sales match these filters.</p>}
        <RecordPagination page={page} hasMore={sales.length > RECORD_PAGE_SIZE}
          href={next => dateHref("/sales", scope.params, { page: String(next), view, receipt })} />
      </section>
    </section>
  </main>;
}
