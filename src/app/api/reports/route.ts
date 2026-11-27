import { NextResponse } from "next/server";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { nairobiDateParts, nairobiMidnightUtc } from "@/lib/business-time";
import { saleNetMinor } from "@/lib/sale-totals";
import { formatMinor } from "@/lib/money";

export async function GET(request: Request) {
  const boss = await requireActiveOwner();
  if (!boss) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const type = params.get("type") === "q4" ? "q4" : "yearly";
  const requestedYear = Number(params.get("year"));
  const year = Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= 2100 ? requestedYear : nairobiDateParts(new Date()).year;
  const start = nairobiMidnightUtc(year, type === "q4" ? 9 : 0);
  const end = nairobiMidnightUtc(year + 1, 0);
  const months = type === "q4" ? [9, 10, 11] : Array.from({ length: 12 }, (_, month) => month);

  const [sales, audits] = await Promise.all([
    db.sale.findMany({ where: { status: "COMPLETED", createdAt: { gte: start, lt: end } }, include: { client: true, worker: true, payment: { select: { amountMinor: true } }, items: { include: { product: { include: { brand: true } } } } }, orderBy: { createdAt: "asc" } }),
    db.stockTake.findMany({ where: { createdAt: { gte: start, lt: end } }, include: { items: true } }),
  ]);
  const monthly = months.map(month => ({ month, label: new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-KE", { month: "long", timeZone: "UTC" }), revenue: 0, sales: 0, cylinders: 0 }));
  const monthMap = new Map(monthly.map(item => [item.month, item]));
  const brandMap = new Map<string, { revenue: number; cylinders: number; kg6: number; kg13: number; kg50: number }>();
  const workerMap = new Map<string, { name: string; sales: number; revenue: number; cylinders: number }>();
  const clientMap = new Map<string, { name: string; phone: string; sales: number; revenue: number }>();
  let revenue = 0;
  let cylinders = 0;
  let refillCylinders = 0;
  let outrightCylinders = 0;
  for (const sale of sales) {
    const net = saleNetMinor(sale);
    revenue += net;
    const month = monthMap.get(nairobiDateParts(sale.createdAt).month);
    if (month) { month.revenue += net; month.sales += 1; }
    const worker = workerMap.get(sale.workerId) ?? { name: sale.worker.name, sales: 0, revenue: 0, cylinders: 0 };
    worker.sales += 1; worker.revenue += net; workerMap.set(sale.workerId, worker);
    const client = clientMap.get(sale.clientId) ?? { name: sale.client.name, phone: sale.client.phone, sales: 0, revenue: 0 };
    client.sales += 1; client.revenue += net; clientMap.set(sale.clientId, client);
    for (const item of sale.items) {
      cylinders += item.quantity;
      if (month) month.cylinders += item.quantity;
      if (item.itemType === "REFILL_SWAP") refillCylinders += item.quantity; else outrightCylinders += item.quantity;
      const brand = brandMap.get(item.product.brand.name) ?? { revenue: 0, cylinders: 0, kg6: 0, kg13: 0, kg50: 0 };
      brand.revenue += item.subtotal * 100 - item.discountMinor; brand.cylinders += item.quantity;
      if (item.product.sizeKg === 6) brand.kg6 += item.quantity;
      if (item.product.sizeKg === 13) brand.kg13 += item.quantity;
      if (item.product.sizeKg === 50) brand.kg50 += item.quantity;
      brandMap.set(item.product.brand.name, brand);
    }
  }
  let previousRevenue = 0;
  const monthlyWithGrowth = monthly.map(item => {
    const growthRate = previousRevenue === 0 ? null : (item.revenue - previousRevenue) / previousRevenue * 100;
    previousRevenue = item.revenue;
    return { ...item, growthRate };
  });
  const quarterly = [0, 1, 2, 3].map(q => {
    const monthsInQuarter = monthly.filter(item => Math.floor(item.month / 3) === q);
    return { quarter: `Q${q + 1}`, revenue: monthsInQuarter.reduce((sum, item) => sum + item.revenue, 0), cylinders: monthsInQuarter.reduce((sum, item) => sum + item.cylinders, 0) };
  }).filter(quarter => type === "yearly" || quarter.quarter === "Q4");
  const brands = [...brandMap.entries()].map(([name, values]) => ({ name, ...values, share: revenue ? values.revenue / revenue * 100 : 0 })).sort((a, b) => b.revenue - a.revenue);
  const workers = [...workerMap.values()].sort((a, b) => b.revenue - a.revenue);
  const topClients = [...clientMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  const variance = audits.filter(audit => audit.status === null || audit.status === "APPROVED")
    .flatMap(audit => audit.items).reduce((sum, item) => ({ full: sum.full + item.varianceFull, empty: sum.empty + item.varianceEmpty }), { full: 0, empty: 0 });
  const pendingCount = audits.filter(audit => audit.status === "PENDING").length;
  const bestMonth = [...monthly].sort((a, b) => b.revenue - a.revenue)[0];
  const insights = [
    revenue ? `${brands[0]?.name ?? "No single brand"} leads with ${brands[0]?.share.toFixed(1) ?? "0.0"}% of revenue.` : "No completed sales were recorded in this reporting period.",
    bestMonth?.revenue ? `${bestMonth.label} was the strongest month at ${formatMinor(bestMonth.revenue)}.` : "No month has recorded revenue in this reporting period.",
    `${refillCylinders} refill swaps and ${outrightCylinders} outright purchases were completed.`,
  ];
  const inKes = <T extends { revenue: number }>(rows: T[]) => rows.map(row => ({ ...row, revenue: row.revenue / 100 }));
  return NextResponse.json({
    type, year, start: start.toISOString(), end: end.toISOString(), revenue: revenue / 100,
    salesCount: sales.length, cylinders, refillCylinders, outrightCylinders,
    weightSplit: {
      kg6: brands.reduce((sum, brand) => sum + brand.kg6, 0),
      kg13: brands.reduce((sum, brand) => sum + brand.kg13, 0),
      kg50: brands.reduce((sum, brand) => sum + brand.kg50, 0),
    },
    monthly: inKes(monthlyWithGrowth), quarterly: inKes(quarterly), brands: inKes(brands),
    workers: inKes(workers), topClients: inKes(topClients), stockVariance: { ...variance, auditCount: audits.length, pendingCount }, insights,
  });
}
