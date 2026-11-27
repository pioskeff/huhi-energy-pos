import { db } from "@/lib/db";
import { nairobiDateParts as localParts, nairobiMidnightUtc as localMidnightUtc } from "@/lib/business-time";
import { saleNetMinor } from "@/lib/sale-totals";

export type Period = "daily" | "weekly" | "monthly" | "yearly";

export function periodWindow(period: Period, now = new Date()) {
  const local = localParts(now);
  if (period === "daily") {
    const start = localMidnightUtc(local.year, local.month, local.day);
    return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
  }
  if (period === "weekly") {
    const weekday = new Date(Date.UTC(local.year, local.month, local.day)).getUTCDay();
    const monday = local.day - ((weekday + 6) % 7);
    const start = localMidnightUtc(local.year, local.month, monday);
    return { start, end: new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000) };
  }
  if (period === "monthly") {
    return { start: localMidnightUtc(local.year, local.month, 1), end: localMidnightUtc(local.year, local.month + 1, 1) };
  }
  return { start: localMidnightUtc(local.year, 0, 1), end: localMidnightUtc(local.year + 1, 0, 1) };
}

function bucketsFor(period: Period, start: Date) {
  const localStart = localParts(start);
  if (period === "daily") return Array.from({ length: 24 }, (_, hour) => ({ key: String(hour), label: `${String(hour).padStart(2, "0")}:00`, revenue: 0, cylinders: 0 }));
  if (period === "weekly") return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(Date.UTC(localStart.year, localStart.month, localStart.day + index));
    const key = `${day.getUTCFullYear()}-${day.getUTCMonth() + 1}-${day.getUTCDate()}`;
    return { key, label: day.toLocaleDateString("en-KE", { weekday: "short", timeZone: "UTC" }), revenue: 0, cylinders: 0 };
  });
  if (period === "monthly") {
    const days = new Date(Date.UTC(localStart.year, localStart.month + 1, 0)).getUTCDate();
    return Array.from({ length: days }, (_, index) => ({ key: String(index + 1), label: String(index + 1), revenue: 0, cylinders: 0 }));
  }
  return Array.from({ length: 12 }, (_, month) => ({ key: String(month), label: new Date(Date.UTC(localStart.year, month, 1)).toLocaleDateString("en-KE", { month: "short", timeZone: "UTC" }), revenue: 0, cylinders: 0 }));
}

function bucketKey(period: Period, date: Date) {
  const parts = localParts(date);
  if (period === "daily") return String(parts.hour);
  if (period === "monthly") return String(parts.day);
  if (period === "yearly") return String(parts.month);
  return `${parts.year}-${parts.month + 1}-${parts.day}`;
}

export async function getAnalytics(period: Period, now = new Date()) {
  const { start, end } = periodWindow(period, now);
  const [sales, paybillPendingCount] = await Promise.all([
    db.sale.findMany({ where: { status: "COMPLETED", createdAt: { gte: start, lt: end } }, include: { payment: { select: { amountMinor: true } }, items: { include: { product: { include: { brand: true } } } } }, orderBy: { createdAt: "asc" } }),
    db.salePayment.count({ where: { source: "CUSTOMER", reconciledAt: null, sale: { status: "COMPLETED", paymentMethod: "MPESA_PAYBILL", createdAt: { gte: start, lt: end } } } }),
  ]);
  const trend = bucketsFor(period, start);
  const brandMap = new Map<string, { revenue: number; volume: number }>();
  const weightMap = new Map<string, { kg6: number; kg13: number; kg50: number }>();
  let revenue = 0;
  let cylindersSold = 0;
  let refillVolume = 0;
  let outrightVolume = 0;
  let paybillRevenue = 0;
  for (const sale of sales) {
    const net = saleNetMinor(sale);
    revenue += net;
    if (sale.paymentMethod === "MPESA_PAYBILL") paybillRevenue += net;
    const bucket = trend.find(item => item.key === bucketKey(period, sale.createdAt));
    if (bucket) bucket.revenue += net;
    for (const item of sale.items) {
      cylindersSold += item.quantity;
      if (item.itemType === "REFILL_SWAP") refillVolume += item.quantity; else outrightVolume += item.quantity;
      if (bucket) bucket.cylinders += item.quantity;
      const brand = item.product.brand.name;
      const brandStat = brandMap.get(brand) ?? { revenue: 0, volume: 0 };
      brandStat.revenue += item.subtotal * 100 - item.discountMinor; brandStat.volume += item.quantity; brandMap.set(brand, brandStat);
      const weightStat = weightMap.get(brand) ?? { kg6: 0, kg13: 0, kg50: 0 };
      if (item.product.sizeKg === 6) weightStat.kg6 += item.quantity;
      if (item.product.sizeKg === 13) weightStat.kg13 += item.quantity;
      if (item.product.sizeKg === 50) weightStat.kg50 += item.quantity;
      weightMap.set(brand, weightStat);
    }
  }
  const brands = [...brandMap.entries()].map(([name, values]) => ({ name, volume: values.volume, revenue: values.revenue / 100, share: revenue ? values.revenue / revenue * 100 : 0 })).sort((a, b) => b.revenue - a.revenue);
  const brandWeights = [...weightMap.entries()].map(([brand, values]) => ({ brand, ...values }));
  return {
    period, start: start.toISOString(), end: end.toISOString(), revenue: revenue / 100, salesCount: sales.length,
    cylindersSold, refillVolume, outrightVolume, paybillRevenue: paybillRevenue / 100, paybillPendingCount, brands, brandWeights,
    trend: trend.map(item => ({ ...item, revenue: item.revenue / 100 })),
  };
}

export function assertPeriod(value: string | null): Period {
  if (value === "weekly" || value === "monthly" || value === "yearly") return value;
  return "daily";
}

