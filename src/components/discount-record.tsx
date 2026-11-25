import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { discountStatusSelect } from "@/lib/discounts";
import { formatMinor } from "@/lib/money";
import { discountLinesSchema } from "@/lib/sale-order";

export const discountRecordSelect = {
  ...discountStatusSelect,
  clientName: true, reason: true, createdAt: true, lines: true,
  worker: { select: { name: true } },
  sale: { select: { id: true, receiptNo: true } },
  decisions: { orderBy: { version: "desc" }, select: {
    version: true, status: true, rateMinor: true, discountMinor: true, note: true, createdAt: true,
    actor: { select: { name: true } },
  } },
} satisfies Prisma.DiscountRequestSelect;

type DiscountRecord = Prisma.DiscountRequestGetPayload<{ select: typeof discountRecordSelect }>;

const statusText = {
  PENDING: "Awaiting owner", APPROVED: "Approved", REJECTED: "Rejected",
  INVALIDATED: "Withdrawn or changed", USED: "Applied to sale",
};

function dateTime(date: Date) {
  return date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
}

export function DiscountRecord({ record }: { record: DiscountRecord }) {
  const lines = discountLinesSchema.safeParse(record.lines);
  return (
    <>
      <div className="cash-record-heading"><h3>{record.clientName}</h3><strong>{statusText[record.status]}</strong></div>
      <p className="subtle">{record.worker.name} · {dateTime(record.createdAt)}</p>
      <p>{record.reason}</p>
      {lines.success && (
        <ul className="discount-lines">{lines.data.map((line, index) => (
          <li key={index}>
            {line.brandName} {line.sizeKg} kg × {line.quantity} · {line.itemType === "REFILL_SWAP" ? "Refill" : "Outright"} · {formatMinor(line.expectedUnitPrice * 100)} each
          </li>
        ))}</ul>
      )}
      <p>{record.weightKg} kg · Original total {formatMinor(record.subtotalMinor)}</p>
      {record.rateMinor && record.discountMinor && (
        <p>{formatMinor(record.rateMinor)} per kg · Discount {formatMinor(record.discountMinor)} · Payable {formatMinor(record.subtotalMinor - record.discountMinor)}</p>
      )}
      {record.sale && <Link className="table-link" href={`/receipts/${record.sale.id}`}>{record.sale.receiptNo}</Link>}
      {record.decisions.length > 0 && (
        <details>
          <summary>Decision history</summary>
          <ul>{record.decisions.map(decision => (
            <li key={decision.version}>{statusText[decision.status]} by {decision.actor.name} · {dateTime(decision.createdAt)}
              {decision.rateMinor !== null && ` · ${formatMinor(decision.rateMinor)} per kg`}
              {decision.discountMinor !== null && ` · ${formatMinor(decision.discountMinor)} discount`}
              {decision.note && ` · ${decision.note}`}
            </li>
          ))}</ul>
        </details>
      )}
    </>
  );
}
