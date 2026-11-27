# Phase 5 field UAT and go-live checklist

For the final V2.1 field checklist and verified release procedure, use [Phase 8 release and field acceptance](PHASE8_RELEASE.md). This document records the earlier Phase 5 walkthrough.

V2.1 records cash and manually confirmed Paybill payments. Use fictional references and an isolated database during UAT.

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
4. Review supplier delivery, stock-take, the owner dashboard, and the business report’s print and Excel exports.
5. Demonstrate direct Paybill confirmation and owner reconciliation using a fictional reference.
6. Record any defects, the client's acceptance, and an owner and due date for each unresolved decision.

Use only demo records during the walkthrough. Do not enter actual customer information or conduct a real sale in the development database.

### Decisions to capture from HUHI

- Approved refill and outright prices by brand and cylinder size.
- Invoice requirements: legal business name, address, KRA PIN, VAT/tax treatment, invoice numbering, and whether receipts and invoices are distinct.
- Paybill display details, who checks the business receiving phone, and the worker deposit destination.
- Refund and approved cash outflow rules.
- Boss and Worker account list and who can manage prices, stock, and reports.
- Hosting/domain, HTTPS, database backup owner and schedule, and who will test restoration.

### Phase 5 exit conditions

- Owner and Worker acceptance walkthrough is signed off, or all blockers have named owners and dates.
- Production accounts, HTTPS hosting, SQLite persistence, backup, and restore are verified before launch.
- Manual Paybill confirmation and worker deposit review are signed off.

## Worker and owner acceptance walkthrough

- [ ] Worker searches a client and registers a new client; duplicate Kenyan phone numbers are rejected.
- [ ] Worker completes a mixed refill/outright cash order, records the actual returned shells by SKU, and checks the physical balances against the ledger.
- [ ] Worker clears a draft and verifies it has no stock/revenue effect.
- [ ] Worker records a direct Paybill sale and a cash deposit. Confirm an amount mismatch, reused Paybill reference and oversized deposit are rejected.
- [ ] Boss reconciles a customer-side Paybill confirmation and verifies or disputes a worker cash deposit.
- [ ] Boss logs supplier refill exchange and new-stock purchase; verify dual-balance deltas.
- [ ] Worker submits a count for all active SKUs. Boss reviews the variances and verifies only an explicit approval updates stock and writes an adjustment.
- [ ] Boss records a purchase with costs and a supplier exchange across SKUs, then verifies a unit cost edit leaves an earlier sale's recorded cost unchanged.
- [ ] Start a yard session, confirm a second start is blocked, and record a cash sale, a deposit and a manual Paybill sale.
- [ ] Save physical cash and closing stock counts. Close with an explained discrepancy and check that the report, carried cash and unresolved issues agree. Verify the worker sees only their own cash and the owner can resolve cash issues.
- [ ] Boss adds a brand with both sizes; it appears on Worker POS and is included in reports.
- [ ] Boss edits refill and outright prices; Worker POS shows the new prices after refresh, stale open carts are blocked, and previous receipts retain their original prices.
- [ ] Boss checks Daily/Weekly/Monthly/Yearly analytics, Q4 and yearly report totals, print output, and CSV download.
- [ ] WORKER receives 403 from boss analytics, inventory, brand, and report API routes.
- [ ] Verify health monitoring, database backup, and restore procedure before inviting the full team.

## Payment cutover

- [ ] Confirm the existing merchant Paybill and separate worker deposit destination with HUHI.
- [ ] Match any unresolved legacy STK orders against the merchant statement before retiring their stock reservations.
- [ ] Agree how to account for any physical cash already held by workers at cutover.
