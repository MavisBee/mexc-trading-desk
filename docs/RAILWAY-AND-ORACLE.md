# Railway and Oracle deployment — paper trading desk

Updated November 4, 2026. The user reports a Railway deployment; its configuration and history migration still require verification. This release remains paper-only. Hosting does not unlock real orders. Use ONE active host for the authoritative research history; do not run competing copies and later merge SQLite files.

## Railway: settings in one place

1. New Project → Deploy from GitHub → grant access to the PRIVATE `MavisBee/mexc-trading-desk` repository. Select `main`. The repository root contains package.json and Dockerfile; leave Root Directory at `/`. Railway should use the Dockerfile. Do not add a separate worker service: the dashboard manages the scanners.
2. Attach a persistent volume to this service at **`/app/data`**, before collecting research. Start with 1 GB if your plan permits it and monitor growth. Without this volume, redeployments lose history and the login key. Keep one replica, one region. Disable Serverless/auto-sleep. Set restart policy to Always if available; otherwise On Failure with the permitted retry count and an external uptime alert.
3. Generate a public domain under Settings → Networking; target port **4317**. Add these service variables, replacing the example with YOUR generated domain (no trailing slash):

   ```text
   PORT=4317
   NODE_ENV=production
   BOT_DRY_RUN=true
   DESK_AUTOSTART=false
   DESK_PUBLIC_ORIGIN=https://YOUR-SERVICE.up.railway.app
   ```

   Leave build/start commands unset so Docker handles them. Add healthcheck path `/healthz`. This checks the web process only, not exchange connectivity or strategy readiness. Redeploy after setting the domain variable. The public URL must use HTTPS. Default local mode still binds only to loopback. Docker initializes volume ownership then runs Node as the unprivileged `node` user.
4. Public paper scanning does not need MEXC or DexScreener keys. DeepSeek credit is separate from hosting: set DEEPSEEK_API_KEY in Railway Variables for automatic candidate review and chat/notes. Without it, new demo portfolio entries fail closed; public scanning and protective monitoring continue. Keep exchange keys out initially; balance inspection can be configured separately with permissions and outbound IP restrictions checked. Never enable withdrawals/transfers.
5. On your computer install the Railway CLI, authenticate, and select the project/service:

   ```powershell
   npm install -g @railway/cli
   railway login
   railway link
   railway ssh
   ```

   Follow the CLI's SSH-key registration instructions. In the remote shell run `cat /app/data/dashboard-access.key`. Enter that key into your HTTPS dashboard. It is not your MEXC or DeepSeek key. Do not post it in chat or GitHub. If the file is missing, check deployment logs, volume path and whether maintenance mode is on.
6. Migrate history using the section below BEFORE pressing Start. Then press Start in the app. The saved Start/Stop preference survives restart; `DESK_AUTOSTART` only supplies the initial default when no preference exists. Verify timestamps advance, inspect failures in Activity, restart the service once and confirm history survives. A successful healthcheck alone is insufficient.

Your phone and laptop can be offline or powered off while Railway runs. Railway itself must have power/network and paid allowance. Your device needs internet only to view/control the desk. Hosting charges continue while you are offline. Hobby has a $5 minimum commitment including $5 usage; excess usage costs more. Configure billing alerts/limits before leaving it running. A hard spending limit can stop the service, so it trades off availability against cost.

## Preserve the existing history on Railway

Do not use GitHub for databases, keys, settings exports or logs. Code updates and private state migration are different operations.

1. In the OLD app press Stop, wait for the worker to stop, and keep settings unchanged. In its project directory run `npm run memory:export`. Save the printed export directory containing `bot.sqlite`, `settings.json`, `manifest.json`. This is a consistent snapshot, not a copy of a live WAL file. Keep a private backup; the export is not encrypted.
2. In Railway set `DESK_MAINTENANCE=true`, temporarily clear the healthcheck path, and redeploy. Logs must say **Maintenance mode: dashboard and scanners are stopped.** This keeps the container available for file transfer without a database writer. Do not replace a database while the dashboard is running.
3. Run `railway ssh`, then `mkdir -p /app/data/incoming`, then `exit`. From your computer use the registered SSH key to copy the three export files (replace both placeholders):

   ```powershell
   scp "EXPORT_FOLDER/bot.sqlite" "EXPORT_FOLDER/settings.json" "EXPORT_FOLDER/manifest.json" YOUR-SERVICE.up.railway.app@ssh.railway.com:/app/data/incoming/
   ```

4. In `railway ssh`, run `cd /app`, then this command. It checks hashes and database integrity, archives existing database/WAL/settings, and installs the snapshot. It refuses to proceed unless maintenance mode is enabled.

   ```sh
   node <<'NODE'
   const fs=require('node:fs'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
   if(process.env.DESK_MAINTENANCE!=='true')throw Error('Maintenance required');
   const dir='/app/data',src=dir+'/incoming';
   const manifest=JSON.parse(fs.readFileSync(src+'/manifest.json','utf8'));
   for(const f of ['bot.sqlite','settings.json'])if(crypto.createHash('sha256').update(fs.readFileSync(src+'/'+f)).digest('hex')!==manifest.hashes[f])throw Error('Hash mismatch: '+f);
   const db=new DatabaseSync(src+'/bot.sqlite',{readOnly:true});
   if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Invalid database');
   if(db.prepare('SELECT value FROM state WHERE id=?').get('fleetDesiredRunning')?.value!=='false')throw Error('Snapshot must be stopped');
   db.close();JSON.parse(fs.readFileSync(src+'/settings.json','utf8'));
   const archive=dir+'/before-import-'+Date.now();fs.mkdirSync(archive,{mode:0o700});
   for(const f of ['bot.sqlite','bot.sqlite-wal','bot.sqlite-shm','settings.json'])if(fs.existsSync(dir+'/'+f))fs.renameSync(dir+'/'+f,archive+'/'+f);
   for(const f of ['bot.sqlite','settings.json']){fs.copyFileSync(src+'/'+f,dir+'/'+f);fs.chmodSync(dir+'/'+f,0o600);}
   console.log('Snapshot installed. Keep the old host stopped.');
   NODE
   ```

5. Set `DESK_MAINTENANCE=false`, restore `/healthz`, redeploy. Sign in with Railway's key, verify old ticket dates and calendar, then Start. The old local bot remains stopped. An interrupted ticket stays unknown; historical review does not fabricate missed fills.
6. Enable volume backups and keep occasional private off-provider exports. GitHub redeployments preserve `/app/data`; deleting the volume does not. Do not roll code backwards across incompatible database migrations.

## Oracle: alternative, not a second active bot

1. Create an Always Free-eligible Ubuntu LTS VM in your home region. Prefer an available A1 shape with at least 2 GB RAM for builds, within your account's current free limits. Use the minimum eligible boot disk; the approximately 47 GB minimum is Oracle's VM requirement, not this bot's data requirement. Save the SSH private key privately. Restrict inbound SSH port 22 to your IP. Do not expose 4317. Keep outbound HTTPS allowed.
2. Connect from PowerShell: `ssh -i "PATH_TO_PRIVATE_KEY" ubuntu@SERVER_IP`. Install Git and Node.js 24 LTS using the official Node distribution for the VM's architecture; verify `node -v` and `npm -v`. Do not rely on Ubuntu's default Node package being recent enough. The service template expects `/usr/bin/node`; replace ExecStart's executable with the absolute path returned by `command -v node` if different. An installation under `/home/ubuntu` cannot be used with the template's ProtectHome rule; use a system-wide installation under `/usr/local` or `/usr`.
3. Authenticate GitHub using a read-only deploy key for this private repository. Do not embed access tokens in clone URLs. Run:

   ```sh
   sudo useradd --system --create-home --shell /usr/sbin/nologin mexcdesk
   git clone git@github.com:MavisBee/mexc-trading-desk.git ~/mexc-trading-desk
   cd ~/mexc-trading-desk
   npm ci
   npm run check
   npm run build
   sudo mkdir -p /opt/mexc-trading-desk
   sudo cp -a . /opt/mexc-trading-desk/
   sudo chown -R root:root /opt/mexc-trading-desk
   sudo mkdir -p /opt/mexc-trading-desk/data /opt/mexc-trading-desk/logs
   sudo chown mexcdesk:mexcdesk /opt/mexc-trading-desk/data /opt/mexc-trading-desk/logs
   sudo chmod 700 /opt/mexc-trading-desk/data /opt/mexc-trading-desk/logs
   ```

4. Before starting the service, export the stopped old host as above. From your computer `scp -i "PATH_TO_PRIVATE_KEY" "EXPORT_FOLDER/bot.sqlite" "EXPORT_FOLDER/settings.json" ubuntu@SERVER_IP:~/`. On the server install them:

   ```sh
   sudo install -o mexcdesk -g mexcdesk -m 600 ~/bot.sqlite /opt/mexc-trading-desk/data/bot.sqlite
   sudo install -o mexcdesk -g mexcdesk -m 600 ~/settings.json /opt/mexc-trading-desk/data/settings.json
   sudo cp /opt/mexc-trading-desk/docs/mexc-desk.service /etc/systemd/system/mexc-desk.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now mexc-desk
   sudo systemctl status mexc-desk
   sudo journalctl -u mexc-desk -n 50 --no-pager
   ```

   These initial-install commands must not overwrite an already running Oracle database. For later migration, stop `mexc-desk`, back up its data, verify the export manifest, and only then replace state.
5. Keep DESK_PUBLIC_ORIGIN unset on Oracle. Stop your laptop's local dashboard to free port 4317. From the laptop run:

   ```powershell
   ssh -i "PATH_TO_PRIVATE_KEY" -N -L 4317:127.0.0.1:4317 ubuntu@SERVER_IP
   ```

   Open `http://127.0.0.1:4317`. Read the remote access key via `sudo cat /opt/mexc-trading-desk/data/dashboard-access.key`, enter it privately, verify history, then Start. Closing this tunnel does not stop the server. Mobile access needs a private VPN/tunnel or a separately configured HTTPS proxy; Railway's HTTPS URL is simpler for that.
6. Restart: `sudo systemctl restart mexc-desk`. Logs: `sudo journalctl -u mexc-desk -f`. Stop: `sudo systemctl stop mexc-desk`. For code updates stop the service, export its database, update source/build, then restart; preserve data and `.env`. Maintain off-server backups. Oracle may have no available free capacity and may reclaim idle free instances; do not assume perpetual uptime or upgrade to paid resources without checking costs.

## Recovery and evidence limits

Saved history and pending state survive a restart on persistent disk. After a quote gap longer than two minutes, selected what-if tickets become interrupted/unknown. On later successful scanning, one interrupted ticket per cycle receives a bounded historical review: pages of up to 499 closed one-minute candles, with a saved cursor covering the missing interval. Failed retrieval retries after at least two minutes. Missing minutes are marked partial; longer gaps continue across cycles. The ticket modal shows the recovered range and possible level touches; boundary minutes and within-candle ordering remain uncertain. Complete candle coverage can produce a separate conditional paper reconstruction, including estimated entry, SL/TP, costs and P&L. Ambiguous ordering remains unresolved; this never changes the observed ledger or confirms a real fill. This is not complete tick-by-tick outage recovery or live exchange reconciliation.

New selections require fresh validated observations and all existing filters. The daily limit is **at most three**, shared by the scanners; zero is valid. A score is not a win probability. DeepSeek cannot override risk rules or supply made-up prices. Open paper portfolio positions use the existing safety checks; an outage review of selected research does not establish that a real position was protected. Live trading remains disabled pending implemented and verified exchange execution, native protective orders, reconciliation and sufficient evaluation evidence.

## Official references

- [Railway persistent volumes](https://docs.railway.com/volumes)
- [Railway SSH and file transfer](https://docs.railway.com/cli/ssh)
- [Railway billing](https://docs.railway.com/pricing/understanding-your-bill)
- [Railway healthchecks](https://docs.railway.com/deployments/healthchecks)
- [Oracle Always Free limits and reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Node.js downloads](https://nodejs.org/en/download)
