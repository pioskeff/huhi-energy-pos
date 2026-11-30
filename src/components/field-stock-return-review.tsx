"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function FieldStockReturnReview({ requestId, reference }: { requestId: string; reference: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    if (!note) {
      setError("Enter a review note.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/operations/field-stock/returns", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId, note }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.reviewed) throw new Error(data?.error ?? "The field stock difference could not be reviewed.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the review.");
      setBusy(false);
    }
  }

  return <form className="report-actions" onSubmit={submit}>
    <label className="form-label">Owner review note<input name="note" aria-label={`Review note for ${reference}`} required maxLength={500} /></label>
    <button className="secondary" type="submit" disabled={busy}>{busy ? "Saving…" : "Mark reviewed"}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}
