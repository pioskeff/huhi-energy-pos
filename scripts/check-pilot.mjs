import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = URL.parse(process.argv[2] ?? "");
if (!origin || origin.protocol !== "https:" || origin.href !== origin.origin + "/") {
  console.error("Usage: node scripts/check-pilot.mjs https://your-pilot-host");
  process.exit(1);
}

async function get(path, status = 200) {
  const response = await fetch(new URL(path, origin), {
    redirect: "manual", signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, status, path);
  return response;
}

try {
  const health = await get("/api/health");
  assert.equal((await health.json()).database, "connected");
  const login = await get("/login");
  assert.match(await login.text(), /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
  const manifest = await (await get("/manifest.webmanifest")).json();
  assert.equal(manifest.start_url, "/", "PWA start URL");
  assert.equal(manifest.scope, "/", "PWA scope");
  assert.equal(manifest.display, "standalone", "PWA display mode");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(item => item.sizes === `${size}x${size}` && item.type === "image/png");
    assert.ok(icon && new URL(icon.src, origin).origin === origin.origin, `PWA icon ${size}`);
    const response = await get(icon.src);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), size, "Icon width");
    assert.equal(png.readUInt32BE(20), size, "Icon height");
  }
  const worker = await get("/android-sw.js");
  assert.match(worker.headers.get("content-type") ?? "", /javascript/i);
  assert.match(worker.headers.get("cache-control") ?? "", /no-cache|no-store/i);
  const status = await get(`/api/sales/checkout?requestId=${randomUUID()}`, 401);
  assert.match(status.headers.get("cache-control") ?? "", /no-store/i);
  console.log("HTTPS, PostgreSQL health, login, PWA assets and checkout authorization passed.");
} catch (error) {
  console.error(`Pilot check failed: ${error.message}`);
  if (error.cause) console.error(error.cause.message);
  process.exitCode = 1;
}
