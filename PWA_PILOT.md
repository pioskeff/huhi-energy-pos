# HUHI Energy POS Android HTTPS pilot

## Host setup

1. Use a pilot hostname such as `pos-pilot.example.com` and one Docker host with persistent disk. Point DNS at the host. Allow public TCP ports 80 and 443 to reach Caddy. Keep DNS in DNS-only mode during this setup.
2. Keep pilot data separate. Use a fresh Compose project and its SQLite volume with approved test accounts, dummy customers, and sample inventory. In a private `.env.pilot` file, set `APP_URL` to the pilot HTTPS origin and set a unique `SESSION_SECRET`. The pilot uses the same production sign-in and migrations as a live deployment.
3. From the project on the host, start the application and its HTTPS proxy. Caddy manages certificates and HTTP redirects. The Compose project keeps SQLite and Caddy certificate storage on persistent volumes. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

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
| 5 | Hosting | Restart the pilot application and verify health and a retained test receipt. Verify an off-host SQLite snapshot restores into a separate database before sign-off. |

Record the hostname, release commit, device and browser versions, test receipt numbers, and any blockers. Move to the rollout phase after the Boss approves the pilot results.
