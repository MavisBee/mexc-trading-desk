# Running while your computer is off

The app needs a separate, always-on Linux VPS with internet access. Your own computer and browser may be off for days; the VPS must remain powered on and connected. DeepSeek is an optional analysis API, not hosting. An exchange or network outage still blocks fresh entries. This release is paper-only.

## What is prepared

For this build, a Basic DigitalOcean Droplet with Ubuntu LTS and 1 GB RAM ($6/month as checked November 1, 2026) is a starting point; 2 GB ($12/month) gives more room for builds and growth. Backups and taxes may cost extra. This cost is independent of trading capital and may exceed a small account's returns. Use [Create a Droplet](https://docs.digitalocean.com/products/droplets/how-to/create/) and verify [current pricing](https://www.digitalocean.com/pricing/droplets) before purchase. Choose SSH-key authentication and a region permitted for your exchange account. No paid purchase has been made.

Vercel Functions have bounded execution time. Vercel's newer Daemons can run continuously, but their current beta uses ephemeral storage and does not support persistent storage. This SQLite-based app should not be deployed unchanged there: it first needs durable database storage and distributed single-owner execution. See [Vercel Daemons](https://vercel.com/docs/daemons). A VPS preserves the existing single-host design.

`mexc-desk.service` runs the dashboard and its three managed paper workers at boot. systemd restarts the dashboard after process failure. The dashboard restarts an unexpectedly exited worker after 30 seconds. Start/Stop choice is persisted: pressing Stop prevents automatic resumption, including after reboot. To resume, press Start. This is process recovery, not a guarantee against server outages, corrupt storage or missed stops. Review Activity and freshness after any interruption.

By default the dashboard listens only on 127.0.0.1. For this VPS setup, keep that default and use a private SSH tunnel; do not open port 4317 publicly. The explicit HTTPS proxy configuration for Railway is documented in [Railway and Oracle setup](RAILWAY-AND-ORACLE.md). Never put access keys in URLs sent to others.

## Deployment checklist for the selected server

Use a Linux host with systemd, Node.js 24+, persistent disk and outbound HTTPS to MEXC and DexScreener. Confirm the provider location is permitted by your MEXC account and applicable service restrictions. Server pricing and availability depend on the selected provider; no server has been purchased or provisioned.

1. Create a dedicated unprivileged `mexcdesk` user. Put the reviewed private repository in `/opt/mexc-trading-desk`. Keep code owned by the administrator and grant `mexcdesk` write access only to `data` and `logs`.
2. Install dependencies using `npm ci`, run `npm run check` and `npm run build`. Confirm `/usr/bin/node --version` is 24 or later (adjust the unit's path if needed).
3. Paper scanning needs no API secrets. If enabling read-only MEXC balances or optional DeepSeek notes, install the `.env` file separately with mode 0600, owned by `mexcdesk`. Never commit it. Keep `BOT_DRY_RUN=true`.
4. Stop the local demo before migrating. Copy a consistent SQLite backup and runtime settings to the server's `data` directory. Do not copy a live database file without its WAL or use two active hosts as one portfolio. Do not copy process-lock files or the local dashboard key; the server generates its own key. Keep an encrypted backup before migration. Never put account data in GitHub.
5. Copy `docs/mexc-desk.service` to `/etc/systemd/system/mexc-desk.service`. Run `sudo systemctl daemon-reload`, then `sudo systemctl enable --now mexc-desk`.
6. Verify `systemctl status mexc-desk` and `journalctl -u mexc-desk`. Check scan timestamps advance, then test a reboot and verify the persisted portfolio and desired Start/Stop state.
7. Set up encrypted off-server backups and external uptime alerts before relying on unattended operation. Email delivery is not configured; it needs a recipient and delivery credentials. A process on a failed host cannot alert you about its own complete outage.

## Open the private dashboard from a computer

The dashboard validates port 4317 in its Host and Origin headers. Forward that same port through SSH:

```
ssh -N -L 4317:127.0.0.1:4317 your-user@your-server
```

Stop the local dashboard first to free that port, then open `http://127.0.0.1:4317`. Read the server's `data/dashboard-access.key` through your trusted SSH session and enter it in the login form. Do not paste the key into chat. Closing the SSH tunnel disconnects your dashboard, not the server's workers.

## Calendar

The P&L calendar groups recorded fleet events by Africa/Lagos day and retains a view of the last 400 days. Equity change includes marked open positions and simulated costs. Realized results allocate entry fees and funding to closing fills. Costs are not subtracted again from equity change. Days without observations display a dash. Gaps are labelled, and no fabricated midnight prices are inserted. This is paper performance, not real account P&L.

Reference: [systemd service restart behavior](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html).
