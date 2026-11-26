import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DepositHistory } from "@/components/deposit-history";
import { DateFilter } from "@/components/date-filter";
import { PaymentReview } from "@/components/payment-review";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { saleNetMinor } from "@/lib/sale-totals";
import { depositHistorySelect, workerCashTotals } from "@/lib/worker-cash";
import { dateHref, recordDateFilter, saleDateFilter, type ReportFilters } from "@/lib/report-period";

export default async function PaymentsPage({ searchParams }: {
  searchParams: Promise<ReportFilters>;
}) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const params = await searchParams;
  const scope = recordDateFilter(params);
  const salesInRange = saleDateFilter(scope.range);
  const depositPage = readPage(params.depositPage);
  const paymentPage = readPage(params.paymentPage);
  const pendingOnly = params.view === "pending";
  const receiptQuery = typeof params.receipt === "string" ? params.receipt.trim().toUpperCase().slice(0, 64) : "";

  function pageHref(deposit: number, payment: number, pending = pendingOnly) {
    return dateHref("/dashboard/payments", scope.params, {
      depositPage: String(deposit), paymentPage: String(payment), view: pending ? "pending" : "all",
      ...(receiptQuery ? { receipt: receiptQuery } : {}),
    });
  }

  const [cashiers, deposits, payments, pendingCount, receiptMatches] = await Promise.all([
    db.user.findMany({
      where: { OR: [{ role: "WORKER" }, { sales: { some: { payment: { isNot: null }, paymentMethod: "CASH" } } }] },
      orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true },
    }),
    db.cashDeposit.findMany({
      where: { depositedAt: scope.range },
      select: depositHistorySelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (depositPage - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    }),
    db.salePayment.findMany({
      where: { ...(pendingOnly ? { source: "CUSTOMER", reconciledAt: null } : {}), sale: salesInRange },
      orderBy: [{ sale: { createdAt: "desc" } }, { saleId: "desc" }],
      skip: (paymentPage - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
      select: {
        saleId: true, amountMinor: true, referenceCode: true, source: true, payerPhone: true, notes: true, reconciledAt: true,
        reconciledBy: { select: { name: true } },
        sale: { select: { receiptNo: true, completedAt: true, paymentMethod: true, worker: { select: { name: true } } } },
      },
    }),
    db.salePayment.count({ where: { source: "CUSTOMER", reconciledAt: null, sale: salesInRange } }),
    receiptQuery ? db.sale.findMany({
      where: { status: "COMPLETED", receiptNo: { contains: receiptQuery }, ...salesInRange },
      select: { id: true, receiptNo: true, totalAmount: true, payment: { select: { amountMinor: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 25,
    }) : [],
  ]);
  const balances = await Promise.all(cashiers.map(async cashier => ({ ...cashier, ...await workerCashTotals(cashier.id) })));

  return (
    <main className="shell">
      <BossHeader name={owner.name} active="payments" />
      <section className="content cash-workspace">
        <h1 className="page-title">Payments and cash</h1>
        <DateFilter action="/dashboard/payments" period={scope.period} filters={params} invalid={scope.invalid} keep={["view", "receipt"]} />
        <section className="card cash-list">
          <h2>Current worker cash balances</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Worker</th><th>Cash collected</th><th>Recorded deposits</th><th>Verified deposits</th><th>Authorized outflows</th><th>Outstanding</th></tr></thead>
            <tbody>{balances.length ? balances.map(row => (
              <tr key={row.id}><td>{row.name}{!row.isActive && " (inactive)"}</td><td>{formatMinor(row.collectedMinor)}</td><td>{formatMinor(row.depositedMinor)}</td><td>{formatMinor(row.verifiedMinor)}</td><td>{formatMinor(row.outflowMinor)}</td><td><strong>{formatMinor(row.outstandingMinor)}</strong></td></tr>
            )) : <tr><td colSpan={6}>No cashiers found.</td></tr>}</tbody>
          </table></div>
        </section>
        <div className="cash-layout">
          <section className="card cash-list">
            <h2>Cash deposits</h2>
            {deposits.length ? deposits.slice(0, RECORD_PAGE_SIZE).map(deposit => (
              <article className="cash-record" key={deposit.id}>
                <DepositHistory deposit={deposit} />
                {deposit.status !== "VOIDED" && <PaymentReview key={deposit.status} endpoint={`/api/cash-deposits/${deposit.id}/review`} depositStatus={deposit.status} />}
              </article>
            )) : <p className="subtle">No deposits on this page.</p>}
            <RecordPagination page={depositPage} hasMore={deposits.length > RECORD_PAGE_SIZE} href={next => pageHref(next, paymentPage)} />
          </section>
          <section className="card cash-list">
            <h2>Sales payments</h2>
            <form className="receipt-lookup" action="/dashboard/payments">
              {scope.params && Array.from(scope.params).map(([key, value]) => <input type="hidden" name={key} key={key} value={value} />)}
              {pendingOnly && <input type="hidden" name="view" value="pending" />}
              <label className="form-label">Find a receipt<input name="receipt" defaultValue={receiptQuery} maxLength={64} required /></label>
              <button className="secondary">Search</button>
            </form>
            {receiptQuery && (
              <div className="cash-record">
                <h3>Receipts matching {receiptQuery}</h3>
                {receiptMatches.length ? receiptMatches.map(sale => (
                  <p key={sale.id}><Link className="table-link" href={`/receipts/${sale.id}`}>{sale.receiptNo}</Link> · {formatMinor(saleNetMinor(sale))}</p>
                )) : <p className="subtle">No matching receipts.</p>}
                <Link className="table-link" href={dateHref("/dashboard/payments", scope.params, { view: pendingOnly ? "pending" : "" })}>Clear search</Link>
              </div>
            )}
            <div className="payment-filters">
              <Link href={pageHref(depositPage, 1, false)} aria-current={!pendingOnly ? "page" : undefined}>All payments</Link>
              <Link href={pageHref(depositPage, 1, true)} aria-current={pendingOnly ? "page" : undefined}>Paybill to reconcile ({pendingCount})</Link>
            </div>
            {payments.length ? payments.slice(0, RECORD_PAGE_SIZE).map(payment => (
              <article className="cash-record" key={payment.saleId}>
                <div className="cash-record-heading"><h3><Link className="table-link" href={`/receipts/${payment.saleId}`}>{payment.sale.receiptNo}</Link></h3><strong>{formatMinor(payment.amountMinor)}</strong></div>
                <p>{payment.sale.paymentMethod === "CASH" ? "Cash" : "M-Pesa Paybill"} · {payment.sale.worker.name}</p>
                {payment.sale.completedAt && <p className="subtle">{payment.sale.completedAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p>}
                {payment.referenceCode && <p>{payment.referenceCode}{payment.payerPhone && ` · ${payment.payerPhone}`}</p>}
                {payment.notes && <p>{payment.notes}</p>}
                {payment.source === "BUSINESS" && <p>Business confirmation recorded</p>}
                {payment.source === "CUSTOMER" && (payment.reconciledAt
                  ? <p>Customer confirmation · reconciled by {payment.reconciledBy?.name} on {payment.reconciledAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p>
                  : <><p>Customer confirmation · awaiting reconciliation</p><PaymentReview endpoint={`/api/sales/${payment.saleId}/reconcile`} /></>)}
              </article>
            )) : <p className="subtle">No matching payments.</p>}
            <RecordPagination page={paymentPage} hasMore={payments.length > RECORD_PAGE_SIZE} href={next => pageHref(depositPage, next)} />
          </section>
        </div>
      </section>
    </main>
  );
}
