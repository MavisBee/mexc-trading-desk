# Northstar trading desk

The launcher now signs you in using a local access key. Sessions expire after eight hours; reopen the launcher-created data/Open Trading Desk.url if needed. The **Run demo** action tests a synthetic spot/futures loss scenario with fees and restart persistence. This does not place exchange demo or real orders. See docs/START-HERE.md for current transfer scope.

Double-click **Start Trading Desk.cmd** to build and open http://127.0.0.1:4317 in your browser, without Codex. Keep its terminal open. Alternatively run `npm.cmd run dashboard`.

The dashboard separates real MEXC balance snapshots from paper equity. Refresh balances, start/stop the paper loop, run one tick, inspect activity, or request a paid DeepSeek analysis. Analysis requires an observation less than two minutes old.

Editable settings: paper cap (maximum 5 USDT), entry allocation, polling interval, DEX chain and token address. The daily cutoff stays at 10%. Keys and live-trading controls are not exposed. Stop the paper bot before changing settings. Run only one paper process at a time; do not run a separate CLI alongside the dashboard.

This release is local to the Windows computer. The responsive interface fits small screens, but iPhone access still needs an authenticated HTTPS or private-network connection. Do not expose port 4317 publicly. The server validates Host and Origin and requires a random session token for writes.

DexScreener needs no API key. A TON-network USDT deposit does not imply that BTC_USDT should use TON USDT as an analysis signal. A correct on-chain identity must correspond to the traded asset.

Live execution and whole-account loss enforcement remain incomplete. The 10% cutoff currently applies to paper trading only.
