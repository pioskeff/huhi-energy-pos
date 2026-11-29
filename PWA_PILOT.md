# HUHI Energy POS Android HTTPS pilot

For Render hosting, follow the [Render deployment guide](deploy/RENDER.md), then use the device checks below.

## Host setup

1. Use a pilot hostname such as `pos-pilot.example.com` and one Docker host with persistent disk. Point DNS at the host. Allow public TCP ports 80 and 443 to reach Caddy. Keep DNS in DNS-only mode during this setup.
2. Use a dedicated pilot PostgreSQL database with test accounts, dummy customers, and sample inventory. In a private `.env.pilot` file, set `HUHI_DATABASE_URL` to its connection string, `APP_URL` to the pilot HTTPS origin, and a unique `SESSION_SECRET`.
3. From the project on the host, start the application and its HTTPS proxy. Caddy manages certificates and HTTP redirects and stores certificates on a persistent volume. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

```sh
docker compose -p huhi-pilot --env-file .env.pilot -f compose.yaml -f compose.pilot.yaml up -d --build --wait
node scripts/check-pilot.mjs https://pos-pilot.example.com
```

4. Provision the named Boss and Worker accounts using the commands in [V2.1 release and field acceptance](PHASE8_RELEASE.md), with the same Compose project, files, and environment options as above. Set test catalogue prices and initial stock as Boss. Configure a verified reset sender only if password delivery is part of this pilot.

## Device acceptance

| Order | Device | Pass when |
| --- | --- | --- |
| 1 | Boss on Android Chrome | The pilot origin opens over HTTPS. Install HUHI POS, launch it from the home screen, and sign in. The dashboard, stock, and reports are available. |
| 2 | Worker on Android Chrome | Install and launch from the home screen, sign in, and record a test cash sale. Confirm the HUHI receipt and check that Boss reports show the same sale and stock change. Record a second test sale using an agreed dummy manual Paybill reference. |
| 3 | Worker on Android Chrome | Disable connectivity during checkout and verify the offline notice. Reconnect and test recovery with **Check sale status** after an interrupted checkout. The sale, receipt, and stock adjustment each appear once. |
| 4 | Laptop and tablet browsers | Open the same HTTPS URL. Verify role-based access, the shared test sale, receipt printing or PDF preview, and the Boss report. |
| 5 | Hosting | Restart the pilot application and verify health and a retained test receipt. Verify that a PostgreSQL backup stored off the host restores into a separate database. |

Record the hostname, release commit, device and browser versions, test receipt numbers, and any blockers. Move to the rollout phase after the Boss approves the pilot results.
