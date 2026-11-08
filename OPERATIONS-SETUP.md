# External alerts and private recovery

All connections below are optional and disabled until configured in Railway Variables.
Do not put recipient addresses, credentials, backup URLs, private snapshots or encryption keys in Git.
The app remains paper-only. No withdrawal/transfer permission is needed.

## Email alerts

The initial delivery adapter uses https://resend.com/docs/api-reference/emails/send-email.
Create an account and authorize a sender. A test sender may restrict recipients; use the
provider's verified sender instructions for your account. Configure in Railway:

```
ALERT_EMAIL_API_KEY=<email provider API key>
ALERT_EMAIL_FROM=<authorized sender>
ALERT_EMAIL_TO=<your alert recipient>
```

The next maintenance cycle sends the current health state. Changed alerts and recovery
are emailed; unchanged accepted messages are suppressed. Failed sends retry after five
minutes with an idempotency key. “Accepted” means provider acceptance, not confirmed inbox
delivery. Messages contain operational status, not balances, keys or backup attachments.
Check spam and verify a real message before relying on this connection.

## Independent outage monitoring

Create an HTTPS monitor in an independent uptime service for:
`https://northwest.up.railway.app/readyz`

Expect HTTP 200. Alert after repeated failures (for example two checks a minute apart).
Configure the alert recipient in that service and test its notification delivery.
This is required to detect a completely offline Railway host; the app cannot email while
it has no network. `/healthz` only checks the web process; `/readyz` also checks worker
health, open-position monitoring and accounting uncertainty. An intentionally stopped,
flat demo is not an outage. It does not certify profitability or live-trading readiness.

Optional dead-man heartbeat: create a private GET ping URL at a monitoring service,
set its expected interval to 1 minute with at least 5 minutes of grace, and configure
`MONITOR_PING_URL` in Railway. It is pinged only while operational checks are healthy.
The dashboard can show the last accepted ping, but cannot verify that the external
service has notification rules enabled. Never use the app's own URL as the ping URL.

## Encrypted off-server backup

The adapter requires a PRIVATE HTTPS object endpoint supporting both PUT and GET at the
same URL, optionally with a bearer token. This is not a generic S3 signing adapter:
ordinary S3 credentials or a PUT-only presigned URL will not work. Choose storage first;
do not assume Railway's attached volume is off-server storage. Enable object versioning
or provider retention so a failed overwrite does not remove the previous good backup.

Configure:
```
BACKUP_REMOTE_URL=<private HTTPS object URL>
BACKUP_REMOTE_TOKEN=<optional scoped bearer token>
BACKUP_ENCRYPTION_KEY=<32 random bytes encoded as base64>
```

Generate the encryption key on a trusted computer with:
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`
Keep a second copy in your password manager, separate from Railway. Losing it makes
encrypted backups unrecoverable. Do not rotate it without keeping the old key for old copies.

Daily snapshots are restore-tested locally, compressed and encrypted using AES-256-GCM.
Upload is followed by download, hash comparison and authenticated decryption. Failed
delivery remains visibly failed. The newest local verified snapshot is retried hourly.
Three local snapshots are kept; sampled order books are limited to 20,000 records.
The cloud backup contains private history and chat, not a trained model or credentials.
Local snapshots remain unencrypted and must stay on private storage.

Download your encrypted object from your storage provider. Set BACKUP_ENCRYPTION_KEY
locally and run:
`node dist/unpack-backup.js downloaded.mxb NEW-private-directory`
This verifies hashes and SQLite integrity and extracts only into a new directory.
It does not replace running data. Stop the old worker before migrating the verified
database/settings to the destination. Preserve the destination's own access key and API
credentials; start only one authoritative worker. Test this recovery before relying on it.

## Market evidence limits

Spot uses MEXC's documented protobuf top-20 snapshots:
https://www.mexc.com/api-docs/spot-v3/websocket-market-streams/partial-book-depth-streams
Schema fields: https://github.com/mexcdevelop/websocket-proto
Only watched markets stream, at most six per venue. Stale/crossed/malformed messages
are rejected, reconnects clear cached books, and REST remains the fallback. Candles and
funding still need fresh REST evidence. There is no millisecond execution guarantee.
Books are sampled at most once per coin per 10 seconds. Gaps and books before installation
remain unknown. Recording top-20 depth cannot prove historical fills or queue priority.

Exact liquidation costs remain unverified. Public mark prices and tiers support a
conservative simulation guard, not an exchange liquidation engine. Account risk limits
require authenticated View Order Details permission:
https://www.mexc.com/api-docs/futures/account-and-trading-endpoints/get-risk-limits
Account fee schedules, liquidation charges and execution evidence must be validated
before calling liquidation costs exact or enabling real trading.
