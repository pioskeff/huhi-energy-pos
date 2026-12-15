"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinor, parseKes } from "@/lib/money";
import { createRequestId } from "@/lib/request-id";

function readEvidence(file: File) {
  return new Promise<{ type: string; base64: string }>((resolve, reject) => {
    if (file.size > 1_048_576 || !["image/png", "image/jpeg"].includes(file.type)) {
      reject(new Error("Choose a PNG or JPEG image up to 1 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.onload = () => resolve({ type: file.type, base64: String(reader.result).split(",")[1] });
    reader.readAsDataURL(file);
  });
}

export function DepositForm({ destination, balance, initialDate, canCountZero }: {
  canCountZero: boolean;
  destination: string; balance: number; initialDate: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [zeroCountSaved, setZeroCountSaved] = useState(false);
  const [amount, setAmount] = useState("");
  const finalDeposit = canCountZero && balance > 0 && parseKes(amount) === balance;
  const attempt = useRef<{ key: string; fingerprint: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !destination) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const amountMinor = parseKes(String(values.get("amount") ?? ""));
    setReference("");
    if (!amountMinor || amountMinor > balance) {
      setError(`Enter a deposit amount up to ${formatMinor(balance)}.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const file = values.get("evidence");
      const payload = {
        amountMinor, destination,
        ...(finalDeposit && values.get("noPhysicalCash") ? { noPhysicalCash: true } : {}),
        referenceCode: String(values.get("referenceCode") ?? ""),
        depositedAt: String(values.get("depositedAt") ?? ""),
        notes: String(values.get("notes") ?? ""),
        evidence: file instanceof File && file.size ? await readEvidence(file) : undefined,
      };
      const fingerprint = JSON.stringify(payload);
      if (attempt.current?.fingerprint !== fingerprint) {
        attempt.current = { key: createRequestId(), fingerprint };
      }
      const response = await fetch("/api/cash-deposits", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: attempt.current.key }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.referenceNo) throw new Error(result?.error ?? "Could not confirm the deposit. Retry using the same reference.");
      setReference(result.referenceNo);
      setZeroCountSaved(Boolean(result.zeroCountSaved));
      setAmount("");
      attempt.current = null;
      form.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : "Could not confirm the deposit. Retry using the same reference.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card cash-form" onSubmit={submit}>
      <h2>Record cash deposit</h2>
      {destination ? <p>Deposit destination <strong>{destination}</strong></p> : <p className="subtle">Ask the owner to set the deposit destination in Business settings.</p>}
      <p>Outstanding cash remaining <strong>{formatMinor(balance)}</strong>. Record each completed deposit using its own reference.</p>
      <fieldset className="payment-entry" disabled={busy || !destination || balance <= 0}>
        <label className="form-label">Amount deposited (KES)<input name="amount" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} required /></label>
        <label className="form-label">Mobile money reference<input name="referenceCode" maxLength={24} required /></label>
        <label className="form-label">Deposit date and time (Nairobi)<input type="datetime-local" name="depositedAt" defaultValue={initialDate} required /></label>
        <label className="form-label">Notes (optional)<input name="notes" maxLength={500} /></label>
        <label className="form-label">Evidence (optional PNG or JPEG, up to 1 MB)<input type="file" name="evidence" accept="image/png,image/jpeg" /></label>
        {finalDeposit && <label className="check-label"><input name="noPhysicalCash" type="checkbox" /> I counted my cash and have KES 0 left after this deposit. Save my closing cash count.</label>}
        <button className="primary" type="submit">{busy ? "Recording…" : "Record deposit"}</button>
      </fieldset>
      {destination && balance <= 0 && <p className="subtle">There is no outstanding cash to deposit.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {reference && <p role="status">Deposit recorded. Internal reference <strong>{reference}</strong>. {zeroCountSaved && "Your KES 0 closing cash count was saved."}</p>}
    </form>
  );
}
