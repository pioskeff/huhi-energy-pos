"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function StockCountForm({ products }: { products: {
  id: string; label: string; fullQty: number; emptyQty: number; stockVersion: number;
}[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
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
    };
    setBusy(true); setError(""); setMessage("");
    try {
      const input = JSON.stringify(payload);
      if (attempt.current?.input !== input) attempt.current = { input, id: crypto.randomUUID() };
      const response = await fetch("/api/inventory/stock-take", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: attempt.current.id }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.stockTake) throw new Error(data?.error ?? "Could not save the count. Retry the same submission.");
      setMessage(`${data.stockTake.auditCode} saved. ${data.stockTake.status === "PENDING" ? "Variances sent to the owner." : "Counts matched."}`);
      attempt.current = null;
      form.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the count.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card cash-form" onSubmit={submit}>
      <h2>Submit a physical count</h2>
      <p className="subtle">Count serviceable full and empty cylinders. Add an observation if any count differs.</p>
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
        <label className="form-label">Observations<input name="notes" maxLength={500} /></label>
        <button type="submit" className="primary">{busy ? "Saving…" : "Submit count"}</button>
      </fieldset>
      {!products.length && <p className="subtle">Add an active SKU before submitting a count.</p>}
      {message && <p role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
