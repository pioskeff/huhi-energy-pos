"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { OfflineActivity } from "@/components/offline-activity";
import { CheckoutPayment } from "@/components/checkout-payment";
import { useOnline } from "@/components/connection-notice";
import { DiscountRequestForm } from "@/components/discount-request-form";
import { formatMinor } from "@/lib/money";
import { clearCheckoutId, readCart, readCheckoutId, saveCart } from "@/lib/pos-draft";
import type { DiscountQuote } from "@/lib/discounts";
import type { SaleOrder } from "@/lib/sale-order";
import { Search, UserRoundPlus, Trash2, Minus, Plus, ShoppingBag, X, ReceiptText, History } from "lucide-react";

type Product = { id: string; sizeKg: number; refillPrice: number; outrightPrice: number; fullQty: number; reservedQty: number; emptyQty: number; brand: { id: string; name: string; colorHex: string } };
type Client = { id: string; name: string; phone: string; location: string | null; clientType: string };
type CartLine = { key: string; product: Product; itemType: "REFILL_SWAP" | "OUTRIGHT_PURCHASE"; quantity: number; unitPrice: number };
type SaleReceipt = { id: string; receiptNo: string };
type Receipt = { id: string; receiptNo: string; totalAmount: number; createdAt: string; paymentMethod: string; mpesaReceiptNo?: string | null; client: Client; items: { quantity: number; itemType: string; unitPrice: number; product: { sizeKg: number; brand: { name: string } } }[] };

const kes = (value: number) => `KES ${value.toLocaleString("en-KE")}`;

export type RestoredDiscount = { client: Client; items: SaleOrder["items"]; quote: DiscountQuote };

export function PosWorkspace({ accountId, offlineDayId, checkoutLocked, handbackReference, fieldSale, products, paybill, canApprove, discountMinimumCylinders, restored, restoreFailed }: {
  offlineDayId?: string; accountId: string; checkoutLocked: boolean; handbackReference?: string; fieldSale: boolean; products: Product[]; paybill: { number: string; account: string }; canApprove: boolean;
  discountMinimumCylinders: number | null;
  restored?: RestoredDiscount; restoreFailed: boolean;
}) {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>(() => (restored?.items ?? []).flatMap(item => {
    const product = products.find(product => product.id === item.productId);
    return product ? [{
      key: `${item.productId}:${item.itemType}`, product, itemType: item.itemType,
      unitPrice: item.expectedUnitPrice, quantity: item.quantity,
    }] : [];
  }));
  const [client, setClient] = useState<Client | null>(restored?.client ?? null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Client[]>([]);
  const knownClients = useRef(new Map<string, Client>());
  const [clientSearchOpen, setClientSearchOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [clientForm, setClientForm] = useState({ name: "", phone: "", location: "", clientType: "HOUSEHOLD" });
  const [brandFilter, setBrandFilter] = useState("All Brands");
  const [sizeFilter, setSizeFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(restoreFailed ? "That discount order is no longer available. Prepare a new order if a discount is needed." : "");
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [cartOpen, setCartOpen] = useState(Boolean(restored));
  const [clientType, setClientType] = useState<"REFILL_SWAP" | "OUTRIGHT_PURCHASE">("REFILL_SWAP");
  const [saleTypes, setSaleTypes] = useState<Record<string, "REFILL_SWAP" | "OUTRIGHT_PURCHASE">>({});
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [checkoutDiscount, setCheckoutDiscount] = useState<{ id: string; version: number; amountMinor: number }>();
  const [discountOpen, setDiscountOpen] = useState(false);
  const [quote, setQuote] = useState<DiscountQuote | null>(restored?.quote ?? null);
  const [withdrawing, setWithdrawing] = useState(false);
  const invalidating = useRef(false);
  const [receiptSearch, setReceiptSearch] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const online = useOnline();

  const brands = useMemo(() => ["All Brands", ...Array.from(new Set(products.map(product => product.brand.name)))], [products]);
  const sizes = useMemo(() => Array.from(new Set(products.map(product => product.sizeKg))).sort((a, b) => a - b), [products]);
  const visibleProducts = products.filter(product =>
    (brandFilter === "All Brands" || product.brand.name === brandFilter) &&
    (!sizeFilter || product.sizeKg === Number(sizeFilter))
  );
  const total = cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const approved = quote?.status === "APPROVED" && quote.discountMinor !== null
    ? { id: quote.id, version: quote.version, amountMinor: quote.discountMinor }
    : undefined;
  const payableMinor = total * 100 - (approved?.amountMinor ?? 0);
  const weightKg = cart.reduce((sum, line) => sum + line.quantity * line.product.sizeKg, 0);
  const order: SaleOrder | null = client && cart.length ? {
    clientId: client.id,
    items: cart.map(line => ({
      productId: line.product.id, itemType: line.itemType,
      quantity: line.quantity, expectedUnitPrice: line.unitPrice,
    })),
  } : null;
  const activeQuoteId = quote && (quote.status === "PENDING" || quote.status === "APPROVED") ? quote.id : null;
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const needsMoreCylinders = !canApprove && discountMinimumCylinders !== null && itemCount < discountMinimumCylinders;

  useEffect(() => {
    if (draftReady) return;
    const timer = window.setTimeout(() => {
      setPendingId(readCheckoutId(accountId));
      if (!restored) {
        const saved = readCart(accountId).flatMap(({ productId, itemType, quantity }) => {
          const product = products.find(item => item.id === productId);
          if (!product) return [];
          return [{
            key: `${productId}:${itemType}`, product, itemType, quantity,
            unitPrice: itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice,
          }];
        });
        setCart(saved);
        setDraftRestored(saved.length > 0);
      }
      setDraftReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accountId, draftReady, products, restored]);

  useEffect(() => {
    if (!draftReady) return;
    saveCart(accountId, cart.map(({ product, itemType, quantity }) => ({ productId: product.id, itemType, quantity })));
  }, [accountId, cart, draftReady]);

  useEffect(() => {
    if (!clientSearchOpen || query.trim().length < 2) return;
    const timer = window.setTimeout(async () => {
      if (!online) {
        const search = query.trim().toLowerCase();
        const digits = search.replace(/\D/g, "").replace(/^0/, "");
        setMatches([...knownClients.current.values()].filter(person => person.name.toLowerCase().includes(search) || (digits && person.phone.includes(digits))).slice(0, 8));
        return;
      }
      try {
        const response = await fetch(`/api/clients?q=${encodeURIComponent(query.trim())}`);
        const data = await response.json();
        const clients: Client[] = data.clients ?? [];
        for (const person of clients) {
          knownClients.current.set(person.id, person);
          if (knownClients.current.size > 50) knownClients.current.delete(knownClients.current.keys().next().value!);
        }
        setMatches(clients);
      } catch { setMatches([]); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, clientSearchOpen, online]);

  useEffect(() => {
    if (!activeQuoteId || paymentOpen || withdrawing) return;
    let stopped = false;
    async function check() {
      try {
        const response = await fetch(`/api/discounts/${activeQuoteId}`, { cache: "no-store" });
        if (!response.ok) return;
        const { quote: current }: { quote: DiscountQuote } = await response.json();
        if (!stopped) setQuote(previous => previous?.id === current.id && previous.version <= current.version ? current : previous);
      } catch {
        // Checkout revalidates the current approval even when a status refresh fails.
      }
    }
    void check();
    const timer = window.setInterval(() => void check(), 4000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [activeQuoteId, paymentOpen, withdrawing]);

  async function withdrawDiscount() {
    if (invalidating.current || paymentOpen || discountOpen) return false;
    if (!activeQuoteId) {
      setQuote(null);
      return true;
    }
    invalidating.current = true;
    setWithdrawing(true);
    setError("");
    try {
      const response = await fetch(`/api/discounts/${activeQuoteId}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setQuote(null);
      return true;
    } catch {
      setError("Could not withdraw the discount. Retry before editing this order.");
      return false;
    } finally {
      invalidating.current = false;
      setWithdrawing(false);
    }
  }

  async function changeClient(next: Client | null) {
    if (next?.id !== client?.id && !(await withdrawDiscount())) return;
    setClient(next);
    setClientSearchOpen(false);
    setQuery("");
  }

  async function removeLine(key: string) {
    if (await withdrawDiscount()) setCart(current => current.filter(line => line.key !== key));
  }

  async function clearCart() {
    if (!(await withdrawDiscount())) return;
    setCart([]);
    setDraftRestored(false);
    setError("");
  }

  async function add(product: Product, itemType = clientType) {
    const availableQty = product.fullQty - product.reservedQty;
    const unitPrice = itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
    if (availableQty < 1 || unitPrice <= 0) return;
    const key = `${product.id}:${itemType}`;
    const currentQty = cart.filter(line => line.product.id === product.id).reduce((sum, line) => sum + line.quantity, 0);
    if (currentQty >= availableQty) { setError(`Only ${availableQty} ${fieldSale ? "assigned" : "available"} full ${product.brand.name} ${product.sizeKg} kg cylinder(s) in stock.`); return; }
    if (!(await withdrawDiscount())) return;
    setError("");
    setCart(current => {
      const found = current.find(line => line.key === key);
      if (found) return current.map(line => line.key === key ? { ...line, quantity: line.quantity + 1 } : line);
      return [...current, { key, product, itemType, quantity: 1, unitPrice }];
    });
    setCartOpen(true);
  }

  async function adjust(key: string, delta: number) {
    const target = cart.find(line => line.key === key);
    if (delta > 0 && target) {
      const sameProductQty = cart.filter(line => line.product.id === target.product.id).reduce((sum, line) => sum + line.quantity, 0);
      const source = products.find(product => product.id === target.product.id);
      const availableQty = source ? source.fullQty - source.reservedQty : 0;
      if (sameProductQty >= availableQty) {
        setError(`Only ${availableQty} ${fieldSale ? "assigned" : "available"} full ${target.product.brand.name} ${target.product.sizeKg} kg cylinder(s) in stock.`);
        return;
      }
    }
    if (!(await withdrawDiscount())) return;
    setError("");
    setCart(current => current.flatMap(line => {
      if (line.key !== key) return [line];
      const quantity = line.quantity + delta;
      return quantity > 0 ? [{ ...line, quantity }] : [];
    }));
  }

  async function saveClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!(await withdrawDiscount())) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clientForm) });
      const data = await response.json();
      if (!response.ok) {
        if (data.client) { setClient(data.client); }
        throw new Error(data.error ?? "Could not register this client.");
      }
      setClient(data.client); setNewClientOpen(false); setClientSearchOpen(false); setQuery("");
      setClientForm({ name: "", phone: "", location: "", clientType: "HOUSEHOLD" });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not register this client."); }
    finally { setBusy(false); }
  }

  async function loadHistory(reference = "") {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const response = await fetch("/api/sales/mine?" + new URLSearchParams({ receipt: reference.trim() }));
      if (!response.ok) throw new Error();
      const { sales } = await response.json();
      setHistory(sales);
    } catch {
      setHistory([]);
      setHistoryError("Could not load deliveries. Try again.");
    } finally {
      setHistoryLoading(false);
    }
  }

  function openHistory() {
    setHistoryOpen(true);
    setReceiptSearch("");
    void loadHistory();
  }

  function finishSale(sale: SaleReceipt, requestId: string) {
    saveCart(accountId, []);
    clearCheckoutId(accountId, requestId);
    setPendingId(null);
    setCheckedId(null);
    setChecking(false);
    setRecoveryMessage("");
    setDraftRestored(false);
    setPaymentOpen(false);
    setReceipt(sale);
    setCart([]);
    setCartOpen(false);
    setClient(null);
    setQuote(null);
    setError("");
    if (restored) router.replace("/pos");
    else router.refresh();
  }

  async function checkSale() {
    if (!navigator.onLine || !pendingId || checking) return;
    setChecking(true);
    setCheckedId(null);
    setRecoveryMessage("");
    try {
      const response = await fetch(`/api/sales/checkout?requestId=${encodeURIComponent(pendingId)}`, {
        cache: "no-store", signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error();
      const { sale }: { sale: SaleReceipt | null } = await response.json();
      if (sale) finishSale(sale, pendingId);
      else {
        setCheckedId(pendingId);
        setRecoveryMessage("No receipt is available yet. To retry, select the same customer and enter the original order and payment details. Retry only updates the POS record.");
      }
    } catch {
      setRecoveryMessage("Could not check for a receipt. Reconnect and check again.");
    } finally {
      setChecking(false);
    }
  }

  return <div className="pos-app">
    <div className="pos-center">
      <div className="pos-heading"><div><h1 className="page-title">{fieldSale ? "Start a delivery" : "New yard sale"}</h1><p className="subtle">Select a customer, add cylinders, and record payment.</p></div><div className="pos-heading-actions"><button className="secondary history-button" onClick={openHistory}><History size={17} /> {fieldSale ? "My deliveries" : "My sales"}</button></div></div>

      {!canApprove && <OfflineActivity accountId={accountId} />}
      {fieldSale && <section className="checkout-recovery card" aria-label="Assigned field stock">
        <div><strong>My field stock</strong><p className="subtle">{handbackReference ? `Final handback recorded · ${handbackReference}. Field sales have ended for this session.` : "Sell from the full cylinders issued to you. Collected shells stay with you until the manager receives them."}</p></div>
        <button type="button" className="secondary" onClick={() => router.refresh()}>Refresh stock</button>
      </section>}
      {pendingId && <section className="checkout-recovery card" aria-label="Interrupted checkout">
        <strong>Interrupted checkout</strong>
        <p role="status">{recoveryMessage || "Check for a receipt before recording this sale again."}</p>
        <button className="secondary" disabled={!online || checking || paymentOpen} onClick={() => void checkSale()}>
          {checking ? "Checking…" : "Check sale status"}
        </button>
      </section>}
      {draftRestored && !client && !pendingId && <p className="subtle" role="status">Items restored. Select the customer again and review current prices before checkout.</p>}

      <div className="client-bar-wrap">
        <div className={`client-bar ${client ? "client-selected" : ""}`}>
          <button type="button" className="client-search-trigger" aria-expanded={clientSearchOpen} aria-controls="pos-client-picker"
            onClick={() => { setClientSearchOpen(true); setQuery(""); }}>
            <Search size={19} aria-hidden="true" />{client
              ? <span className="client-summary"><strong>{client.name}</strong><span>{client.phone}{client.location ? ` · ${client.location}` : ""}</span></span>
              : <span>Search clients by name or phone</span>}
          </button>
          {client && <button type="button" className="clear-client" onClick={() => void changeClient(null)}>Change</button>}
        </div>
        {clientSearchOpen && <div id="pos-client-picker" className="client-picker card"><div className="picker-search"><Search size={17} aria-hidden="true" /><input autoFocus type="search" autoComplete="off" aria-label="Client name or phone number" value={query} onChange={e => { setMatches([]); setQuery(e.target.value); }} placeholder="Name or phone number" /><button className="icon-button" onClick={() => setClientSearchOpen(false)} aria-label="Close client search"><X size={18} /></button></div>
          <div className="client-results">{query.trim().length >= 2 && matches.map(match => <button key={match.id} className="client-result" onClick={() => void changeClient(match)}><span className="client-initial">{match.name.slice(0, 1).toUpperCase()}</span><span><strong>{match.name}</strong><small>{match.phone}{match.location ? ` · ${match.location}` : ""}</small></span><span className="client-kind">{match.clientType === "RETAIL" ? "Retail" : "Household"}</span></button>)}{query.trim().length >= 2 && !matches.length && <div className="no-results">{online ? "No matching clients. Add a new client to continue." : "Search for a customer already looked up on this screen, or reconnect."}</div>}</div>
          <button disabled={!online} className="new-client-action" onClick={() => { setClientSearchOpen(false); setNewClientOpen(true); }}><UserRoundPlus size={18} /> Add new client <span>+ New</span></button>
        </div>}
      </div>

      <div className="catalog-toolbar">
        <h2>Cylinder catalog</h2>
        <div className="brand-filters" role="group" aria-label="Filter by brand">
          {brands.map(brand => <button key={brand} className={`filter-pill ${brandFilter === brand ? "active" : ""}`} aria-pressed={brandFilter === brand} onClick={() => setBrandFilter(brand)}>{brand}</button>)}
        </div>
        {sizes.length > 1 && <div className="brand-filters" role="group" aria-label="Filter by cylinder size">
          <button className={`filter-pill ${!sizeFilter ? "active" : ""}`} aria-pressed={!sizeFilter} onClick={() => setSizeFilter("")}>All sizes</button>
          {sizes.map(size => <button key={size} className={`filter-pill ${sizeFilter === String(size) ? "active" : ""}`} aria-pressed={sizeFilter === String(size)} onClick={() => {
            setBrandFilter("All Brands");
            setSizeFilter(String(size));
          }}>{size} kg</button>)}
        </div>}
      </div>
      <div className="sale-type-switch"><span>Default type for new items</span><button className={clientType === "REFILL_SWAP" ? "selected" : ""} onClick={() => { setClientType("REFILL_SWAP"); setSaleTypes({}); }}>Refill (Swap)</button><button className={clientType === "OUTRIGHT_PURCHASE" ? "selected" : ""} onClick={() => { setClientType("OUTRIGHT_PURCHASE"); setSaleTypes({}); }}>Outright</button></div>
      {!visibleProducts.length && <p className="subtle" role="status">No cylinders match these filters.</p>}
      <div className="product-grid">{visibleProducts.map(product => {
        const saleType = saleTypes[product.id] ?? clientType;
        const out = saleType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
        const inCart = cart.filter(line => line.product.id === product.id).reduce((sum, line) => sum + line.quantity, 0);
        const availableQty = product.fullQty - product.reservedQty;
        return <article className={`product-card ${!availableQty ? "out-of-stock" : ""}`} key={product.id}>
          <div className="product-top"><span className="product-brand-dot" style={{ background: product.brand.colorHex }} /><span>{product.brand.name}</span><span className={availableQty ? "stock-pill" : "stock-pill empty"}>{availableQty} {fieldSale ? "assigned" : "available"}</span></div>
          <div className="product-name">{product.sizeKg} kg cylinder</div>
          <div className="product-type"><button className={saleType === "REFILL_SWAP" ? "selected" : ""} onClick={() => setSaleTypes(current => ({ ...current, [product.id]: "REFILL_SWAP" }))}>Refill</button><button className={saleType === "OUTRIGHT_PURCHASE" ? "selected" : ""} onClick={() => setSaleTypes(current => ({ ...current, [product.id]: "OUTRIGHT_PURCHASE" }))}>Outright</button></div>
          <div className="product-price">{out > 0 ? kes(out) : "Price not set"}</div><div className="product-price-note">{saleType === "REFILL_SWAP" ? "Swap empty shell" : "Cylinder + gas"}</div>
          <div className="product-footer"><span className="empty-hint">{product.emptyQty} {fieldSale ? "empty with you" : "empty in yard"}</span><button className="add-product" disabled={!draftReady || !availableQty || out <= 0} onClick={() => add(product, saleType)}>{inCart ? <><Plus size={16} /> Add another <b>{inCart}</b></> : <><Plus size={16} /> Add to order</>}</button></div>
        </article>;
      })}</div>
    </div>

    <aside id="pos-order" className={`checkout-panel ${cartOpen ? "cart-expanded" : ""}`} aria-label="Order summary"
      onKeyDown={event => { if (event.key === "Escape") setCartOpen(false); }}>
      <div className="cart-head"><div><h2>Order summary</h2><span>{itemCount} cylinder{itemCount === 1 ? "" : "s"} selected</span></div><button className="icon-button mobile-close" onClick={() => setCartOpen(false)} aria-label="Close order"><X /></button></div>
      <div className="cart-client"><span className="client-initial">{client ? client.name.slice(0, 1).toUpperCase() : <UserRoundPlus size={18} />}</span><span>{client ? <><strong>{client.name}</strong><small>{client.phone}</small></> : <span className="subtle">Choose a client to continue</span>}</span><button className="link-button" onClick={() => { setCartOpen(false); setClientSearchOpen(true); setQuery(""); }}>Select</button></div>
      <div className="cart-lines">{cart.length ? cart.map(line => <div className="cart-line" key={line.key}><div className="cart-line-main"><strong>{line.product.brand.name} {line.product.sizeKg} kg</strong><span>{line.itemType === "REFILL_SWAP" ? "Refill swap" : "Outright purchase"} · {kes(line.unitPrice)}</span></div><div className="quantity-controls"><button onClick={() => adjust(line.key, -1)} aria-label="Decrease quantity"><Minus size={15} /></button><b>{line.quantity}</b><button onClick={() => adjust(line.key, 1)} aria-label="Increase quantity"><Plus size={15} /></button><button className="delete-line" onClick={() => void removeLine(line.key)} aria-label="Remove item"><Trash2 size={17} /></button></div><strong className="line-subtotal">{kes(line.unitPrice * line.quantity)}</strong></div>) : <div className="empty-cart"><ShoppingBag size={26} /><strong>Your order is empty</strong><span>Tap a cylinder to add it.</span></div>}</div>
      {error && <div className="pos-error" role="alert">{error}</div>}
      <div className="cart-bottom">
        {(order || (!canApprove && itemCount > 0)) && <div className="cart-discount">
          {quote?.status === "PENDING" && <p role="status">Discount requested. Awaiting owner approval.</p>}
          {approved && <p role="status">Owner discount −{formatMinor(approved.amountMinor)}{quote?.rateMinor !== null && quote?.rateMinor !== undefined &&
            ` · ${formatMinor(quote.rateMinor)} per kg`}</p>}
          {quote?.status === "REJECTED" && <p role="status">The owner declined the discount.</p>}
          {quote?.status === "INVALIDATED" && <p role="status">The discount no longer applies. Check current prices before submitting a new request.</p>}
          {quote?.status === "USED" && <p role="status">This order was completed elsewhere. Clear it before starting another sale.</p>}
          {activeQuoteId
            ? <button className="link-button" disabled={withdrawing} onClick={() => void withdrawDiscount()}>Withdraw discount</button>
            : quote?.status !== "USED" && <>
              {!order && <p className="subtle">Select a customer to request a discount for these cylinders.</p>}
              {needsMoreCylinders && <p className="subtle">Discount requests require at least {discountMinimumCylinders} cylinders per order.</p>}
              <button className="secondary full" disabled={!order || !online || busy || withdrawing || needsMoreCylinders}
                onClick={() => setDiscountOpen(true)}>{canApprove ? "Set owner discount" : "Request discount"}</button>
            </>}
        </div>}
        <div className="cart-total"><span>{approved ? "Amount due" : "Total"}</span><strong>{formatMinor(payableMinor)}</strong></div>
        <button className="secondary danger full" disabled={!cart.length || busy || withdrawing} onClick={() => void clearCart()}>Clear order</button>
        <button className="primary full" disabled={checkoutLocked || !draftReady || (!online && (!offlineDayId || !!quote || !!pendingId)) || !order || busy || withdrawing || (pendingId !== checkedId) || quote?.status === "PENDING" || quote?.status === "USED"} onClick={() => {
          setCheckoutDiscount(approved);
          setPaymentOpen(true);
        }}>{pendingId ? "Retry interrupted checkout" : "Record payment"}</button>
      </div>
    </aside>

    <button className="mobile-cart-trigger" aria-controls="pos-order" aria-expanded={cartOpen} onClick={() => setCartOpen(true)}><span><ShoppingBag size={18} /> {itemCount} items</span><strong>{formatMinor(payableMinor)} · Review order</strong></button>

    {newClientOpen && <div className="modal-backdrop" onClick={() => setNewClientOpen(false)}><form className="client-modal card" onClick={e => e.stopPropagation()} onSubmit={event => void saveClient(event)}><button type="button" className="modal-close icon-button" onClick={() => setNewClientOpen(false)} aria-label="Close"><X /></button><div className="eyebrow">Client directory</div><h2>Register a client</h2><p className="subtle">Add the customer now and they’ll be ready for future deliveries.</p>
      <label className="form-label">Full name<input autoFocus required minLength={2} value={clientForm.name} onChange={e => setClientForm({ ...clientForm, name: e.target.value })} placeholder="e.g. Mama Njeri Retail" /></label>
      <label className="form-label">Kenyan mobile number<input required type="tel" inputMode="tel" value={clientForm.phone} onChange={e => setClientForm({ ...clientForm, phone: e.target.value })} placeholder="0712 345 678" /></label>
      <label className="form-label">Location <span className="optional">Optional</span><input value={clientForm.location} onChange={e => setClientForm({ ...clientForm, location: e.target.value })} placeholder="Estate or area" /></label>
      <div className="form-label">Client type<div className="type-select"><button type="button" className={clientForm.clientType === "HOUSEHOLD" ? "selected" : ""} onClick={() => setClientForm({ ...clientForm, clientType: "HOUSEHOLD" })}>Household</button><button type="button" className={clientForm.clientType === "RETAIL" ? "selected" : ""} onClick={() => setClientForm({ ...clientForm, clientType: "RETAIL" })}>Retail</button></div></div>
      {error && <p className="pos-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={() => setNewClientOpen(false)}>Cancel</button><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save client"}</button></div>
    </form></div>}

    {discountOpen && order && (
      <DiscountRequestForm
        order={order} subtotalMinor={total * 100} weightKg={weightKg} canApprove={canApprove}
        onClose={() => setDiscountOpen(false)}
        onSubmit={result => {
          setQuote(result);
          setDiscountOpen(false);
          setError("");
        }}
      />
    )}
    {paymentOpen && order && (
      <CheckoutPayment
        accountId={accountId}
        offlineDayId={offlineDayId}
        stockAvailable={Object.fromEntries(products.map(product => [product.id, product.fullQty - product.reservedQty]))}
        onQueued={() => {
          saveCart(accountId, []);
          setPaymentOpen(false);
          setCartOpen(false);
          setCart([]);
          setClient(null);
        }}
        recoveryId={pendingId}
        order={order}
        returnProducts={products.map(product => ({ id: product.id, label: `${product.brand.name} ${product.sizeKg} kg` }))}
        totalMinor={total * 100 - (checkoutDiscount?.amountMinor ?? 0)}
        discount={checkoutDiscount}
        paybill={paybill}
        onClose={() => setPaymentOpen(false)}
        onComplete={finishSale}
        onPending={(requestId, message) => {
          setPaymentOpen(false);
          setCartOpen(false);
          setPendingId(requestId);
          setCheckedId(null);
          setRecoveryMessage(message ? `${message} Check for the receipt before retrying.` : "");
        }}
      />
    )}

    {receipt && (
      <div className="modal-backdrop">
        <section className="receipt-modal card" role="dialog" aria-modal="true" aria-labelledby="sale-complete-title">
          <div className="receipt-success">✓</div>
          <h2 id="sale-complete-title">Delivery recorded</h2>
          <p className="subtle">{receipt.receiptNo}</p>
          <div className="modal-actions">
            <Link className="secondary" href={"/receipts/" + receipt.id}>View receipt</Link>
            <button className="primary" onClick={() => setReceipt(null)}>{fieldSale ? "New delivery" : "New yard sale"}</button>
          </div>
        </section>
      </div>
    )}

    {historyOpen && <div className="drawer-backdrop" onClick={() => setHistoryOpen(false)}><aside className="history-drawer" onClick={e => e.stopPropagation()}><div className="drawer-head"><div><div className="eyebrow">Your activity</div><h2>{fieldSale ? "My deliveries" : "My sales"}</h2></div><button className="icon-button" onClick={() => setHistoryOpen(false)} aria-label="Close deliveries"><X /></button></div><form className="receipt-lookup" onSubmit={event => { event.preventDefault(); void loadHistory(receiptSearch); }}><label className="form-label">Receipt number<input value={receiptSearch} onChange={event => setReceiptSearch(event.target.value)} placeholder="Search past deliveries" /></label><button className="secondary" disabled={historyLoading}>Search</button></form>{historyError ? <p className="error" role="alert">{historyError}</p> : historyLoading ? <p className="subtle">Loading deliveries…</p> : history.length ? <div className="history-list">{history.map(sale => <article className="history-item" key={sale.receiptNo}><div className="history-item-top"><strong>{sale.client.name}</strong><span>{new Date(sale.createdAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })}</span></div><p>{sale.items.map(item => `${item.product.brand.name} ${item.product.sizeKg} kg × ${item.quantity}`).join(" · ")}</p><div className="history-item-bottom"><Link className="table-link" href={"/receipts/" + sale.id}>{sale.receiptNo}</Link><strong>{kes(sale.totalAmount)}</strong></div></article>)}</div> : <div className="empty-history"><ReceiptText size={28} /><strong>No matching deliveries</strong><span>Your completed sales will appear here.</span></div>}</aside></div>}
  </div>;
}
