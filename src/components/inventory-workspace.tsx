"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { BrandForm } from "@/components/brand-form";
import { PriceEditor } from "@/components/price-editor";
import { StockCostEditor } from "@/components/stock-cost-editor";
import { formatMinor } from "@/lib/money";

type Product = {
  id: string; sizeKg: number; fullQty: number; reservedQty: number; emptyQty: number; damagedFullQty: number;
  damagedEmptyQty: number; refillPrice: number; outrightPrice: number;
  brand: { name: string };
};
type CatalogueProduct = Product & { refillCostMinor: number; outrightCostMinor: number; costVersion: number; costEstimated: boolean };
type ProductLabel = Pick<Product, "sizeKg" | "brand">;
type Movement = {
  id: string; type: string; fullDelta: number; emptyDelta: number; fullBefore: number | null; fullAfter: number | null;
  emptyBefore: number | null; emptyAfter: number | null; damagedFullDelta: number; damagedEmptyDelta: number;
  referenceNo: string | null; createdAt: string; notes: string | null; product: ProductLabel; user: { name: string };
};
type PriceChange = {
  id: string; previousRefillPrice: number; newRefillPrice: number; previousOutrightPrice: number;
  newOutrightPrice: number; createdAt: string; product: ProductLabel; changedBy: { name: string };
};
type CostChange = {
  id: string; oldRefillMinor: number; newRefillMinor: number; oldOutrightMinor: number; newOutrightMinor: number;
  oldEstimated: boolean; newEstimated: boolean; createdAt: string; product: ProductLabel; changedBy: { name: string };
};
type Inventory = {
  products: (Product | CatalogueProduct)[]; movements: Movement[]; priceChanges: PriceChange[]; costChanges: CostChange[];
  pendingCounts: number; page: number; hasMore: boolean;
};

const date = (value: string) => new Date(value).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
const label = (product: ProductLabel) => `${product.brand.name} ${product.sizeKg} kg`;
const signed = (value: number) => value > 0 ? `+${value}` : String(value);
function movementBalance(before: number | null, after: number | null, delta: number) {
  return before === null || after === null ? signed(delta) : `${before} → ${after} (${signed(delta)})`;
}

export function InventoryWorkspace({ owner }: { owner: boolean }) {
  const [data, setData] = useState<Inventory>({
    products: [], movements: [], priceChanges: [], costChanges: [], pendingCounts: 0, page: 1, hasMore: false,
  });
  const [editor, setEditor] = useState<{ product: CatalogueProduct; type: "price" | "cost" } | null>(null);
  const [brandOpen, setBrandOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (page = 1) => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/inventory?page=${page}`, { cache: "no-store" });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error ?? "Could not load inventory.");
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load inventory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Load yard inventory when the workspace opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const summary = data.products.reduce((totals, product) => ({
    full: totals.full + product.fullQty, empty: totals.empty + product.emptyQty,
    reserved: totals.reserved + product.reservedQty,
    damaged: totals.damaged + product.damagedFullQty + product.damagedEmptyQty,
  }), { full: 0, empty: 0, reserved: 0, damaged: 0 });

  return (
    <section className="content inventory-content">
      <div className="page-title-row">
        <div><h1 className="page-title">Inventory management</h1><p className="subtle">{owner ? "Review yard stock, manage prices and costs, and approve stock counts." : "Review yard stock, record stock entries, and submit physical counts."}</p></div>
        <div className="inventory-actions">
          <Link className="secondary" href={owner ? "/stock-counts?view=pending" : "/stock-counts"}>{owner ? "Review stock counts" : "Stock count"}{owner && data.pendingCounts ? ` (${data.pendingCounts} pending)` : ""}</Link>
          <Link className="secondary" href="/dashboard/inventory/movements">Stock movement history</Link>
          <Link className="primary" href="/dashboard/purchases">Purchases and stock entries</Link>
          {owner && <button className="secondary" onClick={() => setBrandOpen(true)}><Plus size={17} /> Add gas brand</button>}
        </div>
      </div>
      {error && <div className="inline-alert error-alert" role="alert">{error}</div>}
      {notice && <div className="inline-alert success-alert" role="status">{notice}</div>}
      <div className="stat-grid inventory-stats">
        {[["Full cylinders", summary.full], ["Unreserved full cylinders", summary.full - summary.reserved],
          ["Empty shells", summary.empty], ["Quarantined cylinders", summary.damaged]].map(([title, value]) => (
          <article className="card stat" key={title}><div className="stat-label">{title}</div><div className="stat-value">{value}</div></article>
        ))}
      </div>
      <section className="card inventory-card">
        <div className="section-head"><h2>{owner ? "Yard stock, prices and costs" : "Yard stock and prices"}</h2><button className="secondary refresh-button" onClick={() => void load(data.page)} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
        <div className="table-wrap"><table className="inventory-stock-table" role="table" aria-label={owner ? "Yard stock, prices and costs" : "Yard stock and prices"}>
          <thead><tr><th>SKU</th><th>Full / reserved</th><th>Empty</th><th>Damaged full / empty</th><th>Selling refill / outright</th>{owner && <><th>Cost refill / outright</th><th>Actions</th></>}</tr></thead>
          <tbody>{data.products.map(product => (
            <tr key={product.id}>
              <td className="stock-sku">{label(product)}</td>
              <td><span className="stock-label" aria-hidden="true">Full / reserved</span>{product.fullQty} / {product.reservedQty}</td>
              <td><span className="stock-label" aria-hidden="true">Empty shells</span>{product.emptyQty}</td>
              <td><span className="stock-label" aria-hidden="true">Damaged full / empty</span>{product.damagedFullQty} / {product.damagedEmptyQty}</td>
              <td><span className="stock-label" aria-hidden="true">Selling refill / outright</span>{product.refillPrice && product.outrightPrice ? `${formatMinor(product.refillPrice * 100)} / ${formatMinor(product.outrightPrice * 100)}` : "Prices not set"}</td>
              {owner && "costVersion" in product && <><td><span className="stock-label" aria-hidden="true">Cost refill / outright</span>{formatMinor(product.refillCostMinor)} / {formatMinor(product.outrightCostMinor)}{product.costEstimated && " (sample)"}</td>
              <td><button className="link-button" onClick={() => setEditor({ product, type: "price" })}>Edit prices</button>
                <button className="link-button" onClick={() => setEditor({ product, type: "cost" })}>Edit costs</button></td></>}
            </tr>
          ))}{!data.products.length && <tr><td colSpan={owner ? 7 : 5}>{loading ? "Loading inventory…" : "No active SKUs."}</td></tr>}</tbody>
        </table></div>
      </section>
      <section className="card inventory-card">
        <div className="section-head"><h2>Stock movement ledger</h2></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Time</th><th>SKU</th><th>Movement</th><th>Full balance</th><th>Empty balance</th><th>To quarantine</th><th>Reference</th><th>Recorded by</th></tr></thead>
          <tbody>{data.movements.map(row => (
            <tr key={row.id} title={row.notes ?? undefined}>
              <td>{date(row.createdAt)}</td><td>{label(row.product)}</td><td>{row.type.toLowerCase().replaceAll("_", " ")}</td>
              <td>{movementBalance(row.fullBefore, row.fullAfter, row.fullDelta)}</td>
              <td>{movementBalance(row.emptyBefore, row.emptyAfter, row.emptyDelta)}</td>
              <td>{row.damagedFullDelta || row.damagedEmptyDelta ? `${row.damagedFullDelta} full / ${row.damagedEmptyDelta} empty` : "—"}</td>
              <td>{row.referenceNo ?? "—"}</td><td>{row.user.name}</td>
            </tr>
          ))}{!data.movements.length && <tr><td colSpan={8}>No movements on this page.</td></tr>}</tbody>
        </table></div>
        {(data.page > 1 || data.hasMore) && <div className="section-head">
          <button className="secondary" disabled={loading || data.page <= 1} onClick={() => void load(data.page - 1)}>Previous</button>
          <span>Page {data.page}</span>
          <button className="secondary" disabled={loading || !data.hasMore} onClick={() => void load(data.page + 1)}>Next</button>
        </div>}
      </section>
      {owner && <><section className="card inventory-card">
        <div className="section-head"><h2>Recent unit cost changes</h2></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Time</th><th>SKU</th><th>Refill</th><th>Outright</th><th>Cost status</th><th>Changed by</th></tr></thead>
          <tbody>{data.costChanges.map(row => (
            <tr key={row.id}><td>{date(row.createdAt)}</td><td>{label(row.product)}</td>
              <td>{formatMinor(row.oldRefillMinor)} → {formatMinor(row.newRefillMinor)}</td>
              <td>{formatMinor(row.oldOutrightMinor)} → {formatMinor(row.newOutrightMinor)}</td>
              <td>{row.oldEstimated ? "Sample" : "Confirmed"} → {row.newEstimated ? "Sample" : "Confirmed"}</td><td>{row.changedBy.name}</td></tr>
          ))}{!data.costChanges.length && <tr><td colSpan={6}>No unit costs have been edited.</td></tr>}</tbody>
        </table></div>
      </section>
      <section className="card inventory-card">
        <div className="section-head"><h2>Recent selling price changes</h2></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Time</th><th>SKU</th><th>Refill</th><th>Outright</th><th>Changed by</th></tr></thead>
          <tbody>{data.priceChanges.map(row => (
            <tr key={row.id}><td>{date(row.createdAt)}</td><td>{label(row.product)}</td>
              <td>{formatMinor(row.previousRefillPrice * 100)} → {formatMinor(row.newRefillPrice * 100)}</td>
              <td>{formatMinor(row.previousOutrightPrice * 100)} → {formatMinor(row.newOutrightPrice * 100)}</td><td>{row.changedBy.name}</td></tr>
          ))}{!data.priceChanges.length && <tr><td colSpan={5}>No selling prices have been edited.</td></tr>}</tbody>
        </table></div>
      </section>
      </>}
      {owner && brandOpen && <BrandForm onClose={() => setBrandOpen(false)} onSaved={() => {
        setNotice("Gas brand added.");
        void load(data.page);
      }} />}
      {editor?.type === "price" && <PriceEditor product={editor.product} onClose={() => setEditor(null)} onSaved={changed => {
        setEditor(null);
        setNotice(changed ? "Selling prices saved for future sales." : "No price changes to save.");
        if (changed) void load(data.page);
      }} />}
      {editor?.type === "cost" && <StockCostEditor key={editor.product.id} product={editor.product} onClose={() => setEditor(null)} onSaved={() => {
        setEditor(null);
        setNotice("Unit costs saved for future sales.");
        void load(data.page);
      }} />}
    </section>
  );
}
