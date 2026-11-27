"use client";

import { useState } from "react";
import type { FormEvent } from "react";

type EditableProduct = { id: string; sizeKg: number; refillPrice: number; outrightPrice: number; brand: { name: string } };

export function PriceEditor({ product, onClose, onSaved }: { product: EditableProduct; onClose: () => void; onSaved: (changed: boolean) => void }) {
  const [refillPrice, setRefillPrice] = useState(product.refillPrice ? String(product.refillPrice) : "");
  const [outrightPrice, setOutrightPrice] = useState(product.outrightPrice ? String(product.outrightPrice) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/inventory/prices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, refillPrice: Number(refillPrice), outrightPrice: Number(outrightPrice) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update product prices.");
      onSaved(result.changed);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update product prices.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onClick={onClose}>
    <form className="client-modal card" onClick={event => event.stopPropagation()} onSubmit={event => void save(event)}>
      <button type="button" className="modal-close icon-button" onClick={onClose} aria-label="Close">×</button>
      <div className="eyebrow">Boss price control</div>
      <h2>Edit {product.brand.name} {product.sizeKg} kg prices</h2>
      <p className="subtle">New prices apply to future sales. Completed receipts keep their original prices.</p>
      <label className="form-label">Refill price (KES)<input type="number" min="1" max="1000000" step="1" required value={refillPrice} onChange={event => setRefillPrice(event.target.value)} /></label>
      <label className="form-label">Outright price (KES)<input type="number" min="1" max="1000000" step="1" required value={outrightPrice} onChange={event => setOutrightPrice(event.target.value)} /></label>
      {error && <p className="pos-error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save prices"}</button></div>
    </form>
  </div>;
}
