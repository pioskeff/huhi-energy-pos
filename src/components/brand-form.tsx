"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { X } from "lucide-react";

type NewBrandProduct = { sizeKg: 6 | 13; refillPrice: number; outrightPrice: number; fullQty: number; emptyQty: number };

export function BrandForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [colorHex, setColorHex] = useState("#7AC143");
  const [products, setProducts] = useState<NewBrandProduct[]>([
    { sizeKg: 6, refillPrice: 0, outrightPrice: 0, fullQty: 0, emptyQty: 0 },
    { sizeKg: 13, refillPrice: 0, outrightPrice: 0, fullQty: 0, emptyQty: 0 },
  ]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/brands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, colorHex, products }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save this brand.");
      onSaved(); onClose();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not save this brand."); }
    finally { setBusy(false); }
  }

  function update(index: number, field: keyof NewBrandProduct, value: string) {
    setProducts(current => current.map((product, i) => i === index ? { ...product, [field]: field === "sizeKg" ? Number(value) : Math.max(0, Math.floor(Number(value) || 0)) } : product) as NewBrandProduct[]);
  }

  return <div className="modal-backdrop" onClick={onClose}><form className="brand-modal card" onClick={event => event.stopPropagation()} onSubmit={event => void save(event)}><button className="modal-close icon-button" type="button" aria-label="Close" onClick={onClose}><X /></button><div className="eyebrow">Catalog management</div><h2>Add gas brand</h2><p className="subtle">Set up the 6 kg and 13 kg SKUs. Pro Gas and Sea Gas also receive a 50 kg SKU that you can price and stock from Inventory.</p><div className="brand-form-heading"><label className="form-label">Brand name<input required minLength={2} maxLength={60} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. K-Gas" /></label><label className="color-field">Color<input type="color" value={colorHex} onChange={event => setColorHex(event.target.value)} /></label></div>
    {products.map((product, index) => <section className="brand-sku-block" key={product.sizeKg}><h3>{product.sizeKg} kg SKU</h3><div className="brand-price-grid"><label className="form-label">Refill price (KES)<input type="number" min="1" required value={product.refillPrice || ""} onChange={event => update(index, "refillPrice", event.target.value)} /></label><label className="form-label">Outright price (KES)<input type="number" min="1" required value={product.outrightPrice || ""} onChange={event => update(index, "outrightPrice", event.target.value)} /></label><label className="form-label">Initial full stock<input type="number" min="0" required value={product.fullQty} onChange={event => update(index, "fullQty", event.target.value)} /></label><label className="form-label">Initial empty shells<input type="number" min="0" required value={product.emptyQty} onChange={event => update(index, "emptyQty", event.target.value)} /></label></div></section>)}
    {error && <p className="pos-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save brand"}</button></div></form></div>;
}
