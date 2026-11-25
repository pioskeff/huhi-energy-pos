# HUHI Energy Smart POS

Responsive point of sale, cylinder inventory, and executive reporting for HUHI Energy. The initial setup follows the five phases in the client brief; features should be shipped and verified phase by phase.

## Stack

- Next.js App Router, React, TypeScript
- Tailwind CSS v4, Lucide, Recharts
- Prisma ORM with SQLite for local startup (PostgreSQL-compatible schema)
- HTTP-only signed session cookies with BOSS / WORKER roles

## Local setup

1. Install Node.js 20.9 or newer.
2. Copy `.env.example` to `.env` and set a unique `SESSION_SECRET`.
3. Install dependencies with `npm install`.
4. Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`.
5. Start with `npm run dev` and open http://localhost:3000.

Local demo accounts use the `DEMO_BOSS_EMAIL` and `DEMO_WORKER_EMAIL` values in `.env` (defaults: `boss@huhi.local` and `worker@huhi.local`). Passwords default to `BossDemo2026!` and `WorkerDemo2026!`; override them with `DEMO_BOSS_PASSWORD` and `DEMO_WORKER_PASSWORD`. The seed updates these two accounts by their reserved local phone numbers, so rerunning it preserves the configured emails. The sign-in page also has one-tap demo buttons. Never use demo credentials or the SQLite development database in production.

## V2.1 foundation

The V2.1 plan supersedes the original payment direction. The next payment release adds cash tender and change, manual Paybill confirmation, and worker deposits. During that release, review pending STK sales and reserved stock before retiring the active STK workflow. Keep legacy payment labels and records for history.

| Existing foundation | V2.1 work |
| --- | --- |
| Cash checkout, sale lines and historical unit prices | Reuse transactional checkout. Add payment records, deposits, reconciliation and saved receipts. |
| Boss and Worker accounts, owner price editor | Use Boss as the owner role. Add explicit manager reset permissions and owner-only discount approvals in their respective phases. |
| Full and empty balances, supplier restock, stock-take and movements | Record actual returns, purchase costs and count discrepancies. Track stock adjustments and write-offs as separate approvals. |
| Owner reports, analytics and HUHI brand assets | Reuse the logo and recorded sales. Build consolidated reports after costs, payments and sessions have their own records. |

Run `npm run db:deploy` against the backed-up database and `npm run db:generate` before starting this version locally. In **Boss → Settings**, set the receipt business name and optional contact details, customer Paybill instructions, and separate worker deposit destination. Settings saves record the owner, time and saved version. Checkout and receipts will consume these settings in Phase 2.

Keep historical money fields in whole KES. Define explicit integer minor-unit fields for new monetary records that need cents and convert deliberately at the boundary. Use the shared Nairobi date helpers for period boundaries and dated references.

## Original delivery phases

| Phase | Status | Scope / exit check |
| --- | --- | --- |
| 1. Foundation, branding & schema | Foundation scaffolded | Next.js setup, HUHI tokens, persistence model, authentication and seeded demo environment. The initial boss/worker entry points and boss-only summary APIs are in place. |
| 2. POS & cancellation | Implemented in source | Responsive counter/phone POS, client search/registration, refill/outright cart, line and draft cancellation, atomic cash checkout and worker delivery history. |
| 3. Daraja M-Pesa | Sandbox flow implemented in source | Kenyan phone normalization, Daraja STK initiation, idempotent callbacks, status/query fallback, cancellation and local sandbox success/cancel controls. No production collection is enabled until HUHI chooses its live shortcode. |
| 4. Inventory, analytics & reports | Implemented in source | Boss-only SKU price editing with change history, supplier restock, audited counts, brand manager, timeframe dashboard and Q4/yearly CSV and print reports. |
| 5. Field UAT & production | Readiness prepared; UAT/go-live pending | Docker/SQLite persistence setup, database health endpoint and field checklist are ready. Live Daraja collection still requires HUHI's confirmed shortcode and settlement route. |

### Phase 2 endpoints

- `GET/POST /api/clients`: search and register clients; Kenyan numbers normalize to `254...` and duplicate numbers return a conflict.
- `POST /api/sales/checkout`: accepts a client and order lines. Prices come from the catalog, full stock is checked and decremented conditionally, refill sales add empty shells, and the completed sale plus movement ledger are written in one transaction.
- `GET /api/sales/mine`: returns only the signed-in worker’s deliveries.

The cash sale path remains available alongside M-Pesa checkout.

### Phase 3 sandbox payment flow

- With no Daraja credentials and `DARAJA_ENV="sandbox"`, M-Pesa checkout creates a local pending order. The **Simulate customer PIN success** and **Simulate customer cancellation** buttons exercise the same settlement/cancellation logic without sending a phone prompt or moving money.
- To call Daraja sandbox, set the sandbox app's consumer key/secret, shortcode, passkey, and a publicly reachable HTTPS `DARAJA_CALLBACK_URL`. The default environment remains sandbox. Never point local testing at production credentials.
- A sandbox payment is simulated and does not settle real HUHI funds. The local simulator doesn't send a handset prompt. A Daraja sandbox request uses sandbox credentials and a sandbox shortcode; whether a handset prompt can be shown depends on the test MSISDN supported by the Daraja app. A real STK collection requires a live HUHI Paybill/Till shortcode and Safaricom production approval; the customer phone is the payer's prompt destination, not the merchant's settlement destination.
- `POST /api/mpesa/callback` is idempotent by CheckoutRequestID. `GET /api/sales/[id]/status` checks status and queries Daraja after 30 seconds if a callback is delayed. Only a confirmed success updates stock.
- Pending STK quantities are tracked in `GasProduct.reservedQty`; the physical `fullQty` and `emptyQty` balances change only after a successful result. Failed or cancelled orders release their reservation.
- Routes: `POST /api/mpesa/stkpush`, `POST /api/mpesa/callback`, `POST /api/mpesa/sandbox/simulate`, `GET /api/sales/[id]/status`, and `POST /api/sales/[id]/cancel`.

## Security and domain notes

- Monetary amounts are whole KES values. Phone numbers are stored in Kenyan international form (`2547...` / `2541...`).
- Completed transactions and stock movements must be written in a database transaction. A pending or failed STK sale must never decrement stock.
- Protect every boss API and page on the server; hiding navigation is not authorization.
- Configure Daraja credentials and an HTTPS callback URL only for Phase 3/production. Keep secrets out of source control.

## Phase 5 deployment readiness

- `Dockerfile` and `compose.yaml` run one Next.js instance with a durable Docker volume for `/data/huhi.db`; SQLite production needs persistent storage and backups. The app should stay single-instance while SQLite is the database. [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [Prisma SQLite](https://docs.prisma.io/docs/orm/core-concepts/supported-databases/sqlite)
- `/api/health` returns application/database readiness. `PHASE5_UAT.md` is the field walkthrough and the remaining live-payment gate.
- Before starting Compose, set `SESSION_SECRET` in the shell. Compose keeps `DARAJA_ENV=sandbox`; live collection is intentionally disabled in the app until HUHI's merchant setup is approved.
- The `db:migrate` and `db:deploy` scripts set `RUST_LOG=info` for the Prisma SQLite schema engine workaround in this environment.

## Installable app (PWA)

- The `feature/installable-pwa` branch adds the HUHI app manifest, install icons, and a short branded opening animation. Supported browsers can install it from their browser menu and open it in a standalone window.
- The app still connects to the central server for login, sales, and stock. Keep using HTTPS in deployment; offline sales and local phone databases are not enabled.
