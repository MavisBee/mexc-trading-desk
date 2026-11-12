# AI and maintainer handover

Updated 12 November 2026. Read this before older setup documents, some of which describe earlier prototypes. Verify code and deployment state rather than treating this document as proof of a running service.

## Purpose and safety boundary

This is a MEXC spot/futures **paper trading and research** desk with three scanners. It is not an enabled real-money execution service. Live-start requests remain rejected. Do not enable live trading merely because keys exist, tests pass or paper results look profitable. Withdrawals and transfers are prohibited. Never publish .env, data/, private exports, logs or authenticated launcher URLs.

Main demo: at most four entries per Lagos day, not a quota; zero is valid. Three concurrent positions, cash reserve and 10% day-start equity loss controls remain independent of AI recommendations. Futures research supports qualified leverage from 1x to 5x; spot is 1x. Separate four-versus-eight-entry research does not change the main cap. Fees and funding affect trading results; AI and hosting bills are separate. Stops and loss gates do not guarantee a maximum realized loss.

DeepSeek reviews evidenced candidates; deterministic code validates the answer and risk limits. Learning means recording outcomes, comparing policies and testing proposals, not continuously retraining a model or granting it authority to relax safeguards. Missing data must stay unknown. Candle replay can be ambiguous when entry and exit levels occur in the same candle.

## Navigation for the next developer

- src/dashboard.ts: authenticated HTTP API, page-specific state, worker supervision.
- src/fleet-run.ts and src/fleet/: scanners, persisted demo portfolio and decisions.
- src/storage.ts: SQLite persistence; src/calendar.ts: P&L calendar.
- src/operations.ts: maintenance scheduling, backup verification and operational status.
- src/storage-health.ts: application directory size and actual disk headroom.
- src/storage-maintenance.ts: equity/decision compaction, evidence budgets, growth estimates.
- src/decision-summary.ts: daily repeated-decision counters.
- src/research/retention.ts: raw replay expiry while preserving reports.
- src/process-lock.ts: single-worker ownership; complete lock records published atomically.
- src/desk-view.ts and web/app.js: activity pagination and lazy page loading.
- tests/: safety, recovery, strategy, storage and accounting regression tests.

## Storage policy implemented in this update

Cleanup is deterministic maintenance, not an AI deciding which losing evidence to erase. A verified backup no older than 26 hours is required for these compactions/expirations.

| Category | Policy |
|---|---|
| Repeated decisions | Compact daily count with first/last timestamps; changed reasons remain separate |
| Detailed decision events | After 7 days, summarize by coin/side/reasons/condition; max 100 rows per maintenance pass |
| Equity samples | Older than 7 days compact into UTC-hour first/last/min/max, sample count and gap flag; max 24 hours per batch |
| Replay candle inputs | 7 days/latest 500 runs (100 under pressure); 256 MB raw payload budget; max 25 runs per maintenance pass. Replay reports stay available after candles expire |
| Observed books | 7 days, 64 MB payload budget, max 250 records per maintenance pass |
| Exact engine inputs | 7 days, 128 MB payload budget, max 250 records per maintenance pass |
| Verified local backups | Normally keep two; keep one after successful verification when backup directory exceeds 1.5 GB |

Raw inputs expiring means exact replay of those inputs is no longer possible. Reports, strategy outcomes, executed trades, fees and funding are retained. Calendar compaction has an equivalence regression test. Old detailed activity becomes summaries rather than individual rows.

Maintenance runs with the dashboard; bounded raw-evidence cleanup is attempted each minute, while equity compaction is hourly. No manual delete is needed once this version is deployed and backup eligibility passes. Storage health pauses bulky research at 4 GB or inadequate free disk space. The app tracks up to 168 hourly size samples; daily net growth and days remaining need 24 hours and are estimates only.

These are payload budgets, not hard caps on SQLite file size or the whole Railway volume. SQLite reuses deleted pages; do not run an unplanned VACUUM on a nearly full live volume. Trade accounting, daily summaries, compacted decisions and strategy outcome summaries are intentionally retained, so the database can still grow slowly. Historical failed exports or abandoned restore files are not comprehensively auto-deleted. One backup can itself exceed its budget. Never promise indefinite operation below 5 GB; monitor and export/archive safely when necessary.

## Dashboard changes

The browser requests state for the active page. Heavy research/calendar reports load on their pages; default /api/state remains compatible with existing clients. Activity is paginated in groups of 50, with filters applying to the current page. Offset pagination may shift as new events arrive. Polling is every five seconds and skips hidden browser tabs. Some shared overview calculations remain; this is not a full performance rewrite.

## Run and validate

Node.js 24+ is required. From the project directory:

    npm ci --ignore-scripts
    npm run build
    npm test
    node --check web/app.js

Use existing dashboard startup configuration; do not launch a second fleet worker alongside its supervisor. Local Windows launcher is Start Trading Desk.cmd. Railway uses the repository deployment configuration and a persistent volume mounted at /app/data. Environment variables are configured privately in Railway, never committed.

SQLite WAL is authoritative: use the application's verified backup/export workflow. Copying only an actively written bot.sqlite can lose recent records. Stop duplicate writers before migration; restore into a disposable location and validate before replacing production state. Keep an off-server backup: same-volume copies do not survive volume loss.

## Last verified cloud facts and recovery

Public app: https://northwest.up.railway.app/ . The Railway volume was verified as 5 GB. The last observed storage total was approximately 594 MB, including about 413 MB of verified backups; these are historical measurements, not current claims.

The previous demo startup failure was an empty paper-bot.lock left after storage exhaustion. After confirming no fleet process existed, that empty file was renamed for diagnosis; automatic restart produced a fresh heartbeat and completed monitoring. A subsequent published fix atomically writes complete lock records. Never remove a valid or ambiguous lock while a worker may exist. Earlier full-volume startup indexing was removed; do not reintroduce expensive unconditional migrations without headroom checks.

This storage update must still be checked on Railway after deployment: successful build, fresh fleet heartbeat, backup verification, cleanup timestamps, working calendar/activity and /readyz. /healthz alone only proves the web process responds. Source publication does not prove cloud rollout or cleanup completion.

## Remaining work / do not claim complete

- Production exchange order submission, duplicate-safe recovery, account reconciliation and confirmed exchange-hosted protection must pass live acceptance before enabling real money. Existing coordinator tests and read-only evidence are not live acceptance.
- Exact liquidation costs/account-specific maintenance tiers remain incompletely verified.
- External email delivery, independent uptime monitoring and off-server backup delivery require private configuration and verification.
- Daily decision summaries and report histories have no comprehensive archival cap yet. Add measured, evidence-preserving long-term archival rather than deleting losing results.
- Test page-specific UI in the deployed browser; add stable cursor pagination if activity shifts are problematic.
- Never reset the portfolio or delete bot.sqlite to fix a display or lock issue.

## How to continue safely

Inspect existing files and current branch head first. Implement bounded changes, run build/tests/JS syntax checks, and publish only source/docs/tests through an explicit allowlist. Record the commit and distinguish local verification from cloud verification. Keep this handover current whenever behavior, limits or operational state changes.

Validation for this update: TypeScript build, frontend JavaScript syntax check and all 154 tests passed locally. Cloud rollout and cleanup execution have not been verified for this update.


## Adaptive exit comparison — 10 November 2026

New src/research/exit-study.ts automatically receives the cap study's refreshed, AI-approved candidates. Separate persisted baseline/adaptive portfolios use 1x leverage, 20% allocation/reserve and four daily entries. The existing main demo and its open positions retain their prior exits. The comparison is exposed on the research replay page.

Baseline has 6% stop, cost-aware break-even at 6%, trailing activation at 12%, 24% target and trend reversal. Adaptive has no fixed TP or trend-reversal exit. Initial distance is three standard deviations of the last 30 log close returns, floored at 2%; entries requiring over 12% are rejected. This is a close-return volatility proxy, NOT ATR. Break-even starts at one initial distance and trailing at two; the trailing distance remains the entry-calibrated distance. Stops only tighten. These are initial experimental parameters, not optimized settings or AI discretionary price levels.

Wider stops constrain notional to the same planned cash-risk envelope. Both arms retain daily risk, funding, position count, book-fill and minimum-order checks. Observations absent for over 120 seconds invalidate comparison evidence and block new entries; remaining positions continue monitoring. Invalidated cohorts currently require explicit review before a new cohort is started; no silent reset or automatic promotion. Existing cap-study candidate nomination creates selection bias. This compares complete exit packages, so results cannot isolate the causal effect of a single threshold. Post-exit recovery studies and unseen historical evaluation of this new package remain future work.

Files: src/fleet/adaptive-exit.ts, src/fleet/portfolio.ts, src/fleet/types.ts, src/research/exit-study.ts, cap-study hooks, dashboard API/UI and tests/adaptive-exit.test.ts. Live trading stays disabled. This deployment does not remove protective stops or turn the 10% daily gate into a guaranteed maximum loss.

## Required SL/TP follow-up

Supersedes the preceding no-fixed-target experiment for NEW fleet entries. Adaptive research now sets TP at three initial stop distances; the distance still comes from close-return volatility, with cost-aware break-even and monotonic trailing stops. Main/baseline entries retain the existing target policy; a legacy zero target setting now falls back to 24% so new fleet entries always carry SL and TP. This is not yet a universal refactor of every historical what-if/replay engine.

Existing positions are not silently rewritten. Exit-study version 2 prevents pooling the old no-target cohort with the new target cohort: old open positions continue monitoring with new entries blocked, and the old cohort is archived once flat on a subsequent approved-candidate cycle. Main demo adaptive promotion is still not enabled. The 3R target is an experimental rule, not an optimized or guaranteed profitable choice.

Readiness still explicitly returns ready:false; several exchange acceptance/reconciliation/protection checks remain unfinished. The dedicated UI button is disabled, not a functioning manual live switch. Future live activation requires completed engineering, verified checks and the owner's explicit approval. Do not remove readiness blockers merely to expose an enabled button.

## Railway funding reconciliation incident — 12 November 2026

Read-only inspection found the production paper portfolio flat (0 positions), marked uncertain, with 30 closed trades and estimated funding around -0.00311289 USDT. State `fundingRecovery` reported `status=blocked`, `reason=Incomplete funding schedule`. This was the reason new paper entries were blocked; it was not a user-set daily trade limit. The dashboard showed scanner heartbeat about 54 seconds old, public MEXC and DexScreener responding, three remaining daily entry slots, and candidate score/cooldown rejections. A separate disconnection then made later dashboard values stale.

An initial fix tried accepting a cadence transition using adjacent `collectCycle` values. That could not solve this incident: MEXC's documented **historical** funding response has `settleTime` and `fundingRate`, but does not include `collectCycle`. Requiring it made every real historical row fail validation. The current correction uses strictly increasing settlement timestamps, validates plausible 1–8 hour spacing over only the trade's exposure window and its neighboring records, and follows the endpoint's `totalPage` metadata (bounded to 100 pages) until the trade start is covered. It still requires full start/end coverage and settlement candles, and does not clear an actual data gap.

The portfolio now saves a reason when a missing/late funding schedule makes it uncertain. The operations API and dashboard show a specific recovery failure when available; new entries remain paused until reconciliation actually succeeds. Recovery is flat-paper-only and retries at five-minute intervals. A successful recovery applies a paper estimate from historical rates and settlement-minute candle opens, so it can adjust paper P&L; it is not an actual exchange debit or actual fill record.

Latest validation: TypeScript build passed; all 160 tests passed, including history rows without `collectCycle` and multipage recovery. Railway now shows `Fix recurring funding reconciliation block` as ACTIVE and successful. A read-only SQLite check on the running instance returned `fundingRecovery.status=reconciled`, `settlements=29`, and `fleetDesiredRunning=true`; the heartbeat value was current at the time of inspection. This confirms the recurrent funding-recovery lock cleared in the deployed instance. It does not guarantee an immediate market entry: fresh data, an eligible candidate, the DeepSeek advisory and all daily-risk/cash/position checks still determine whether a paper trade can be opened. Real-money trading remains disabled.

The dashboard app could not be authenticated for an end-to-end live read from the separate browser tab, and the Railway console disconnected during a second portfolio-state query. Do not claim the full entry gate has passed without checking the current operations alerts, including any other blockers. If this happens again, inspect `fundingRecovery.reason` and `portfolio.uncertainReason`; this correction exposes the specific cause and retries without manually clearing the ledger.

Mobile table presentation was updated after the funding fix: primary tables with detail dialogs render as labeled cards under 640px; other comparison tables retain a horizontal scroll area. Run `node --check web/app.js` and the project tests after UI changes.


## Seven-day retention and dashboard abort handling — 12 November 2026

The signed-in Railway overview was observed with the demo worker running, heartbeat 3 seconds old, zero open positions, 30 closed demo trades, and no current operational alerts. Displayed portfolio value was 4.7547 USDT against the 5 USDT paper seed; this is simulated performance. The current dashboard connection had failed and displayed “The user aborted a request.” Railway showed the API/dashboard maintenance banner. The same overview reported 746.5 MB / 5 GB used, 434.7 MB backups, 46.8 MB/day estimated net growth, and no raw replay inputs removed in its last batch. These are observations at that check, not a guarantee of future service.

The browser state poll had a 10-second deadline and printed the raw exception. It now allows 20 seconds and presents a clear timeout/interruption message while automatically retrying. This does not change scanner logic. The abort can still occur if the browser, network or API response is interrupted; it means the displayed snapshot may be stale, not that a trade was executed or that the worker stopped. Check the heartbeat timestamp and market-data status.

All eligible disposable raw research evidence now has a seven-day age limit: replay candle inputs, sampled order books and exact deterministic engine snapshots. Detailed scanner decisions older than seven days are compressed into durable coin/side/reason/condition counts. Replay reports, execution ledger events (entries, closes, fees and funding), closed outcomes, active portfolio state and learned-policy summaries are retained. Cleanup remains bounded and requires a successful verified backup less than 26 hours old; it does not run if backup safety cannot be established. Freed SQLite pages are reusable but may not reduce the visible volume immediately. This preserves summarized experience, not the ability to reproduce every expired replay byte-for-byte.

Validation and cloud status for this retention/abort change must be checked before claiming it is active. Source edits alone do not update Railway.
