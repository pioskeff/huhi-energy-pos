# Phase 5 field UAT and go-live checklist

The production deployment is intentionally M-Pesa sandbox-only until HUHI confirms the live Paybill/Till shortcode and settlement route. Do not enable live credentials as part of a local or UAT run.

## Before field UAT

- [ ] Set a unique `SESSION_SECRET`; disable demo login.
- [ ] Build a single-instance Node/Docker deployment with a durable volume mounted at `/data` for `huhi.db`.
- [ ] Configure HTTPS at the hosting reverse proxy and set `APP_URL` to the public URL.
- [ ] Confirm `/api/health` reports the database as connected.
- [ ] Take an initial physical stock count and save the opening audit.
- [ ] Create real Boss and Worker accounts; change/remove seeded local demo credentials.
- [ ] Keep a tested copy of the SQLite database before each release and schedule regular backups.

## Worker and owner acceptance walkthrough

- [ ] Worker searches a client and registers a new client; duplicate Kenyan phone numbers are rejected.
- [ ] Worker completes a mixed refill/outright cash order; physical full/empty balances and ledger match.
- [ ] Worker clears a draft and verifies it has no stock/revenue effect.
- [ ] Worker creates a local M-Pesa sandbox order, simulates success, then simulates cancellation on a second order; only success changes physical stock.
- [ ] Boss logs supplier refill exchange and new-stock purchase; verify dual-balance deltas.
- [ ] Boss counts all active SKUs, reviews variances, submits a stock-take, then checks the resulting audit and ledger.
- [ ] Boss adds a brand with both sizes; it appears on Worker POS and is included in reports.
- [ ] Boss checks Daily/Weekly/Monthly/Yearly analytics, Q4 and yearly report totals, print output, and CSV download.
- [ ] WORKER receives 403 from boss analytics, inventory, brand, and report API routes.
- [ ] Verify health monitoring, database backup, and restore procedure before inviting the full team.

## Live M-Pesa gate

- [ ] HUHI supplies the live Paybill/Till shortcode and confirms the settlement destination with the client.
- [ ] Safaricom approves the Daraja app for that shortcode and supplies production credentials/passkey.
- [ ] Configure the public HTTPS callback and verify callback/query behavior in the live environment.
- [ ] Authorize and reconcile one small live transaction with the owner before enabling Worker checkout.
