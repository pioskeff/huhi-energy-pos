"use client";

import { useState, type FormEvent } from "react";
import { parseKes } from "@/lib/money";

export function StockCostEditor({ product, onClose, onSaved }: {
  product: { id: string; sizeKg: number; brand: { name: string }; refillCostMinor: number; outrightCostMinor: number; costVersion: number; costEstimated: boolean };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [refill, setRefill] = useState(String(product.refillCostMinor / 100));
  const [outright, setOutright] = useState(String(product.outrightCostMinor / 100));
  const [estimated, setEstimated] = useState(product.costEstimated);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const refillCostMinor = parseKes(refill);
    const outrightCostMinor = parseKes(outright);
    if (refillCostMinor === null || outrightCostMinor === null) {
      setError("Enter both costs in KES.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/inventory/costs", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, version: product.costVersion, refillCostMinor, outrightCostMinor, costEstimated: estimated }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not save costs.");
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save costs.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <form className="client-modal card" role="dialog" aria-modal="true" aria-labelledby="stock-cost-title" onSubmit={submit}>
        <h2 id="stock-cost-title">Edit unit costs</h2>
        <p>{product.brand.name} {product.sizeKg} kg</p>
        <p className="subtle">These costs apply to future sales. Mark them as sample values until confirmed.</p>
        <fieldset className="payment-entry" disabled={busy}>
          <label className="form-label">Refill cost (KES)<input value={refill} onChange={event => setRefill(event.target.value)} inputMode="decimal" required autoFocus /></label>
          <label className="form-label">Outright cost (KES)<input value={outright} onChange={event => setOutright(event.target.value)} inputMode="decimal" required /></label>
          <label className="check-label"><input type="checkbox" checked={estimated} onChange={event => setEstimated(event.target.checked)} />Sample costs</label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button className="secondary" type="button" onClick={onClose}>Cancel</button>
            <button className="primary">{busy ? "Saving…" : "Save costs"}</button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
