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

## Thursday client review

Use this meeting to confirm the workflows and capture business decisions. A successful walkthrough makes the app ready to enter Phase 5 UAT; it does not by itself authorize live payments or production launch.

### Suggested walkthrough

1. Sign in as Boss and Worker; confirm each role sees the expected pages.
2. On Worker POS, create a cash sale from the demo catalog; review the receipt, full/empty stock change, and recorded payment type.
3. On Boss Inventory, edit a test SKU price; refresh Worker POS and confirm it shows the new price. Confirm a stale open cart is rejected and completed receipts retain their original price.
4. Review supplier delivery, stock-take, analytics, and the Q4/yearly print and CSV reports.
5. Demonstrate M-Pesa sandbox success and cancellation only if useful; explicitly confirm these simulations move no money.
6. Record any defects, the client's acceptance, and an owner and due date for each unresolved decision.

Use only demo records during the walkthrough. Do not enter actual customer information or conduct a real sale in the development database.

### Decisions to capture from HUHI

- Approved refill and outright prices by brand and cylinder size.
- Invoice requirements: legal business name, address, KRA PIN, VAT/tax treatment, invoice numbering, and whether receipts and invoices are distinct.
- Payment methods beyond cash and M-Pesa, including how each payment will be verified and reconciled.
- Refund, void, credit-sale, and cash-change rules.
- Boss and Worker account list and who can manage prices, stock, and reports.
- Hosting/domain, HTTPS, database backup owner and schedule, and who will test restoration.
- When ready to revisit live M-Pesa: Paybill/Till shortcode, settlement destination, Safaricom production approval, and callback URL.

### Phase 5 exit conditions

- Owner and Worker acceptance walkthrough is signed off, or all blockers have named owners and dates.
- Production accounts, HTTPS hosting, SQLite persistence, backup, and restore are verified before launch.
- Live M-Pesa remains disabled until the merchant and settlement decisions are confirmed and approved.

## Worker and owner acceptance walkthrough

- [ ] Worker searches a client and registers a new client; duplicate Kenyan phone numbers are rejected.
- [ ] Worker completes a mixed refill/outright cash order; physical full/empty balances and ledger match.
- [ ] Worker clears a draft and verifies it has no stock/revenue effect.
- [ ] Worker creates a local M-Pesa sandbox order, simulates success, then simulates cancellation on a second order; only success changes physical stock.
- [ ] Boss logs supplier refill exchange and new-stock purchase; verify dual-balance deltas.
- [ ] Boss counts all active SKUs, reviews variances, submits a stock-take, then checks the resulting audit and ledger.
- [ ] Boss adds a brand with both sizes; it appears on Worker POS and is included in reports.
- [ ] Boss edits refill and outright prices; Worker POS shows the new prices after refresh, stale open carts are blocked, and previous receipts retain their original prices.
- [ ] Boss checks Daily/Weekly/Monthly/Yearly analytics, Q4 and yearly report totals, print output, and CSV download.
- [ ] WORKER receives 403 from boss analytics, inventory, brand, and report API routes.
- [ ] Verify health monitoring, database backup, and restore procedure before inviting the full team.

## Live M-Pesa gate

- [ ] HUHI supplies the live Paybill/Till shortcode and confirms the settlement destination with the client.
- [ ] Safaricom approves the Daraja app for that shortcode and supplies production credentials/passkey.
- [ ] Configure the public HTTPS callback and verify callback/query behavior in the live environment.
- [ ] Authorize and reconcile one small live transaction with the owner before enabling Worker checkout.
