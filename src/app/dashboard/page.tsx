import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "BOSS") redirect("/pos");
  const [products, completed, sales] = await Promise.all([
    db.gasProduct.findMany({ include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] }),
    db.sale.aggregate({ where: { status: "COMPLETED" }, _sum: { totalAmount: true }, _count: true }),
    db.sale.findMany({ where: { status: "COMPLETED" }, include: { client: true, worker: true, items: { include: { product: { include: { brand: true } } } } }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const fullStock = products.reduce((sum, product) => sum + product.fullQty, 0);
  const emptyStock = products.reduce((sum, product) => sum + product.emptyQty, 0);
  return <main className="shell">
    <header className="topbar"><Brand /><div className="user-chip"><span>Owner workspace</span><span className="avatar">{session.name.slice(0, 1).toUpperCase()}</span><LogoutButton /></div></header>
    <section className="content">
      <div className="eyebrow">Tuesday, 17 November 2026 · Overview</div><h1 className="page-title">Good morning, {session.name.split(" ")[0]}</h1><p className="subtle">Here is the current HUHI Energy operation snapshot.</p>
      <div className="stat-grid">
        <article className="card stat"><div className="stat-label">Recorded revenue</div><div className="stat-value">KES {(completed._sum.totalAmount ?? 0).toLocaleString("en-KE")}</div><div className="stat-foot">All completed sales</div></article>
        <article className="card stat"><div className="stat-label">Completed sales</div><div className="stat-value">{completed._count}</div><div className="stat-foot">Settled transactions</div></article>
        <article className="card stat"><div className="stat-label">Full cylinders</div><div className="stat-value">{fullStock}</div><div className="stat-foot">Ready for delivery</div></article>
        <article className="card stat"><div className="stat-label">Empty shells</div><div className="stat-value">{emptyStock}</div><div className="stat-foot" style={{ color: "#d97706" }}>Awaiting refill</div></article>
      </div>
      <section className="card"><div className="section-head"><div><h2>Recent deliveries</h2><span className="subtle" style={{ fontSize: 12 }}>Latest completed transactions</span></div><span className="badge">Live stock</span></div>
        <div className="table-wrap"><table><thead><tr><th>Receipt</th><th>Client</th><th>Worker</th><th>Items</th><th>Payment</th><th>Total</th></tr></thead><tbody>
          {sales.length ? sales.map(sale => <tr key={sale.id}><td style={{ fontWeight: 700 }}>{sale.receiptNo}</td><td>{sale.client.name}</td><td>{sale.worker.name}</td><td>{sale.items.map(item => `${item.product.brand.name} ${item.product.sizeKg}kg ×${item.quantity}`).join(", ")}</td><td>{sale.paymentMethod === "MPESA_STK" ? "M-Pesa" : sale.paymentMethod}</td><td style={{ fontWeight: 700 }}>KES {sale.totalAmount.toLocaleString("en-KE")}</td></tr>) : <tr><td colSpan={6} className="subtle">No completed sales yet. Seeded catalog stock is ready for setup.</td></tr>}
        </tbody></table></div>
      </section>
      <div className="mobile-nav"><span>Overview</span><span>Inventory</span><span>Reports</span></div>
    </section>
  </main>;
}
