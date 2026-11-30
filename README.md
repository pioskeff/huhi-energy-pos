# HUHI Energy Smart POS

Responsive point of sale, cylinder inventory, and executive reporting for HUHI Energy. The initial setup follows the five phases in the client brief; features should be shipped and verified phase by phase.

## Stack

- Next.js App Router, React, TypeScript
- Tailwind CSS v4 and Lucide
- Prisma ORM with PostgreSQL
- HTTP-only signed session cookies with BOSS / MANAGER / WORKER roles

## Local setup

1. Install Node.js 24.
2. Copy `.env.example` to `.env` and set a unique `SESSION_SECRET`.
3. Install dependencies with `npm ci`.
4. Point `DATABASE_URL` at a PostgreSQL database, then run `npm run db:generate` and `npm run db:deploy`. Run `npm run db:seed` only for a fresh local demo.
5. Start with `npm run dev` and open http://localhost:3000.

Local demo accounts use the `DEMO_BOSS_EMAIL` and `DEMO_WORKER_EMAIL` values in `.env` (defaults: `boss@huhi.local` and `worker@huhi.local`). Passwords default to `BossDemo2026!` and `WorkerDemo2026!`; override them with `DEMO_BOSS_PASSWORD` and `DEMO_WORKER_PASSWORD`. The seed updates these two accounts by their reserved local phone numbers, so rerunning it preserves the configured emails. The sign-in page also has one-tap demo buttons. Use dedicated staff accounts for deployed environments.

See the [Render deployment and SQLite import guide](deploy/RENDER.md) for pilot hosting and moving existing records.

## V2.1 foundation

V2.1 uses cash and direct Paybill. Before upgrading a database with pending legacy STK orders, match them against the merchant statement and resolve any reservations. Historical STK orders, stock reservations and payments remain in the database.

| Existing foundation | V2.1 work |
| --- | --- |
| Cash checkout, sale lines and historical unit prices | Reuse transactional checkout. Add payment records, deposits, reconciliation and saved receipts. |
| Boss and Worker accounts, owner price editor | Use Boss as the owner role. Add explicit manager reset permissions and owner-only discount approvals in their respective phases. |
| Full and empty balances, supplier restock, stock-take and movements | Record actual returns, purchase costs and count discrepancies. Track stock adjustments and write-offs as separate approvals. |
| Owner reports, analytics and HUHI brand assets | Reuse the logo and recorded sales. Build consolidated reports after costs, payments and sessions have their own records. |

Run `npm run db:deploy` against the backed-up database and `npm run db:generate` before starting this version locally. In **Boss → Settings**, set the receipt business name and optional contact details, customer Paybill instructions, and separate worker deposit destination. Settings saves record the owner, time and saved version.

Keep historical money fields in whole KES. Define explicit integer minor-unit fields for new monetary records that need cents and convert deliberately at the boundary. Use the shared Nairobi date helpers for period boundaries and dated references.

## Original delivery phases

| Phase | Status | Scope / exit check |
| --- | --- | --- |
| 1. Foundation, branding & schema | Implemented | Next.js setup, HUHI branding, persistence, authentication and seeded demo environment. |
| 2. POS & cancellation | Implemented in source | Responsive counter/phone POS, client search/registration, refill/outright cart, line and draft cancellation, atomic cash checkout and worker delivery history. |
| 3. Daraja M-Pesa | Superseded by V2.1 | Historical rows remain available. V2.1 uses manual Paybill confirmation. |
| 4. Inventory, analytics & reports | Implemented in source | Boss-only SKU price editing with change history, supplier restock, audited counts, brand manager, date-filtered dashboard, Excel exports and print reports. |
| 5. Field UAT & production | Readiness prepared; UAT/go-live pending | PostgreSQL and Render configuration, database health endpoint and field checklist are ready. |

### V2.1 Phase 2 payments and cash

- `GET/POST /api/clients`: search and register clients; Kenyan numbers normalize to `254...` and duplicate numbers return a conflict.
- **POS → Record payment** accepts cash tender or exact Paybill amount and reference. Use the business receiving phone or statement as the normal confirmation source. If accepting customer evidence, the owner can reconcile it later from **Payments → Paybill to reconcile**.
- **POS → My cash** shows balances accumulated from the first V2.1 cash sale. Historical cash sales remain in sales history and do not imply cash held by the worker at cutover. Record a partial or combined deposit after transferring the money to the destination set by the owner.
- Recorded and disputed deposits reduce outstanding cash until an owner voids the record. Verification and voids are audited. Deposits above the current balance are blocked for owner review. Deposits never enter sales revenue.
- Use **My deliveries** to find a receipt by number. Open a receipt and choose **Print / Save as PDF**. New receipts preserve the business name, customer name and line details at checkout.
- Checkout and deposits accept a client-generated request ID for safe retries. Paybill and deposit references are normalized and unique across both workflows and historical M-Pesa references.

### V2.1 Phase 3 owner discounts

- In **Worker → New sale**, select a customer, add the cylinders, and use **Request discount** in the order summary. Set any agreed cylinder minimum in **Boss → Settings**. A blank minimum allows requests for any order size. The owner reviews requests in **Boss → Discounts** and can revise or withdraw an unused approval.
- Rates are set in KES per kilogram and can include cents. The POS multiplies the rate by the LPG weight on each line. A line discount cannot exceed that line's selling value, and the order must have a positive payable amount. The current catalogue uses a combined price for an outright sale, so the limit uses the combined line price until gas and shell prices are tracked separately.
- Changing the customer, products or quantities in the POS withdraws the active request. A catalogue price change also prevents the matching approval from being used. Checkout consumes the current approved version in the same transaction as the sale, payment and stock movements.
- **My discounts** lets a cashier reopen their saved order. The owner can see previous decisions and the linked receipt. Receipt totals, worker cash, and revenue use the net amount. `Sale.totalAmount` and original line subtotals retain the whole-KES list prices, `SaleItem.discountMinor` records the line discount, and `SalePayment.amountMinor` stores the exact net payable.

### V2.1 Phase 4 inventory and costs

- Use **Boss → Inventory → Add gas brand** to create a brand with pricing and opening balances for its standard SKUs.

- PRO Gas and SEA Gas each include a 50 kg SKU. New 50 kg SKUs start with zero stock and unset selling prices. Boss enters the refill and outright prices under **Edit prices** and records the actual stock under **Purchases and stock entries**. The POS makes the SKU selectable once it has a price and available full stock.

- In **Boss → Inventory → Purchases and stock entries**, record new stock, supplier exchanges, customer or supplier returns, quarantine, and authorized adjustments. Supplier exchanges record full cylinders received and empty shells sent independently by SKU. The movement ledger stores before/after quantities, the user, reason, and a reference.
- Refills require the cashier to record the actual empty shells received in checkout, including zero if applicable. Record additional or standalone returns separately. Outright sales decrease full stock. Customer and supplier returns in this screen are physical stock entries; any resulting refund or supplier credit follows its own financial workflow.
- The manager records purchases, supplier exchanges, physical returns and quarantined stock in **Inventory entries**. The owner retains direct stock adjustments, stock count approvals, and catalogue price and cost edits.
- **Stock counts** is available to the manager and from owner inventory. A stock-count observation is optional, including when the count differs. Differences go to the owner for approval. The owner can approve without another note. Rejection requires a reason. A later movement on an affected SKU requires a fresh count before approval. Quarantined stock stays separate from usable full and empty balances.
- **Edit costs** sets separate costs for refill and outright sales. Initial sample costs are 70% of list prices and are marked as estimates. A completed sale stores the unit cost and estimate flag at checkout. Historical sales without cost data remain unknown. The current approach uses the catalogue cost at time of sale. It is not FIFO or weighted average. Purchase costs and additional acquisition costs are stored per receipt and do not silently update catalogue costs.

### V2.1 Phase 5 daily operations

- The manager uses **Daily operations → Start Day** to record the opening stock count and snapshot cash carried in. The owner monitors the session from **Daily operations**. The main yard can open one session per Nairobi business date. An open session can be closed after midnight if needed.
- Each cashier saves their physical cash count before leaving. The cashier who closes must have a current count, including a recorded zero. The owner can count on a cashier’s behalf with an explanation and can record authorized cash expenses or cash refunds with a reference. Recording a cash refund here accounts for cash paid out. It does not rewrite the original sale or count as a new sale.
- **End Day** saves a new physical stock count and an immutable financial snapshot for the closing report. The manager can close with an explanation for discrepancies or unresolved checks. The stock review and cash resolution workflows remain separate. Outstanding cash follows the ledger, and opening or closing a session never resets it.
- Sales, deposits and stock movements entered while a session is open are assigned to that session. Entries outside a session remain in their respective ledgers. A late deposit is attributed to the session in which it is recorded and retains its actual deposit date separately.
- Closing reports use the official logo and support printing or saving as PDF. A worker sees their own cash figures in the report. The owner sees all cashiers. Resolving a cash issue records the reviewer without changing the saved closing figures. A resolution note is required for a missing or unexplained count and optional for an already documented discrepancy.

### V2.1 Phase 6 business performance report

- Open **Reports** as the owner. Choose a daily, Monday–Saturday weekly, calendar monthly or yearly, or custom Nairobi date range. Daily and longer calendar ranges can include Sunday activity. Incomplete periods identify future dates as pending.
- **Download Excel** uses the report’s selected dates, ranking and share metrics, and cutoff. **Print / Save as PDF** opens the browser’s A4 print preview. The report includes the configured business details and the official HUHI emblem.
- Enter expenses and cash refunds in **Daily operations → Closing cash** during an open yard session. Record the original receipt and a separate outflow reference for each refund. Linked cash refunds reduce report revenue on the outflow date. Historical unlinked cash refunds remain visible in reconciliation. Staff deposits affect cash balances only.
- COGS uses the costs saved on completed sale lines. Sample costs are labeled. Missing costs leave profitability unavailable and the known cost subtotal visible. Purchases and additional acquisition costs have their own section.
- Open **Customers** from Reports for the searchable directory and lifetime purchase and refund history. Report rankings open profiles within the selected date range. The brand chart shows internal share by net revenue, cylinders, or kilograms.

### V2.1 Phase 7 dashboards, calendar and account recovery

- The owner dashboard uses the same financial calculations as **Reports**. Operational queues and current stock stay live, while the sales cards, rankings and cashier balances use the selected period. Workers sign in to **Worker dashboard** and can open the POS, deposits, their cash count, their discount requests and their own sale history. The manager starts and closes the yard session from **Daily operations**. Worker checkout requires an open session.
- The shared Nairobi date picker offers shortcuts, direct date entry, month and year selection, and custom ranges. It is available in dashboards, reports, sales, payments and deposits, purchases, expenses, stock movements and counts, and closing reports.
- **Forgot password?** sends a reset link to the registered email. Owners can email workers a link from **Settings → Staff password recovery** and grant named workers this one permission. Permission changes and assisted requests are recorded. Links expire after 30 minutes, are single use, and successful resets revoke prior sessions.
- To enable delivery, set `APP_URL` to the public HTTPS app origin and set `RESEND_API_KEY` and `RESET_MAIL_FROM` using a verified Resend sender. Keep the API key on the server. Leave demo sign-in disabled outside local development.

### Manager Phase 2 field stock

- Start the yard session, then use **Daily operations → Field stock** to issue full cylinders to an active Worker by SKU. Use the same form for top-ups and retain the issue reference for audit.
- Worker checkout uses the worker's assigned full cylinders for the open session. Collected empty shells accrue to the worker by SKU. Managers and Owners record counter sales against available yard stock. Managers can request owner-approved discounts and see their own sales and Worker sales.

### Manager Phase 3 field handback

- In **Daily operations → Field stock**, receive each assigned worker’s final handback. Count the full cylinders and empty shells actually received by SKU. Confirm zero even when everything was sold and no shells were collected.
- A final handback credits actual quantities to the yard and ends that worker’s field sales and top-ups for the session. Record a note for shortages or excess. The owner reviews discrepancies without changing the recorded quantities.
- End Day requires a final handback for every assigned worker and an exception note for unresolved differences. The closing report includes handbacks and their discrepancies.

## Security and domain notes

- Existing sale totals and catalogue prices use whole KES. New payments and deposits store integer cents. A deposit affects worker cash only.
- Completed checkout and its stock movements, including actual empty returns, use one database transaction.
- Protect every boss API and page on the server; hiding navigation is not authorization.

## V2.1 release and field acceptance

- [Phase 8 release and field acceptance](PHASE8_RELEASE.md) covers production setup, staff provisioning, tested backup and restore, the cash and Paybill walkthrough, and HUHI sign-off.
- Build with Node.js 24 and run `npm run test:release` against the production bundle. Set `HUHI_TEST_DATABASE_URL` to a dedicated PostgreSQL test database. The suite creates and cleans up its own schema and uses a mock mail provider.

## Android installation and browser access

- [Android HTTPS pilot](PWA_PILOT.md) covers the pilot host, HTTPS checks, and the device walkthrough.

- Open the hosted HTTPS URL in Chrome on Android. Use **Install HUHI POS** when offered, or use Chrome’s three-dot menu and choose **Install and create shortcut → Install**. Open HUHI POS from the Android home screen and sign in as Boss or Worker.
- On a laptop or tablet, open the same URL in the browser. The Android home-screen installation and browser sessions share the server’s PostgreSQL data and existing role permissions.
- On a phone, checkout keeps the amount due and completion controls in view while payment fields scroll. Cash supports an exact-amount shortcut, and Paybill still requires the received amount and transaction reference. Owner reports show totals before filters and support sideways scrolling through report sections.
- Login and transactions require a connection. The Android service worker supplies a reconnect screen when a full page cannot load and leaves API requests and submissions to the browser. It keeps no local sales or customer records.
- If a checkout stops before a receipt appears, reconnect and retry it from the payment screen. After reopening the POS, use **Check sale status** first. If the receipt has yet to appear, reselect the customer and re-enter the original payment details to retry the same checkout. A Paybill retry records the existing payment in the POS.
- This browser saves cylinder selections and the interrupted checkout ID for each staff account. Review current prices when restoring a cart. Android updates wait for existing POS windows to close.
