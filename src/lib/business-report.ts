import { Prisma } from "@prisma/client";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { closeReportSchema } from "@/lib/day-summary";
import { db } from "@/lib/db";
import { entryLabels } from "@/lib/inventory-labels";
import { dateField, type ReportPeriod } from "@/lib/report-period";
import { saleNetMinor } from "@/lib/sale-totals";

type Cell = string | number | null | { label: string; href: string };
export type ReportTable = {
  id: string;
  title: string;
  headers: string[];
  rows: Cell[][];
  note?: string;
};

const kes = (minor: number | null) => minor === null ? null : minor / 100;
export const reportDate = (date: Date | null) => date?.toLocaleString("en-KE", {
  timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short",
}) ?? null;
export const customerCategory = (type: string) => type === "RETAIL" ? "Retail" : "Household";
export const productName = (product: { sizeKg: number; brand: { name: string } }) =>
  `${product.brand.name} ${product.sizeKg} kg`;

export const rankingMetrics = ["revenue", "units", "kg", "orders", "profit"] as const;
export const brandMetrics = ["revenue", "units", "kg"] as const;
type Totals = { revenue: number; units: number; kg: number; orders: number; cost: number; unknown: number; sampled: number; discount: number; refunds: number };
const totals = (): Totals => ({ revenue: 0, units: 0, kg: 0, orders: 0, cost: 0, unknown: 0, sampled: 0, discount: 0, refunds: 0 });
const profit = (row: Totals) => row.unknown ? null : row.revenue - row.cost;
const quality = (row: Totals) => row.unknown ? "Incomplete" : row.sampled ? "Sample costs" : "Recorded costs";
const metric = (row: Totals, key: typeof rankingMetrics[number]) => key === "profit" ? profit(row) : row[key];

function reportOption<T extends string>(options: readonly T[], raw: unknown): T {
  return options.find(option => option === raw) ?? options[0];
}

export function reportSelections(filters: { rank?: unknown; share?: unknown }) {
  return { rank: reportOption(rankingMetrics, filters.rank), share: reportOption(brandMetrics, filters.share) };
}

export async function loadBusinessReport(period: ReportPeriod, selection: ReturnType<typeof reportSelections>, overview = false) {
  const { from, effectiveEnd: end } = period;
  const range = { gte: from, lt: end };
  const endKey = period.end.replaceAll("-", "");
  const startKey = period.start.replaceAll("-", "");
  const reportStarted = from < end;
  const product = { select: { sizeKg: true, brand: { select: { id: true, name: true } } } } satisfies Prisma.GasProductDefaultArgs;
  const chronological = [{ createdAt: "asc" }, { id: "asc" }] as const;
  const payment = { select: { amountMinor: true, referenceCode: true, source: true, reconciledAt: true } } as const;
  const client = { select: { id: true, name: true, clientType: true } } as const;

  const data = await db.$transaction(async tx => {
    const [settings, sales, entries, deposits, outflows, products, movements, counts, days, variances, balances] = await Promise.all([
      tx.businessSettings.findUnique({ where: { id: BUSINESS_SETTINGS_ID } }),
      tx.sale.findMany({
        where: { status: "COMPLETED", OR: [{ completedAt: range }, { completedAt: null, createdAt: range }] },
        include: { client, payment, worker: { select: { name: true } }, items: { include: { product }, orderBy: { id: "asc" } } },
        orderBy: [...chronological],
      }),
      overview ? [] : tx.inventoryEntry.findMany({
        where: { createdAt: range, type: { in: ["PURCHASE", "EXCHANGE"] } },
        include: { lines: { include: { product }, orderBy: { id: "asc" } } }, orderBy: [...chronological],
      }),
      tx.cashDeposit.findMany({
        where: { depositedAt: range, createdAt: { lt: end } },
        select: {
          referenceNo: true, referenceCode: true, depositedAt: true, amountMinor: true, status: true,
          worker: { select: { name: true } },
          reviews: { select: { createdAt: true, fromStatus: true }, orderBy: [...chronological] },
        },
        orderBy: [{ depositedAt: "asc" }, { id: "asc" }],
      }),
      tx.cashOutflow.findMany({
        where: { createdAt: range },
        include: { worker: { select: { name: true } }, approvedBy: { select: { name: true } }, refundSale: {
          include: { client, items: { include: { product }, orderBy: { id: "asc" } } },
        } },
        orderBy: [...chronological],
      }),
      overview ? [] : tx.gasProduct.findMany({
        include: { brand: { select: { name: true } } },
        orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }],
      }),
      overview ? [] : tx.stockMovement.findMany({ where: { createdAt: { gte: from } }, orderBy: [...chronological] }),
      overview ? [] : tx.stockTake.findMany({
        where: { createdAt: range, items: { some: { OR: [{ varianceFull: { not: 0 } }, { varianceEmpty: { not: 0 } }] } } },
        include: { items: { include: { product } }, user: { select: { name: true } }, openingFor: { select: { referenceNo: true } },
          closingFor: { select: { referenceNo: true } } }, orderBy: [...chronological],
      }),
      overview ? [] : tx.businessDay.findMany({
        where: { dayKey: { gte: startKey, lte: endKey }, openedAt: { lt: end } },
        include: { opening: { select: { auditCode: true } }, closing: { select: { auditCode: true } },
          openedBy: { select: { name: true } }, closedBy: { select: { name: true } } }, orderBy: { dayKey: "asc" },
      }),
      overview ? [] : tx.cashVariance.findMany({
        where: { createdAt: range },
        include: { worker: { select: { name: true } }, day: { select: { referenceNo: true } } },
        orderBy: [...chronological],
      }),
      tx.$queryRaw<{ id: string; name: string; collected: bigint; deposited: bigint; verified: bigint; outflow: bigint }[]>`
        WITH collected AS (
          SELECT s."workerId", SUM(p."amountMinor") AS amount
          FROM "Sale" s JOIN "SalePayment" p ON p."saleId" = s.id
          WHERE s."paymentMethod" = 'CASH' AND s.status = 'COMPLETED' AND COALESCE(s."completedAt", s."createdAt") < ${end}
          GROUP BY s."workerId"
        ), historicalDeposits AS (
          SELECT d."workerId", d."amountMinor",
            COALESCE((SELECT r."fromStatus" FROM "CashDepositReview" r
                      WHERE r."depositId" = d.id AND r."createdAt" >= ${end} ORDER BY r."createdAt", r.id LIMIT 1), d.status) AS status
          FROM "CashDeposit" d WHERE d."createdAt" < ${end} AND d."depositedAt" < ${end}
        ), deposited AS (
          SELECT "workerId", SUM(CASE WHEN status <> 'VOIDED' THEN "amountMinor" ELSE 0 END) AS amount,
            SUM(CASE WHEN status = 'VERIFIED' THEN "amountMinor" ELSE 0 END) AS verified
          FROM historicalDeposits GROUP BY "workerId"
        ), outgoing AS (
          SELECT "workerId", SUM("amountMinor") AS amount FROM "CashOutflow" WHERE "createdAt" < ${end} GROUP BY "workerId"
        )
        SELECT u.id, u.name, COALESCE(c.amount, 0) AS collected, COALESCE(d.amount, 0) AS deposited,
          COALESCE(d.verified, 0) AS verified, COALESCE(o.amount, 0) AS outflow
        FROM "User" u LEFT JOIN collected c ON c."workerId" = u.id LEFT JOIN deposited d ON d."workerId" = u.id
        LEFT JOIN outgoing o ON o."workerId" = u.id
        WHERE c."workerId" IS NOT NULL OR d."workerId" IS NOT NULL OR o."workerId" IS NOT NULL
        ORDER BY u.name, u.id
      `,
    ]);
    return { settings, sales, entries, deposits, outflows, products, movements, counts, days, variances, balances };
  }, { isolationLevel: "RepeatableRead" });

  const overall = totals();
  const byBrand = new Map<string, Totals & { name: string }>();
  const byCustomer = new Map<string, Totals & { id: string; name: string; category: string }>();
  const brandFor = ({ id, name }: { id: string; name: string }) => {
    const row = byBrand.get(id) ?? { ...totals(), name };
    byBrand.set(id, row);
    return row;
  };
  const customerFor = (client: { id: string; name: string; clientType: string }) => {
    const row = byCustomer.get(client.id) ?? { ...totals(), id: client.id, name: client.name, category: customerCategory(client.clientType) };
    byCustomer.set(client.id, row);
    return row;
  };
  function allocate(amount: number, lines: { subtotal: number; discountMinor: number }[]) {
    const weights = lines.map(line => Math.max(0, line.subtotal * 100 - line.discountMinor));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let prefix = 0;
    let assigned = 0;
    return weights.map((weight, index) => {
      prefix += weight;
      const next = total ? Math.round(amount * (prefix / total)) : index === weights.length - 1 ? amount : 0;
      const share = next - assigned;
      assigned = next;
      return share;
    });
  }

  let gross = 0;
  const trend = new Map<string, number>();
  const span = (period.until.getTime() - from.getTime()) / 86_400_000;
  const trendLabelLength = span > 730 ? 4 : span > 31 ? 7 : 10;
  function recordNet(date: Date, amount: number) {
    if (!overview) return;
    const label = dateField(date).slice(0, trendLabelLength);
    trend.set(label, (trend.get(label) ?? 0) + amount);
  }
  let refillUnits = 0;
  let outrightUnits = 0;
  const paymentGroups = new Map<string, { amount: number; count: number; pending: number; pendingAmount: number }>();
  const salesRows = data.sales.map(sale => {
    const paid = saleNetMinor(sale);
    const discount = sale.items.reduce((sum, line) => sum + line.discountMinor, 0);
    const original = sale.items.length ? sale.items.reduce((sum, line) => sum + line.subtotal * 100, 0) : sale.totalAmount * 100;
    gross += original;
    recordNet(sale.completedAt ?? sale.createdAt, original - discount);
    const customer = customerFor(sale.client);
    overall.orders++;
    customer.orders++;
    const lineNet = allocate(original - discount, sale.items);
    const order = totals();
    for (const [index, line] of sale.items.entries()) {
      const brand = brandFor(line.product.brand);
      const weight = line.quantity * line.product.sizeKg;
      if (line.itemType === "REFILL_SWAP") refillUnits += line.quantity;
      else outrightUnits += line.quantity;
      for (const row of [brand, customer, overall, order]) {
        row.units += line.quantity;
        row.kg += weight;
        row.revenue += lineNet[index];
        row.discount += line.discountMinor;
        if (line.unitCostMinor === null) row.unknown += line.quantity;
        else {
          row.cost += line.unitCostMinor * line.quantity;
          if (line.costEstimated) row.sampled += line.quantity;
        }
      }
    }
    if (!sale.items.length) {
      for (const row of [overall, customer, order]) {
        row.revenue += original;
        row.unknown++;
      }
    }
    const group = paymentGroups.get(sale.paymentMethod) ?? { amount: 0, count: 0, pending: 0, pendingAmount: 0 };
    group.amount += paid;
    group.count++;
    const pending = sale.paymentMethod === "MPESA_PAYBILL" &&
      (!sale.payment || (sale.payment.source === "CUSTOMER" && (!sale.payment.reconciledAt || sale.payment.reconciledAt >= end)));
    if (pending) { group.pending++; group.pendingAmount += paid; }
    paymentGroups.set(sale.paymentMethod, group);
    return [sale.receiptNo, reportDate(sale.completedAt ?? sale.createdAt), sale.client.name, sale.worker.name,
      sale.items.map(line => `${productName(line.product)} × ${line.quantity} (${line.itemType === "REFILL_SWAP" ? "refill" : "outright"})`).join(", "),
      order.units, order.kg, kes(original), kes(discount), kes(original - discount), kes(paid), kes(order.unknown ? null : order.cost), quality(order)];
  });

  let expenses = 0;
  let unlinkedRefunds = 0;
  const outflowRows = data.outflows.map(outflow => {
    if (outflow.kind === "EXPENSE") expenses += outflow.amountMinor;
    if (outflow.kind === "REFUND" && !outflow.refundSale) unlinkedRefunds += outflow.amountMinor;
    if (outflow.kind === "REFUND" && outflow.refundSale) {
      recordNet(outflow.createdAt, -outflow.amountMinor);
      const sale = outflow.refundSale;
      for (const row of [overall, customerFor(sale.client)]) {
        row.refunds += outflow.amountMinor;
        row.revenue -= outflow.amountMinor;
      }
      allocate(outflow.amountMinor, sale.items).forEach((amount, index) => {
        const brand = brandFor(sale.items[index].product.brand);
        brand.refunds += amount;
        brand.revenue -= amount;
      });
    }
    return [outflow.referenceNo, reportDate(outflow.createdAt), outflow.kind === "EXPENSE" ? "Expense" : outflow.refundSale ? "Linked cash refund" : "Unlinked cash refund",
      outflow.externalReference, outflow.refundSale?.receiptNo ?? null, outflow.worker.name, outflow.approvedBy.name, kes(outflow.amountMinor), outflow.note];
  });

  let knownAcquisition = 0;
  let incompleteAcquisitions = 0;
  let sampleAcquisitions = 0;
  const acquisitionRows = data.entries.flatMap(entry => {
    const missing = entry.lines.some(line => line.fullQuantity > 0 && line.unitCostMinor === null);
    const sample = entry.lines.some(line => line.fullQuantity > 0 && line.costEstimated);
    incompleteAcquisitions += Number(missing);
    sampleAcquisitions += Number(sample);
    knownAcquisition += entry.extraCostMinor;
    return entry.lines.map((line, index) => {
      const cost = line.fullQuantity === 0 ? 0 : line.unitCostMinor === null ? null : line.fullQuantity * line.unitCostMinor;
      knownAcquisition += cost ?? 0;
      return [entry.referenceNo, reportDate(entry.createdAt), entryLabels[entry.type], entry.party, entry.externalReference,
        productName(line.product), line.fullQuantity, line.emptyQuantity, kes(line.unitCostMinor), kes(cost),
        index === 0 ? kes(entry.extraCostMinor) : null, cost === null ? "Missing" : line.costEstimated ? "Sample cost" : "Recorded",
        entry.notes];
    });
  });

  const byProduct = new Map<string, typeof data.movements>();
  for (const move of data.movements) {
    const moves = byProduct.get(move.productId) ?? [];
    moves.push(move);
    byProduct.set(move.productId, moves);
  }
  const names = new Map(data.products.map(item => [item.id, productName(item)]));
  const stockRows = reportStarted ? data.products.map(item => {
    const moves = byProduct.get(item.id) ?? [];
    function balanceAt(at: Date) {
      const after = moves.filter(row => row.createdAt >= at);
      if (after.some(row => row.fullBefore === null || row.emptyBefore === null)) return [null, null, null, null];
      return after.reduce((qty, row) => [qty[0] - row.fullDelta, qty[1] - row.emptyDelta,
        qty[2] - row.damagedFullDelta, qty[3] - row.damagedEmptyDelta],
      [item.fullQty, item.emptyQty, item.damagedFullQty, item.damagedEmptyQty]);
    }
    return [productName(item), ...balanceAt(from), ...balanceAt(end)];
  }) : [];

  const sessionRows: Cell[][] = [];
  const sessionCashRows: Cell[][] = [];
  for (const day of data.days) {
    const closed = day.closedAt && day.closedAt < end;
    sessionRows.push([day.referenceNo, day.dayKey, closed ? "Closed" : "Open at cutoff", reportDate(day.openedAt),
      day.openedBy.name, day.opening.auditCode, closed ? reportDate(day.closedAt) : null,
      closed ? day.closedBy?.name ?? null : null, closed ? day.closing?.auditCode ?? null : null, closed ? day.exceptionNote : null]);
    const snapshot = closed ? closeReportSchema.safeParse(day.closeSnapshot) : null;
    if (snapshot?.success) {
      for (const row of snapshot.data.cash) {
        sessionCashRows.push([day.referenceNo, row.name, kes(row.openingMinor), kes(row.salesMinor),
          kes(row.paybillMinor), kes(row.depositedMinor), kes(row.outflowMinor), kes(row.carryCorrectionsMinor), kes(row.expectedMinor), kes(row.actualMinor)]);
      }
    }
  }
  if (period.type === "weekly") {
    const daysWithActivity = new Set(data.days.map(day => day.dayKey));
    for (let index = 0; index < 6; index++) {
      const midnight = new Date(from.getTime() + index * 86_400_000);
      const iso = dateField(midnight);
      if (!daysWithActivity.has(iso.replaceAll("-", ""))) {
        sessionRows.push([null, iso.replaceAll("-", ""), midnight >= period.now ? "Pending" : "No session recorded"]);
      }
    }
    sessionRows.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  }

  const grossProfit = profit(overall);
  const operatingProfit = grossProfit === null ? null : grossProfit - expenses;
  const margin = grossProfit === null || !overall.revenue ? null : grossProfit / overall.revenue * 100;
  const brandTotal = [...byBrand.values()].reduce((sum, row) => sum + row[selection.share], 0);
  const brandRows = [...byBrand.values()].sort((a, b) => b[selection.share] - a[selection.share] || a.name.localeCompare(b.name));
  const shares = brandRows.map(row => ({ name: row.name, percent: brandTotal ? row[selection.share] / brandTotal * 100 : null }));
  const ranked = [...byCustomer.values()].sort((a, b) => {
    const left = metric(a, selection.rank);
    const right = metric(b, selection.rank);
    if (left === null) return right === null ? a.name.localeCompare(b.name) : 1;
    if (right === null) return -1;
    return right - left || a.name.localeCompare(b.name);
  });
  const depositRows = data.deposits.map(row => ({
    ...row, status: row.reviews.find(review => review.createdAt >= end)?.fromStatus ?? row.status,
  }));
  const posted = depositRows.filter(row => row.status !== "VOIDED");
  const paybill = paymentGroups.get("MPESA_PAYBILL");
  const insights = {
    net: overall.revenue, grossProfit, operatingProfit, units: overall.units, kg: overall.kg, costBasis: quality(overall),
    orders: overall.orders, discount: overall.discount, cash: paymentGroups.get("CASH")?.amount ?? 0,
    paybill: paybill?.amount ?? 0, awaitingPaybill: paybill?.pending ?? 0,
    deposits: posted.reduce((sum, row) => sum + row.amountMinor, 0),
  };
  const summary = {
    topCustomers: ranked.slice(0, 5).map(({ id, name, revenue }) => ({ id, name, revenue })),
    topBrands: brandRows.slice(0, 5).map(({ name, revenue, units }) => ({ name, revenue, units })),
    trend: [...trend.entries()].sort(([a], [b]) => a.localeCompare(b)),
    cashiers: reportStarted ? data.balances.map(row => ({
      id: row.id, name: row.name, outstanding: Number(row.collected) - Number(row.deposited) - Number(row.outflow),
    })) : [],
  };
  const tables: ReportTable[] = [
    { id: "financial", title: "Financial summary", headers: ["Measure", "Value", "Basis"], rows: [
      ["Completed sales", overall.orders], ["Refill cylinders sold", refillUnits], ["Outright cylinders sold", outrightUnits], ["LPG kilograms sold", overall.kg],
      ["Gross sales (KES)", kes(gross)], ["Approved discounts (KES)", kes(overall.discount)], ["Linked refunds (KES)", kes(overall.refunds)],
      ["Net sales (KES)", kes(overall.revenue)], ["COGS (KES)", kes(overall.unknown ? null : overall.cost), quality(overall)],
      ["Known COGS subtotal (KES)", kes(overall.cost)], ["Sold units with sample costs", overall.sampled],
      ["Missing cost units or unsplit sales", overall.unknown], ["Operating expenses (KES)", kes(expenses), "Authorized cash expenses"],
      ["Gross profit (KES)", kes(grossProfit), quality(overall)], ["Operating profit (KES)", kes(operatingProfit), quality(overall)],
      ["Gross margin (%)", margin, quality(overall)], ["Stock acquisition total (KES)", kes(incompleteAcquisitions ? null : knownAcquisition),
        incompleteAcquisitions ? "Incomplete" : sampleAcquisitions ? "Includes sample costs" : "Recorded costs"],
      ["Known acquisition subtotal (KES)", kes(knownAcquisition)], ["Unlinked historical cash refunds (KES)", kes(unlinkedRefunds), "Shown in cash outflows"],
    ], note: "Profit uses saved sale-time costs. A linked cash refund reduces revenue on the date paid. Stock returns are recorded separately." },
    { id: "payments", title: "Payments and reconciliation", headers: ["Method", "Sales", "Recorded amount (KES)", "Pending checks", "Pending amount (KES)"],
      rows: ([["CASH", "Cash"], ["MPESA_PAYBILL", "Direct Paybill"], ["MPESA_STK", "Legacy M-PESA STK"], ["CREDIT", "Legacy credit"]] as const)
        .map(([key, label]) => {
          const row = paymentGroups.get(key);
          return [label, row?.count ?? 0, kes(row?.amount ?? 0), row?.pending ?? 0, kes(row?.pendingAmount ?? 0)];
        }),
      note: "Amounts represent original recorded tenders before refunds. Deposits and cash outflows have their own sections." },
    { id: "paybill", title: "Direct Paybill details", headers: ["Receipt", "Sale time", "Source", "Reference", "Amount (KES)", "Check status"],
      rows: data.sales.filter(sale => sale.paymentMethod === "MPESA_PAYBILL").map(sale => [
        sale.receiptNo, reportDate(sale.completedAt ?? sale.createdAt), sale.payment?.source ?? "Legacy", sale.payment?.referenceCode ?? null,
        kes(saleNetMinor(sale)), sale.payment?.source === "BUSINESS" ? "Business Paybill" :
          sale.payment?.reconciledAt && sale.payment.reconciledAt < end ? "Verified" : "Pending",
      ]) },
    { id: "cash", title: "Outstanding cash at cutoff", headers: ["Cashier", "Cash collected (KES)", "Recorded deposits (KES)", "Verified deposits (KES)", "Authorized cash outflows (KES)", "Outstanding (KES)"],
      rows: reportStarted ? data.balances.map(row => [row.name, kes(Number(row.collected)), kes(Number(row.deposited)),
        kes(Number(row.verified)), kes(Number(row.outflow)), kes(Number(row.collected) - Number(row.deposited) - Number(row.outflow))]) : [],
      note: "Cash carries forward across reporting periods. Only cash from the current payment ledger contributes to the balance." },
    { id: "deposits", title: "Staff deposits", headers: ["Deposit", "Payment reference", "Deposited at", "Cashier", "Amount (KES)", "Status"],
      rows: depositRows.map(row => [row.referenceNo, row.referenceCode, reportDate(row.depositedAt), row.worker.name, kes(row.amountMinor), row.status]) },
    { id: "outflows", title: "Expenses and cash refunds", headers: ["Outflow", "Recorded at", "Category", "External reference", "Sale receipt", "Cashier", "Authorized by", "Amount (KES)", "Explanation"], rows: outflowRows },
    { id: "customers", title: "Customer rankings", headers: ["Rank", "Customer", "Category", "Revenue (KES)", "Cylinders", "Kg", "Purchases", "Discounts (KES)", "Refunds (KES)", "Gross profit (KES)", "Cost basis"],
      rows: ranked.map((row, index) => [index + 1, { label: row.name, href: `/dashboard/customers/${row.id}?${period.query}` }, row.category,
        kes(row.revenue), row.units, row.kg, row.orders, kes(row.discount), kes(row.refunds), kes(profit(row)), quality(row)]) },
    { id: "brands", title: "Brand performance", headers: ["Brand", "Revenue (KES)", "Cylinders", "Kg", "Internal share (%)", "Gross profit contribution (KES)", "Cost basis"],
      rows: brandRows.map((row, index) => [row.name, kes(row.revenue), row.units, row.kg, shares[index].percent, kes(profit(row)), quality(row)]),
      note: `Internal HUHI Energy share by ${selection.share === "kg" ? "kilograms" : selection.share === "units" ? "cylinders" : "net revenue"}.` },
    { id: "sales", title: "Completed sales", headers: ["Receipt", "Sale time", "Customer", "Cashier", "Products", "Cylinders", "Kg", "Gross (KES)", "Discount (KES)", "Before refunds (KES)", "Recorded payment (KES)", "COGS (KES)", "Cost basis"], rows: salesRows },
    { id: "purchases", title: "Purchases and acquisition costs", headers: ["Entry", "Recorded at", "Type", "Supplier", "Supplier reference", "Product", "Full", "Empty", "Unit cost (KES)", "Line cost (KES)", "Extra cost (KES)", "Cost basis", "Notes"], rows: acquisitionRows,
      note: "Extra acquisition costs appear once per entry. Purchases replenish inventory and are accounted for in COGS when sold." },
    { id: "stock", title: "Yard stock balances", headers: ["Product", "Opening full", "Opening empty", "Opening damaged full", "Opening damaged empty", "Closing full", "Closing empty", "Closing damaged full", "Closing damaged empty"], rows: stockRows,
      note: "These balances use the yard stock ledger. Stock held by field workers is counted separately in Daily Operations. Historical balances are unavailable if older movements have no saved before/after quantities." },
    { id: "movements", title: "Stock movements", headers: ["Recorded at", "Product", "Type", "Reference", "Full change", "Empty change", "Damaged full change", "Damaged empty change"],
      rows: data.movements.filter(row => row.createdAt < end).map(row => [reportDate(row.createdAt), names.get(row.productId) ?? row.productId,
        row.type.replaceAll("_", " "), row.referenceNo, row.fullDelta, row.emptyDelta, row.damagedFullDelta, row.damagedEmptyDelta]) },
    { id: "stock-variances", title: "Stock variances", headers: ["Count", "Session", "Counted at", "Recorded by", "Product", "Expected full", "Counted full", "Full variance", "Expected empty", "Counted empty", "Empty variance", "Full variance value (KES)", "Status", "Explanation"],
      rows: data.counts.flatMap(count => count.items.filter(row => row.varianceFull || row.varianceEmpty).map(row => [
        count.auditCode, count.openingFor?.referenceNo ?? count.closingFor?.referenceNo ?? null, reportDate(count.createdAt), count.user.name, productName(row.product),
        row.expectedFull, row.countedFull, row.varianceFull, row.expectedEmpty, row.countedEmpty, row.varianceEmpty,
        kes(row.estimatedFullUnitCostMinor === null ? null : row.varianceFull * row.estimatedFullUnitCostMinor),
        count.reviewedAt && count.reviewedAt >= end ? "PENDING" : count.status ?? "Legacy", count.notes,
      ])) },
    { id: "cash-variances", title: "Cash variances", headers: ["Session", "Cashier", "Recorded at", "Expected (KES)", "Actual (KES)", "Variance (KES)", "Status", "Explanation"],
      rows: data.variances.map(row => [row.day.referenceNo, row.worker.name, reportDate(row.createdAt), kes(row.expectedMinor), kes(row.actualMinor),
        kes(row.varianceMinor), row.resolvedAt && row.resolvedAt < end ? "Resolved" : "Unresolved", row.explanation]) },
    { id: "sessions", title: "Daily sessions", headers: ["Session", "Nairobi date", "Status", "Opened", "Opened by", "Opening count", "Closed", "Closed by", "Closing count", "Exception"], rows: sessionRows },
    { id: "session-cash", title: "Closing cash counts", headers: ["Session", "Cashier", "Opening cash (KES)", "Cash sales (KES)", "Paybill sales (KES)", "Deposits (KES)", "Outflows (KES)", "Carry corrections (KES)", "Expected cash (KES)", "Counted cash (KES)"], rows: sessionCashRows },
  ];

  return {
    businessName: data.settings?.businessName ?? "HUHI Energy",
    contact: data.settings?.receiptContact, address: data.settings?.receiptAddress,
    insights, summary,
    shares, tables: reportStarted ? tables : tables.map(table => table.id === "sessions" ? table : { ...table, rows: [] }),
  };
}

export type BusinessReport = Awaited<ReturnType<typeof loadBusinessReport>>;
