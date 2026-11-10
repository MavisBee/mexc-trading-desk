# MEXC paper trading bot

**Connection and exits update:** Public API loss/recovery history, startup monitoring gaps, signal expiry and paper SL/TP controls are available. [Phone recovery guide](docs/PHONE-RECOVERY.md) explains the limits. Android deployment is not installed or validated yet; live exchange protection is still unfinished.

**Current update:** Solana discovery is disabled. Three active workers cover established spot, established futures, and a listed meme/momentum watchlist across both venues. The latter uses exact MEXC EVM addresses for DEX context where available; chain identity and whale activity remain unverified. DEX context is not a safety certificate or an entry signal. Earlier Solana descriptions below are historical. The new P&L calendar and server deployment guide are in [Always-on setup](docs/ALWAYS-ON.md).


**Three-scanner update:** Dashboard Start demo now runs coordinated spot, futures and Solana token scouts with one paper ledger. See [scope, rules and limitations](docs/THREE-SCANNERS.md). Simulated fills include estimated fees, depth, slippage and funding. Token execution is blocked on missing independent safety evidence. Live remains disabled.

The current dashboard has separate Overview, Activity and Settings views. Demo sizing defaults to `RISK_SIZING_MODE=equity`: the allocation percentage scales with current equity, so the initial 5 USDT is not a permanent cap. The optional fixed mode applies `RISK_MAX_POSITION_USDT`. The daily allowance remains 10% of that day's first observed equity; intraday profits do not enlarge it. Older phase notes below mentioning a permanent 5 USDT cap are superseded.

**Current release:** Start with [the local app guide](docs/START-HERE.md) and [security controls](SECURITY.md). Authenticated dashboard, read-only balances, synthetic combined-market loss tests and isolated own-wallet transfer simulation are available. Real orders and real transfers remain disabled. Earlier phase notes below describe the original paper runner; the separate synthetic demo includes fees, slippage and funding. Future policy permits only own-wallet USDT spot/futures routing, never withdrawals or transfers to others.

First-stage implementation of the supplied brief, based on Signal-Execution-Labs/mexc-future-agent (MIT). This version runs on public MEXC data and cannot place real orders. No API credentials are needed or sent.

## Run on Windows

Open a terminal in this folder:

```powershell
npm.cmd install --ignore-scripts
npm.cmd run check
npm.cmd run smoke
npm.cmd run bot
```

The included .env is configured for BTC_USDT and paper trading. Ctrl+C stops the loop after the current tick. Smoke performs one tick and exits with an error on failure. Logs are written to logs/paper.jsonl. Keep this terminal running for continuous operation.

## Configuration

- BOT_DRY_RUN=true: required; false is rejected. Private requests and all writes are also blocked at the HTTP boundary.
- MEXC_SYMBOL=BTC_USDT: MEXC contract name.
- PAPER_EQUITY_USDT=5: simulated starting equity.
- RISK_MAX_POSITION_USDT=5: maximum entry notional in USDT, not margin.
- RISK_RISK_PERCENT=1: allocation percentage of paper equity, not a guaranteed maximum loss. Default allocation is 1% of $5 = $0.05, so exchange minimums will usually block entries; this is not the daily loss limit.
- BOT_POLL_INTERVAL_MS=5000: polling interval, minimum 1000 ms.
- BOT_STRATEGY=ma-cross: only supported strategy in this release.
- DEX_CHAIN_ID and DEX_TOKEN_ADDRESS: optional exact identity of the on-chain token corresponding to the selected futures contract. Both blank explicitly means technical-only mode. Set both to enable the DEX veto. Do not map BTC to an arbitrary wrapped token.

## Behavior

Uses completed 15-minute candles. Opens one simulated long when SMA9 > SMA21, following the brief's final decision rule; this is a trend condition, not a fresh-cross-only strategy. Closes on SMA9 < SMA21. It never opens shorts. Entries use the latest ticker price and MEXC contract size, minimum volume and volume step. A position prevents duplicate entries. An unaffordable minimum contract is skipped rather than rounded up.

DEX integration calls the documented token-pairs endpoint directly, avoiding a wrapper dependency. It selects the most liquid matching base-token pair and blocks entries when 24-hour volume exceeds five times liquidity. Configured but missing or failed DEX data also blocks entry. Successful responses are cached for 60 seconds. Exits are never vetoed by DEX.

Paper state, daily lock and event history now persist in data/bot.sqlite. The first observation of each Africa/Lagos calendar day establishes the baseline; this is not reconstructed midnight equity after downtime. Simulated fills are immediate at the ticker price and exclude fees, slippage, funding and liquidation. The entry cap does not cap unrealized losses or position value after price changes. This is a connectivity and logic prototype, not a profitability assessment.

## Scope and next phase

Order-book WebSockets, liquidation feeds, live portfolio reconciliation, live execution and deployment are not implemented in this phase, as requested in the brief. Legacy upstream modules remain for reference but the running bot uses bot/paper.ts; private endpoints are disabled globally. The supplied text's claim that work had already been completed was not evidence of a running installation.

API references:
- https://mexcdevelop.github.io/apidocs/contract_v1_en/
- https://docs.dexscreener.com/api/reference
- https://github.com/Signal-Execution-Labs/mexc-future-agent

Never commit credentials. Any future live implementation should use restricted API permissions and an IP allowlist, without withdrawal permission.

## Version 1.2 development status

Requires Node 24+ for built-in SQLite. Paper positions and daily cutoff persist across restarts. The fixed 10% daily cutoff uses paper marked equity and attempts a paper close at the observed price; it cannot guarantee a maximum loss. Paper simulation still excludes fees/funding/slippage. Run only one bot instance per database.

Run npm.cmd run analyze after a recent paper tick to request a paid DeepSeek summary. No automatic AI calls are made. The key must be entered locally in .env; default model is deepseek-flash. DeepSeek gets only five public market fields and has no trading tools. Its text may still be wrong and cannot drive orders. Each request is limited to 400 output tokens with no automatic retry.

Live combined spot/futures balances, live trading, withdrawal-permission verification are not implemented yet. Buying, selling and futures closes are authorized; withdrawals and transfers are prohibited. The 10% guard currently protects simulated equity only, not the real MEXC account. Missing midnight history and cash-flow reconciliation must be handled before live activation. See KEY-SETUP.md.

## Read-only account diagnostic

Run npm.cmd run doctor to verify key-level permissions and fetch spot/futures balances. This command cannot place orders. It saves sanitized results in SQLite and rejects unknown nonzero asset valuations. Futures equity already includes unrealized PnL and is counted once. Valuation is in USDT using direct spot quote prices, not guaranteed USD liquidation proceeds. This diagnostic does not yet cover Earn, margin or other products, reconcile external flows, or enforce the live daily cutoff. A zero API balance is not evidence that the paper $5 exists in the real account.

## Continuing development
Read [the current AI/maintainer handover](docs/AI-HANDOVER.md) before older setup notes. It covers storage retention, deployment verification, safety boundaries and unfinished work.

