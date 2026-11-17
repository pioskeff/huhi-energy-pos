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

Demo accounts (local only): `boss@huhi.local` / `BossDemo2026!` and `worker@huhi.local` / `WorkerDemo2026!`. The sign-in page also has one-tap demo buttons. Change these credentials before sharing the environment. Never use demo credentials or the SQLite development database in production.

## Delivery phases

| Phase | Status | Scope / exit check |
| --- | --- | --- |
| 1. Foundation, branding & schema | Foundation scaffolded | Next.js setup, HUHI tokens, persistence model, authentication and seeded demo environment. The initial boss/worker entry points and boss-only summary APIs are in place. |
| 2. POS & cancellation | Implemented in source | Responsive counter/phone POS, client search/registration, refill/outright cart, line and draft cancellation, atomic cash checkout and worker delivery history. |
| 3. Daraja M-Pesa | Next | Phone normalization, STK initiation, idempotent callbacks, status/query fallback and sandbox simulator. Only successful payments should settle stock. |
| 4. Inventory, analytics & reports | Pending | Supplier restock, audited counts, brand manager, timeframe dashboard and Q4/yearly exports. |
| 5. Field UAT & production | Pending | Production deployment, credentials/callback setup, live test and opening stock audit. |

### Phase 2 endpoints

- `GET/POST /api/clients`: search and register clients; Kenyan numbers normalize to `254...` and duplicate numbers return a conflict.
- `POST /api/sales/checkout`: accepts a client and order lines. Prices come from the catalog, full stock is checked and decremented conditionally, refill sales add empty shells, and the completed sale plus movement ledger are written in one transaction.
- `GET /api/sales/mine`: returns only the signed-in worker’s deliveries.

Cash sale is the payment path in this phase. M-Pesa STK checkout and cancellation of an unpaid payment request are Phase 3 work.

## Security and domain notes

- Monetary amounts are whole KES values. Phone numbers are stored in Kenyan international form (`2547...` / `2541...`).
- Completed transactions and stock movements must be written in a database transaction. A pending or failed STK sale must never decrement stock.
- Protect every boss API and page on the server; hiding navigation is not authorization.
- Configure Daraja credentials and an HTTPS callback URL only for Phase 3/production. Keep secrets out of source control.
