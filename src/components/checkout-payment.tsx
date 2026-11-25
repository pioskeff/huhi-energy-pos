"use client";

import { useRef, useState, type FormEvent } from "react";
import { formatMinor, parseKes } from "@/lib/money";
import type { SaleOrder } from "@/lib/sale-order";

export function CheckoutPayment({ order, totalMinor, paybill, discount, onClose, onComplete }: {
  order: SaleOrder;
  totalMinor: number;
  paybill: { number: string; account: string };
  discount?: { id: string; version: number; amountMinor: number };
  onClose: () => void;
  onComplete: (sale: { id: string; receiptNo: string }) => void;
}) {
  const [method, setMethod] = useState<"CASH" | "MPESA_PAYBILL">("CASH");
  const [amount, setAmount] = useState("");
  const [referenceCode, setReferenceCode] = useState("");
  const [source, setSource] = useState<"BUSINESS" | "CUSTOMER">("BUSINESS");
  const [payerPhone, setPayerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<string | null>(null);
  const receivedMinor = parseKes(amount);
  const validAmount = receivedMinor !== null && (method === "CASH" ? receivedMinor >= totalMinor : receivedMinor === totalMinor);
  const isPaybill = method === "MPESA_PAYBILL";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !validAmount || !confirmed || (isPaybill && !referenceCode.trim())) return;
    const payment = isPaybill
      ? { method, receivedMinor, referenceCode, source, payerPhone, notes }
      : { method, receivedMinor };
    const payload = attempt.current ?? JSON.stringify({
      ...order, requestId: crypto.randomUUID(), payment,
      ...(discount ? { discount: { id: discount.id, version: discount.version } } : {}),
    });
    attempt.current = payload;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sales/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      const result = await response.json();
      if (response.ok && result.sale) {
        onComplete(result.sale);
        return;
      }
      if (response.status >= 500 || response.ok) throw new Error("Unconfirmed checkout");
      attempt.current = null;
      setRetryOnly(false);
      setError(result.error ?? "Could not record the sale.");
    } catch {
      setRetryOnly(true);
      setError("The sale status is uncertain. Retry this checkout to recover its result.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="client-modal card" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="checkout-payment-title">
        <h2 id="checkout-payment-title">Record payment</h2>
        <p className="subtle">Amount due {formatMinor(totalMinor)}</p>
        {discount && <p className="subtle">Includes an owner discount of {formatMinor(discount.amountMinor)}.</p>}
        <fieldset className="payment-entry" disabled={busy || retryOnly}>
          <label className="form-label">Payment method
            <select value={method} onChange={event => {
              setMethod(event.target.value === "MPESA_PAYBILL" ? "MPESA_PAYBILL" : "CASH");
              setConfirmed(false);
              setAmount("");
              setError("");
            }}>
              <option value="CASH">Cash</option>
              <option value="MPESA_PAYBILL">M-Pesa Paybill</option>
            </select>
          </label>
          {isPaybill && (
            <>
              <p>{paybill.number ? <>Paybill <strong>{paybill.number}</strong>{paybill.account && <> · {paybill.account}</>}</> : "Use HUHI’s existing Paybill details."}</p>
              <label className="form-label">M-Pesa transaction reference
                <input required value={referenceCode} maxLength={24} onChange={event => { setReferenceCode(event.target.value.toUpperCase()); setConfirmed(false); }} />
              </label>
              <label className="form-label">Confirmation source
                <select value={source} onChange={event => { setSource(event.target.value === "CUSTOMER" ? "CUSTOMER" : "BUSINESS"); setConfirmed(false); }}>
                  <option value="BUSINESS">HUHI receiving phone or payment records</option>
                  <option value="CUSTOMER">Customer confirmation only</option>
                </select>
              </label>
              {source === "CUSTOMER" && <p className="subtle">The owner will need to reconcile this payment against HUHI’s records.</p>}
              <label className="form-label">Payer phone (optional)<input value={payerPhone} maxLength={22} inputMode="tel" onChange={event => setPayerPhone(event.target.value)} /></label>
              <label className="form-label">Notes (optional)<input value={notes} maxLength={500} onChange={event => setNotes(event.target.value)} /></label>
            </>
          )}
          <label className="form-label">{isPaybill ? "Paybill amount received (KES)" : "Cash received (KES)"}
            <input required inputMode="decimal" value={amount} onChange={event => { setAmount(event.target.value); setConfirmed(false); }} />
          </label>
          {receivedMinor !== null && !isPaybill && validAmount && <p>Change <strong>{formatMinor(receivedMinor - totalMinor)}</strong></p>}
          {amount && !validAmount && <p className="error">{isPaybill ? "Enter the exact amount due." : "Enter an amount that covers the order total."}</p>}
          <label className="check-label">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            {isPaybill ? "I checked the M-Pesa confirmation." : "I received the cash."}
          </label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy || retryOnly}>Back</button>
          <button type="submit" className="primary" disabled={busy || !validAmount || !confirmed || (isPaybill && !referenceCode.trim())}>
            {busy ? "Recording…" : retryOnly ? "Retry checkout" : "Complete sale"}
          </button>
        </div>
      </form>
    </div>
  );
}
