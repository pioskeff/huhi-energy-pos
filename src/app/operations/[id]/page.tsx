import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DayCashBreakdown, DayStockMovements } from "@/components/day-breakdown";
import { FieldStockReturns, fieldReturnSelect } from "@/components/field-stock-returns";
import { PrintButton } from "@/components/print-button";
import { getActiveSession } from "@/lib/auth";
import { closeReportSchema } from "@/lib/day-summary";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";

const stamp = (date: Date) => date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
const countDetails = {
  include: { items: { include: { product: { select: { sizeKg: true, brand: { select: { name: true } } } } } } },
} as const;

export default async function ClosingReport({ params }: { params: Promise<{ id: string }> }) {
  const user = await getActiveSession();
  if (!user) redirect("/login");
  const { id } = await params;
  const owner = user.role !== "WORKER";
  const day = await db.businessDay.findFirst({
    where: { id, closedAt: { not: null } },
    include: {
      openedBy: { select: { name: true } }, closedBy: { select: { name: true } },
      opening: countDetails, closing: countDetails,
      fieldReturns: { where: owner ? undefined : { workerId: user.id }, select: fieldReturnSelect, orderBy: { createdAt: "asc" } },
      cashVariances: {
        where: owner ? undefined : { workerId: user.id },
        include: { worker: { select: { name: true } }, resolvedBy: { select: { name: true } } },
      },
      cashOutflows: {
        where: owner ? undefined : { workerId: user.id },
        select: { referenceNo: true, externalReference: true, kind: true, amountMinor: true, note: true, approvedBy: { select: { name: true } } },
      },
    },
  });
  if (!day?.closedAt || !day.closing) notFound();
  const parsed = closeReportSchema.safeParse(day.closeSnapshot);
  if (!parsed.success) notFound();
  const report = parsed.data;
  const cash = owner ? report.cash : report.cash.filter(row => row.workerId === user.id);
  const opening = new Map(day.opening.items.map(item => [item.productId, item]));
  const stock = new Map(day.opening.items.map(item => [item.productId, item.product]));
  for (const item of day.closing.items) stock.set(item.productId, item.product);
  const closing = new Map(day.closing.items.map(item => [item.productId, item]));
  return (
    <main className="receipt-page closing-report">
      <div className="receipt-tools"><Link className="secondary" href="/operations">Daily operations</Link><PrintButton /></div>
      <article className="card receipt-paper">
        <header className="receipt-paper-header">
          <Image src="/brand/huhi-emblem.png" width={62} height={62} alt="" priority />
          <div><strong>{report.businessName}</strong>{report.receiptAddress && <p>{report.receiptAddress}</p>}{report.receiptContact && <p>{report.receiptContact}</p>}</div>
        </header>
        <div className="receipt-paper-meta">
          <div><h1>Daily closing report</h1><p>{day.referenceNo} · Main yard</p></div>
          <div><p>Opened {stamp(day.openedAt)} · {day.openedBy.name}</p><p>Closed {stamp(day.closedAt)} · {day.closedBy?.name}</p></div>
        </div>
        {day.exceptionNote && <p><strong>Closed with an exception.</strong> {(owner || day.closedById === user.id) && day.exceptionNote}</p>}
        <section>
          <h2>Physical yard stock</h2>
          <p className="subtle">Values show full / empty. Opening {day.opening.auditCode} · Closing {day.closing.auditCode}.</p>
          <div className="table-wrap"><table>
            <thead><tr><th>SKU</th><th>Opening expected</th><th>Opening counted</th><th>Closing expected</th><th>Closing counted</th><th>Closing variance</th></tr></thead>
            <tbody>{[...stock].map(([productId, product]) => {
              const start = opening.get(productId);
              const end = closing.get(productId);
              return <tr key={productId}><td>{product.brand.name} {product.sizeKg} kg</td>
                <td>{start ? `${start.expectedFull} / ${start.expectedEmpty}` : "—"}</td><td>{start ? `${start.countedFull} / ${start.countedEmpty}` : "—"}</td>
                <td>{end ? `${end.expectedFull} / ${end.expectedEmpty}` : "—"}</td><td>{end ? `${end.countedFull} / ${end.countedEmpty}` : "—"}</td>
                <td>{end ? `${end.varianceFull} / ${end.varianceEmpty}` : "—"}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </section>
        {day.fieldReturns.length > 0 && <section><h2>Field stock handbacks</h2>
          <FieldStockReturns records={day.fieldReturns} canReview={user.role === "BOSS"} />
        </section>}
        <section><h2>Stock movements</h2><DayStockMovements rows={report.movements} /></section>
        <section><h2>Cash and payments at close</h2><DayCashBreakdown rows={cash} /></section>
        {day.cashOutflows.length > 0 && <section><h2>Authorized outflows</h2><ul className="discount-lines">
          {day.cashOutflows.map(row => <li key={row.referenceNo}>{row.kind.toLowerCase()} · {formatMinor(row.amountMinor)} · {row.externalReference} · {row.note} · {row.approvedBy.name}</li>)}
        </ul></section>}
        {day.cashVariances.length > 0 && <section><h2>Cash follow-up</h2><ul className="discount-lines">
          {day.cashVariances.map(row => <li key={row.id}>
            {row.worker.name} · {row.varianceMinor === null ? "No current cash count at close" : formatMinor(row.varianceMinor)}
            {row.explanation && ` · ${row.explanation}`}
            {row.resolvedAt ? ` · Resolved by ${row.resolvedBy?.name} on ${stamp(row.resolvedAt)} · ${row.resolutionNote}` : " · Awaiting review"}
          </li>)}
        </ul></section>}
      </article>
    </main>
  );
}
