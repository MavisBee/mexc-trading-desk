# Start your local trading desk

## Dashboard pages

- Overview: demo value, recorded equity history, gain/loss, open position details, current decision, market notes, actual DexScreener status, separately labeled real balances and live-readiness blockers.
- Activity: changed decisions and executed demo entries/exits. Repeated price checks remain in the database but do not crowd the feed. Filter to trades only or decisions only. Synthetic stress-test results are excluded from portfolio growth.
- Settings: growth-based allocation, optional fixed cap, polling interval and token mapping. Default equity sizing ignores the old 5 USDT cap, but retains your allocation percentage. At 1% allocation, 5 USDT allows a 0.05 USDT entry and 10 USDT allows 0.10 USDT. Exchange minimums may still prevent trades.

The loss allowance is 10% of each day's first observed equity (Africa/Lagos), not a trailing high-watermark limit. A 5 USDT daily baseline has a 0.50 USDT allowance even if equity grows intraday. A later day beginning at 10 USDT has a 1 USDT allowance. No maximum-loss guarantee is possible.

Local URL: http://127.0.0.1:4317 . This address works on the computer running the app, not on your iPhone. Sign in using the launcher or data/Open Trading Desk.url; never share that shortcut because it contains the local access key.

In File Explorer, paste this installation path into the address bar:
C:\Users\User1\Documents\Codex\2026-10-29\files-pasted-by-the-user-good\outputs\mexc-future-agent

Click **Start continuous demo** to evaluate actual market observations repeatedly without Codex. Keep the app terminal open and the computer awake with Internet access. Activity shows holds/skips as well as simulated entries/exits; no trade is forced merely to create activity. This continuous prototype excludes execution costs; the separate synthetic stress demo covers assumed fees/funding/slippage. Neither proves readiness or profitability.

The **Start real trading** control remains disabled and the server rejects live-start requests. The readiness list shows unfinished engineering as well as stale account checks. A passed unit test or a funded wallet cannot remove these blockers. Funding advice is withheld until available balances, positions and risk are reconciled. The tested suggestion calculator supports both wallet directions, but a verified live funding feed is not integrated yet. No money movement is currently recommended.

Open the project folder and double-click **Start Trading Desk.cmd**. It builds the app and opens an authenticated local browser session. Keep the terminal open. Node.js 24 or later is required. On a fresh download, first run npm.cmd install --ignore-scripts and configure .env locally.

Use **Run demo** for a synthetic spot/futures stress test, **Run one paper tick** for a public-market observation, and **Refresh MEXC balances** for read-only account data. The synthetic test includes assumed fees, slippage, funding, pending-order cancellation, both market exits and a persisted daily lock. It is not connected to MEXC's website demo account. npm.cmd run demo runs it from a terminal.

The ongoing paper strategy trades one simulated futures long using SMA9/SMA21. It does not yet scan all markets or choose between live spot and futures. DeepSeek is advisory and can still make mistakes. DexScreener public analysis needs no key.

Future policy: allow only USDT transfers between your own SPOT and FUTURES wallets. This is one shared portfolio, not two separate budgets. The isolated transfer simulation tests allowed destinations, available funds and unchanged total equity. It is not yet integrated with order settlement. Do not enable transfer-write on the key yet: the current release intentionally rejects it. MEXC requires SPOT_TRANSFER_WRITE for POST /api/v3/capital/transfer. https://www.mexc.com/api-docs/spot-v3/wallet-endpoints/user-universal-transfer

Live execution remains disabled because complete portfolio/cashflow reconciliation, production order handling and wallet routing are unfinished. The 10% threshold is tested in simulation; gaps and execution costs can exceed it. Small balances can fail exchange minimum order sizes and must be skipped. No profit guarantee is possible.

Settings and history persist in data/. API keys stay in .env. Neither is published to GitHub. See SECURITY.md for protections and limits. iPhone access still requires a secure connection setup; this release runs only on this computer.
