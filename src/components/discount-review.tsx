"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinor, parseKes } from "@/lib/money";
import type { DiscountQuote } from "@/lib/discounts";

export function DiscountReview({ quote }: { quote: DiscountQuote }) {
  const router = useRouter();
  const [choice, setChoice] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [rate, setRate] = useState(quote.rateMinor ? String(quote.rateMinor / 100) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const rateMinor = parseKes(rate);
  const estimate = (rateMinor ?? 0) * quote.weightKg;

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (choice === "APPROVED" && !rateMinor) || (choice === "REJECTED" && !note.trim())) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/discounts/${quote.id}/decision`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: choice, version: quote.version, note,
          ...(choice === "APPROVED" ? { rateMinor } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the discount decision.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="payment-review discount-review" onSubmit={review}>
      <fieldset className="payment-entry" disabled={busy}>
        <label className="form-label">Decision
          <select value={choice} onChange={event => setChoice(event.target.value === "REJECTED" ? "REJECTED" : "APPROVED")}>
            <option value="APPROVED">{quote.status === "APPROVED" ? "Revise approved rate" : "Approve"}</option>
            <option value="REJECTED">{quote.status === "APPROVED" ? "Revoke approval" : "Reject"}</option>
          </select>
        </label>
        {choice === "APPROVED" && (
          <>
            <label className="form-label">Rate (KES per kg)<input value={rate} onChange={event => setRate(event.target.value)} inputMode="decimal" required /></label>
            {estimate > 0 && estimate < quote.subtotalMinor && <p>Discount {formatMinor(estimate)} · Payable {formatMinor(quote.subtotalMinor - estimate)}</p>}
          </>
        )}
        <label className="form-label">{choice === "REJECTED" ? "Reason" : "Decision note (optional)"}
          <input value={note} onChange={event => setNote(event.target.value)} maxLength={500} required={choice === "REJECTED"} />
        </label>
      </fieldset>
      <button className="secondary" disabled={busy}>{busy ? "Saving…" : choice === "APPROVED" ? "Save approved rate" : "Save rejection"}</button>
      {message && <p className="error" role="alert">{message}</p>}
    </form>
  );
}
