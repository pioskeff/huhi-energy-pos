"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function PaymentReview({ endpoint, depositStatus }: {
  endpoint: string;
  depositStatus?: "RECORDED" | "VERIFIED" | "DISPUTED";
}) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || done) return;
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromStatus: depositStatus, status, reason: values.get("reason") ?? "" }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not save the review.");
      setDone(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the review.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="payment-review" onSubmit={submit}>
      {depositStatus && (
        <>
          <label className="form-label">Review decision
            <select required value={status} onChange={event => setStatus(event.target.value)} disabled={busy || done}>
              <option value="">Choose a decision</option>
              {depositStatus !== "VERIFIED" && <option value="VERIFIED">Verify against business records</option>}
              {depositStatus !== "DISPUTED" && <option value="DISPUTED">Dispute deposit</option>}
              {depositStatus === "DISPUTED" && <option value="VOIDED">Void and return amount to outstanding cash</option>}
            </select>
          </label>
          {["DISPUTED", "VOIDED"].includes(status) && <label className="form-label">Reason<input required name="reason" maxLength={500} disabled={busy || done} /></label>}
        </>
      )}
      <button className="secondary" disabled={busy || done || Boolean(depositStatus && !status)}>
        {busy ? "Saving…" : done ? "Saved" : depositStatus ? "Save review" : "Confirm against HUHI records"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
