# HUHI Energy POS V2.1 release and field acceptance

This record describes the SQLite release. Use the [Render and PostgreSQL guide](deploy/RENDER.md) for current deployments and database cutover. Set `HUHI_TEST_DATABASE_URL` to a PostgreSQL test database when using the current release suite.

## Release verification

With Node.js 24 and the lockfile dependencies installed, generate the Prisma client, build the production bundle, and run the automated release suite.

```sh
npm ci
npm run db:generate
npm run build -- --webpack
npm run test:release
```

The suite starts a loopback production server, applies the migrations to a temporary database, and provisions fictional staff. It intercepts recovery email. Use staging for hands-on acceptance and reserve the live database for client-approved records.

| Check | Local result |
| --- | --- |
| Production build and TypeScript validation | Passed on Node.js 24 |
| Repository lint | Passed |
| Automated release suite | 10 passed, 0 failed |
| Existing SQLite snapshot and restore | Passed integrity and foreign key checks. Row counts matched for users, sales, sale lines, payments, stock movements, deposits, sessions and migration history. The restored copy had no pending migrations. |
| Running local app | Login and schema health both returned HTTP 200 |
| Docker rehearsal | Compose configuration passed and the Linux application compiled. The container boot and restored-volume check remain pending after Docker Desktop reported storage I/O errors and its engine stopped responding. The image now grants write access only to SQLite data and the runtime cache. |

The release suite covers worker and owner authorization, live-account provisioning, both Paybill confirmation sources, mixed-size discounts, checkout retries, concurrent stock changes, deposits and cash carried through closing, stock and cash variance approvals, historic prices and costs, report and Excel totals, branded assets, Nairobi date boundaries, and password recovery with mock delivery.

## Production configuration

1. Choose the host and public HTTPS origin. Run one application instance with the durable Compose volume mounted at `/data`. The application port binds to host loopback so a host reverse proxy can terminate TLS. Keep the application port private and forward public requests through the proxy. Set `HUHI_HTTP_PORT` if the host already uses port 3000.
2. Supply a unique `SESSION_SECRET` of at least 32 characters and set `APP_URL` to the HTTPS origin. Store production values outside the repository. To enable password reset email, configure a verified Resend sender with `RESEND_API_KEY` and `RESET_MAIL_FROM`. Configure the proxy to overwrite forwarded client IP data for recovery rate limits.
3. For an existing deployment, take a verified pre-release snapshot. Run `docker compose --env-file .env.production up -d --build --wait`. The container checks its production settings and applies migrations before starting. Check `/api/health` through the public origin. Expect HTTP 200 and `database: connected` once the migrations and business settings are present.
4. Provision named Boss and Worker accounts on a fresh database. Pass each approved initial password from a private secret file or secret store over standard input. The command creates a new account and rejects duplicate email or phone numbers. Compose disables demo login and the seed rejects production execution.

```sh
docker compose --env-file .env.production exec -T huhi-pos npm run staff:provision -- BOSS "HUHI Owner" owner@example.com 0711000001 < /secure/owner-password
docker compose --env-file .env.production exec -T huhi-pos npm run staff:provision -- WORKER "HUHI Attendant" worker@example.com 0711000002 < /secure/worker-password
```

5. Set receipt business information, merchant Paybill and account, and the separate worker deposit destination in **Boss → Settings**. Enter approved prices and costs, configure the catalogue, and take a physical opening count. For a deployment with existing data, review active users, prices, stock, and any outstanding legacy STK reservations before cutover.

## SQLite backup and recovery

- Take an online snapshot before each release and on the agreed backup schedule. Keep independently stored, encrypted copies and verify a restore periodically. The backup and restore commands check SQLite integrity and foreign keys and require a new destination filename.
- Retain the exact release version and deployment configuration alongside the backup, storing secrets separately. Pause writes for rollback and agree which post-backup transactions must be reconciled before switching databases.

```sh
docker compose --env-file .env.production exec -T huhi-pos npm run db:snapshot -- backup /data/pre-release.db
docker compose --env-file .env.production cp huhi-pos:/data/pre-release.db ./pre-release.db
docker compose --env-file .env.production stop huhi-pos
docker compose --env-file .env.production run --rm --no-deps huhi-pos npm run db:snapshot -- restore /data/pre-release.db /data/huhi-recovery.db
```

After the restored copy is verified, set `HUHI_DATABASE_URL=file:/data/huhi-recovery.db` in the production environment and start Compose again with the approved release. Check health, sign-in, representative receipts, stock and cash balances before resuming work. The original database remains available in the volume.

## Business workflow and controls

- **Cash and deposits.** Checkout saves the amount due, cash tendered and change. A cashier records partial or multiple deposits to the approved destination with their unique references. The owner verifies or disputes deposits and can void a disputed deposit. Cash carries across day close, and deposits never increase sales revenue.
- **Manual Paybill.** The worker confirms the amount and records the transaction reference shown on the business receiving phone or presented by the customer. Customer-side confirmation remains in the owner’s reconciliation queue until verified against the business record. Sale and deposit references share duplicate protection. This workflow uses no STK Push.
- **Discounts and inventory.** The owner alone sets the per-kilogram discount and approves requests. The recorded approval is bound to the worker, customer and order. Checkout uses an approval once and stores the discount, original price and unit cost per line. Full cylinders, actual returned shells, supplier movements and approved count adjustments are tracked separately.
- **Reporting.** Net sales reflect approved discounts and linked cash refunds. Gross profit uses the cost saved on sold units. Operating profit subtracts recorded operating expenses. Historical missing costs leave affected profit figures unavailable, and sample costs are labeled. The business report, Excel workbook, closing report and sales receipts use the original HUHI emblem from the existing assets.
- **Reused foundation.** The V2.1 release extends the existing Next.js and Prisma SQLite app, role-based session and catalogue, POS and branded PWA, stock movement and count ledgers, and receipt and report interfaces. SQLite migrations preserve completed historical sales and stock records.

## Field acceptance and go-live

- [ ] HUHI confirms refill and outright prices, unit costs, opening counts, receipt details, and any separate invoice requirements.
- [ ] HUHI confirms the merchant Paybill, receiving-phone access, cash deposit destination, authorized refunds and cash variance process.
- [ ] Install HUHI POS on the Boss’s Android phone from the approved HTTPS address. Verify home-screen launch and sign-in before repeating the walkthrough on the Worker’s Android phone. Test browser access on laptops and tablets.
- [ ] Worker completes a cash sale with change, a partial deposit and a manual Paybill sale in staging. Boss verifies the deposit and reconciles the customer-confirmed Paybill payment.
- [ ] Boss approves a discount and a stock variance. Worker completes a counted day close and Boss checks carried cash and the A4 closing report.
- [ ] Boss checks dashboard ranges and export totals, then confirms a branded receipt and business report on the intended printer.
- [ ] Send a real password reset to an approved test mailbox and complete the reset on a target device.
- [ ] Verify the hosted health endpoint, persistent volume and an off-host backup restore. Record who owns backups and the recovery procedure.
- [ ] Business owner signs off on the field results, open issues and launch window before live use.

## Change inventory

Phase 8 updates `Dockerfile`, `compose.yaml`, `.dockerignore`, `.gitignore`, `package.json`, `prisma/seed.ts`, `src/app/api/health/route.ts`, `README.md` and `PHASE5_UAT.md`. It adds this guide, `scripts/check-production.mjs`, `scripts/provision-staff.ts`, `scripts/sqlite-snapshot.mjs`, `tests/release.test.mjs`, and `tests/mock-mail.mjs`.

The earlier V2.1 implementation is recorded in Git. Run `git diff --name-status dd2e72b` for the complete tracked change list from the pre-V2.1 baseline, and `git ls-files --others --exclude-standard` to include any new files in an uncommitted release worktree.
