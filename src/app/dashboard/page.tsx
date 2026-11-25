import Link from "next/link";
import { redirect } from "next/navigation";
import { AnalyticsPanel } from "@/components/analytics-panel";
import { BossHeader } from "@/components/boss-header";
import { getSession } from "@/lib/auth";
import { getAnalytics } from "@/lib/analytics";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { completedSalesTotals, saleNetMinor } from "@/lib/sale-totals";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "BOSS") redirect("/pos");
  const [analytics, products, completed, sales] = await Promise.all([
    getAnalytics("daily"),
    db.gasProduct.findMany(),
    completedSalesTotals(),
    db.sale.findMany({ where: { status: "COMPLETED" }, include: { client: true, worker: true, payment: { select: { amountMinor: true } }, items: { include: { product: { include: { brand: true } } } } }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const fullStock = products.reduce((sum, product) => sum + product.fullQty, 0);
  const emptyStock = products.reduce((sum, product) => sum + product.emptyQty, 0);
  return <main className="shell"><BossHeader name={session.name} active="dashboard" /><section className="content dashboard-content">
    <div className="page-title-row"><div><div className="eyebrow">Executive overview</div><h1 className="page-title">Good morning, {session.name.split(" ")[0]}</h1><p className="subtle">HUHI Energy sales and stock health.</p></div><span className="dashboard-date">{new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" })}</span></div>
    <AnalyticsPanel initial={analytics} />
    <div className="stat-grid lower-kpis"><article className="card stat"><div className="stat-label">Lifetime recorded revenue</div><div className="stat-value">{formatMinor(completed.revenueMinor)}</div><div className="stat-foot">{completed.completedSales} completed sales</div></article><article className="card stat"><div className="stat-label">Full cylinders</div><div className="stat-value">{fullStock}</div><div className="stat-foot">Physical yard balance</div></article><article className="card stat"><div className="stat-label">Empty shells</div><div className="stat-value">{emptyStock}</div><div className="stat-foot" style={{ color: "#b7791f" }}>Awaiting supplier refill</div></article></div>
    <section className="card"><div className="section-head"><div><h2>Recent deliveries</h2><span className="subtle" style={{ fontSize: 12 }}>Latest completed transactions</span></div><a className="table-link" href="/dashboard/reports">View reports →</a></div><div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Client</th><th>Worker</th><th>Items</th><th>Payment</th><th>Total</th></tr></thead><tbody>{sales.length ? sales.map(sale => <tr key={sale.id}><td style={{ fontWeight: 700 }}><Link className="table-link" href={"/receipts/" + sale.id}>{sale.receiptNo}</Link></td><td>{sale.client.name}</td><td>{sale.worker.name}</td><td>{sale.items.map(item => `${item.product.brand.name} ${item.product.sizeKg}kg ×${item.quantity}`).join(", ")}</td><td>{{ MPESA_STK: "M-Pesa (legacy STK)", MPESA_PAYBILL: "M-Pesa Paybill", CASH: "Cash", CREDIT: "Credit" }[sale.paymentMethod]}</td><td style={{ fontWeight: 700 }}>{formatMinor(saleNetMinor(sale))}</td></tr>) : <tr><td colSpan={6} className="subtle">No completed sales recorded yet.</td></tr>}</tbody></table></div></section>
  </section></main>;
}
