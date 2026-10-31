# Start your local trading desk

Open the project folder and double-click **Start Trading Desk.cmd**. It builds the app and opens an authenticated local browser session. Keep the terminal open. Node.js 24 or later is required. On a fresh download, first run npm.cmd install --ignore-scripts and configure .env locally.

Use **Run demo** for a synthetic spot/futures stress test, **Run one paper tick** for a public-market observation, and **Refresh MEXC balances** for read-only account data. The synthetic test includes assumed fees, slippage, funding, pending-order cancellation, both market exits and a persisted daily lock. It is not connected to MEXC's website demo account. npm.cmd run demo runs it from a terminal.

The ongoing paper strategy trades one simulated futures long using SMA9/SMA21. It does not yet scan all markets or choose between live spot and futures. DeepSeek is advisory and can still make mistakes. DexScreener public analysis needs no key.

Future policy: allow only USDT transfers between your own SPOT and FUTURES wallets. This is one shared portfolio, not two separate budgets. The isolated transfer simulation tests allowed destinations, available funds and unchanged total equity. It is not yet integrated with order settlement. Do not enable transfer-write on the key yet: the current release intentionally rejects it. MEXC requires SPOT_TRANSFER_WRITE for POST /api/v3/capital/transfer. https://www.mexc.com/api-docs/spot-v3/wallet-endpoints/user-universal-transfer

Live execution remains disabled because complete portfolio/cashflow reconciliation, production order handling and wallet routing are unfinished. The 10% threshold is tested in simulation; gaps and execution costs can exceed it. Small balances can fail exchange minimum order sizes and must be skipped. No profit guarantee is possible.

Settings and history persist in data/. API keys stay in .env. Neither is published to GitHub. See SECURITY.md for protections and limits. iPhone access still requires a secure connection setup; this release runs only on this computer.
