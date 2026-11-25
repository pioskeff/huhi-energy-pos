"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function StockCountReview({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || complete) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/inventory/stock-take/${id}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: data.get("decision"), note: data.get("note") }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not review the count.");
      setComplete(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not review the count.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="payment-review" onSubmit={submit}>
      <fieldset className="payment-entry" disabled={busy || complete}>
        <label className="form-label">Decision<select name="decision" required defaultValue="">
          <option value="">Choose a decision</option><option value="APPROVED">Approve stock adjustment</option><option value="REJECTED">Reject count</option>
        </select></label>
        <label className="form-label">Resolution note<input name="note" maxLength={500} required /></label>
        <button className="secondary">{busy ? "Saving…" : complete ? "Saved" : "Save decision"}</button>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
