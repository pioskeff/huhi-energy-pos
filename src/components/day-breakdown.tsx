import { formatMinor } from "@/lib/money";

type CashRow = {
  workerId: string; name: string; openingMinor: number; salesMinor: number; paybillMinor: number; depositedMinor: number;
  unverifiedDepositMinor: number; pendingPaybill: number; outflowMinor: number; carryCorrectionsMinor: number;
  expectedMinor: number; actualMinor: number | null;
};

export function DayCashBreakdown({ rows }: { rows: CashRow[] }) {
  if (!rows.length) return <p className="subtle">No cash or payments recorded for this view.</p>;
  return <div className="operations-cash-grid">{rows.map(row => (
    <article className="cash-record" key={row.workerId}>
      <h3>{row.name}</h3>
      <dl className="operations-totals">
        <div><dt>Opening cash</dt><dd>{formatMinor(row.openingMinor)}</dd></div>
        <div><dt>Cash sales</dt><dd>{formatMinor(row.salesMinor)}</dd></div>
        <div><dt>Direct Paybill sales</dt><dd>{formatMinor(row.paybillMinor)}</dd></div>
        <div><dt>Cash deposits</dt><dd>{formatMinor(row.depositedMinor)}</dd></div>
        <div><dt>Authorized outflows</dt><dd>{formatMinor(row.outflowMinor)}</dd></div>
        {row.carryCorrectionsMinor !== 0 && <div><dt>Corrections to carried balances</dt><dd>{formatMinor(row.carryCorrectionsMinor)}</dd></div>}
        <div><dt>Expected and carried forward</dt><dd>{formatMinor(row.expectedMinor)}</dd></div>
        <div><dt>Physical cash counted</dt><dd>{row.actualMinor === null ? "Count needed" : formatMinor(row.actualMinor)}</dd></div>
        {row.actualMinor !== null && <div><dt>Cash variance</dt><dd>{formatMinor(row.actualMinor - row.expectedMinor)}</dd></div>}
        <div><dt>Unverified deposits</dt><dd>{formatMinor(row.unverifiedDepositMinor)}</dd></div>
        <div><dt>Paybill payments awaiting review</dt><dd>{row.pendingPaybill}</dd></div>
      </dl>
    </article>
  ))}</div>;
}

const movementLabels: Record<string, string> = {
  FIELD_ISSUE: "Issued to field workers", FIELD_RETURN: "Received from field workers",
  SALE_REFILL: "Refill sales", SALE_OUTRIGHT: "Outright sales", SALE_EMPTY_RETURN: "Empty shells received",
  SUPPLIER_NEW_STOCK: "Supplier purchases", SUPPLIER_REFILL: "Supplier exchange received", SUPPLIER_EMPTY_SENT: "Empty shells sent to supplier",
  CUSTOMER_RETURN: "Customer returns", SUPPLIER_RETURN: "Supplier returns", DAMAGED: "Moved to quarantine",
  STOCK_TAKE_VARIANCE: "Approved count adjustments", AUTHORIZED_ADJUSTMENT: "Authorized adjustments", OPENING_STOCK: "New SKU opening stock",
};

export function DayStockMovements({ rows }: { rows: { productId: string; label: string; type: string; fullDelta: number; emptyDelta: number }[] }) {
  if (!rows.length) return <p className="subtle">No stock movements recorded during this session.</p>;
  return <div className="table-wrap"><table>
    <thead><tr><th>SKU</th><th>Activity</th><th>Full change</th><th>Empty change</th></tr></thead>
    <tbody>{rows.map(row => <tr key={`${row.productId}:${row.type}`}>
      <td>{row.label}</td><td>{movementLabels[row.type] ?? row.type}</td>
      <td>{row.fullDelta > 0 ? "+" : ""}{row.fullDelta}</td><td>{row.emptyDelta > 0 ? "+" : ""}{row.emptyDelta}</td>
    </tr>)}</tbody>
  </table></div>;
}
