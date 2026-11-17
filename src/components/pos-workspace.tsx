"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, UserRoundPlus, Trash2, Minus, Plus, ShoppingBag, X, ReceiptText, History } from "lucide-react";

type Product = { id: string; sizeKg: number; refillPrice: number; outrightPrice: number; fullQty: number; reservedQty: number; emptyQty: number; brand: { id: string; name: string; colorHex: string } };
type Client = { id: string; name: string; phone: string; location: string | null; clientType: string };
type CartLine = { key: string; product: Product; itemType: "REFILL_SWAP" | "OUTRIGHT_PURCHASE"; quantity: number; unitPrice: number };
type Receipt = { receiptNo: string; totalAmount: number; createdAt: string; paymentMethod: string; mpesaReceiptNo?: string | null; client: Client; items: { quantity: number; itemType: string; unitPrice: number; product: { sizeKg: number; brand: { name: string } } }[] };
type PendingPayment = { saleId: string; receiptNo: string; checkoutRequestId: string; mode: "local-sandbox" | "daraja-sandbox"; message: string };

const kes = (value: number) => `KES ${value.toLocaleString("en-KE")}`;

export function PosWorkspace({ products }: { products: Product[] }) {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [client, setClient] = useState<Client | null>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Client[]>([]);
  const [clientSearchOpen, setClientSearchOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [clientForm, setClientForm] = useState({ name: "", phone: "", location: "", clientType: "HOUSEHOLD" });
  const [brandFilter, setBrandFilter] = useState("All Brands");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [clientType, setClientType] = useState<"REFILL_SWAP" | "OUTRIGHT_PURCHASE">("REFILL_SWAP");
  const [saleTypes, setSaleTypes] = useState<Record<string, "REFILL_SWAP" | "OUTRIGHT_PURCHASE">>({});
  const [paymentPhone, setPaymentPhone] = useState("");
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null);
  const [paymentStatus, setPaymentStatus] = useState("PENDING_STK");
  const [paymentMessage, setPaymentMessage] = useState("");

  const brands = useMemo(() => ["All Brands", ...Array.from(new Set(products.map(product => product.brand.name)))], [products]);
  const visibleProducts = brandFilter === "All Brands" ? products : products.filter(product => product.brand.name === brandFilter);
  const total = cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  useEffect(() => {
    if (!clientSearchOpen || query.trim().length < 2) return;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/clients?q=${encodeURIComponent(query.trim())}`);
        const data = await response.json();
        setMatches(data.clients ?? []);
      } catch { setMatches([]); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, clientSearchOpen]);

  useEffect(() => {
    if (!pendingPayment) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/sales/${pendingPayment.saleId}/status`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Unable to check payment status.");
        if (!active) return;
        setPaymentStatus(data.status);
        if (data.status === "COMPLETED") {
          setReceipt(data); setPendingPayment(null); setCart([]); setCartOpen(false); router.refresh(); return;
        }
        if (data.status === "FAILED" || data.status === "CANCELLED") {
          setPaymentMessage(data.resultDesc ?? (data.status === "FAILED" ? "Payment did not complete." : "Payment request cancelled."));
          router.refresh();
          return;
        }
      } catch (caught) {
        if (active) setPaymentMessage(caught instanceof Error ? caught.message : "Checking payment status…");
      }
      if (active) timer = window.setTimeout(poll, 3000);
    };
    void poll();
    return () => { active = false; if (timer) window.clearTimeout(timer); };
  }, [pendingPayment, router]);

  function add(product: Product, itemType = clientType) {
    const availableQty = product.fullQty - product.reservedQty;
    if (availableQty < 1) return;
    const key = `${product.id}:${itemType}`;
    const currentQty = cart.filter(line => line.product.id === product.id).reduce((sum, line) => sum + line.quantity, 0);
    if (currentQty >= availableQty) { setError(`Only ${availableQty} available full ${product.brand.name} ${product.sizeKg} kg cylinder(s) in stock.`); return; }
    setError("");
    setCart(current => {
      const found = current.find(line => line.key === key);
      if (found) return current.map(line => line.key === key ? { ...line, quantity: line.quantity + 1 } : line);
      return [...current, { key, product, itemType, quantity: 1, unitPrice: itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice }];
    });
    setCartOpen(true);
  }

  function adjust(key: string, delta: number) {
    const target = cart.find(line => line.key === key);
    if (delta > 0 && target) {
      const sameProductQty = cart.filter(line => line.product.id === target.product.id).reduce((sum, line) => sum + line.quantity, 0);
      const availableQty = target.product.fullQty - target.product.reservedQty;
      if (sameProductQty >= availableQty) {
        setError(`Only ${availableQty} available full ${target.product.brand.name} ${target.product.sizeKg} kg cylinder(s) in stock.`);
        return;
      }
    }
    setError("");
    setCart(current => current.flatMap(line => {
      if (line.key !== key) return [line];
      const quantity = line.quantity + delta;
      return quantity > 0 ? [{ ...line, quantity }] : [];
    }));
  }

  async function saveClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clientForm) });
      const data = await response.json();
      if (!response.ok) {
        if (data.client) { setClient(data.client); setPaymentPhone(data.client.phone); }
        throw new Error(data.error ?? "Could not register this client.");
      }
      setClient(data.client); setPaymentPhone(data.client.phone); setNewClientOpen(false); setClientSearchOpen(false); setQuery("");
      setClientForm({ name: "", phone: "", location: "", clientType: "HOUSEHOLD" });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not register this client."); }
    finally { setBusy(false); }
  }

  async function cashSale() {
    if (!client || !cart.length || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/sales/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: client.id, items: cart.map(line => ({ productId: line.product.id, itemType: line.itemType, quantity: line.quantity, expectedUnitPrice: line.unitPrice })) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not complete this sale.");
      setReceipt(data.sale); setCart([]); setCartOpen(false); router.refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not complete this sale."); }
    finally { setBusy(false); }
  }

  async function startStkPush() {
    if (!client || !cart.length || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/mpesa/stkpush", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: client.id, phone: paymentPhone, items: cart.map(line => ({ productId: line.product.id, itemType: line.itemType, quantity: line.quantity, expectedUnitPrice: line.unitPrice })) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not start the M-Pesa request.");
      setPendingPayment(data); setPaymentStatus("PENDING_STK"); setPaymentMessage(data.message ?? "Waiting for payment result."); setCartOpen(false); router.refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not start the M-Pesa request."); }
    finally { setBusy(false); }
  }

  async function cancelPayment() {
    if (!pendingPayment || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/sales/${pendingPayment.saleId}/cancel`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "This sale could not be cancelled.");
      setPendingPayment(null); setCart([]); setCartOpen(false); setPaymentMessage(""); router.refresh();
    } catch (caught) { setPaymentMessage(caught instanceof Error ? caught.message : "This sale could not be cancelled."); }
    finally { setBusy(false); }
  }

  async function simulatePayment(outcome: "success" | "cancel") {
    if (!pendingPayment || pendingPayment.mode !== "local-sandbox" || busy) return;
    setBusy(true); setPaymentMessage("Applying local test result…");
    try {
      const response = await fetch("/api/mpesa/sandbox/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saleId: pendingPayment.saleId, outcome }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not simulate this result.");
      setPaymentMessage(data.message ?? "Local result recorded.");
      setPaymentStatus(data.result?.status === "COMPLETED" ? "COMPLETED" : data.result?.status === "FAILED" ? "FAILED" : "PENDING_STK");
      if (data.result?.status === "COMPLETED" && pendingPayment) {
        const statusResponse = await fetch(`/api/sales/${pendingPayment.saleId}/status`, { cache: "no-store" });
        const statusData = await statusResponse.json();
        if (statusResponse.ok) { setReceipt(statusData); setPendingPayment(null); setCart([]); setCartOpen(false); }
      }
      if (data.result?.status === "FAILED") setPaymentMessage("Sandbox: customer cancelled the request. Retry or cancel this order.");
      router.refresh();
    } catch (caught) { setPaymentMessage(caught instanceof Error ? caught.message : "Could not simulate this result."); }
    finally { setBusy(false); }
  }

  async function openHistory() {
    setHistoryOpen(true); setHistoryLoading(true);
    try { const response = await fetch("/api/sales/mine"); const data = await response.json(); setHistory(data.sales ?? []); }
    catch { setHistory([]); }
    finally { setHistoryLoading(false); }
  }

  return <div className="pos-app">
    <div className="pos-rail"><div className="rail-active"><ShoppingBag size={20} /><span>POS</span></div><button className="rail-link" onClick={openHistory}><History size={19} /><span>Deliveries</span></button><div className="rail-spacer" /><span className="rail-dot" title="Worker terminal" /></div>
    <div className="pos-center">
      <div className="pos-heading"><div><div className="eyebrow">Worker terminal · Phase 3</div><h1 className="page-title">Start a delivery</h1><p className="subtle">Select a customer, add cylinders, and record payment.</p></div><button className="secondary history-button" onClick={openHistory}><History size={17} /> My deliveries</button></div>

      <div className="client-bar-wrap">
        <div className={`client-bar ${client ? "client-selected" : ""}`} onClick={() => { setClientSearchOpen(true); setQuery(""); }}>
          <Search size={19} />{client ? <><div className="client-summary"><strong>{client.name}</strong><span>{client.phone}{client.location ? ` · ${client.location}` : ""}</span></div><button className="clear-client" onClick={event => { event.stopPropagation(); setClient(null); setPaymentPhone(""); }}>Change</button></> : <span>Search clients by name or phone</span>}
        </div>
        {clientSearchOpen && <div className="client-picker card"><div className="picker-search"><Search size={17} /><input autoFocus value={query} onChange={e => { setMatches([]); setQuery(e.target.value); }} placeholder="Name or phone number" /><button className="icon-button" onClick={() => setClientSearchOpen(false)} aria-label="Close client search"><X size={18} /></button></div>
          <div className="client-results">{query.trim().length >= 2 && matches.map(match => <button key={match.id} className="client-result" onClick={() => { setClient(match); setPaymentPhone(match.phone); setClientSearchOpen(false); setQuery(""); }}><span className="client-initial">{match.name.slice(0, 1).toUpperCase()}</span><span><strong>{match.name}</strong><small>{match.phone}{match.location ? ` · ${match.location}` : ""}</small></span><span className="client-kind">{match.clientType === "RETAIL" ? "Retail" : "Household"}</span></button>)}{query.trim().length >= 2 && !matches.length && <div className="no-results">No matching clients. Add a new client to continue.</div>}</div>
          <button className="new-client-action" onClick={() => { setClientSearchOpen(false); setNewClientOpen(true); }}><UserRoundPlus size={18} /> Add new client <span>+ New</span></button>
        </div>}
      </div>

      <div className="catalog-toolbar"><h2>Cylinder catalog</h2><div className="brand-filters">{brands.map(brand => <button key={brand} className={`filter-pill ${brandFilter === brand ? "active" : ""}`} onClick={() => setBrandFilter(brand)}>{brand}</button>)}</div></div>
      <div className="sale-type-switch"><span>Default type for new items</span><button className={clientType === "REFILL_SWAP" ? "selected" : ""} onClick={() => { setClientType("REFILL_SWAP"); setSaleTypes({}); }}>Refill (Swap)</button><button className={clientType === "OUTRIGHT_PURCHASE" ? "selected" : ""} onClick={() => { setClientType("OUTRIGHT_PURCHASE"); setSaleTypes({}); }}>Outright</button></div>
      <div className="product-grid">{visibleProducts.map(product => {
        const saleType = saleTypes[product.id] ?? clientType;
        const out = saleType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
        const inCart = cart.filter(line => line.product.id === product.id).reduce((sum, line) => sum + line.quantity, 0);
        const availableQty = product.fullQty - product.reservedQty;
        return <article className={`product-card ${!availableQty ? "out-of-stock" : ""}`} key={product.id}>
          <div className="product-top"><span className="product-brand-dot" style={{ background: product.brand.colorHex }} /><span>{product.brand.name}</span><span className={availableQty ? "stock-pill" : "stock-pill empty"}>{availableQty} available</span></div>
          <div className="product-name">{product.sizeKg} kg cylinder</div>
          <div className="product-type"><button className={saleType === "REFILL_SWAP" ? "selected" : ""} onClick={() => setSaleTypes(current => ({ ...current, [product.id]: "REFILL_SWAP" }))}>Refill</button><button className={saleType === "OUTRIGHT_PURCHASE" ? "selected" : ""} onClick={() => setSaleTypes(current => ({ ...current, [product.id]: "OUTRIGHT_PURCHASE" }))}>Outright</button></div>
          <div className="product-price">{kes(out)}</div><div className="product-price-note">{saleType === "REFILL_SWAP" ? "Swap empty shell" : "Cylinder + gas"}</div>
          <div className="product-footer"><span className="empty-hint">{product.emptyQty} empty in yard</span><button className="add-product" disabled={!availableQty} onClick={() => add(product, saleType)}>{inCart ? <><Plus size={16} /> Add another <b>{inCart}</b></> : <><Plus size={16} /> Add to order</>}</button></div>
        </article>;
      })}</div>
    </div>

    <aside className={`checkout-panel ${cartOpen ? "cart-expanded" : ""}`}>
      <div className="cart-head"><div><h2>Order summary</h2><span>{itemCount} cylinder{itemCount === 1 ? "" : "s"} selected</span></div><button className="icon-button mobile-close" onClick={() => setCartOpen(false)} aria-label="Close order"><X /></button></div>
      <div className="cart-client"><span className="client-initial">{client ? client.name.slice(0, 1).toUpperCase() : <UserRoundPlus size={18} />}</span><span>{client ? <><strong>{client.name}</strong><small>{client.phone}</small></> : <span className="subtle">Choose a client to continue</span>}</span><button className="link-button" onClick={() => { setClientSearchOpen(true); setQuery(""); }}>Select</button></div>
      <div className="cart-lines">{cart.length ? cart.map(line => <div className="cart-line" key={line.key}><div className="cart-line-main"><strong>{line.product.brand.name} {line.product.sizeKg} kg</strong><span>{line.itemType === "REFILL_SWAP" ? "Refill swap" : "Outright purchase"} · {kes(line.unitPrice)}</span></div><div className="quantity-controls"><button onClick={() => adjust(line.key, -1)} aria-label="Decrease quantity"><Minus size={15} /></button><b>{line.quantity}</b><button onClick={() => adjust(line.key, 1)} aria-label="Increase quantity"><Plus size={15} /></button><button className="delete-line" onClick={() => setCart(current => current.filter(item => item.key !== line.key))} aria-label="Remove item"><Trash2 size={17} /></button></div><strong className="line-subtotal">{kes(line.unitPrice * line.quantity)}</strong></div>) : <div className="empty-cart"><ShoppingBag size={26} /><strong>Your order is empty</strong><span>Tap a cylinder to add it.</span></div>}</div>
      {error && <div className="pos-error" role="alert">{error}</div>}
      <div className="cart-bottom"><div className="cart-total"><span>Total</span><strong>{kes(total)}</strong></div><label className="payment-phone-label">M-Pesa prompt number<input value={paymentPhone} onChange={event => setPaymentPhone(event.target.value)} placeholder="2547XXXXXXXX" inputMode="tel" /></label><button className="secondary danger full" disabled={!cart.length || busy} onClick={() => { setCart([]); setError(""); }}>Cancel input</button><button className="secondary full cash-sale" disabled={!client || !cart.length || busy} onClick={() => void cashSale()}>{busy ? "Recording sale…" : "Cash sale"}</button><button className="primary full mpesa-cta" disabled={!client || !cart.length || busy || !paymentPhone.trim()} onClick={() => void startStkPush()}>{busy ? "Starting payment…" : "Send M-Pesa STK Push"}</button><p className="checkout-note">Sandbox mode does not transfer real funds.</p></div>
    </aside>

    <button className="mobile-cart-trigger" onClick={() => setCartOpen(true)}><span><ShoppingBag size={18} /> {itemCount} items</span><strong>{kes(total)} · Review order</strong></button>

    {newClientOpen && <div className="modal-backdrop" onClick={() => setNewClientOpen(false)}><form className="client-modal card" onClick={e => e.stopPropagation()} onSubmit={event => void saveClient(event)}><button type="button" className="modal-close icon-button" onClick={() => setNewClientOpen(false)} aria-label="Close"><X /></button><div className="eyebrow">Client directory</div><h2>Register a client</h2><p className="subtle">Add the customer now and they’ll be ready for future deliveries.</p>
      <label className="form-label">Full name<input autoFocus required minLength={2} value={clientForm.name} onChange={e => setClientForm({ ...clientForm, name: e.target.value })} placeholder="e.g. Mama Njeri Retail" /></label>
      <label className="form-label">Kenyan mobile number<input required value={clientForm.phone} onChange={e => setClientForm({ ...clientForm, phone: e.target.value })} placeholder="0712 345 678" /></label>
      <label className="form-label">Location <span className="optional">Optional</span><input value={clientForm.location} onChange={e => setClientForm({ ...clientForm, location: e.target.value })} placeholder="Estate or area" /></label>
      <div className="form-label">Client type<div className="type-select"><button type="button" className={clientForm.clientType === "HOUSEHOLD" ? "selected" : ""} onClick={() => setClientForm({ ...clientForm, clientType: "HOUSEHOLD" })}>Household</button><button type="button" className={clientForm.clientType === "RETAIL" ? "selected" : ""} onClick={() => setClientForm({ ...clientForm, clientType: "RETAIL" })}>Retail</button></div></div>
      {error && <p className="pos-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={() => setNewClientOpen(false)}>Cancel</button><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save client"}</button></div>
    </form></div>}

    {pendingPayment && <div className="modal-backdrop"><section className="payment-modal card"><div className={`payment-spinner ${paymentStatus !== "PENDING_STK" ? "done" : ""}`}>{paymentStatus === "COMPLETED" ? "✓" : paymentStatus === "FAILED" || paymentStatus === "CANCELLED" ? "!" : ""}</div><div className="eyebrow">{pendingPayment.mode === "local-sandbox" ? "Local sandbox simulation" : "Daraja sandbox"}</div><h2>{paymentStatus === "PENDING_STK" ? "Waiting for customer PIN" : paymentStatus === "COMPLETED" ? "Payment confirmed" : "Payment not completed"}</h2><p className="payment-prompt">{pendingPayment.mode === "local-sandbox" ? "No handset prompt or real payment is sent in local simulation." : `STK request sent to ${paymentPhone}. ${pendingPayment.message}`}</p><div className="payment-summary"><span>{paymentPhone}</span><strong>{kes(total)}</strong></div><p className="subtle payment-status-text">{paymentMessage}</p>
      {pendingPayment.mode === "local-sandbox" && paymentStatus === "PENDING_STK" && <div className="simulation-actions"><button className="primary full" disabled={busy} onClick={() => void simulatePayment("success")}>Simulate customer PIN success</button><button className="secondary full" disabled={busy} onClick={() => void simulatePayment("cancel")}>Simulate customer cancellation</button></div>}
      {paymentStatus === "FAILED" && <button className="primary full" disabled={busy} onClick={() => { setPendingPayment(null); setPaymentMessage(""); void startStkPush(); }}>Retry STK Push</button>}
      {paymentStatus === "COMPLETED" ? <button className="primary full" onClick={() => { setPendingPayment(null); setPaymentMessage(""); }}>Done</button> : <button className="secondary danger full payment-cancel" disabled={busy} onClick={() => void cancelPayment()}>{busy ? "Cancelling…" : "Cancel input"}</button>}
      <div className="sandbox-disclaimer">Sandbox testing only · No real money will reach your M-Pesa wallet.</div>
    </section></div>}

    {receipt && <div className="modal-backdrop" onClick={() => setReceipt(null)}><section className="receipt-modal card" onClick={e => e.stopPropagation()}><div className="receipt-success">✓</div><div className="eyebrow">Sale completed</div><h2>Delivery recorded</h2><p className="subtle">Receipt {receipt.receiptNo}</p><div className="receipt-client"><strong>{receipt.client.name}</strong><span>{receipt.client.phone}</span></div><div className="receipt-items">{receipt.items.map((item, index) => <div key={index}><span>{item.product.brand.name} {item.product.sizeKg} kg × {item.quantity}<small>{item.itemType === "REFILL_SWAP" ? "Refill swap" : "Outright"}</small></span><strong>{kes(item.unitPrice * item.quantity)}</strong></div>)}</div><div className="receipt-total"><span>{receipt.paymentMethod === "MPESA_STK" ? "M-Pesa paid" : "Cash received"}</span><strong>{kes(receipt.totalAmount)}</strong></div>{receipt.mpesaReceiptNo && <p className="receipt-mpesa">M-Pesa receipt: <strong>{receipt.mpesaReceiptNo}</strong></p>}<button className="primary full" onClick={() => { setReceipt(null); setClient(null); setPaymentPhone(""); }}>New delivery</button></section></div>}

    {historyOpen && <div className="drawer-backdrop" onClick={() => setHistoryOpen(false)}><aside className="history-drawer" onClick={e => e.stopPropagation()}><div className="drawer-head"><div><div className="eyebrow">Your activity</div><h2>My deliveries</h2></div><button className="icon-button" onClick={() => setHistoryOpen(false)} aria-label="Close deliveries"><X /></button></div>{historyLoading ? <p className="subtle">Loading deliveries…</p> : history.length ? <div className="history-list">{history.map(sale => <article className="history-item" key={sale.receiptNo}><div className="history-item-top"><strong>{sale.client.name}</strong><span>{new Date(sale.createdAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</span></div><p>{sale.items.map(item => `${item.product.brand.name} ${item.product.sizeKg} kg × ${item.quantity}`).join(" · ")}</p><div className="history-item-bottom"><span>{sale.receiptNo}</span><strong>{kes(sale.totalAmount)}</strong></div></article>)}</div> : <div className="empty-history"><ReceiptText size={28} /><strong>No deliveries recorded yet</strong><span>Your completed orders will appear here.</span></div>}</aside></div>}
  </div>;
}
