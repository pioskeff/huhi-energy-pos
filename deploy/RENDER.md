# Deploy HUHI POS to Render

The Render Blueprint runs Next.js as a Node web service and provisions PostgreSQL in the same region. The web service uses the database's internal connection string and Render's HTTPS address. Demo login is disabled. The free PostgreSQL instance expires after 30 days. [Render free plan limits](https://render.com/docs/free)

## Create the service

1. Push the reviewed PostgreSQL changes to your private GitHub repository.
2. In Render, choose **New → Blueprint**, connect the repository, and select the branch containing `render.yaml`. Review the web service and database and apply the Blueprint. [Render Blueprint setup](https://render.com/docs/infrastructure-as-code)
3. Open the web service's Deploys tab. The first start applies the PostgreSQL migration and checks the HTTPS origin and the generated session secret. Open `/api/health` on your Render URL and confirm that it returns `{"status":"ok","database":"connected"}`.
4. The Blueprint starts with external database access disabled. For the one-time account setup or data import below, add only your workstation's public IP under the database's **Networking** settings. Copy the **external** connection string from the Connect menu. Remove your IP entry when finished. Render uses the internal database connection at runtime. [Render PostgreSQL connections](https://render.com/docs/postgresql-creating-connecting)

## Import an existing SQLite backup

For a test with sample data, use the fresh PostgreSQL database and provision pilot accounts in the next section. To transfer real records into an approved destination, pause sales, take a fresh snapshot of the database that actually handled the sales, and keep a separate copy for rollback. If the live SQLite database is hosted, take the snapshot on its host.

On the original SQLite host, run the snapshot command with that database's SQLite URL. This local PowerShell example uses `prisma/dev.db`.

```powershell
$env:DATABASE_URL = 'file:./dev.db'
npm run db:snapshot -- backup "backups/huhi-cutover-$(Get-Date -Format 'yyyyMMdd-HHmmss').db"
Remove-Item Env:DATABASE_URL
```

On the workstation, put the PostgreSQL external URL in the ignored local `.env` as `DATABASE_URL`. Render's external URL may already include connection options. Retain them and use TLS as documented by Render. Keep the URL out of chat and Git.

```powershell
npm ci
npm run db:generate
npm run db:deploy
npm run db:import-sqlite -- "backups/REPLACE-WITH-YOUR-VERIFIED-BACKUP.db"
```

Import into a freshly migrated PostgreSQL database before provisioning users or entering transactions. The script imports all application tables, including staff password hashes, sales, and stock history. It keeps PostgreSQL's own migration history. It verifies row counts before committing and aborts if the destination already holds application data. After the import, use the existing staff credentials and check historical receipts, stock, cash balances, and reports before resuming sales.

## Set up a fresh pilot instead

With `.env` pointing at the fresh PostgreSQL database, run `npm ci`, `npm run db:generate`, and `npm run db:deploy` first. Then run the following PowerShell commands, replacing the sample emails, names, and phones with separate pilot account details. Enter a different strong password for each account. The prompt hides the password.

```powershell
$huhiPassword = Read-Host 'Owner password' -AsSecureString
([System.Net.NetworkCredential]::new('', $huhiPassword).Password) |
  npm run staff:provision -- BOSS "HUHI Pilot Owner" boss@example.com 0700000001
Remove-Variable huhiPassword

$huhiPassword = Read-Host 'Worker password' -AsSecureString
([System.Net.NetworkCredential]::new('', $huhiPassword).Password) |
  npm run staff:provision -- WORKER "HUHI Pilot Worker" worker@example.com 0700000002
Remove-Variable huhiPassword
```

On the Render URL, sign in on a laptop as Owner and on Android as Worker. Set a pilot price and add stock, then record a cash sale and check the receipt and owner report. In Android Chrome, install HUHI POS from the browser menu and check that it opens at the same URL. For password reset emails, set `RESEND_API_KEY` and `RESET_MAIL_FROM` in the Render dashboard.

## Backup and rollback

After switching to PostgreSQL, export an independent PostgreSQL backup before the pilot expires. Use a PostgreSQL 17 or newer client and authentication configured outside the command history. To create and inspect a custom-format backup, use `pg_dump --format=custom --file=huhi-postgresql.dump` and `pg_restore --list huhi-postgresql.dump`. Verify recovery by restoring into a separate empty database and checking the app against it. [PostgreSQL backup documentation](https://www.postgresql.org/docs/17/backup-dump.html)

For a rollback before accepting any PostgreSQL sales, use the last SQLite application revision and restore the verified snapshot to a separate SQLite file. Point that revision's `DATABASE_URL` to the restored file. If PostgreSQL has already accepted records, pause writes and preserve a PostgreSQL backup before deciding how to reconcile those records.
