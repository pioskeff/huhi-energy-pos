import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { BusinessReportTable } from "@/components/business-report-table";
import { requireActiveOwner } from "@/lib/auth";
import { customerCategory, productName, reportDate } from "@/lib/business-report";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { reportPeriod, type ReportFilters } from "@/lib/report-period";

export default async function CustomerPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<ReportFilters>;
}) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const [{ id }, filters] = await Promise.all([params, searchParams]);
  const period = filters.period ? reportPeriod(filters) : null;
  const range = period ? { gte: period.from, lt: period.effectiveEnd } : { lt: new Date() };
  const customer = await db.client.findUnique({ where: { id }, include: {
    sales: {
      where: { status: "COMPLETED", OR: [{ completedAt: range }, { completedAt: null, createdAt: range }] },
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: { id: true, receiptNo: true, createdAt: true, completedAt: true, totalAmount: true, paymentMethod: true,
        items: { include: { product: { include: { brand: { select: { name: true } } } } } },
      },
    },
  } });
  if (!customer) notFound();
  const refunds = await db.cashOutflow.findMany({
    where: { kind: "REFUND", refundSale: { clientId: id }, createdAt: range },
    select: { amountMinor: true, referenceNo: true, createdAt: true, refundSale: { select: { id: true, receiptNo: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const history = customer.sales.map(sale => {
    const gross = sale.items.length ? sale.items.reduce((sum, item) => sum + item.subtotal * 100, 0) : sale.totalAmount * 100;
    const discount = sale.items.reduce((sum, item) => sum + item.discountMinor, 0);
    const quantity = sale.items.reduce((sum, item) => sum + item.quantity, 0);
    const weight = sale.items.reduce((sum, item) => sum + item.quantity * item.product.sizeKg, 0);
    const row = [{ label: sale.receiptNo, href: `/receipts/${sale.id}` }, reportDate(sale.completedAt ?? sale.createdAt),
      sale.items.map(item => `${productName(item.product)} × ${item.quantity} (${item.itemType === "REFILL_SWAP" ? "refill" : "outright"})`).join(", "),
      quantity, weight, discount / 100, (gross - discount) / 100];
    return { row, net: gross - discount, discount, quantity, weight };
  });
  const stats = history.reduce((sum, sale) => ({
    net: sum.net + sale.net, discounts: sum.discounts + sale.discount, units: sum.units + sale.quantity, kg: sum.kg + sale.weight,
  }), { net: -refunds.reduce((sum, row) => sum + row.amountMinor, 0), discounts: 0, units: 0, kg: 0 });
  return <main className="shell">
    <BossHeader name={owner.name} active="customers" />
    <section className="content business-report">
      <div className="page-title-row"><h1 className="page-title">{customer.name}</h1><div className="business-actions">
        {period && <Link className="secondary" href={`/dashboard/customers/${id}`}>Lifetime history</Link>}
        <Link className="secondary" href="/dashboard/customers">Customer directory</Link>
      </div></div>
      <p>{[customerCategory(customer.clientType), customer.phone, customer.location].filter(Boolean).join(" · ")}</p>
      <p className="subtle">{period ? `${period.start} to ${period.end} · Africa/Nairobi` : "Lifetime history"}</p>
      {customer.sales.some(sale => sale.paymentMethod === "CREDIT") && <p className="subtle">Legacy credit sales appear in the history. Outstanding customer credit balances are unavailable.</p>}
      <div className="stat-grid business-stats">
        {[["Net purchase value", formatMinor(stats.net)], ["Discounts", formatMinor(stats.discounts)], ["Cylinders purchased", stats.units], ["Kilograms purchased", stats.kg]].map(([label, value]) =>
          <div className="card stat" key={label}><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div>)}
      </div>
      <BusinessReportTable table={{ id: "purchase-history", title: "Purchase history",
        headers: ["Receipt", "Purchased at", "Products", "Cylinders", "Kg", "Discount (KES)", "Before refunds (KES)"], rows: history.map(sale => sale.row) }} />
      <BusinessReportTable table={{ id: "refund-history", title: "Cash refund history", headers: ["Outflow", "Refunded at", "Receipt", "Amount (KES)"],
        rows: refunds.map(row => [row.referenceNo, reportDate(row.createdAt),
          row.refundSale ? { label: row.refundSale.receiptNo, href: `/receipts/${row.refundSale.id}` } : null, row.amountMinor / 100]) }} />
    </section>
  </main>;
}
