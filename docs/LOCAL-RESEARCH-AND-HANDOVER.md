# Local research and developer handover

## Daily use without a subscription

This Node.js application is independent of ChatGPT/Codex. Its scanners, selected-trade simulation, SQLite journal, calendars and dashboard do not call ChatGPT or require a ChatGPT subscription. Ask the desk and optional analysis use the separately billed DeepSeek API. A different coding assistant can maintain the TypeScript project; no runtime migration is required just to change coding assistants.

On Windows, open `Start Trading Desk.cmd` from this project folder after turning on the laptop. The launcher sets the correct working directory, builds and opens the dashboard. Open `http://127.0.0.1:4317/#research`. If the scanner was running when the server closed, its persisted desired-running flag starts it again when the server launches. If you pressed Stop, press Start demo again. Opening a browser tab alone cannot start an absent server. Do not launch a second worker manually alongside the dashboard worker.

Closing a browser tab does not stop the server. Sleeping, shutting down, or losing internet prevents observations. Three or four hours per day is useful session research, not a 24-hour simulation. It takes longer to collect completed outcomes, and a session-only sample may be biased. Time spent running is not proof of learning or profitability.

## Selected-trend-v1

`src/selected-tickets.ts` is the selected-trade research engine. A complete scan is rescored deterministically using the existing strategy (trend, momentum, spread, turnover, futures funding evidence and score >=70), sorted by score then market ID then worker. Maximum three setups per Africa/Lagos day across all scanners; one setup per coin per day, no concurrent opposite or cross-venue duplicate. Zero qualifying setups is valid. No scores are probabilities, and this threshold has not been calibrated for profitability.

Each ticket is an independent $5, 1x research experiment, not an allocation of the shared $5 portfolio. Its cash movements must not be added to account or demo equity. Fees, quantity steps, minimum/maximum sizes and observed order-book depth are checked. Price fills include 0.05% adverse slippage. Queue position, latency, liquidation and continuous intratick ordering are not modeled.

States: waiting -> open -> closed; waiting can expire, and either waiting/open can become interrupted with unknown outcome. Entry waits for another 0.1% directional move from selection; expires after 30 minutes, 1% adverse invalidation, failed revalidation, or more than 0.3% beyond the trigger. The selecting quote never counts as an entry fill. SL is 6% from the simulated fill. TP1 +6% and TP2 +12% are milestones only: no partial sales. TP1 tightens estimated break-even, TP2 activates a 6% trail. TP3 +18%, a stop, or a four-hour time exit closes the whole position at an observed depth-based simulated fill. Tightened stops apply prospectively.

The dedicated monitor includes selected setups even if the scanner has rotated away. Five seconds is a scheduling target, not a guarantee: requests can delay it. After over two minutes without a validated observation, remaining outcome is unknown. Nothing is filled retroactively. Existing fees/events remain saved; unknown results are excluded from completed-trade metrics. A futures funding settlement boundary ends evaluation as incomplete because this research version does not model funding. This is a deliberate limitation to resolve before interpreting futures results as live evidence.

The old `scenario_tickets` table remains archived; its pending tickets no longer receive updates. Background forward-price comparisons remain separate. Versioned selected tickets live in `selected_tickets`; runtime coverage lives in `research_runtime`. The calendar uses Lagos dates, assigns a completed trade's whole net P&L to the exit day, and separately lists observed daily cash movements. Do not add the two. Missing observations are not zero-return days. TP/SL counts describe events, not necessarily wins/losses (a tightened stop can close profitably).

Weekly comparisons group by selection time, not exit time. They include only complete selected outcomes in net P&L and disclose interrupted and active counts. They do not automatically change rules, retrain a model, or establish readiness. A large interrupted share can bias apparent performance.

## Storage, updates and migration

Keep `data/bot.sqlite` and `data/settings.json`. Never delete or reset them to update code. Use `npm run memory:export` for a consistent SQLite snapshot rather than copying a running SQLite file without its WAL. Private exports contain personal records and are not encrypted. Store them securely outside Git. Keep `.env`, `data/dashboard-access.key`, database exports, logs and account data out of Git and AI chat attachments. Source is backed up in the private GitHub repository; research history is not automatically synced there.

On Android, use `cd ~/mexc-trading-desk`, stop the old server, save a memory export, then update the repository, install matching dependencies and build. Preserve local data and secrets. Run only one authoritative host. Moving to cloud requires a final stopped-host snapshot and separate credential setup; do not merge two independently trading ledgers.

## Handover to another coding assistant

Read this document, README.md, SECURITY.md, src/readiness.ts, src/selected-tickets.ts, src/fleet-run.ts and tests/selected-tickets.test.ts first. Run `npm ci`, `npm run check`, and `npm run build` with Node.js 24 or later. Do not send secrets to any assistant. Source and these documents are enough for a code handover; full chat history is optional, and private financial records are unnecessary.

Non-negotiable user requirements: no withdrawals; no real transfers; shared 10% daily loss policy; no automatic transition to real money. Live execution remains disabled. Protect stored research and distinguish paper, independent research, and actual account data. Do not claim the three scanners are self-training AI models. DeepSeek provides optional commentary, not authority to change risk limits or execute orders.

Before live trading, implement and validate exchange execution, idempotency, reconciliation, supported exchange-held protection, stale-feed recovery, accurate fee/funding handling and sufficient unseen-data evidence. No email readiness notification or cloud deployment exists yet. There is no guaranteed training deadline or profitability.
