"use client";

import { useRef, useState, type FormEvent } from "react";
import { formatMinor, parseKes } from "@/lib/money";
import { createRequestId } from "@/lib/request-id";
import type { DiscountQuote } from "@/lib/discounts";
import type { SaleOrder } from "@/lib/sale-order";

export function DiscountRequestForm({ order, subtotalMinor, weightKg, canApprove, onClose, onSubmit }: {
  order: SaleOrder; subtotalMinor: number; weightKg: number; canApprove: boolean;
  onClose: () => void; onSubmit: (quote: DiscountQuote) => void;
}) {
  const [reason, setReason] = useState("");
  const [rate, setRate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ details: string; id: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !reason.trim()) return;
    const ownerRateMinor = canApprove ? parseKes(rate) : undefined;
    if (canApprove && !ownerRateMinor) {
      setError("Enter a positive rate in KES per kilogram.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const details = { ...order, reason: reason.trim(), ...(ownerRateMinor ? { ownerRateMinor } : {}) };
      const key = JSON.stringify(details);
      if (attempt.current?.details !== key) attempt.current = { details: key, id: createRequestId() };
      const response = await fetch("/api/discounts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...details, submissionId: attempt.current.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.quote) throw new Error(result?.error ?? "Could not save the discount request.");
      onSubmit(result.quote);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the discount request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="client-modal card" role="dialog" aria-modal="true" aria-labelledby="discount-request-title" onSubmit={submit}>
        <h2 id="discount-request-title">{canApprove ? "Approve an order discount" : "Request an order discount"}</h2>
        <p className="subtle">{order.items.reduce((total, line) => total + line.quantity, 0)} cylinders · {weightKg} kg · Standard total {formatMinor(subtotalMinor)}</p>
        {!canApprove && <p className="subtle">The owner sets the KES per kg rate and approves it for this order.</p>}
        <label className="form-label">Reason
          <input autoFocus required value={reason} maxLength={500} disabled={busy} onChange={event => setReason(event.target.value)} />
        </label>
        {canApprove && <label className="form-label">Rate (KES per kg)<input required value={rate} inputMode="decimal" disabled={busy} onChange={event => setRate(event.target.value)} /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? "Saving…" : canApprove ? "Approve discount" : "Send request"}</button>
        </div>
      </form>
    </div>
  );
}
