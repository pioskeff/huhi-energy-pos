"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, ClipboardCheck, RefreshCw, Truck } from "lucide-react";
import { PriceEditor } from "@/components/price-editor";

type Product = { id: string; sizeKg: number; fullQty: number; reservedQty: number; emptyQty: number; refillPrice: number; outrightPrice: number; brand: { name: string; colorHex: string } };
type Movement = { id: string; type: string; fullDelta: number; emptyDelta: number; referenceNo: string | null; createdAt: string; product: Product; user: { name: string } };
type StockTakeCount = { productId: string; countedFull: number; countedEmpty: number };
type PriceChange = { id: string; previousRefillPrice: number; newRefillPrice: number; previousOutrightPrice: number; newOutrightPrice: number; createdAt: string; product: Product; changedBy: { name: string } };
type InventoryPayload = { products: Product[]; movements: Movement[]; priceChanges: PriceChange[] };

const kes = (n: number) => `KES ${n.toLocaleString("en-KE")}`;
const dateFmt = (date: string) => new Date(date).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });

export function InventoryWorkspace() {
  const [data, setData] = useState<InventoryPayload>({ products: [], movements: [], priceChanges: [] });
  const [counts, setCounts] = useState<Record<string, StockTakeCount>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [restockOpen, setRestockOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [restockForm, setRestockForm] = useState({ productId: "", mode: "SUPPLIER_REFILL", quantity: 1, referenceNo: "", notes: "" });
  const [auditNotes, setAuditNotes] = useState("");

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/inventory", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not load inventory.");
      setData({ products: payload.products, movements: payload.movements, priceChanges: payload.priceChanges ?? [] });
      setCounts(Object.fromEntries(payload.products.map((product: Product) => [product.id, { productId: product.id, countedFull: product.fullQty, countedEmpty: product.emptyQty }])));
      if (payload.products[0]) setRestockForm(current => current.productId ? current : ({ ...current, productId: payload.products[0].id }));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not load inventory."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    // This loader updates state only after its asynchronous inventory request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  const fullTotal = data.products.reduce((sum, product) => sum + product.fullQty, 0);
  const availableTotal = data.products.reduce((sum, product) => sum + product.fullQty - product.reservedQty, 0);
  const emptyTotal = data.products.reduce((sum, product) => sum + product.emptyQty, 0);
  const varianceCount = useMemo(() => data.products.reduce((sum, product) => {
    const count = counts[product.id];
    return sum + (count && (count.countedFull !== product.fullQty || count.countedEmpty !== product.emptyQty) ? 1 : 0);
  }, 0), [data.products, counts]);

  async function submitRestock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/inventory/restock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(restockForm) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not record supplier delivery.");
      setRestockOpen(false); setNotice("Supplier delivery recorded and stock ledger updated."); await reload();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not record supplier delivery."); }
    finally { setBusy(false); }
  }

  async function submitStockTake() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/inventory/stock-take", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: auditNotes, items: data.products.map(product => counts[product.id]) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not reconcile physical counts.");
      setNotice(`Stock-take ${result.stockTake.auditCode} saved. Physical balances reconciled.`); setAuditNotes(""); await reload();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not reconcile physical counts."); }
    finally { setBusy(false); }
  }

  function changeCount(product: Product, field: "countedFull" | "countedEmpty", value: string) {
    const number = Math.max(0, Math.floor(Number(value) || 0));
    setCounts(current => ({ ...current, [product.id]: { ...current[product.id], productId: product.id, [field]: number } }));
  }

  return <section className="content inventory-content">
    <div className="page-title-row"><div><div className="eyebrow">Phase 4 · Inventory control</div><h1 className="page-title">Cylinder inventory</h1><p className="subtle">Supplier movements and physical stock reconciliation.</p></div><button className="primary" onClick={() => setRestockOpen(true)}><Truck size={17} /> Log supplier delivery</button></div>
    {error && <div className="inline-alert error-alert" role="alert">{error}</div>}{notice && <div className="inline-alert success-alert" role="status">{notice}</div>}
    <div className="stat-grid inventory-stats"><article className="card stat"><div className="stat-label">Full cylinders</div><div className="stat-value">{fullTotal}</div><div className="stat-foot">Physical balance</div></article><article className="card stat"><div className="stat-label">Available to sell</div><div className="stat-value">{availableTotal}</div><div className="stat-foot">After pending M-Pesa reservations</div></article><article className="card stat"><div className="stat-label">Empty shells</div><div className="stat-value">{emptyTotal}</div><div className="stat-foot" style={{ color: "#b7791f" }}>Ready for supplier exchange</div></article><article className="card stat"><div className="stat-label">SKU count</div><div className="stat-value">{data.products.length}</div><div className="stat-foot">Active brand and size pairs</div></article></div>

    <section className="card inventory-card"><div className="section-head"><div><h2>Live yard balances</h2><span className="subtle" style={{ fontSize: 12 }}>Full and empty stock by brand and cylinder size</span></div><button className="secondary refresh-button" onClick={() => void reload()} disabled={loading}><RefreshCw size={15} /> Refresh</button></div><div className="table-wrap"><table><thead><tr><th>Brand / SKU</th><th>Full cylinders</th><th>Reserved</th><th>Available</th><th>Empty shells</th><th>Refill price</th><th>Outright price</th><th>Price</th></tr></thead><tbody>{data.products.map(product => <tr key={product.id}><td><span className="product-brand-dot" style={{ background: product.brand.colorHex, display: "inline-block", marginRight: 8 }} />{product.brand.name} {product.sizeKg} kg</td><td><span className="stock-pill">{product.fullQty} full</span></td><td>{product.reservedQty}</td><td><strong>{product.fullQty - product.reservedQty}</strong></td><td><span className="empty-stock-pill">{product.emptyQty} empty</span></td><td>{kes(product.refillPrice)}</td><td>{kes(product.outrightPrice)}</td><td><button type="button" className="link-button" onClick={() => setEditingProduct(product)}>Edit</button></td></tr>)}{!data.products.length && <tr><td colSpan={8} className="subtle">{loading ? "Loading inventory…" : "No active SKUs found."}</td></tr>}</tbody></table></div></section>

    <section className="card inventory-card"><div className="section-head"><div><h2>Price change history</h2><span className="subtle" style={{ fontSize: 12 }}>Recent Boss price updates; completed sales keep their recorded prices.</span></div></div><div className="table-wrap"><table><thead><tr><th>Time</th><th>SKU</th><th>Changed by</th><th>Refill</th><th>Outright</th></tr></thead><tbody>{data.priceChanges.map(change => <tr key={change.id}><td>{dateFmt(change.createdAt)}</td><td>{change.product.brand.name} {change.product.sizeKg} kg</td><td>{change.changedBy.name}</td><td>{kes(change.previousRefillPrice)} → {kes(change.newRefillPrice)}</td><td>{kes(change.previousOutrightPrice)} → {kes(change.newOutrightPrice)}</td></tr>)}{!data.priceChanges.length && <tr><td colSpan={5} className="subtle">No price changes recorded yet.</td></tr>}</tbody></table></div></section>

    <section className="card inventory-card stocktake-card"><div className="section-head"><div><h2>Physical stock-take</h2><span className="subtle" style={{ fontSize: 12 }}>Enter counted quantities; the system calculates variances against live balances.</span></div><span className={varianceCount ? "variance-summary has-variance" : "variance-summary"}>{varianceCount ? `${varianceCount} SKU${varianceCount === 1 ? "" : "s"} changed` : "Balanced"}</span></div><div className="table-wrap"><table><thead><tr><th>SKU</th><th>Expected full</th><th>Counted full</th><th>Full variance</th><th>Expected empty</th><th>Counted empty</th><th>Empty variance</th></tr></thead><tbody>{data.products.map(product => { const count = counts[product.id] ?? { countedFull: product.fullQty, countedEmpty: product.emptyQty }; const fullVariance = count.countedFull - product.fullQty; const emptyVariance = count.countedEmpty - product.emptyQty; return <tr key={product.id}><td>{product.brand.name} {product.sizeKg} kg</td><td>{product.fullQty}</td><td><input className="count-input" type="number" min={product.reservedQty} value={count.countedFull} onChange={event => changeCount(product, "countedFull", event.target.value)} /></td><td><span className={`variance-badge ${fullVariance < 0 ? "negative" : fullVariance > 0 ? "positive" : "balanced"}`}>{fullVariance > 0 ? `+${fullVariance}` : fullVariance}</span></td><td>{product.emptyQty}</td><td><input className="count-input" type="number" min="0" value={count.countedEmpty} onChange={event => changeCount(product, "countedEmpty", event.target.value)} /></td><td><span className={`variance-badge ${emptyVariance < 0 ? "negative" : emptyVariance > 0 ? "positive" : "balanced"}`}>{emptyVariance > 0 ? `+${emptyVariance}` : emptyVariance}</span></td></tr>; })}</tbody></table></div><div className="stocktake-actions"><input value={auditNotes} onChange={event => setAuditNotes(event.target.value)} placeholder="Audit note (optional)" /><button className="primary" disabled={busy || loading || !data.products.length} onClick={() => void submitStockTake()}><ClipboardCheck size={17} /> {busy ? "Saving…" : `Submit & reconcile${varianceCount ? ` · ${varianceCount} variance${varianceCount === 1 ? "" : "s"}` : ""}`}</button></div></section>

    <section className="card inventory-card"><div className="section-head"><div><h2>Stock movement ledger</h2><span className="subtle" style={{ fontSize: 12 }}>Recent immutable adjustments and sale movements</span></div></div><div className="table-wrap"><table><thead><tr><th>Time</th><th>SKU</th><th>Movement</th><th>Full Δ</th><th>Empty Δ</th><th>Reference</th><th>Recorded by</th></tr></thead><tbody>{data.movements.map(movement => <tr key={movement.id}><td>{dateFmt(movement.createdAt)}</td><td>{movement.product.brand.name} {movement.product.sizeKg} kg</td><td>{movement.type.replaceAll("_", " ")}</td><td className={movement.fullDelta < 0 ? "delta-negative" : "delta-positive"}>{movement.fullDelta > 0 ? `+${movement.fullDelta}` : movement.fullDelta}</td><td className={movement.emptyDelta < 0 ? "delta-negative" : "delta-positive"}>{movement.emptyDelta > 0 ? `+${movement.emptyDelta}` : movement.emptyDelta}</td><td>{movement.referenceNo ?? "—"}</td><td>{movement.user.name}</td></tr>)}{!data.movements.length && <tr><td colSpan={7} className="subtle">No movement records yet.</td></tr>}</tbody></table></div></section>

    {restockOpen && <div className="modal-backdrop" onClick={() => setRestockOpen(false)}><form className="client-modal card" onClick={event => event.stopPropagation()} onSubmit={event => void submitRestock(event)}><button type="button" className="modal-close icon-button" onClick={() => setRestockOpen(false)} aria-label="Close">×</button><div className="eyebrow">Supplier movement</div><h2>Log a delivery</h2><p className="subtle">Record cylinders received from the supplier.</p><label className="form-label">Product<select value={restockForm.productId} onChange={event => setRestockForm({ ...restockForm, productId: event.target.value })}>{data.products.map(product => <option key={product.id} value={product.id}>{product.brand.name} {product.sizeKg} kg · {product.emptyQty} empty</option>)}</select></label><div className="type-select"><button type="button" className={restockForm.mode === "SUPPLIER_REFILL" ? "selected" : ""} onClick={() => setRestockForm({ ...restockForm, mode: "SUPPLIER_REFILL" })}><ArrowDownLeft size={15} /> Refill exchange</button><button type="button" className={restockForm.mode === "SUPPLIER_NEW_STOCK" ? "selected" : ""} onClick={() => setRestockForm({ ...restockForm, mode: "SUPPLIER_NEW_STOCK" })}><ArrowUpRight size={15} /> New stock</button></div><p className="subtle restock-mode-help">{restockForm.mode === "SUPPLIER_REFILL" ? "Full stock increases and the same number of empty shells leaves the yard." : "Full stock increases; empty shell balance stays the same."}</p><label className="form-label">Quantity<input type="number" min="1" max="10000" required value={restockForm.quantity} onChange={event => setRestockForm({ ...restockForm, quantity: Math.max(1, Number(event.target.value) || 1) })} /></label><label className="form-label">Supplier delivery note <span className="optional">Optional</span><input value={restockForm.referenceNo} onChange={event => setRestockForm({ ...restockForm, referenceNo: event.target.value })} placeholder="e.g. DN-1042" /></label>{error && <p className="pos-error">{error}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={() => setRestockOpen(false)}>Cancel</button><button className="primary" disabled={busy || !data.products.length}>{busy ? "Saving…" : "Save delivery"}</button></div></form></div>}
    {editingProduct && <PriceEditor product={editingProduct} onClose={() => setEditingProduct(null)} onSaved={changed => { setEditingProduct(null); setNotice(changed ? "Prices updated. Future sales will use the new prices." : "No price changes to save."); if (changed) void reload(); }} />}
  </section>;
}
