const prefix = "huhi:offline:";
export const offlineQueueEvent = "huhi:offline-change";

const endpoints = {
  sale: "/api/sales/checkout",
  count: "/api/inventory/stock-take",
  inventory: "/api/inventory/restock",
} as const;

export type OfflineKind = keyof typeof endpoints;
type Entry = {
  id: string; kind: OfflineKind; body: string; label: string; createdAt: number;
  result?: string; error?: string;
};

function accountPrefix(accountId: string) {
  return prefix + accountId + ":";
}

function publish() {
  window.dispatchEvent(new Event(offlineQueueEvent));
}

export function readOfflineQueue(accountId: string): Entry[] {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(accountPrefix(accountId)))
      .flatMap(key => {
        try {
          const entry = JSON.parse(localStorage.getItem(key) ?? "null") as Entry | null;
          return entry && Object.hasOwn(endpoints, entry.kind) ? [entry] : [];
        } catch { return []; }
      }).sort((a, b) => a.createdAt - b.createdAt);
  } catch { return []; }
}

function save(accountId: string, entry: Entry) {
  localStorage.setItem(accountPrefix(accountId) + entry.id, JSON.stringify(entry));
  publish();
}

export function queueOffline(accountId: string, kind: OfflineKind, id: string, body: string, label: string) {
  save(accountId, { id, kind, body, label, createdAt: Date.now() });
}

export function dismissOffline(accountId: string, id: string) {
  localStorage.removeItem(accountPrefix(accountId) + id);
  publish();
}

export async function syncOffline(accountId: string, signal: AbortSignal) {
  const run = async () => {
    for (const entry of readOfflineQueue(accountId)) {
      if (signal.aborted || !navigator.onLine) return;
      if (entry.result || entry.error) continue;
      try {
        const response = await fetch(endpoints[entry.kind], {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Checkout-Account": accountId, "X-Offline-Account": accountId },
          body: entry.body, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        });
        if (signal.aborted || response.status === 401 || response.status >= 500 || [408, 425, 429].includes(response.status)) return;
        const data = await response.json().catch(() => null);
        if (signal.aborted) return;
        if (response.status === 403 && /account|forbidden/i.test(data?.error ?? "")) return;
        if (!response.ok) {
          save(accountId, { ...entry, error: data?.error ?? "Reconcile this record before entering it again." });
          continue;
        }
        const result = data?.sale?.receiptNo ?? data?.stockTake?.auditCode ?? data?.referenceNo;
        if (typeof result !== "string") return;
        save(accountId, { ...entry, body: "", result });
      } catch { return; }
    }
  };
  if (navigator.locks) await navigator.locks.request(prefix + accountId, run);
  else await run();
}

export function pendingSaleQuantities(accountId: string, dayId: string | undefined) {
  const quantities = new Map<string, number>();
  for (const entry of readOfflineQueue(accountId)) {
    if (entry.kind !== "sale" || entry.result) continue;
    const sale = JSON.parse(entry.body) as { offlineDayId: string; items: { productId: string; quantity: number }[] };
    if (sale.offlineDayId !== dayId) continue;
    for (const item of sale.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  return quantities;
}
