"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function CashVarianceReview({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const note = new FormData(event.currentTarget).get("note");
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/operations/variances/${id}/resolve`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not resolve this issue.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not resolve this issue.");
      setBusy(false);
    }
  }
  return <form className="payment-review" onSubmit={submit}>
    <label className="form-label">Resolution note<input name="note" maxLength={500} required disabled={busy} /></label>
    <button className="secondary" disabled={busy}>{busy ? "Saving…" : "Resolve issue"}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}
