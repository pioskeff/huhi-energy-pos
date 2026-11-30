import type { Prisma } from "@prisma/client";
import { FieldStockReturnReview } from "@/components/field-stock-return-review";
import { returnLinesSchema } from "@/lib/field-stock-returns";

export const fieldReturnSelect = {
  requestId: true, referenceNo: true, items: true, hasVariance: true, note: true, createdAt: true,
  reviewedAt: true, reviewNote: true, reviewedBy: { select: { name: true } },
  worker: { select: { name: true } }, manager: { select: { name: true } },
  day: { select: { id: true, referenceNo: true } },
} satisfies Prisma.FieldStockReturnSelect;

type FieldReturn = Prisma.FieldStockReturnGetPayload<{ select: typeof fieldReturnSelect }>;
const stamp = (date: Date) => date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

export function FieldStockReturns({ records, canReview = false }: { records: FieldReturn[]; canReview?: boolean }) {
  return <>{records.map(record => {
    const lines = returnLinesSchema.parse(record.items);
    return <article className="cash-record" key={record.requestId}>
      <h3>{record.worker.name} · {record.referenceNo}</h3>
      <p>{record.day.referenceNo} · Received by {record.manager.name} · {stamp(record.createdAt)}</p>
      <p><strong>{!record.hasVariance ? "Matched" : record.reviewedAt ? "Reviewed" : "Awaiting owner review"}</strong></p>
      <div className="table-wrap"><table>
        <thead><tr><th>SKU</th><th>Issued</th><th>Sold</th><th>Expected full / empty</th><th>Received full / empty</th><th>Difference full / empty</th></tr></thead>
        <tbody>{lines.map(line => <tr key={line.productId}>
          <td>{line.label}</td><td>{line.issued}</td><td>{line.issued - line.expectedFull}</td>
          <td>{line.expectedFull} / {line.expectedEmpty}</td><td>{line.countedFull} / {line.countedEmpty}</td>
          <td>{line.countedFull - line.expectedFull} / {line.countedEmpty - line.expectedEmpty}</td>
        </tr>)}</tbody>
      </table></div>
      {record.note && <p>Manager note: {record.note}</p>}
      {record.reviewedAt && <p>Reviewed by {record.reviewedBy?.name} · {stamp(record.reviewedAt)} · {record.reviewNote}</p>}
      {canReview && record.hasVariance && !record.reviewedAt && <FieldStockReturnReview requestId={record.requestId} reference={record.referenceNo} />}
    </article>;
  })}</>;
}
