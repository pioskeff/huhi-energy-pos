"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createRequestId } from "@/lib/request-id";
import type { FieldReturnLine } from "@/lib/field-stock-returns";

type Expected = Pick<FieldReturnLine, "productId" | "label" | "issued" | "expectedFull" | "expectedEmpty">;

export function FieldStockReturnForm({ dayId, worker, expected, extras }: {
  dayId: string;
  worker: { id: string; name: string };
  expected: Expected[];
  extras: { productId: string; label: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ input: string; requestId: string } | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const items = [...expected, ...extras.map(row => ({ ...row, expectedFull: 0, expectedEmpty: 0 }))]
      .map(({ productId, expectedFull, expectedEmpty }, index) => ({
        productId, expectedFull, expectedEmpty,
        countedFull: Number(values.get(`full-${productId}`)),
        countedEmpty: Number(values.get(`empty-${productId}`)),
        assigned: index < expected.length,
      }))
      .filter(item => item.assigned || item.countedFull || item.countedEmpty)
      .map(({ productId, expectedFull, expectedEmpty, countedFull, countedEmpty }) => ({
        productId, expectedFull, expectedEmpty, countedFull, countedEmpty,
      }));
    const payload = { dayId, workerId: worker.id, note: String(values.get("note") ?? "").trim(), items };
    const input = JSON.stringify(payload);
    setBusy(true); setError("");
    try {
      if (attempt.current?.input !== input) attempt.current = { input, requestId: createRequestId() };
      const response = await fetch("/api/operations/field-stock/returns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: attempt.current.requestId }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.referenceNo) throw new Error(data?.error ?? "Could not confirm the handback. Retry the same counts.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the handback.");
      setBusy(false);
    }
  }

  const countFields = (product: { productId: string; label: string }, required: boolean) => <div className="operations-cash-grid">
    <label className="form-label">Full received
      <input aria-label={`${product.label} full received`} name={`full-${product.productId}`} type="number" inputMode="numeric" min="0" max="1000000" step="1" required={required} placeholder="0" />
    </label>
    <label className="form-label">Empty received
      <input aria-label={`${product.label} empty received`} name={`empty-${product.productId}`} type="number" inputMode="numeric" min="0" max="1000000" step="1" required={required} placeholder="0" />
    </label>
  </div>;

  return <details className="cash-record">
    <summary>Receive stock from {worker.name}</summary>
    <form onSubmit={submit}>
      <p className="subtle">Count what physically came back. Enter zero when nothing came back for a SKU. Saving ends this worker’s field sales for this session.</p>
      <fieldset disabled={busy}>
        {expected.map(row => <div key={row.productId} className="cash-record">
          <h3>{row.label}</h3>
          <p>Issued {row.issued} · Sold {row.issued - row.expectedFull} · Expected back {row.expectedFull} full and {row.expectedEmpty} empty</p>
          {countFields(row, true)}
        </div>)}
        {extras.length > 0 && <details><summary>Record another SKU received</summary>
          {extras.map(row => <div key={row.productId} className="cash-record"><h3>{row.label}</h3>{countFields(row, false)}</div>)}
        </details>}
        <label className="form-label">Handback note (required if counts differ)<textarea name="note" maxLength={500} /></label>
        <button className="primary" type="submit">{busy ? "Saving…" : "Record final handback"}</button>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </details>;
}
