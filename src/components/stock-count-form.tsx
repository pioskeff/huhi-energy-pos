"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createRequestId } from "@/lib/request-id";

export function StockCountForm({ products, operation }: { products: {
  id: string; label: string; fullQty: number; emptyQty: number; stockVersion: number;
}[]; operation?: { action: "OPEN" } | { action: "CLOSE"; dayId: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [hasVariance, setHasVariance] = useState(false);
  const [observation, setObservation] = useState("");
  const attempt = useRef<{ input: string; id: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !products.length) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const payload = {
      notes: String(values.get("notes") ?? ""),
      items: products.map(product => ({
        productId: product.id, expectedVersion: product.stockVersion,
        countedFull: Number(values.get(`full-${product.id}`)),
        countedEmpty: Number(values.get(`empty-${product.id}`)),
      })),
      ...operation,
      ...(operation?.action === "CLOSE" ? { exceptionNote: String(values.get("exceptionNote") ?? "") } : {}),
    };
    setBusy(true); setError(""); setMessage("");
    try {
      const input = JSON.stringify(payload);
      if (attempt.current?.input !== input) attempt.current = { input, id: createRequestId() };
      const response = await fetch(operation ? "/api/operations" : "/api/inventory/stock-take", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: attempt.current.id }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || (operation ? !data?.id : !data?.stockTake)) throw new Error(data?.error ?? "Could not save the count. Retry the same submission.");
      if (operation?.action === "CLOSE") {
        router.push(`/operations/${data.id}`);
        return;
      }
      setMessage(operation ? `${data.referenceNo} opened.` : `${data.stockTake.auditCode} saved. ${data.stockTake.status === "PENDING" ? "Variances sent to the owner." : "Counts matched."}`);
      attempt.current = null;
      form.reset();
      setHasVariance(false);
      setObservation("");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the count.");
    } finally {
      setBusy(false);
    }
  }

  const title = operation?.action === "OPEN" ? "Start Day" : operation?.action === "CLOSE" ? "End Day" : "Submit a physical count";
  const observationField = <label className="form-label">{hasVariance ? "Observation for stock variance" : "Observation (optional)"}
    <input name="notes" maxLength={500} required={hasVariance} value={observation} onChange={event => setObservation(event.target.value)} />
  </label>;

  return (
    <form className="card cash-form" onSubmit={submit} onChange={event => {
      if (!(event.target instanceof HTMLInputElement) || !/^(full|empty)-/.test(event.target.name)) return;
      const values = new FormData(event.currentTarget);
      const differs = (name: string, expected: number) => {
        const value = values.get(name);
        return value !== null && value !== "" && Number(value) !== expected;
      };
      setHasVariance(products.some(product => differs(`full-${product.id}`, product.fullQty) ||
        differs(`empty-${product.id}`, product.emptyQty)));
    }}>
      <h2>{title}</h2>
      <p className="subtle">Count serviceable full and empty cylinders. An observation is required when a count differs.</p>
      <fieldset className="payment-entry" disabled={busy || !products.length}>
        <div className="table-wrap"><table>
          <thead><tr><th>SKU</th><th>Expected full / empty</th><th>Counted full</th><th>Counted empty</th></tr></thead>
          <tbody>{products.map(product => (
            <tr key={product.id}>
              <td>{product.label}</td><td>{product.fullQty} / {product.emptyQty}</td>
              <td><input className="count-input" aria-label={`${product.label} counted full`} name={`full-${product.id}`} type="number" min={0} step={1} required /></td>
              <td><input className="count-input" aria-label={`${product.label} counted empty`} name={`empty-${product.id}`} type="number" min={0} step={1} required /></td>
            </tr>
          ))}</tbody>
        </table></div>
        {hasVariance ? observationField : <details><summary>Add an observation (optional)</summary>{observationField}</details>}
        {operation?.action === "CLOSE" && <label className="form-label">Closing exception (for unresolved issues)
          <input name="exceptionNote" maxLength={500} placeholder="Explain unresolved discrepancies or payment checks if applicable" />
          <span className="subtle">By closing with a note, you authorize closing the day and leave those issues open for review.</span>
        </label>}
        <button type="submit" className="primary">{busy ? "Saving…" : operation ? title : "Submit count"}</button>
      </fieldset>
      {!products.length && <p className="subtle">Add an active SKU before submitting a count.</p>}
      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
