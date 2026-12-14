const offlinePage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#e31e24">
  <title>Connection lost · HUHI POS</title>
  <style>
    body { font: 1rem system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 2rem; }
    main { max-width: 28rem; margin: 12vh auto; }
    strong { color: #a9191d; }
    a { display: inline-block; background: #7ac143; color: #10220a; padding: .8rem 1rem; border-radius: .5rem; font-weight: 700; }
  </style>
</head>
<body>
  <main>
    <strong>HUHI Energy POS</strong>
    <h1>Connection lost</h1>
    <p>Connect to Wi-Fi or mobile data to open this screen. If you left a POS screen open, return to that tab to continue supported offline work.</p>
    <a href="/">Reconnect to HUHI POS</a>
  </main>
</body>
</html>`;

// Let an updated worker wait until the current POS windows close.
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  // Leave API calls, sales submissions, and framework assets to the browser.
  if (request.method !== "GET" || request.mode !== "navigate" ||
      url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })));
});
