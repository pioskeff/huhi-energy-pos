"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useOnline } from "@/components/connection-notice";
import { formatMinor, parseKes } from "@/lib/money";
import { clearCheckoutId, readCheckoutId, saveCheckoutId } from "@/lib/pos-draft";
import { pendingSaleQuantities, queueOffline } from "@/lib/offline-queue";
import { createRequestId } from "@/lib/request-id";
import type { SaleOrder } from "@/lib/sale-order";

export function CheckoutPayment({ accountId, offlineDayId, stockAvailable, onQueued, recoveryId, order, totalMinor, paybill, discount, returnProducts, onClose, onComplete, onPending }: {
  accountId: string;
  offlineDayId?: string;
  stockAvailable: Record<string, number>;
  onQueued: () => void;
  recoveryId: string | null;
  order: SaleOrder;
  totalMinor: number;
  paybill: { number: string; account: string };
  discount?: { id: string; version: number; amountMinor: number };
  returnProducts: { id: string; label: string }[];
  onClose: () => void;
  onComplete: (sale: { id: string; receiptNo: string }, requestId: string) => void;
  onPending: (requestId: string, message?: string) => void;
}) {
  const draftKey = "huhi:paybill:" + accountId;
  const draftOrder = JSON.stringify(order);
  const [draft] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
      return saved?.order === draftOrder ? saved as { amount: string; referenceCode: string } : null;
    } catch { return null; }
  });
  const [draftMessage, setDraftMessage] = useState(draft ? "Paybill draft restored. Verify the payment when online." : "");
  const [method, setMethod] = useState<"CASH" | "MPESA_PAYBILL">(draft ? "MPESA_PAYBILL" : "CASH");
  const [amount, setAmount] = useState(draft?.amount ?? "");
  const [referenceCode, setReferenceCode] = useState(draft?.referenceCode ?? "");
  const [source, setSource] = useState<"BUSINESS" | "CUSTOMER">("BUSINESS");
  const [payerPhone, setPayerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [returnMode, setReturnMode] = useState("");
  const [returns, setReturns] = useState<{ productId: string; quantity: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const attempt = useRef<{ requestId: string; body: string } | null>(null);
  const online = useOnline();
  const receivedMinor = parseKes(amount);
  const validAmount = receivedMinor !== null && (method === "CASH" ? receivedMinor >= totalMinor : receivedMinor === totalMinor);
  const isPaybill = method === "MPESA_PAYBILL";
  const refills = order.items.reduce((sum, line) => sum + (line.itemType === "REFILL_SWAP" ? line.quantity : 0), 0);
  const returned = returns.map(line => ({ productId: line.productId, quantity: Number(line.quantity) }));
  const returnedCount = returned.reduce((sum, line) => sum + line.quantity, 0);
  const validReturns = !refills || returnMode === "none" || (returnMode === "received" && returns.length > 0 &&
    returned.every(line => line.productId && Number.isInteger(line.quantity) && line.quantity > 0) &&
    new Set(returned.map(line => line.productId)).size === returned.length && returnedCount <= refills);
  const needsReference = isPaybill && !referenceCode.trim();
  const missingStep = !validReturns
    ? (returnMode === "received" ? "Check the returned shell types and quantities." : "Choose whether the customer returned empty shells.")
    : needsReference ? "Enter the M-Pesa transaction reference."
    : !validAmount ? (isPaybill ? "Enter the exact Paybill amount received." : "Enter the cash received or use the exact amount.")
    : !confirmed ? (isPaybill ? "Confirm you checked the M-Pesa payment." : "Tick “I received the cash” to complete the sale.")
    : "";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => { dialog.close(); };
  }, []);

  function changeMethod(next: typeof method) {
    if (next === method) return;
    setMethod(next);
    setConfirmed(false);
    setAmount("");
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || missingStep) return;
    const payment = isPaybill
      ? { method, receivedMinor, referenceCode, source, payerPhone, notes }
      : { method, receivedMinor };
    setBusy(true);
    setError("");
    async function record() {
      const storedId = readCheckoutId(accountId);
      const knownId = attempt.current?.requestId ?? recoveryId;
      if (storedId && storedId !== knownId) {
        onPending(storedId);
        return;
      }
      const requestId = knownId ?? createRequestId();
      const body = attempt.current?.body ?? JSON.stringify({
        ...order, requestId, payment,
        ...(refills ? { emptyReturns: returnMode === "none" ? [] : returned } : {}),
        ...(discount ? { discount: { id: discount.id, version: discount.version } } : {}),
      });
      if (!navigator.onLine) {
        if (!offlineDayId || discount || knownId || payment.method !== "CASH") {
          setError("Reconnect to verify payment or finish this checkout.");
          return;
        }
        const unavailable = pendingSaleQuantities(accountId, offlineDayId);
        for (const line of order.items) {
          const quantity = (unavailable.get(line.productId) ?? 0) + line.quantity;
          if (quantity > (stockAvailable[line.productId] ?? 0)) {
            setError("This sale exceeds the last synced stock after pending sales. Reconnect to refresh stock.");
            return;
          }
          unavailable.set(line.productId, quantity);
        }
        queueOffline(accountId, "sale", requestId, JSON.stringify({ ...JSON.parse(body), offlineDayId }), "Cash sale · " + formatMinor(totalMinor));
        onQueued();
        return;
      }
      attempt.current = { requestId, body };
      const saved = saveCheckoutId(accountId, requestId);
      try {
        const response = await fetch("/api/sales/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Checkout-Account": accountId },
          body,
          signal: AbortSignal.timeout(20_000),
        });
        const result = await response.json();
        if (response.ok && result.sale) {
          try { sessionStorage.removeItem(draftKey); } catch { /* Checkout already succeeded. */ }
          onComplete(result.sale, requestId);
          return;
        }
        if (response.ok || response.status >= 500 || [408, 425, 429].includes(response.status)) throw new Error("Unconfirmed checkout");
        const message = result.error ?? "Could not record the sale.";
        if (knownId && saved) {
          onPending(requestId, message);
          return;
        }
        clearCheckoutId(accountId, requestId);
        attempt.current = null;
        setRetryOnly(false);
        setError(message);
      } catch {
        setRetryOnly(true);
        setError(saved
          ? "The sale status is uncertain. Reconnect and retry this checkout. If you reopen the POS, check for the receipt first."
          : "The sale status is uncertain. Keep this screen open and retry when you reconnect.");
      }
    }
    try {
      // Serialize submissions for the same signed-in account across browser tabs.
      if (navigator.locks) await navigator.locks.request(`huhi:pos:checkout:${accountId}`, record);
      else await record();
    } catch {
      setError("Could not start checkout in this browser. Reload the POS and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="checkout-dialog card" aria-labelledby="checkout-payment-title" onCancel={event => {
      event.preventDefault();
      if (!busy && !retryOnly) onClose();
    }}>
      <form className="checkout-form" onSubmit={submit}>
        <header className="checkout-dialog-header">
          <h2 id="checkout-payment-title" ref={titleRef} tabIndex={-1}>Record payment</h2>
          <div><span>Amount due</span><strong>{formatMinor(totalMinor)}</strong></div>
          {discount && <p className="subtle">Includes an owner discount of {formatMinor(discount.amountMinor)}.</p>}
        </header>
        <div className="checkout-dialog-body">
        <fieldset className="payment-entry" disabled={busy || retryOnly}>
          <div className="checkout-methods" role="group" aria-label="Payment method">
            <button type="button" className="secondary" aria-pressed={!isPaybill} onClick={() => changeMethod("CASH")}>Cash</button>
            <button type="button" className="secondary" aria-pressed={isPaybill} onClick={() => changeMethod("MPESA_PAYBILL")}>M-Pesa Paybill</button>
          </div>
          {refills > 0 && (
            <div className="checkout-empties">
              <label className="form-label">Actual empty shells received
                <select required value={returnMode} onChange={event => {
                  setReturnMode(event.target.value);
                  if (event.target.value === "received" && !returns.length) setReturns([{ productId: "", quantity: "1" }]);
                }}>
                  <option value="">Choose what the customer returned</option>
                  <option value="none">No empty shells received</option>
                  <option value="received">Record shells received</option>
                </select>
              </label>
              {returnMode === "received" && (
                <>
                  {returns.map((line, index) => (
                    <div className="inventory-fields" key={index}>
                      <label className="form-label">Returned brand and size
                        <select value={line.productId} required onChange={event => setReturns(current => current.map((row, i) => i === index ? { ...row, productId: event.target.value } : row))}>
                          <option value="">Choose SKU</option>
                          {returnProducts.map(product => <option key={product.id} value={product.id}>{product.label}</option>)}
                        </select>
                      </label>
                      <label className="form-label">Quantity
                        <input type="number" inputMode="numeric" min={1} max={refills} required value={line.quantity} onChange={event => setReturns(current => current.map((row, i) => i === index ? { ...row, quantity: event.target.value } : row))} />
                      </label>
                      <button type="button" className="secondary" onClick={() => setReturns(current => current.filter((_, i) => i !== index))}>Remove</button>
                    </div>
                  ))}
                  <p className="subtle">{returnedCount} of {refills} refill cylinders returned. Combine quantities for the same SKU.</p>
                  <button type="button" className="secondary" disabled={returns.length >= Math.min(50, refills, returnProducts.length)}
                    onClick={() => setReturns(current => [...current, { productId: "", quantity: "1" }])}>Add another returned SKU</button>
                </>
              )}
            </div>
          )}
          {isPaybill && (
            <>
              <p>{paybill.number ? <>Paybill <strong>{paybill.number}</strong>{paybill.account && <> · {paybill.account}</>}</> : "Use HUHI’s existing Paybill details."}</p>
              <label className="form-label">M-Pesa transaction reference
                <input required value={referenceCode} maxLength={24} autoCapitalize="characters" autoComplete="off" spellCheck={false}
                  onChange={event => { setReferenceCode(event.target.value.toUpperCase()); setConfirmed(false); }} />
              </label>
              <label className="form-label">Confirmation source
                <select value={source} onChange={event => { setSource(event.target.value === "CUSTOMER" ? "CUSTOMER" : "BUSINESS"); setConfirmed(false); }}>
                  <option value="BUSINESS">HUHI receiving phone or payment records</option>
                  <option value="CUSTOMER">Customer confirmation only</option>
                </select>
              </label>
              {source === "CUSTOMER" && <p className="subtle">The owner will need to reconcile this payment against HUHI’s records.</p>}
            </>
          )}
          <label className="form-label">{isPaybill ? "Paybill amount received (KES)" : "Cash received (KES)"}
            <input required inputMode="decimal" autoComplete="off" value={amount} onChange={event => { setAmount(event.target.value); setConfirmed(false); }} />
          </label>
          {!isPaybill && <div className="checkout-cash-tools">
            <button type="button" className="secondary" onClick={() => {
              setAmount(String(totalMinor / 100));
              setConfirmed(false);
            }}>Use exact amount</button>
            {receivedMinor !== null && validAmount && <p role="status">Change <strong>{formatMinor(receivedMinor - totalMinor)}</strong></p>}
          </div>}
          {amount && !validAmount && <p className="error">{isPaybill ? "Enter the exact amount due." : "Enter an amount that covers the order total."}</p>}
          {isPaybill && <details className="checkout-optional">
            <summary>Payer details (optional)</summary>
            <label className="form-label">Payer phone<input value={payerPhone} maxLength={22} inputMode="tel" autoComplete="off" onChange={event => setPayerPhone(event.target.value)} /></label>
            <label className="form-label">Notes<input value={notes} maxLength={500} onChange={event => setNotes(event.target.value)} /></label>
          </details>}
          <label className="check-label">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            {isPaybill ? "I checked the M-Pesa confirmation." : "I received the cash."}
          </label>
        </fieldset>
        </div>
        <div className="checkout-dialog-actions">
          {!online && <p role="status" className="connection-notice">{isPaybill ? "Reconnect to verify and record Paybill." : "Cash sales saved offline are pending until the server confirms them."}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {draftMessage && <p role="status">{draftMessage}</p>}
          {!online && isPaybill && offlineDayId && !retryOnly && <button className="secondary" type="button"
            disabled={!referenceCode.trim() || !validAmount}
            onClick={() => {
              try {
                sessionStorage.setItem(draftKey, JSON.stringify({ order: draftOrder, referenceCode: referenceCode.trim(), amount }));
                setDraftMessage("Paybill draft saved in this tab. Reopen payment for this order when online and verify it before completing the sale.");
              } catch { setError("Could not save the Paybill draft in this tab. Keep the checkout open."); }
            }}>Save Paybill draft</button>}
          {online && missingStep && !busy && !retryOnly && <p className="subtle" role="status">{missingStep}</p>}
          <button type="button" className="secondary" onClick={onClose} disabled={busy || retryOnly}>Back</button>
          <button type="submit" className="primary" disabled={(!online && (!offlineDayId || isPaybill || !!discount || retryOnly)) || busy || Boolean(missingStep)}>
            {busy ? "Recording…" : retryOnly ? "Retry checkout" : online ? "Complete sale" : "Save cash sale for sync"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
