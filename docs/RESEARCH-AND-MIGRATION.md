# Forward evaluation and portable memory

The What-if journal is a separate research ledger inside data/bot.sqlite. It records fresh sampled candidates, including rejected candidates, prospectively. It never fabricates yesterday's missing entries. For each market and completed candle it records a long comparison, and for futures also a short comparison, at 15 minutes, one hour and four hours. The record includes score, reasons, trend category and whether the paper bot actually entered. Duplicate scans and restarts do not create duplicate experiments.

Entry uses the observed ask for long or bid for short; exit uses the opposite quote. The first subsequent scan quote at/after the target, no more than five minutes late, supplies the comparison. The exact observation time is saved. Without a timely quote the outcome is unknown, not zero. Scanning is sampled and rotating, so coverage is incomplete. Independent market requests are not added; portfolio protection remains ahead of research.

Gross quote change and an estimate after metadata fees and 0.10% round-trip adverse slippage are shown as percentages of entry notional at 1x. These are NOT executable profit estimates: minimum sizes, depth, funding, leverage/liquidation and intervening stop/TP/trailing paths are not modeled. A price can recover after crossing a stop; do not treat a positive horizon result as a winning trade. Spot comparisons are long only. There is no portfolio allocation to these hypothetical records, and their gains must never be added together as portfolio returns. Overlapping long/short/horizon samples are correlated.

The previous and latest 24-hour entry windows are grouped by venue, side, horizon and observed SMA trend. This makes changes visible, without claiming that regime classification predicts future returns. Pending and missing cases remain visible to avoid reporting only favorable outcomes. The evaluation version is forward-quotes-v1. Material changes to this evaluation method require a new version and separate comparison; old records remain.

## Learning boundaries

This is persistent evidence collection, not self-training. It can support future versioned strategy experiments, replay with adequate price-path data, and out-of-sample evaluation across changing conditions. No automatic strategy promotion is implemented. A model must not relax daily loss rules, increase leverage, remove stops or enable withdrawals to improve a backtest. Actual paper stop, TP, break-even and trailing rules remain in the existing execution simulator. Counterfactuals cannot make live readiness pass. No real withdrawals, transfers or orders are added by this release.

## Move Windows -> Redmi -> cloud without losing history

The private SQLite database holds trading history, open paper positions, risk state, decision deduplication, research records and saved chat. settings.json holds runtime overrides. These are the bot's recorded state; there is no trained model checkpoint today.

Run from the project folder:

```bash
npm run memory:export
```

This creates data/private-exports/<timestamp-id>/ containing a consistent SQLite backup, effective settings.json and manifest.json with SHA-256 hashes. SQLite's backup API is used so pending WAL data is included correctly. The export checks database integrity. API credentials and the dashboard login key are not copied as files. The database can contain private balances and chat, including anything you previously typed: treat it as sensitive. The export is NOT encrypted and must not be committed to Git, even in a private repository.

An online export is a point-in-time backup, not continuous sync. For final migration:

1. Prepare the destination using the same source revision and pass npm run check.
2. Stop the old scanner and supervisor, wait for them to exit, then make a final export. Do not change settings during export. Keep the source folder as rollback backup.
3. Transfer the export privately, e.g. encrypted transport or a trusted USB connection. Verify each file against the manifest before opening it. Do not send the export through chat.
4. Stop all destination processes. Back up any existing destination data. Restore bot.sqlite and settings.json into its data folder; use a fresh destination data folder rather than combining it with old SQLite WAL/SHM files. Do not merge independently modified ledgers.
5. Configure API credentials locally on the destination. Start the dashboard, which generates a new local access key. The exported database deliberately has fleetDesiredRunning=false, so restoring it does not start competing workers.
6. Verify equity, positions, stops, settings, history and research counts. Then explicitly Start demo. The old host stays stopped. A migration gap is recorded; no missing fills or stop outcomes are invented.

GitHub is the code distribution channel. Changes made here reach Android after publishing and pulling the checked code. The private database needs separate backups. Do not put .env, database files or raw chat in Git. A future automated backup service should encrypt before upload with the decryption key stored separately. That service, two-way sync and remote device access are NOT installed by this release.

Always have one authoritative running host. Other devices should view that host's dashboard through authenticated private access. A phone and cloud instance both trading from independent copies is not synchronization and can duplicate actions. If a future trained model is added, its versioned checkpoint, feature definitions and evaluation provenance must be included in a reviewed migration format before deployment.
