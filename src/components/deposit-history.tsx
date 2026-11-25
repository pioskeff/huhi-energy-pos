import Link from "next/link";
import { formatMinor } from "@/lib/money";

export type DepositHistoryItem = {
  id: string;
  referenceNo: string;
  referenceCode: string;
  amountMinor: number;
  destination: string;
  depositedAt: Date;
  createdAt: Date;
  status: "RECORDED" | "VERIFIED" | "DISPUTED" | "VOIDED";
  notes: string | null;
  evidenceType: string | null;
  worker: { name: string };
  reviews: {
    reviewer: { name: string };
    toStatus: string;
    reason: string | null;
    createdAt: Date;
  }[];
};

function stamp(date: Date) {
  return date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
}

export function DepositHistory({ deposit }: { deposit: DepositHistoryItem }) {
  return (
    <>
      <div className="cash-record-heading">
        <h3>{deposit.referenceNo}</h3><strong>{formatMinor(deposit.amountMinor)}</strong>
      </div>
      <p>{deposit.worker.name} · {deposit.status.toLowerCase()}</p>
      <p>{deposit.referenceCode} · {deposit.destination}</p>
      <p className="subtle">Deposited {stamp(deposit.depositedAt)} · Recorded {stamp(deposit.createdAt)}</p>
      {deposit.notes && <p>{deposit.notes}</p>}
      {deposit.evidenceType && <Link className="table-link" href={`/api/cash-deposits/${deposit.id}/evidence`} target="_blank" rel="noreferrer">View deposit evidence</Link>}
      {deposit.reviews.length > 0 && (
        <details>
          <summary>Review history</summary>
          <ul>{deposit.reviews.map((review, index) => (
            <li key={index}>{review.toStatus.toLowerCase()} by {review.reviewer.name} on {stamp(review.createdAt)}{review.reason && ` · ${review.reason}`}</li>
          ))}</ul>
        </details>
      )}
    </>
  );
}
