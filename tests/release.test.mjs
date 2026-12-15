import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { inflateRawSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";

const root = process.cwd();
const fakePassword = "Release-test-only-password!";
const destination = "Test cashier deposit";
const staff = {
  manager: { role: "MANAGER", email: "manager@release.example", phone: "0711000004" },
  owner: { role: "BOSS", email: "owner@release.example", phone: "0711000001" },
  worker: { role: "WORKER", email: "worker@release.example", phone: "0711000002" },
  other: { role: "WORKER", email: "other@release.example", phone: "0711000003" },
};

function runNode(args, env, { expected = 0, input } = {}) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, input, encoding: "utf8", timeout: 60_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, expected, result.stderr || result.stdout);
  return result.stdout;
}

async function freePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

function sheet(file, path) {
  for (let offset = 0; file.readUInt32LE(offset) === 0x04034b50;) {
    const size = file.readUInt32LE(offset + 18);
    const nameLength = file.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + file.readUInt16LE(offset + 28);
    if (file.toString("utf8", offset + 30, offset + 30 + nameLength) === path) return inflateRawSync(file.subarray(start, start + size));
    offset = start + size;
  }
  assert.fail(`Workbook entry missing: ${path}`);
}

async function release(t) {
  const baseUrl = process.env.HUHI_TEST_DATABASE_URL;
  assert.match(baseUrl ?? "", /^postgres(?:ql)?:\/\//, "Set HUHI_TEST_DATABASE_URL to a PostgreSQL test database.");
  const schema = `huhi_test_${randomUUID().replaceAll("-", "")}`;
  const database = new URL(baseUrl);
  database.searchParams.set("schema", schema);
  const temp = await mkdtemp(join(tmpdir(), "huhi-release-"));
  const outbox = join(temp, "mail.jsonl");
  const env = {
    ...process.env, NODE_ENV: "production", ALLOW_DEMO_LOGIN: "false",
    DATABASE_URL: database.href, SESSION_SECRET: randomBytes(32).toString("hex"),
    APP_URL: "https://pos.release.example", RESEND_API_KEY: "release-test", RESET_MAIL_FROM: "HUHI Test <test@release.example>",
    HUHI_TEST_OUTBOX: outbox,
  };
  const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
    try {
      await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await db.$disconnect();
      await rm(temp, { force: true, recursive: true });
    }
  });
  await writeFile(outbox, "", { mode: 0o600 });
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const cookie = {};
  let serverOutput = "";
  const command = ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)];

  async function request(path, { as, body, method = body === undefined ? "GET" : "POST", status = 200, raw = false } = {}) {
    const response = await fetch(url + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(20_000),
      headers: { connection: "close", ...(as ? { cookie: cookie[as] } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(error => { throw new Error(`${method} ${path} failed to connect. ${serverOutput}`, { cause: error }); });
    if (status !== null) assert.equal(response.status, status, `${method} ${path} returned ${response.status}`);
    return raw ? response : response.json();
  }
  async function login(as, password = fakePassword, status = 200) {
    const response = await request("/api/auth/login", { body: { identifier: staff[as].email, password }, status, raw: true });
    if (status !== 200) return;
    const session = response.headers.get("set-cookie");
    assert.match(session, /HttpOnly/i);
    assert.match(session, /Secure/i);
    cookie[as] = session.split(";")[0];
    const { redirectTo } = await response.json();
    assert.equal(redirectTo, { owner: "/dashboard", manager: "/operations" }[as] ?? "/pos/home");
  }
  async function mailCount(count) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const rows = (await readFile(outbox, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse);
      if (rows.length === count) return rows;
      await wait(100);
    }
    assert.fail("Expected mocked reset mail was not received.");
  }

  await t.test("clean migrations, production preflight, schema health and login", async () => {
    runNode(["scripts/check-production.mjs"], env);
    runNode(["scripts/check-production.mjs"], { ...env, APP_URL: "http://localhost:3000" }, { expected: 1 });
    runNode(["scripts/check-production.mjs"], { ...env, SESSION_SECRET: "build-only-session-secret-replace-at-runtime" }, { expected: 1 });
    server = spawn(process.execPath, ["--import", "./tests/mock-mail.mjs", ...command], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    for (const pipe of [server.stdout, server.stderr]) pipe.on("data", data => { serverOutput = (serverOutput + data).slice(-1200); });
    let health;
    for (let i = 0; i < 80 && server.exitCode === null; i++) {
      health = await fetch(url + "/api/health", { headers: { connection: "close" }, signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (health) break;
      await wait(250);
    }
    assert.equal(health?.status, 503, serverOutput);
    runNode(["scripts/deploy-migrations.mjs"], env);
    const ok = await request("/api/health", { raw: true });
    assert.match(ok.headers.get("cache-control"), /no-store/);
    assert.equal((await ok.json()).database, "connected");
    const loginPage = await request("/login", { raw: true });
    assert.match(await loginPage.text(), /interactive-widget=resizes-content/);
    for (const [name, user] of Object.entries(staff)) {
      const args = ["node_modules/tsx/dist/cli.mjs", "scripts/provision-staff.ts", user.role, `Release ${name}`, user.email, user.phone];
      runNode(args, env, { input: fakePassword + "\n" });
      if (name === "owner") runNode(args, env, { input: fakePassword + "\n", expected: 1 });
      await login(name);
    }
    runNode(["node_modules/tsx/dist/cli.mjs", "prisma/seed.ts"], env, { expected: 1 });
    assert.equal(await db.user.count(), 4);
    await request("/api/auth/demo", { body: { role: "BOSS" }, status: 404 });
  });

  const owner = await db.user.findUniqueOrThrow({ where: { email: staff.owner.email } });
  const worker = await db.user.findUniqueOrThrow({ where: { email: staff.worker.email } });
  const other = await db.user.findUniqueOrThrow({ where: { email: staff.other.email } });
  let six, thirteen, client, day, nextDay, cashSale, paybillSale, depositId;
  const countInput = async variation => ({
    requestId: randomUUID(), notes: variation ? "Release test variance" : "",
    items: (await db.gasProduct.findMany({ where: { brand: { isActive: true } } })).map(p => ({
      productId: p.id, expectedVersion: p.stockVersion,
      countedFull: p.fullQty + (variation && p.id === six.id ? -1 : 0), countedEmpty: p.emptyQty + (variation && p.id === six.id ? 1 : 0),
    })),
  });
  const line = (sku, itemType, quantity = 1) => ({
    productId: sku.id, itemType, quantity, expectedUnitPrice: itemType === "REFILL_SWAP" ? sku.refillPrice : sku.outrightPrice,
  });
  const issueStock = (dayId, workerId, items, status = 201) =>
    request("/api/operations/field-stock", { as: "manager", body: { requestId: randomUUID(), dayId, workerId, items }, status });
  const fieldBalance = (dayId, workerId, productId) => db.fieldStockBalance.findUniqueOrThrow({
    where: { dayId_workerId_productId: { dayId, workerId, productId } },
  });
  const checkout = (lines, payment, emptyReturns = []) => ({ requestId: randomUUID(), clientId: client.id, items: lines, payment, emptyReturns });

  await t.test("staff boundaries, product catalogue, customer categories and opening session", async () => {
    for (const path of ["/api/reports/business.xlsx", "/api/inventory"]) {
      await request(path, { as: "worker", status: 403 });
    }
    for (const [path, method] of [["/api/brands","POST"], ["/api/settings","PUT"], ["/api/inventory/prices","PUT"], ["/api/inventory/costs","PUT"], ["/api/inventory/restock","POST"]]) {
      await request(path, { as: "worker", method, body: {}, status: 403 });
    }
    const inventoryPage = await request("/dashboard/inventory", { as: "owner", raw: true });
    assert.ok((await inventoryPage.text()).includes("Add gas brand"));
    await request("/api/settings", { as: "owner", method: "PUT", body: {
      version: 0, businessName: "HUHI Energy", receiptContact: "Release test", receiptAddress: "Nairobi",
      paybillNumber: "000000", paybillAccount: "RELEASE", cashDepositDestination: destination,
    } });
    const first = await request("/api/brands", { as: "owner", status: 201, body: { name: "Release Gas", products: [
      { sizeKg: 6, refillPrice: 1000, outrightPrice: 2800, fullQty: 8, emptyQty: 2 },
      { sizeKg: 13, refillPrice: 2000, outrightPrice: 4000, fullQty: 8, emptyQty: 2 },
    ] } });
    [six, thirteen] = [...first.brand.products].sort((a, b) => a.sizeKg - b.sizeKg);
    for (const [index, clientType] of ["HOUSEHOLD", "RETAIL"].entries()) {
      await request("/api/clients", { as: "worker", body: { name: `Release client ${index}`, phone: `071120000${index}`, clientType }, status: 201 });
    }
    await request("/api/clients", { as: "worker", body: { name: "Release duplicate", phone: "0711200000" }, status: 409 });
    const results = await request("/api/clients?q=Release", { as: "worker" });
    assert.deepEqual(results.clients.map(row => row.clientType), ["RETAIL", "HOUSEHOLD"]);
    client = results.clients[0];
    const opening = { ...await countInput(false), action: "OPEN" };
    await request("/api/operations", { as: "owner", body: opening, status: 403 });
    const ownerOps = await request("/operations", { as: "owner", raw: true });
    assert.match(await ownerOps.text(), /Waiting for the manager to open the day/);
    const managerOps = await request("/operations", { as: "manager", raw: true });
    assert.match(await managerOps.text(), /Start Day to record the opening yard count/);
    const workerPos = await request("/pos", { as: "worker", raw: true });
    assert.match(await workerPos.text(), /Waiting for the manager to open the day/);
    const beforeOpening = checkout([line(six, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 1000000 });
    for (const as of ["worker", "manager", "owner"]) await request("/api/sales/checkout", { as, body: beforeOpening, status: 409 });
    for (const as of ["manager", "owner"]) await request("/api/inventory/restock", { as, status: 409, body: { requestId: randomUUID(), type: "PURCHASE", party: "Early vendor", notes: "", externalReference: "EARLY-STOCK", lines: [{ productId: six.id, fullQuantity: 1, emptyQuantity: 0 }] } });
    await request("/api/operations", { as: "worker", body: opening, status: 403 });
    day = await request("/api/operations", { as: "manager", body: opening, status: 201 });
    assert.deepEqual(await request("/api/operations", { as: "manager", body: opening }), day);
    await request("/api/operations", { as: "manager", body: { ...opening, requestId: randomUUID() }, status: 409 });
  });

  await t.test("manager issues and tops up field stock with ownership and retry protection", async () => {
    const issue = { requestId: randomUUID(), dayId: day.id, workerId: worker.id, items: [
      { productId: six.id, quantity: 2 }, { productId: thirteen.id, quantity: 2 },
    ] };
    for (const as of ["owner", "worker"]) {
      await request("/api/operations/field-stock", { as, body: issue, status: 403 });
    }
    await issueStock(day.id, worker.id, [{ productId: six.id, quantity: 1 }, { productId: thirteen.id, quantity: 9 }], 409);
    assert.equal(await db.fieldStockIssue.count(), 0);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } })).fullQty, 8);
    const result = await request("/api/operations/field-stock", { as: "manager", body: issue, status: 201 });
    assert.deepEqual(await request("/api/operations/field-stock", { as: "manager", body: issue }), result);
    await request("/api/operations/field-stock", { as: "manager", body: { ...issue, workerId: other.id }, status: 409 });
    await issueStock(day.id, worker.id, [{ productId: six.id, quantity: 1 }]);
    const balance = await fieldBalance(day.id, worker.id, six.id);
    assert.deepEqual([balance.issuedQty, balance.fullQty, balance.emptyQty], [3, 3, 0]);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } })).fullQty, 5);
    const html = (await (await request("/pos", { as: "worker", raw: true })).text()).replaceAll("<!-- -->", "");
    assert.match(html, /3 assigned/);
    const sale = checkout([line(six, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 280000 });
    const blocked = await request("/api/sales/checkout", { as: "other", body: sale, status: 409 });
    assert.match(blocked.error, /assigned field stock/);
    const oversized = checkout([line(six, "OUTRIGHT_PURCHASE", 4)], { method: "CASH", receivedMinor: 1120000 });
    await request("/api/sales/checkout", { as: "worker", body: oversized, status: 409 });
  });

  await t.test("mixed-weight discount, cash tender, ownership, replay and recorded costs", async () => {
    const items = [line(six, "REFILL_SWAP", 2), line(thirteen, "OUTRIGHT_PURCHASE")];
    const quoteInput = { submissionId: randomUUID(), clientId: client.id, items, reason: "Release mixed order" };
    const { id: settingsId, discountMinimumCylinders, ...settings } = await db.businessSettings.findFirstOrThrow();
    assert.equal(discountMinimumCylinders, null);
    assert.ok(settingsId);
    const { settings: discountSettings } = await request("/api/settings", { as: "owner", method: "PUT",
      body: { ...settings, discountMinimumKg: 25 },
    });
    await request("/api/discounts", { as: "worker", status: 400,
      body: { ...quoteInput, submissionId: randomUUID(), items: [line(six, "REFILL_SWAP", 2)] },
    });
    await request("/api/discounts", { as: "worker", body: { ...quoteInput, ownerRateMinor: 1000 }, status: 403 });
    const { quote } = await request("/api/discounts", { as: "worker", body: quoteInput, status: 201 });
    assert.equal(quote.weightKg, 25);
    const workerPos = await request(`/pos?discount=${quote.id}`, { as: "worker", raw: true });
    assert.ok((await workerPos.text()).includes("Awaiting owner approval"));
    const { settings: raisedMinimum } = await request("/api/settings", { as: "owner", method: "PUT",
      body: { ...discountSettings, discountMinimumKg: 26 },
    });
    assert.equal((await request("/api/discounts", { as: "worker", body: quoteInput })).quote.id, quote.id);
    await request("/api/settings", { as: "owner", method: "PUT", body: { ...raisedMinimum, discountMinimumKg: null } });
    const decision = `/api/discounts/${quote.id}/decision`;
    const choice = { status: "APPROVED", version: quote.version, rateMinor: 1000, note: "" };
    await request(decision, { as: "worker", body: choice, status: 403 });
    await request(decision, { as: "owner", body: { ...choice, rateMinor: 100000 }, status: 400 });
    const { quote: approved } = await request(decision, { as: "owner", body: choice });
    assert.equal(approved.weightKg, 25);
    assert.equal(approved.discountMinor, 25000);
    const cash = {
      ...checkout(items, { method: "CASH", receivedMinor: 600000 }, [{ productId: thirteen.id, quantity: 1 }]),
      discount: { id: approved.id, version: approved.version },
    };
    const checkoutStatus = `/api/sales/checkout?requestId=${cash.requestId}`;
    await request(checkoutStatus, { status: 401 });
    await request("/api/sales/checkout?requestId=invalid", { as: "worker", status: 400 });
    assert.deepEqual(await request(checkoutStatus, { as: "worker" }), { sale: null });
    await request("/api/sales/checkout", { as: "worker", body: { ...cash, items: [line(six, "REFILL_SWAP"), items[1]] }, status: 409 });
    await request("/api/sales/checkout", { as: "worker", body: { ...cash, payment: { method: "CASH", receivedMinor: 1 } }, status: 400 });
    ({ sale: cashSale } = await request("/api/sales/checkout", { as: "worker", body: cash, status: 201 }));
    const recovery = await request(checkoutStatus, { as: "worker", raw: true });
    assert.match(recovery.headers.get("cache-control"), /private, no-store/);
    assert.deepEqual(await recovery.json(), { sale: cashSale });
    assert.deepEqual(await request(checkoutStatus, { as: "other" }), { sale: null });
    assert.deepEqual(await request(checkoutStatus, { as: "owner" }), { sale: null });
    assert.deepEqual((await request("/api/sales/checkout", { as: "worker", body: cash })).sale, cashSale);
    await request("/api/sales/checkout", { as: "worker", body: { ...cash, requestId: randomUUID() }, status: 409 });
    await request(`/receipts/${cashSale.id}`, { as: "other", status: 404, raw: true });
    const saved = await db.sale.findUniqueOrThrow({ where: { id: cashSale.id }, include: { payment: true, items: true } });
    assert.equal(saved.businessDayId, day.id);
    assert.equal(saved.payment.amountMinor, 575000);
    assert.equal(saved.payment.changeMinor, 25000);
    assert.equal(saved.items.find(item => item.productId === six.id).unitCostMinor, 70000);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } })).emptyQty, 2);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: thirteen.id } })).emptyQty, 2);
    assert.deepEqual(saved.fieldEmptyReturns, [{ productId: thirteen.id, quantity: 1 }]);
    assert.equal((await fieldBalance(day.id, worker.id, thirteen.id)).emptyQty, 1);
    assert.equal((await fieldBalance(day.id, worker.id, six.id)).fullQty, 1);
    for (let copies = 0; copies < 2; copies++) {
      const receipt = await request(`/receipts/${cashSale.id}`, { as: "worker", raw: true });
      assert.match(await receipt.text(), /huhi-emblem\.png/);
    }
    assert.equal(await db.sale.count(), 1);
    assert.equal(await db.stockMovement.count({ where: { referenceNo: cashSale.receiptNo } }), 0);
  });

  await t.test("both Paybill confirmations and partial deposits share reference protection", async () => {
    const payment = (source, receivedMinor, referenceCode) => ({ method: "MPESA_PAYBILL", source, receivedMinor, referenceCode });
    const business = checkout([line(six, "OUTRIGHT_PURCHASE")], payment("BUSINESS", 280000, "RELEASEPB1"));
    await request("/api/sales/checkout", { as: "worker", body: { ...business, payment: { ...business.payment, receivedMinor: 1 } }, status: 400 });
    const businessSale = await request("/api/sales/checkout", { as: "worker", body: business, status: 201 });
    const customer = checkout([line(thirteen, "REFILL_SWAP")], payment("CUSTOMER", 200000, "RELEASEPB2"));
    ({ sale: paybillSale } = await request("/api/sales/checkout", { as: "worker", body: customer, status: 201 }));
    await request("/api/sales/checkout", { as: "worker", body: { ...customer, requestId: randomUUID() }, status: 409 });
    await request(`/api/sales/${businessSale.sale.id}/reconcile`, { as: "owner", body: {}, status: 409 });
    await request(`/api/sales/${paybillSale.id}/reconcile`, { as: "worker", body: {}, status: 403 });
    assert.equal((await db.salePayment.findUniqueOrThrow({ where: { saleId: paybillSale.id } })).reconciledAt, null);
    await request(`/api/sales/${paybillSale.id}/reconcile`, { as: "owner", body: {} });
    assert.equal((await db.salePayment.findUniqueOrThrow({ where: { saleId: paybillSale.id } })).reconciledById, owner.id);

    const depositedAt = new Date(Date.now() + 10_800_000).toISOString().slice(0, 16);
    const deposit = (amountMinor, referenceCode) => ({ requestId: randomUUID(), amountMinor, referenceCode, depositedAt, destination, notes: "" });
    await request("/api/cash-deposits", { as: "worker", body: deposit(100000, "RELEASEPB2"), status: 409 });
    const first = deposit(100000, "RELEASEDP1");
    const record = await request("/api/cash-deposits", { as: "worker", body: first, status: 201 });
    assert.deepEqual(await request("/api/cash-deposits", { as: "worker", body: first }), record);
    await request("/api/cash-deposits", { as: "worker", body: deposit(50000, "RELEASEDP2"), status: 201 });
    await request("/api/cash-deposits", { as: "worker", body: deposit(426000, "RELEASEDP3"), status: 409 });
    ({ id: depositId } = await db.cashDeposit.findUniqueOrThrow({ where: { referenceCode: first.referenceCode } }));
    const review = { fromStatus: "RECORDED", status: "VERIFIED", reason: "" };
    await request(`/api/cash-deposits/${depositId}/review`, { as: "worker", body: review, status: 403 });
    await request(`/api/cash-deposits/${depositId}/review`, { as: "owner", body: review });
    assert.equal(await db.cashDeposit.count(), 2);
  });

  await t.test("approved stock variance, carried cash, historic price and report parity", async () => {
    const inventoryInput = { requestId: randomUUID(), type: "EXCHANGE", party: "Release supplier", notes: "", externalReference: "RELEASE-EXCHANGE",
      lines: [{ productId: thirteen.id, fullQuantity: 2, emptyQuantity: 1, unitCostMinor: 130000, costEstimated: false }] };
    await request("/api/inventory/restock", { as: "owner", body: inventoryInput, status: 201 });
    await request("/api/inventory/restock", { as: "owner", body: inventoryInput });
    assert.equal(await db.inventoryEntry.count(), 1);
    const physical = await countInput(true);
    const { notes, ...withoutObservation } = physical;
    assert.ok(notes);
    const countPage = await request("/stock-counts", { as: "manager", raw: true });
    const countForm = await countPage.text();
    assert.match(countForm, /Stock observation \(optional\)/);
    assert.doesNotMatch(countForm, /<input[^>]*name="notes"[^>]*required/);
    await request("/api/inventory/stock-take", { as: "worker", body: physical, status: 403 });
    const { stockTake } = await request("/api/inventory/stock-take", { as: "manager", body: withoutObservation, status: 201 });
    assert.equal((await db.stockTake.findUniqueOrThrow({ where: { id: stockTake.id } })).notes, null);
    assert.equal(stockTake.status, "PENDING");
    const before = await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } });
    const review = { status: "APPROVED" };
    await request(`/api/inventory/stock-take/${stockTake.id}/review`, { as: "worker", body: review, status: 403 });
    await request(`/api/inventory/stock-take/${stockTake.id}/review`, { as: "owner", body: { status: "REJECTED" }, status: 400 });
    await request(`/api/inventory/stock-take/${stockTake.id}/review`, { as: "owner", body: review });
    const after = await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } });
    assert.equal(after.fullQty, before.fullQty - 1);
    assert.equal(after.emptyQty, before.emptyQty + 1);
    assert.equal((await db.stockMovement.findFirstOrThrow({ where: { referenceNo: stockTake.auditCode } })).notes, null);
    await request("/api/inventory/stock-take", { as: "manager", body: { ...withoutObservation, requestId: randomUUID() }, status: 409 });

    const outflow = (kind, amountMinor, externalReference) => ({
      action: "OUTFLOW", kind, amountMinor, externalReference, note: "Release test", requestId: randomUUID(), dayId: day.id, workerId: worker.id,
    });
    const refund = { ...outflow("REFUND", 12500, "RELEASE-REFUND"), receiptNo: cashSale.receiptNo };
    await request("/api/operations/cash", { as: "worker", body: refund, status: 403 });
    await request("/api/operations/cash", { as: "owner", body: refund, status: 201 });
    await request("/api/operations/cash", { as: "owner", body: outflow("EXPENSE", 2500, "RELEASE-EXPENSE"), status: 201 });
    await request("/api/inventory/costs", { as: "owner", method: "PUT", body: {
      productId: six.id, version: six.costVersion, refillCostMinor: 72000, outrightCostMinor: 210000, costEstimated: false,
    } });
    await request("/api/inventory/prices", { as: "owner", method: "PUT", body: { productId: six.id, refillPrice: 1100, outrightPrice: 2900 } });
    await request("/api/sales/checkout", { as: "worker", body: checkout([line(six, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 280000 }), status: 409 });
    const history = await db.saleItem.findFirstOrThrow({ where: { saleId: cashSale.id, productId: six.id } });
    assert.equal(history.unitPrice, 1000);
    assert.equal(history.unitCostMinor, 70000);
    await request("/api/operations/cash", { as: "worker", status: 201, body: {
      action: "COUNT", requestId: randomUUID(), dayId: day.id, workerId: worker.id, expectedMinor: 410000, actualMinor: 409500, note: "Test shortage",
    } });
    const blockedClose = { ...await countInput(false), action: "CLOSE", dayId: day.id, exceptionNote: "Test exception" };
    const blocked = await request("/api/operations", { as: "manager", body: blockedClose, status: 409 });
    assert.match(blocked.error, /final field stock handback/);
    await issueStock(day.id, worker.id, [{ productId: six.id, quantity: 2 }]);
    await issueStock(day.id, other.id, [{ productId: thirteen.id, quantity: 1 }]);
    const returns = "/api/operations/field-stock/returns";
    const beforeReturn = await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } });
    const beforeShells = await db.gasProduct.findUniqueOrThrow({ where: { id: thirteen.id } });
    const handback = { requestId: randomUUID(), dayId: day.id, workerId: worker.id, note: "", items: [
      { productId: six.id, expectedFull: 2, expectedEmpty: 0, countedFull: 1, countedEmpty: 0 },
      { productId: thirteen.id, expectedFull: 0, expectedEmpty: 1, countedFull: 0, countedEmpty: 1 },
    ] };
    const managerPage = await request("/operations", { as: "manager", raw: true });
    assert.match(await managerPage.text(), /Receive stock from/);
    for (const as of ["owner", "worker"]) await request(returns, { as, body: handback, status: 403 });
    await request(returns, { as: "manager", body: { ...handback, items: handback.items.slice(1) }, status: 409 });
    await request(returns, { as: "manager", body: {
      ...handback, items: [{ ...handback.items[0], expectedFull: 1 }, handback.items[1]],
    }, status: 409 });
    await request(returns, { as: "manager", body: handback, status: 400 });
    handback.note = "One full cylinder missing from handback.";
    const accepted = await request(returns, { as: "manager", body: handback, status: 201 });
    assert.equal(accepted.hasVariance, true);
    assert.deepEqual(await request(returns, { as: "manager", body: handback }), accepted);
    await request(returns, { as: "manager", body: { ...handback, note: "Changed form" }, status: 409 });
    await request(returns, { as: "manager", body: { ...handback, requestId: randomUUID() }, status: 409 });
    assert.equal((await fieldBalance(day.id, worker.id, six.id)).fullQty, 0);
    assert.equal((await fieldBalance(day.id, worker.id, thirteen.id)).emptyQty, 0);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } })).fullQty, beforeReturn.fullQty + 1);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: thirteen.id } })).emptyQty, beforeShells.emptyQty + 1);
    assert.equal(await db.stockMovement.count({ where: { referenceNo: accepted.referenceNo, type: "FIELD_RETURN" } }), 2);
    await issueStock(day.id, worker.id, [{ productId: six.id, quantity: 1 }], 409);
    const afterHandback = await request("/api/sales/checkout", { as: "worker", status: 409,
      body: checkout([{ ...line(six, "OUTRIGHT_PURCHASE"), expectedUnitPrice: 2900 }], { method: "CASH", receivedMinor: 290000 }),
    });
    assert.match(afterHandback.error, /final stock handback/);
    const pos = await request("/pos", { as: "worker", raw: true });
    assert.match(await pos.text(), /Final handback recorded/);
    await request("/api/operations", { as: "manager", body: blockedClose, status: 409 });
    const matched = await request(returns, { as: "manager", status: 201, body: {
      requestId: randomUUID(), dayId: day.id, workerId: other.id, note: "", items: [
        { productId: thirteen.id, expectedFull: 1, expectedEmpty: 0, countedFull: 1, countedEmpty: 0 },
      ],
    } });
    assert.equal(matched.hasVariance, false);
    const close = { ...await countInput(false), action: "CLOSE", dayId: day.id, exceptionNote: "" };
    await request("/api/operations", { as: "worker", body: close, status: 403 });
    await request("/api/operations", { as: "owner", body: close, status: 403 });
    await request("/api/operations", { as: "manager", body: close, status: 409 });
    close.exceptionNote = "Recorded test variance and outstanding deposit review.";
    await request("/api/operations", { as: "manager", body: close, status: 201 });
    const closed = await db.businessDay.findUniqueOrThrow({ where: { id: day.id }, include: { cashVariances: true, opening: { include: { items: true } }, closing: { include: { items: true } } } });
    assert.equal(closed.activeYard, null);
    for (const as of ["worker", "manager", "owner"]) {
      const current = await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } });
      await request("/api/sales/checkout", { as, status: 409,
        body: checkout([line(current, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: current.outrightPrice * 100 }),
      });
    }
    const movements = await db.stockMovement.groupBy({
      where: { businessDayId: day.id }, by: ["productId"], _sum: { fullDelta: true, emptyDelta: true },
    });
    for (const count of closed.closing.items) {
      const opening = closed.opening.items.find(item => item.productId === count.productId);
      const movement = movements.find(item => item.productId === count.productId);
      const yard = await db.gasProduct.findUniqueOrThrow({ where: { id: count.productId } });
      assert.equal(opening.expectedFull + (movement?._sum.fullDelta ?? 0), yard.fullQty);
      assert.equal(opening.expectedEmpty + (movement?._sum.emptyDelta ?? 0), yard.emptyQty);
      assert.deepEqual([count.expectedFull, count.expectedEmpty], [yard.fullQty, yard.emptyQty]);
      assert.deepEqual([count.countedFull, count.countedEmpty], [yard.fullQty, yard.emptyQty]);
    }
    const sixAtClose = closed.closing.items.find(row => row.productId === six.id);
    const thirteenAtClose = closed.closing.items.find(row => row.productId === thirteen.id);
    assert.deepEqual([sixAtClose.countedFull, sixAtClose.countedEmpty], [3, 3]);
    assert.deepEqual([thirteenAtClose.countedFull, thirteenAtClose.countedEmpty], [8, 2]);
    assert.deepEqual(await request(returns, { as: "manager", body: handback }), accepted);
    const closingReport = await request(`/operations/${day.id}`, { as: "owner", raw: true });
    assert.match(await closingReport.text(), /Field stock handbacks[\s\S]*?Awaiting owner review/);
    const reviewBody = { requestId: handback.requestId, note: "Confirmed shortage with manager." };
    await request(returns, { as: "manager", method: "PATCH", body: reviewBody, status: 403 });
    await request(returns, { as: "owner", method: "PATCH", body: reviewBody });
    await request(returns, { as: "owner", method: "PATCH", body: reviewBody });
    assert.equal((await db.fieldStockReturn.findUniqueOrThrow({ where: { requestId: handback.requestId } })).reviewedById, owner.id);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } })).fullQty, beforeReturn.fullQty + 1);
    assert.equal(closed.closeSnapshot.cash.find(row => row.workerId === worker.id).expectedMinor, 410000);
    const issue = closed.cashVariances.find(row => row.workerId === worker.id);
    assert.equal(issue.varianceMinor, -500);
    const resolveVariance = `/api/operations/variances/${issue.id}/resolve`;
    await request(resolveVariance, { as: "worker", body: { note: "Release test" }, status: 403 });
    await request(resolveVariance, { as: "owner", body: {} });
    const missing = await db.cashVariance.create({ data: { dayId: day.id, workerId: other.id, expectedMinor: 100 } });
    await request(`/api/operations/variances/${missing.id}/resolve`, { as: "owner", body: {}, status: 400 });
    await request(`/api/operations/variances/${missing.id}/resolve`, { as: "owner", body: { note: "Counted and reconciled." } });
    const firstSale = await db.sale.findUniqueOrThrow({ where: { id: cashSale.id }, select: { createdAt: true } });
    const nairobiDate = date => new Date(date.getTime() + 10_800_000).toISOString().slice(0, 10);
    const params = `?period=custom&from=${nairobiDate(firstSale.createdAt)}&to=${nairobiDate(new Date())}`;
    const page = await request("/dashboard/reports" + params, { as: "owner", raw: true });
    const html = await page.text();
    assert.match(html, /huhi-emblem\.png/);
    for (const total of ["10,425.00", "2,865.00", "2,840.00"]) assert.ok(html.includes("KES " + total), total);
    const download = await request("/api/reports/business.xlsx" + params, { as: "owner", raw: true });
    const workbook = Buffer.from(await download.arrayBuffer());
    assert.match(download.headers.get("content-type"), /spreadsheetml/);
    const financial = sheet(workbook, "xl/worksheets/sheet2.xml").toString();
    for (const amount of [10425, 2865, 2840]) assert.ok(financial.includes(`<v>${amount}</v>`));
    const overview = sheet(workbook, "xl/worksheets/sheet1.xml").toString();
    assert.match(overview, /Business performance report/);
    assert.match(overview, /<v>10425<\/v>/);
    assert.match(overview, /<hyperlink ref="[^"]+" location="&apos;Financial summary&apos;!A1"/);
    assert.match(overview, /fitToWidth="1" fitToHeight="1"/);
    const xlsxStructure = sheet(workbook, "xl/workbook.xml").toString();
    assert.match(xlsxStructure, /name="_xlnm.Print_Area" localSheetId="0"/);
    assert.match(xlsxStructure, /name="_xlnm.Print_Titles" localSheetId="1"/);
    assert.match(html, /Yard stock balances/);
    const yardSheetId = xlsxStructure.match(/<sheet name="Yard stock balances" sheetId="(\d+)"/)?.[1];
    assert.ok(yardSheetId);
    const stockSheet = sheet(workbook, `xl/worksheets/sheet${yardSheetId}.xml`).toString();
    for (const [size, expected] of [[6, [3, 3]], [13, [8, 2]]]) {
      const row = [...stockSheet.matchAll(/<row [^>]*>(.*?)<\/row>/gs)]
        .find(([, content]) => content.includes(`Release Gas ${size} kg</t>`));
      assert.ok(row, `Expected yard stock row for ${size} kg`);
      const closingValues = [...row[1].matchAll(/<c r="[FG]\d+"[^>]*><v>(\d+)<\/v><\/c>/g)].map(match => Number(match[1]));
      assert.deepEqual(closingValues, expected);
    }
    assert.deepEqual(sheet(workbook, "xl/media/huhi-emblem.png"), await readFile("public/brand/huhi-emblem.png"));
    const manifest = await request("/manifest.webmanifest");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, "/");
    const workerScript = await request("/android-sw.js", { raw: true });
    assert.match(workerScript.headers.get("cache-control"), /no-cache/);
    assert.match(workerScript.headers.get("content-type"), /javascript/);
    for (const size of [192, 512]) {
      const entry = manifest.icons.find(icon => icon.sizes === `${size}x${size}`);
      const icon = Buffer.from(await (await request(entry.src, { raw: true })).arrayBuffer());
      assert.equal(icon.readUInt32BE(16), size);
      assert.equal(icon.readUInt32BE(20), size);
    }
    await request("/api/reports/business.xlsx?period=custom&from=2025-02-29&to=2025-03-01", { as: "owner", status: 400 });
  });

  await t.test("simultaneous checkout cannot oversell or create duplicate stock movements", async () => {
    // Move the closed fixture to the prior Nairobi business date to exercise the next session.
    const previousDate = new Date(Date.now() + 10_800_000 - 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
    await db.businessDay.update({ where: { id: day.id }, data: { dayKey: previousDate } });
    nextDay = await request("/api/operations", { as: "manager", body: { ...await countInput(false), action: "OPEN" }, status: 201 });
    const { brand } = await request("/api/brands", { as: "owner", status: 201, body: {
      name: "Release concurrency", products: [
        { sizeKg: 6, refillPrice: 500, outrightPrice: 1000, fullQty: 1, emptyQty: 0 },
        { sizeKg: 13, refillPrice: 500, outrightPrice: 1000, fullQty: 0, emptyQty: 0 },
      ],
    } });
    const last = brand.products.find(p => p.sizeKg === 6);
    await issueStock(nextDay.id, worker.id, [{ productId: last.id, quantity: 1 }]);
    const contenders = await Promise.all(["worker", "worker"].map(as => request("/api/sales/checkout", {
      as, body: checkout([line(last, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 100000 }), status: null, raw: true,
    })));
    assert.deepEqual(contenders.map(response => response.status).sort(), [201, 409]);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: last.id } })).fullQty, 0);
    assert.equal(await db.saleItem.count({ where: { productId: last.id } }), 1);
    assert.equal(await db.stockMovement.count({ where: { productId: last.id, type: "FIELD_ISSUE" } }), 1);
    assert.equal((await fieldBalance(nextDay.id, worker.id, last.id)).fullQty, 0);
    const [purchase, checkoutResult] = await Promise.all([
      request("/api/inventory/restock", { as: "owner", status: 201, body: {
        requestId: randomUUID(), type: "PURCHASE", party: "Release supplier", notes: "", externalReference: "RELEASE-RACE",
        lines: [{ productId: last.id, fullQuantity: 1, emptyQuantity: 0, unitCostMinor: 70000, costEstimated: false }],
      } }),
      request("/api/sales/checkout", { as: "worker", status: null, raw: true,
        body: checkout([line(last, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 100000 }) }),
    ]);
    assert.ok(purchase.referenceNo);
    assert.equal(checkoutResult.status, 409);
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: last.id } })).fullQty, 1);
    assert.equal(await db.saleItem.count({ where: { productId: last.id } }), 1);
    const unconfirmedZero = await request("/api/operations", { as: "manager", status: 409, body: {
      ...await countInput(false), action: "CLOSE", dayId: nextDay.id, exceptionNote: "No cylinders in the field.",
    } });
    assert.match(unconfirmedZero.error, /final field stock handback/);
  });

  await t.test("tamper-resistant staff delegation and one-use password recovery", async () => {
    const send = { action: "send", workerId: other.id };
    const grant = { action: "permission", workerId: worker.id, enabled: true };
    await request("/api/auth/staff-recovery", { as: "worker", body: send, status: 403 });
    await request("/api/auth/staff-recovery", { as: "owner", body: grant });
    await request("/api/auth/staff-recovery", { as: "worker", body: { ...grant, workerId: other.id }, status: 403 });
    await request("/api/discounts/unused/decision", { as: "worker", body: {}, status: 403 });
    await request("/api/auth/staff-recovery", { as: "worker", body: { ...send, workerId: owner.id }, status: 404 });
    await request("/api/auth/staff-recovery", { as: "worker", body: send });
    await request("/api/auth/staff-recovery", { as: "owner", body: { ...grant, enabled: false } });
    const unknown = await request("/api/auth/forgot", { body: { email: "unknown@release.example" }, status: 202 });
    const registered = await request("/api/auth/forgot", { body: { email: staff.worker.email }, status: 202 });
    assert.deepEqual(registered, unknown);
    const [assisted, self] = await mailCount(2);
    assert.deepEqual(assisted.to, [staff.other.email]);
    assert.deepEqual(self.to, [staff.worker.email]);
    const link = new URL(self.text.match(/https:\/\/[^\s]+/)[0]);
    assert.equal(link.origin, env.APP_URL);
    assert.equal(link.search, "");
    const token = link.hash.slice(1);
    const tokenHash = createHash("sha256").update(token).digest("hex");
    assert.equal((await db.passwordReset.findUniqueOrThrow({ where: { tokenHash } })).userId, worker.id);
    const reset = { token, password: "Release-test-new-password!" };
    await request("/api/auth/reset", { body: reset });
    await request("/api/auth/reset", { body: reset, status: 400 });
    await request("/pos/home", { as: "worker", status: 307, raw: true });
    await login("worker", fakePassword, 401);
    await login("worker", reset.password);
    const expired = randomBytes(32).toString("base64url");
    await db.passwordReset.create({ data: {
      tokenHash: createHash("sha256").update(expired).digest("hex"), userId: worker.id,
      version: 1, expiresAt: new Date(Date.now() - 60_000),
    } });
    await request("/api/auth/reset", { body: { ...reset, token: expired }, status: 400 });
  });

  await t.test("Pro Gas and Sea Gas 50 kg SKUs can be priced, stocked, sold and reported", async () => {
    for (const [name, itemType] of [["PRO Gas", "REFILL_SWAP"], ["SEA Gas", "OUTRIGHT_PURCHASE"]]) {
      const { brand } = await request("/api/brands", { as: "owner", status: 201, body: { name, products: [
        { sizeKg: 6, refillPrice: 1000, outrightPrice: 2800, fullQty: 0, emptyQty: 0 },
        { sizeKg: 13, refillPrice: 2000, outrightPrice: 4000, fullQty: 0, emptyQty: 0 },
      ] } });
      const large = brand.products.find(row => row.sizeKg === 50);
      assert.ok(large);
      assert.deepEqual([large.refillPrice, large.outrightPrice, large.fullQty, large.emptyQty], [0, 0, 0, 0]);
      await request("/api/inventory/restock", { as: "owner", status: 201, body: {
        requestId: randomUUID(), type: "PURCHASE", party: "50 kg test supplier", externalReference: `KG50-${name}`, notes: "",
        lines: [{ productId: large.id, fullQuantity: 2, emptyQuantity: 0, unitCostMinor: 600000, costEstimated: false }],
      } });
      const payment = { method: "CASH", receivedMinor: itemType === "REFILL_SWAP" ? 800000 : 1500000 };
      await request("/api/sales/checkout", { as: "worker", body: checkout([line(large, itemType)], payment), status: 400 });
      const { product } = await request("/api/inventory/prices", { as: "owner", method: "PUT",
        body: { productId: large.id, refillPrice: 8000, outrightPrice: 15000 },
      });
      assert.equal(product.refillCostMinor, 560000);
      await issueStock(nextDay.id, worker.id, [{ productId: large.id, quantity: 1 }]);
      const shells = itemType === "REFILL_SWAP" ? [{ productId: large.id, quantity: 1 }] : [];
      const { sale } = await request("/api/sales/checkout", { as: "worker", body: checkout([line(product, itemType)], payment, shells), status: 201 });
      const current = await db.gasProduct.findUniqueOrThrow({ where: { id: large.id } });
      assert.deepEqual([current.fullQty, current.emptyQty], [1, 0]);
      assert.equal((await fieldBalance(nextDay.id, worker.id, large.id)).emptyQty, shells.length);
      const receipt = await request(`/receipts/${sale.id}`, { as: "worker", raw: true });
      const receiptHtml = (await receipt.text()).replaceAll("<!-- -->", "");
      assert.ok(receiptHtml.includes(`${name} 50 kg`), "Receipt shows the sold brand and cylinder size.");
    }
    const report = await request("/dashboard/reports?share=kg", { as: "owner", raw: true });
    const reportHtml = await report.text();
    for (const name of ["PRO Gas", "SEA Gas"]) assert.ok(reportHtml.includes(`${name} 50 kg`), "Report includes the 50 kg SKU.");
    const pos = await request("/pos", { as: "worker", raw: true });
    const catalogue = (await pos.text()).replaceAll("<!-- -->", "");
    for (const name of ["PRO Gas", "SEA Gas"]) {
      assert.ok(catalogue.match(/<article class="product-card[^"]*">[^]*?<\/article>/g)?.some(card =>
        card.includes(`>${name}<`) && card.includes(">50 kg cylinder<")
      ), `Worker catalogue includes ${name} 50 kg.`);
    }
  });

  await t.test("Manager sells yard stock, requests owner approval and reads Worker sales", async () => {
    const { brand } = await request("/api/brands", { as: "owner", status: 201, body: {
      name: "Yard counter test",
      products: [
        { sizeKg: 6, refillPrice: 1000, outrightPrice: 2800, fullQty: 3, emptyQty: 0 },
        { sizeKg: 13, refillPrice: 2000, outrightPrice: 4000, fullQty: 1, emptyQty: 0 },
      ],
    } });
    const yard = brand.products.find(row => row.sizeKg === 6);
    const ownerSku = brand.products.find(row => row.sizeKg === 13);
    await issueStock(nextDay.id, worker.id, [{ productId: yard.id, quantity: 1 }]);
    const managerPos = await request("/pos", { as: "manager", raw: true });
    assert.match(await managerPos.text(), /New yard sale/);
    const items = [line(yard, "REFILL_SWAP")];
    const requestBody = { submissionId: randomUUID(), clientId: client.id, items, reason: "Yard customer discount" };
    const { id: settingsId, discountMinimumCylinders, ...settings } = await db.businessSettings.findFirstOrThrow();
    assert.equal(discountMinimumCylinders, null);
    assert.equal(settingsId, 1);
    const { settings: raisedMinimum } = await request("/api/settings", { as: "owner", method: "PUT", body: { ...settings, discountMinimumKg: 7 } });
    await request("/api/discounts", { as: "manager", body: requestBody, status: 400 });
    await request("/api/settings", { as: "owner", method: "PUT", body: { ...raisedMinimum, discountMinimumKg: null } });
    await request("/api/discounts", { as: "manager", status: 403, body: { ...requestBody, ownerRateMinor: 1000 } });
    const { quote } = await request("/api/discounts", { as: "manager", status: 201, body: requestBody });
    assert.equal(quote.status, "PENDING");
    const ownDiscounts = await request("/pos/discounts", { as: "manager", raw: true });
    assert.match(await ownDiscounts.text(), new RegExp(quote.id));
    const decision = `/api/discounts/${quote.id}/decision`;
    const choice = { status: "APPROVED", version: quote.version, rateMinor: 1000, note: "" };
    await request(decision, { as: "manager", body: choice, status: 403 });
    const { quote: approved } = await request(decision, { as: "owner", body: choice });
    const restored = await request(`/pos?discount=${quote.id}`, { as: "manager", raw: true });
    assert.match(await restored.text(), /Owner discount/);
    const purchase = {
      ...checkout(items, { method: "CASH", receivedMinor: 94000 }, [{ productId: yard.id, quantity: 1 }]),
      discount: { id: approved.id, version: approved.version },
    };
    const { sale } = await request("/api/sales/checkout", { as: "manager", body: purchase, status: 201 });
    assert.deepEqual((await request("/api/sales/checkout", { as: "manager", body: purchase })).sale, sale);
    const saved = await db.sale.findUniqueOrThrow({ where: { id: sale.id }, include: { payment: true } });
    assert.equal(saved.businessDayId, nextDay.id);
    assert.equal(saved.payment.amountMinor, 94000);
    assert.equal(saved.fieldEmptyReturns, null);
    const outright = [line(yard, "OUTRIGHT_PURCHASE")];
    await request("/api/sales/checkout", { as: "manager", status: 201, body: checkout(outright, {
      method: "MPESA_PAYBILL", receivedMinor: 280000, referenceCode: "YARDMANAGER1", source: "BUSINESS",
    }) });
    await request("/api/sales/checkout", { as: "manager", status: 409, body: checkout(outright, { method: "CASH", receivedMinor: 280000 }) });
    const balance = await fieldBalance(nextDay.id, worker.id, yard.id);
    assert.equal(balance.fullQty, 1);
    const inventory = await db.gasProduct.findUniqueOrThrow({ where: { id: yard.id } });
    assert.deepEqual([inventory.fullQty, inventory.emptyQty], [0, 1]);

    const { sale: ownerSale } = await request("/api/sales/checkout", { as: "owner", status: 201, body:
      checkout([line(ownerSku, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 400000 }),
    });
    assert.equal((await db.gasProduct.findUniqueOrThrow({ where: { id: ownerSku.id } })).fullQty, 0);
    const mine = await request(`/sales?receipt=${sale.receiptNo}`, { as: "manager", raw: true });
    const workers = await request(`/sales?period=today&receipt=${cashSale.receiptNo}`, { as: "manager", raw: true });
    const ownerOnly = await request(`/sales?period=today&receipt=${ownerSale.receiptNo}`, { as: "manager", raw: true });
    assert.match(await mine.text(), new RegExp(sale.receiptNo));
    assert.match(await workers.text(), new RegExp(cashSale.id));
    assert.doesNotMatch(await ownerOnly.text(), new RegExp(`/receipts/${ownerSale.id}`));
    await request(`/receipts/${cashSale.id}`, { as: "manager", raw: true });
    await request(`/receipts/${ownerSale.id}`, { as: "manager", status: 404, raw: true });
    await request(`/receipts/${sale.id}`, { as: "worker", status: 404, raw: true });
    const count = { action: "COUNT", requestId: randomUUID(), dayId: nextDay.id,
      workerId: saved.workerId, expectedMinor: 94000, actualMinor: 94000, note: "" };
    await request("/api/operations/cash", { as: "manager", status: 403, body: { ...count, workerId: worker.id } });
    await request("/api/operations/cash", { as: "manager", status: 201, body: count });
  });

  await t.test("Manager feeds yard inventory while Owner retains adjustment controls", async () => {
    const { brand } = await request("/api/brands", { as: "owner", status: 201, body: {
      name: "Manager inventory test", products: [
        { sizeKg: 6, refillPrice: 1000, outrightPrice: 2800, fullQty: 4, emptyQty: 3 },
        { sizeKg: 13, refillPrice: 2000, outrightPrice: 4000, fullQty: 0, emptyQty: 0 },
      ],
    } });
    const sku = brand.products.find(row => row.sizeKg === 6);
    const managerInventory = await request("/dashboard/inventory", { as: "manager", raw: true });
    const inventoryPage = await managerInventory.text();
    assert.match(inventoryPage, /Yard stock and prices/);
    assert.match(inventoryPage, /Stock movement history/);
    assert.doesNotMatch(inventoryPage, /Add gas brand|Recent unit cost changes/);
    await request("/dashboard/inventory", { as: "worker", status: 307, raw: true });
    await request("/dashboard/inventory/movements", { as: "worker", status: 307, raw: true });
    const path = "/api/inventory/restock";
    const entry = (type, fullQuantity, emptyQuantity) => ({
      requestId: randomUUID(), type, party: "Release stock supplier", externalReference: `MANAGER-STOCK-${type}`,
      notes: "Release inventory entry", lines: [{ productId: sku.id, fullQuantity, emptyQuantity }],
    });
    const page = await request("/dashboard/purchases", { as: "manager", raw: true });
    const form = await page.text();
    assert.match(form, /Record an inventory entry/);
    assert.doesNotMatch(form, /<option value="ADJUSTMENT"/);
    const ownerPage = await request("/dashboard/purchases", { as: "owner", raw: true });
    assert.match(await ownerPage.text(), /<option value="ADJUSTMENT"/);
    await request("/dashboard/purchases", { as: "worker", status: 307, raw: true });
    const purchase = entry("PURCHASE", 2, 0);
    purchase.lines[0].unitCostMinor = 61000;
    purchase.lines[0].costEstimated = false;
    await request(path, { as: "worker", body: purchase, status: 403 });
    const receipt = await request(path, { as: "manager", body: purchase, status: 201 });
    assert.deepEqual(await request(path, { as: "manager", body: purchase }), receipt);
    await request(path, { as: "owner", body: purchase, status: 409 });
    const recorded = await db.inventoryEntry.findUniqueOrThrow({
      where: { referenceNo: receipt.referenceNo }, include: { lines: true, recordedBy: true },
    });
    assert.equal(recorded.recordedBy.role, "MANAGER");
    assert.equal(recorded.lines[0].unitCostMinor, 61000);
    const movement = await db.stockMovement.findFirstOrThrow({ where: { referenceNo: receipt.referenceNo } });
    assert.equal(movement.userId, recorded.recordedById);
    assert.equal(movement.businessDayId, nextDay.id);
    for (const [type, full, empty] of [["EXCHANGE", 2, 1], ["CUSTOMER_RETURN", 0, 1], ["SUPPLIER_RETURN", 1, 0], ["DAMAGED", 1, 1]]) {
      await request(path, { as: "manager", body: entry(type, full, empty), status: 201 });
    }
    const adjusted = entry("ADJUSTMENT", 1, 0);
    await request(path, { as: "manager", body: adjusted, status: 403 });
    const now = await db.gasProduct.findUniqueOrThrow({ where: { id: sku.id } });
    assert.deepEqual([now.fullQty, now.emptyQty, now.damagedFullQty, now.damagedEmptyQty], [6, 2, 1, 1]);
    assert.equal(now.outrightCostMinor, sku.outrightCostMinor);
    await request(path, { as: "owner", body: adjusted, status: 201 });
    for (const [endpoint, method] of [["/api/brands", "POST"], ["/api/inventory/prices", "PUT"], ["/api/inventory/costs", "PUT"]]) {
      await request(endpoint, { as: "manager", method, body: {}, status: 403 });
    }
    const history = await request("/dashboard/purchases", { as: "manager", raw: true });
    assert.match(await history.text(), new RegExp(receipt.referenceNo));
    const managerStock = await request("/api/inventory", { as: "manager" });
    const ownerStock = await request("/api/inventory", { as: "owner" });
    const managerSku = managerStock.products.find(row => row.id === sku.id);
    const ownerSku = ownerStock.products.find(row => row.id === sku.id);
    assert.deepEqual([managerSku.fullQty, managerSku.emptyQty], [ownerSku.fullQty, ownerSku.emptyQty]);
    assert.equal("outrightCostMinor" in managerSku, false);
    assert.equal("outrightCostMinor" in ownerSku, true);
    assert.deepEqual(managerStock.costChanges, []);
    const stockHistory = await request("/dashboard/inventory/movements", { as: "manager", raw: true });
    assert.match(await stockHistory.text(), new RegExp(receipt.referenceNo));
    const { stockTake } = await request("/api/inventory/stock-take", { as: "owner", status: 201, body: await countInput(false) });
    const countHistory = await request("/stock-counts", { as: "manager", raw: true });
    assert.match(await countHistory.text(), new RegExp(stockTake.auditCode));
  });

  await t.test("only Owner can add, edit, deactivate and reactivate staff", async () => {
    const path = "/api/staff";
    const employee = { action: "create", name: "Release Employee", email: "NEW@release.example", phone: "0711000100", role: "MANAGER", password: fakePassword };
    await request(path, { as: "manager", status: 403, body: employee });
    await request("/dashboard/staff", { as: "worker", status: 307, raw: true });
    await request(path, { as: "owner", status: 400, body: { ...employee, role: "BOSS" } });
    const { id } = await request(path, { as: "owner", status: 201, body: employee });
    const account = await db.user.findUniqueOrThrow({ where: { id } });
    assert.equal(account.email, "new@release.example");
    assert.equal(account.phone, "254711000100");
    assert.equal(account.role, "MANAGER");
    await request(path, { as: "owner", status: 409, body: employee });
    const signedIn = await request("/api/auth/login", { status: 200, raw: true, body: { identifier: account.email, password: fakePassword } });
    cookie.newStaff = signedIn.headers.get("set-cookie").split(";")[0];
    await request(path, { as: "owner", body: { action: "edit", id, name: "Updated Employee", email: account.email, phone: account.phone } });
    assert.equal((await db.user.findUniqueOrThrow({ where: { id } })).name, "Updated Employee");
    await request(path, { as: "owner", body: { action: "active", id, active: false } });
    await request("/operations", { as: "newStaff", status: 307, raw: true });
    await request("/api/auth/login", { status: 401, body: { identifier: account.email, password: fakePassword } });
    await request(path, { as: "owner", body: { action: "active", id, active: true } });
    await request("/operations", { as: "newStaff", status: 307, raw: true });
    await request(path, { as: "manager", status: 403, body: { action: "invite", id } });
    await request(path, { as: "owner", body: { action: "invite", id } });
    const invite = (await mailCount(3)).at(-1);
    assert.deepEqual(invite.to, [account.email]);
    const link = new URL(invite.text.match(/https:\/\/[^\s]+/)[0]);
    const password = "Release-employee-set-password!";
    await request("/api/auth/reset", { body: { token: link.hash.slice(1), password } });
    await request("/api/auth/login", { status: 200, body: { identifier: account.email, password } });
  });

  await t.test("offline cash sale stays in its original day and retries once", async () => {
    const product = await db.gasProduct.findFirstOrThrow({
      where: { fullQty: { gt: 0 }, brand: { name: "Manager inventory test" }, sizeKg: 6 },
    });
    const client = await db.client.findFirstOrThrow();
    const body = {
      requestId: randomUUID(), clientId: client.id, offlineDayId: nextDay.id,
      items: [{ productId: product.id, quantity: 1, itemType: "OUTRIGHT_PURCHASE", expectedUnitPrice: product.outrightPrice }],
      payment: { method: "CASH", receivedMinor: product.outrightPrice * 100 },
    };
    const route = "/api/sales/checkout";
    await request(route, { as: "manager", status: 409, body: { ...body, offlineDayId: "previous-session" } });
    const created = await request(route, { as: "manager", status: 201, body });
    assert.deepEqual(await request(route, { as: "manager", body }), created);
    const sale = await db.sale.findUniqueOrThrow({ where: { id: created.sale.id } });
    assert.equal(sale.businessDayId, nextDay.id);
    const stock = await db.gasProduct.findUniqueOrThrow({ where: { id: product.id } });
    assert.equal(stock.fullQty, product.fullQty - 1);
  });

  await t.test("previous day recovery blocks new work and preserves offline records for review", async () => {
    const saved = await db.businessDay.findUniqueOrThrow({ where: { id: nextDay.id } });
    await db.businessDay.update({ where: { id: nextDay.id }, data: { dayKey: "20000101" } });
    try {
      const status = await request("/operations", { as: "manager", raw: true });
      assert.match(await status.text(), /Previous day still open/);
      const currentSix = await db.gasProduct.findUniqueOrThrow({ where: { id: six.id } });
      const order = checkout([line(currentSix, "OUTRIGHT_PURCHASE")], { method: "CASH", receivedMinor: 290000 });
      for (const as of ["worker", "manager", "owner"]) {
        assert.match((await request("/api/sales/checkout", { as, status: 409, body: order })).error, /Previous day still open/);
      }
      await request("/api/sales/checkout", { as: "worker", status: 409, body: { ...order, offlineDayId: nextDay.id } });
      assert.match((await issueStock(nextDay.id, worker.id, [{ productId: six.id, quantity: 1 }], 409)).error, /Previous day still open/);
      const delivery = { requestId: randomUUID(), type: "PURCHASE", party: "Overnight supplier", notes: "", externalReference: "OVERNIGHT", lines: [{ productId: six.id, fullQuantity: 1, emptyQuantity: 0 }] };
      assert.match((await request("/api/inventory/restock", { as: "manager", status: 409, body: delivery })).error, /Previous day still open/);
      assert.match((await request("/api/inventory/restock", { as: "manager", status: 409, body: { ...delivery, offlineDayId: "closed-session" } })).error, /original inventory session/);
    } finally {
      await db.businessDay.update({ where: { id: nextDay.id }, data: { dayKey: saved.dayKey } });
    }
  });

  await t.test("worker field expense and multiple deposits save a single confirmed zero count", async () => {
    const cash = await db.salePayment.aggregate({
      where: { sale: { workerId: worker.id, paymentMethod: "CASH", status: "COMPLETED" } }, _sum: { amountMinor: true },
    });
    const deposits = await db.cashDeposit.aggregate({ where: { workerId: worker.id, status: { not: "VOIDED" } }, _sum: { amountMinor: true } });
    const outflows = await db.cashOutflow.aggregate({ where: { workerId: worker.id }, _sum: { amountMinor: true } });
    const balance = (cash._sum.amountMinor ?? 0) - (deposits._sum.amountMinor ?? 0) - (outflows._sum.amountMinor ?? 0);
    assert.ok(balance > 200);
    const expense = { requestId: randomUUID(), action: "OUTFLOW", dayId: nextDay.id, workerId: worker.id, amountMinor: 100, kind: "EXPENSE", note: "Field transport", externalReference: "FIELD-EXP-1" };
    await request("/api/operations/cash", { as: "worker", status: 403, body: { ...expense, workerId: other.id } });
    await request("/api/operations/cash", { as: "worker", status: 409, body: { ...expense, amountMinor: balance + 1 } });
    await request("/api/operations/cash", { as: "worker", status: 201, body: expense });
    await request("/api/operations/cash", { as: "worker", body: expense });
    assert.equal((await db.cashOutflow.findUniqueOrThrow({ where: { requestId: expense.requestId } })).approvedById, worker.id);
    const deposit = { destination, depositedAt: new Date(Date.now() + 10_800_000).toISOString().slice(0, 16), notes: "", noPhysicalCash: true };
    const part = await request("/api/cash-deposits", { as: "worker", status: 201, body: { ...deposit, requestId: randomUUID(), amountMinor: 50, referenceCode: "FIELDDEP01" } });
    assert.equal(part.zeroCountSaved, false);
    const final = { ...deposit, requestId: randomUUID(), amountMinor: balance - 150, referenceCode: "FIELDDEP02" };
    const result = await request("/api/cash-deposits", { as: "worker", status: 201, body: final });
    assert.equal(result.zeroCountSaved, true);
    assert.deepEqual(await request("/api/cash-deposits", { as: "worker", body: final }), result);
    const count = await db.dayCashCount.findUniqueOrThrow({ where: { requestId: final.requestId } });
    assert.deepEqual([count.dayId, count.actualMinor, count.expectedMinor], [nextDay.id, 0, 0]);
  });

  await t.test("PostgreSQL migration replay preserves existing rows and settings", async () => {
    const existing = await Promise.all([
      db.sale.count(), db.stockMovement.count(), db.cashDeposit.count(),
      db.businessSettings.findUniqueOrThrow({ where: { id: 1 } }),
      db.user.findUniqueOrThrow({ where: { id: worker.id }, select: { sessionVersion: true } }),
    ]);
    runNode(["scripts/deploy-migrations.mjs"], env);
    assert.deepEqual(await Promise.all([
      db.sale.count(), db.stockMovement.count(), db.cashDeposit.count(),
      db.businessSettings.findUniqueOrThrow({ where: { id: 1 } }),
      db.user.findUniqueOrThrow({ where: { id: worker.id }, select: { sessionVersion: true } }),
    ]), existing);
  });
}

test("Nairobi reporting periods retain Sunday and reject invalid calendar dates", () => {
  runNode(["node_modules/tsx/dist/cli.mjs", "-e", `
    import assert from "node:assert/strict";
    import { reportPeriod } from "./src/lib/report-period";
    const wednesday = new Date("2024-02-28T09:00:00Z");
    const weekly = reportPeriod({ period: "this-week" }, wednesday);
    assert.deepEqual([weekly.start, weekly.end, weekly.pending], ["2024-02-26", "2024-03-02", true]);
    assert.equal(weekly.effectiveEnd.toISOString(), wednesday.toISOString());
    const sunday = new Date("2024-03-02T21:00:00Z");
    assert.equal(reportPeriod({ period: "today" }, sunday).start, "2024-03-03");
    assert.equal(reportPeriod({ period: "this-week" }, sunday).end, "2024-03-02");
    assert.equal(reportPeriod({ period: "last-month" }, sunday).end, "2024-02-29");
    assert.equal(reportPeriod({ period: "last-year" }, new Date("2024-12-31T21:00:00Z")).end, "2024-12-31");
    assert.equal(reportPeriod({ period: "custom", from: "2025-02-29", to: "2025-03-02" }, sunday), null);
  `], process.env);
});

test("browser submissions can generate UUIDs when randomUUID is unavailable", () => {
  runNode(["node_modules/tsx/dist/cli.mjs", "-e", `
    import assert from "node:assert/strict";
    import { createRequestId } from "./src/lib/request-id";
    Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined });
    const ids = Array.from({ length: 16 }, () => createRequestId());
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  `], process.env);
});

test("HUHI V2.1 release against a freshly migrated temporary database", { timeout: 180_000 }, release);
