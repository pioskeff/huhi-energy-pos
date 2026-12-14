import assert from "node:assert/strict";
import { test } from "node:test";
import { dismissOffline, pendingSaleQuantities, queueOffline, readOfflineQueue, syncOffline } from "../src/lib/offline-queue.ts";

test("offline records survive a failed sync and remain scoped to the signed-in account", async t => {
  const storage = {};
  Object.defineProperties(storage, {
    setItem: { value: (key, value) => { storage[key] = value; } },
    getItem: { value: key => storage[key] ?? null },
    removeItem: { value: key => { delete storage[key]; } },
  });
  const network = { online: false };
  for (const [key, value] of Object.entries({ localStorage: storage, window: new EventTarget(), navigator: { get onLine() { return network.online; } } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const attempted = [];
  let failed = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const payload = JSON.parse(options.body);
    attempted.push([url, payload.requestId, options.headers["X-Offline-Account"]]);
    if (failed) throw new TypeError("Device offline");
    if (payload.requestId === "stale-count") return Response.json({ error: "Stock changed." }, { status: 409 });
    return Response.json({ sale: { receiptNo: "RECEIPT-1" } }, { status: 201 });
  });
  const sale = { requestId: "cash-sale", offlineDayId: "day", items: [{ productId: "sku", quantity: 2 }] };
  queueOffline("alice", "sale", sale.requestId, JSON.stringify(sale), "Cash sale");
  queueOffline("alice", "count", "stale-count", JSON.stringify({ requestId: "stale-count" }), "Count");
  assert.equal(pendingSaleQuantities("alice", "day").get("sku"), 2);
  assert.equal(readOfflineQueue("bob").length, 0);
  const signal = new AbortController().signal;
  await syncOffline("alice", signal);
  assert.equal(attempted.length, 0);
  network.online = true;
  await syncOffline("alice", signal);
  assert.equal(readOfflineQueue("alice").length, 2);
  failed = false;
  await syncOffline("alice", signal);
  assert.deepEqual(attempted, [
    ["/api/sales/checkout", "cash-sale", "alice"],
    ["/api/sales/checkout", "cash-sale", "alice"],
    ["/api/inventory/stock-take", "stale-count", "alice"],
  ]);
  const [synced, review] = readOfflineQueue("alice");
  assert.equal(synced.result, "RECEIPT-1");
  assert.equal(synced.body, "");
  assert.equal(review.error, "Stock changed.");
  assert.equal(JSON.parse(review.body).requestId, "stale-count");
  assert.equal(pendingSaleQuantities("alice", "day").size, 0);
  await syncOffline("alice", signal);
  assert.equal(attempted.length, 3);
  dismissOffline("alice", synced.id);
  assert.deepEqual(readOfflineQueue("alice").map(entry => entry.id), ["stale-count"]);
});
