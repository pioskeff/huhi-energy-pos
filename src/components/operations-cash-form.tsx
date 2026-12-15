"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinor, parseKes } from "@/lib/money";
import { createRequestId } from "@/lib/request-id";

export function OperationsCashForm({ dayId, actorId, cashiers, owner, canRecordExpense }: {
  canRecordExpense: boolean;
  dayId: string; actorId: string; owner: boolean;
  cashiers: { id: string; name: string; expectedMinor: number }[];
}) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState(actorId);
  const [mode, setMode] = useState<"COUNT" | "OUTFLOW">("COUNT");
  const [kind, setKind] = useState<"EXPENSE" | "REFUND">("EXPENSE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const attempt = useRef<{ input: string; id: string } | null>(null);
  const cashier = cashiers.find(row => row.id === workerId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !cashier) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const amount = parseKes(String(values.get("amount") ?? ""));
    if (amount === null || (mode === "OUTFLOW" && amount === 0)) { setError("Enter a valid KES amount."); return; }
    const input = {
      dayId, workerId, action: mode, note: String(values.get("note") ?? ""),
      ...(mode === "COUNT" ? { actualMinor: amount, expectedMinor: cashier.expectedMinor }
        : { amountMinor: amount, kind, externalReference: values.get("reference"),
          ...(kind === "REFUND" ? { receiptNo: values.get("receiptNo") } : {}) }),
    };
    setBusy(true); setError(""); setNotice("");
    try {
      const serialized = JSON.stringify(input);
      if (attempt.current?.input !== serialized) attempt.current = { input: serialized, id: createRequestId() };
      const response = await fetch("/api/operations/cash", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, requestId: attempt.current.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not save this cash record. Retry the same submission.");
      form.reset();
      attempt.current = null;
      setNotice(mode === "COUNT" ? "Physical cash count saved." : owner ? "Authorized outflow recorded." : "Field expense recorded.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this cash record.");
    } finally { setBusy(false); }
  }

  return (
    <form className="card cash-form" onSubmit={submit}>
      <h2>Closing cash</h2>
      <fieldset className="payment-entry" disabled={busy}>
        {(owner || canRecordExpense) && <label className="form-label">Action<select value={mode} onChange={event => { setMode(event.target.value === "OUTFLOW" ? "OUTFLOW" : "COUNT"); setError(""); setNotice(""); }}>
            <option value="COUNT">Record a physical cash count</option><option value="OUTFLOW">{owner ? "Record an authorized cash outflow" : "Record a field expense"}</option>
          </select></label>}
        {owner && <>
          <label className="form-label">Cashier<select value={workerId} onChange={event => { setWorkerId(event.target.value); setError(""); setNotice(""); }}>
            {cashiers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
        </>}
        {cashier && <p>Expected physical cash <strong>{formatMinor(cashier.expectedMinor)}</strong></p>}
        {mode === "OUTFLOW" && <>
          {owner && <label className="form-label">Category<select value={kind} onChange={event => setKind(event.target.value === "REFUND" ? "REFUND" : "EXPENSE")}><option value="EXPENSE">Expense</option><option value="REFUND">Refund paid from cash</option></select></label>}
          {kind === "REFUND" && <label className="form-label">Original receipt number<input name="receiptNo" maxLength={80} required /></label>}
          <label className="form-label">Reference<input name="reference" maxLength={80} required /></label>
        </>}
        <label className="form-label">{mode === "COUNT" ? "Physical cash counted (KES)" : "Cash paid out (KES)"}<input key={`${workerId}:${mode}`} name="amount" inputMode="decimal" required /></label>
        <label className="form-label">Explanation<input name="note" maxLength={500} required={mode === "OUTFLOW" || workerId !== actorId} /></label>
        <button type="submit" className="primary">{busy ? "Saving…" : mode === "COUNT" ? "Save cash count" : owner ? "Save authorized outflow" : "Save field expense"}</button>
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
