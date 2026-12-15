"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinor, parseKes } from "@/lib/money";
import { entryLabels } from "@/lib/inventory-labels";
import { useOnline } from "@/components/connection-notice";
import { queueOffline } from "@/lib/offline-queue";
import { createRequestId } from "@/lib/request-id";

type EntryType = keyof typeof entryLabels;
type Product = { id: string; label: string; fullQty: number; reservedQty: number; emptyQty: number; refillCostMinor: number; outrightCostMinor: number; costEstimated: boolean };
type Line = { key: number; productId: string; full: string; empty: string; cost: string; estimated: boolean };

const emptyLine = (key: number): Line => ({ key, productId: "", full: "0", empty: "0", cost: "", estimated: true });

export function InventoryEntryForm({ products, canAdjust, offlineAccountId, dayId }: { dayId?: string; offlineAccountId?: string; products: Product[]; canAdjust: boolean }) {
  const router = useRouter();
  const online = useOnline();
  const [type, setType] = useState<EntryType>("PURCHASE");
  const [lines, setLines] = useState<Line[]>([emptyLine(0)]);
  const sequence = useRef(1);
  const attempt = useRef<{ input: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const buying = type === "PURCHASE" || type === "EXCHANGE";
  const returning = type === "CUSTOMER_RETURN" || type === "SUPPLIER_RETURN";
  const [extra, setExtra] = useState("");
  const price = parseKes(extra || "0");

  function update(key: number, fields: Partial<Line>) {
    setLines(current => current.map(row => row.key === key ? { ...row, ...fields } : row));
  }

  function updateProduct(key: number, productId: string) {
    const product = products.find(row => row.id === productId);
    const cost = type === "EXCHANGE" ? product?.refillCostMinor : product?.outrightCostMinor;
    update(key, { productId, cost: cost === undefined ? "" : String(cost / 100), estimated: product?.costEstimated ?? true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !products.length || !dayId) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (price === null || lines.some(line => buying && Number(line.full) > 0 && parseKes(line.cost) === null)) {
      setError("Enter valid purchase costs in KES.");
      return;
    }
    const payload = {
      type, party: String(fields.get("party") ?? ""), externalReference: String(fields.get("externalReference") ?? ""),
      notes: String(fields.get("notes") ?? ""), extraCostMinor: buying ? price : 0,
      lines: lines.map(line => ({
        productId: line.productId, fullQuantity: Number(line.full), emptyQuantity: type === "PURCHASE" ? 0 : Number(line.empty),
        ...(buying && Number(line.full) > 0 ? { unitCostMinor: parseKes(line.cost), costEstimated: line.estimated } : {}),
      })),
    };
    setBusy(true); setError(""); setReference("");
    try {
      const input = JSON.stringify(payload);
      if (attempt.current?.input !== input) attempt.current = { input, id: createRequestId() };
      const body = JSON.stringify({ ...payload, requestId: attempt.current.id });
      if (!navigator.onLine) {
        if (!offlineAccountId) throw new Error("Reconnect to save the inventory entry.");
        queueOffline(offlineAccountId, "inventory", attempt.current.id, JSON.stringify({ ...payload, requestId: attempt.current.id, offlineDayId: dayId }), entryLabels[type]);
        setReference("Pending sync on this device");
        attempt.current = null;
        setLines([emptyLine(sequence.current++)]);
        setExtra("");
        form.reset();
        return;
      }
      const response = await fetch("/api/inventory/restock", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.referenceNo) throw new Error(result?.error ?? "Could not save this entry. Retry the same submission.");
      setReference(result.referenceNo);
      attempt.current = null;
      setLines([emptyLine(sequence.current++)]);
      setExtra("");
      form.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this entry.");
    } finally {
      setBusy(false);
    }
  }

  const total = lines.reduce((sum, line) => sum + Math.max(0, Number(line.full)) * (parseKes(line.cost) ?? 0), price ?? 0);
  return (
    <form className="card cash-form" onSubmit={submit}>
      <h2>Record an inventory entry</h2>
      <fieldset className="payment-entry" disabled={busy || !products.length || !dayId}>
        <label className="form-label">Entry type<select value={type} onChange={event => {
          setType(event.target.value as EntryType);
          setLines([emptyLine(sequence.current++)]);
          setExtra("");
        }}>{(Object.keys(entryLabels) as EntryType[]).filter(key => canAdjust || key !== "ADJUSTMENT").map(key => <option key={key} value={key}>{entryLabels[key]}</option>)}</select></label>
        {(buying || returning) && <label className="form-label">{type === "CUSTOMER_RETURN" ? "Customer" : "Supplier"}<input name="party" maxLength={120} required /></label>}
        {(buying || returning) && <label className="form-label">{type === "CUSTOMER_RETURN" ? "Original sale or return reference" : "Supplier document reference"}<input name="externalReference" maxLength={80} required={returning} /></label>}
        {type === "ADJUSTMENT" && <p className="subtle">Use positive quantities to add stock and negative quantities to reduce it.</p>}
        {type === "EXCHANGE" && <p className="subtle">Enter received full cylinders and the actual empty shells sent, by SKU.</p>}
        {type === "DAMAGED" && <p className="subtle">These cylinders move out of usable stock and into quarantine.</p>}
        {lines.map((line, index) => {
          const selected = products.find(product => product.id === line.productId);
          return <div className="inventory-entry-line" key={line.key}>
            <label className="form-label">SKU {index + 1}
              <select required value={line.productId} onChange={event => updateProduct(line.key, event.target.value)}>
                <option value="">Choose brand and size</option>
                {products.map(product => <option key={product.id} value={product.id} disabled={line.productId !== product.id && lines.some(row => row.productId === product.id)}>{product.label}</option>)}
              </select>
            </label>
            {selected && <p className="subtle">In the yard: {selected.fullQty - selected.reservedQty} available full · {selected.emptyQty} empty</p>}
            <div className="inventory-fields">
              <label className="form-label">{type === "EXCHANGE" ? "Full received" : "Full quantity"}<input type="number" step={1} min={type === "ADJUSTMENT" ? -10000 : 0} max={10000} value={line.full} required onChange={event => update(line.key, { full: event.target.value })} /></label>
              {type !== "PURCHASE" && <label className="form-label">{type === "EXCHANGE" ? "Empty sent" : "Empty quantity"}<input type="number" step={1} min={type === "ADJUSTMENT" ? -10000 : 0} max={10000} value={line.empty} required onChange={event => update(line.key, { empty: event.target.value })} /></label>}
            </div>
            {buying && Number(line.full) > 0 && <>
              <label className="form-label">Purchase cost per full cylinder (KES)<input value={line.cost} inputMode="decimal" required onChange={event => update(line.key, { cost: event.target.value })} /></label>
              <label className="check-label"><input type="checkbox" checked={line.estimated} onChange={event => update(line.key, { estimated: event.target.checked })} />Sample cost</label>
            </>}
            {lines.length > 1 && <button type="button" className="link-button" onClick={() => setLines(current => current.filter(row => row.key !== line.key))}>Remove this line</button>}
          </div>;
        })}
        <button type="button" className="secondary" disabled={lines.length >= Math.min(50, products.length)} onClick={() => {
          const newLine = emptyLine(sequence.current++);
          setLines(current => [...current, newLine]);
        }}>Add SKU</button>
        {buying && <>
          <label className="form-label">Additional acquisition costs (KES)<input value={extra} inputMode="decimal" placeholder="0.00" onChange={event => setExtra(event.target.value)} /></label>
          <p>Total acquisition cost <strong>{formatMinor(total)}</strong></p>
        </>}
        <label className="form-label">{type === "DAMAGED" || type === "ADJUSTMENT" ? "Reason" : "Notes"}
          <input name="notes" maxLength={500} required={type === "DAMAGED" || type === "ADJUSTMENT"} />
        </label>
        <button className="primary" type="submit">{busy ? "Saving…" : !online && offlineAccountId ? "Save entry for sync" : "Save inventory entry"}</button>
      </fieldset>
      {reference && <p role="status">{reference.startsWith("INV-") ? "Entry recorded. Reference " : ""}<strong>{reference}</strong></p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
