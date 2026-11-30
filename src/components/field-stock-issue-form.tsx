"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createRequestId } from "@/lib/request-id";

export function FieldStockIssueForm({ dayId, workers, products }: {
  dayId: string;
  workers: { id: string; name: string }[];
  products: { id: string; label: string; available: number }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const attempt = useRef<{ input: string; requestId: string } | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const items = products.map(({ id }) => ({ productId: id, quantity: Number(values.get(id)) }))
      .filter(item => item.quantity > 0);
    if (!items.length) {
      setNotice("");
      setError("Enter at least one quantity to issue.");
      return;
    }
    const payload = { dayId, workerId: String(values.get("workerId")), items };
    const input = JSON.stringify(payload);
    setBusy(true); setNotice(""); setError("");
    try {
      if (attempt.current?.input !== input) attempt.current = { input, requestId: createRequestId() };
      const response = await fetch("/api/operations/field-stock", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: attempt.current.requestId }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.referenceNo) throw new Error(data?.error ?? "Could not confirm this issue. Retry the same quantities.");
      setNotice(`Stock issue ${data.referenceNo} saved.`);
      attempt.current = undefined;
      form.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not issue stock.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit}>
    <h3>Issue full cylinders</h3>
    <p className="subtle">Use this form for the first issue and for top-ups.</p>
    {!workers.length && <p className="subtle">Set up an active Worker account before issuing stock.</p>}
    <fieldset disabled={busy || !workers.length}>
      <label className="form-label">Worker<select name="workerId" defaultValue="" required>
        <option value="" disabled>Select a worker</option>
        {workers.map(worker => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
      </select></label>
      <div className="operations-cash-grid">
        {products.map(product => <label className="form-label" key={product.id}>
          {product.label} · {product.available} available
          <input name={product.id} type="number" inputMode="numeric" min="0" max={product.available} step="1" placeholder="0" />
        </label>)}
      </div>
      <button className="primary" type="submit">{busy ? "Issuing stock…" : "Issue stock"}</button>
    </fieldset>
    {notice && <p role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
  </form>;
}
