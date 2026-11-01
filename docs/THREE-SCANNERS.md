# Three scanners, one paper portfolio

Start the demo from the local dashboard, or run `npm run fleet`. Run one cycle with `npm run fleet:once`. The computer and process must stay running. This update does not enable live execution.

The spot and futures scouts rotate through BTC, ETH, SOL, XRP, DOGE, LTC, ADA, AVAX, DOT and BCH, checking up to three eligible markets each per cycle. Eligibility requires supported exchange metadata and at least 1 million USDT daily turnover. Futures uses 1× notional collateral and can simulate longs or shorts. The Solana scout samples four recent DexScreener token profiles each cycle. Profiles are not an exhaustive stream of new launches.

All three submit candidates to one executor and SQLite ledger. They do not each receive a separate $5. There is a maximum of three open positions and no duplicate underlying asset across venues. Paper cash may move between simulated spot and futures wallets; no actual transfer or withdrawal endpoint is available.

## Decisions and protection

The exchange scouts use 21 completed 15-minute candles, SMA9/SMA21, four-candle momentum, spread and turnover. The deterministic score has a 70/100 cutoff. Evidence is visible beside each candidate. DeepSeek is commentary only and does not generate orders. A score is a rule-based ranking, not a probability of profit.

Allocations use current equity and preserve existing settings. At 1%, a $5 portfolio allows only $0.05 per entry, which usually fails exchange minimums. The bot must skip; it cannot increase leverage or size to force trades. Profits may increase subsequent sizing. The daily allowance remains 10% of the day's baseline, in Africa/Lagos, and does not expand with same-day profits. Shared planned stop exposure plus estimated costs must fit the remaining allowance.

Initial stops are 6%. After a 12% gain, a 6% trailing stop activates and never loosens. Trend reversals also exit; this is an additional paper strategy rule compared with the quoted memecoin prompt's stop-only exits. Daily locks and pending partial exits block new entries. Stops are checked on cycles, with at least 60 seconds between cycles, not exchange-hosted guarantees. Gaps, illiquidity and polling can exceed any loss threshold.

## DexScreener and missing evidence

The token scout checks exact Solana address, supported DEX, age 30 minutes–72 hours, market cap $300k–$20m, liquidity $40k, hourly volume $50k and hourly rise below 80%. It requires an exact exchange contract-address match, not a ticker match, before combining exchange candles with DEX data.

Token entries remain blocked: mint/freeze authority, LP lock/burn, holder concentration, developer holdings/history and bundled supply are not independently verified. DexScreener alone cannot establish those properties. Unique buyers, holder growth and smart-wallet identification are also not implemented. This does not implement the complete quoted six-agent memecoin system or on-chain swap execution.

## Paper accuracy and readiness

Fills walk observed order-book depth, round exchange quantities, allow partial fills, estimate metadata taker fees and add 0.05% adverse slippage. Funding uses the last observed funding rate; missing settlement coverage blocks further risk. No complete liquidation, latency or queue model is present. Ledger tests validate bookkeeping; they do not prove profitability. There is no honest fixed time at which paper testing automatically makes this strategy ready.

Live remains blocked pending authenticated execution/reconciliation, reliable protective orders, full account coverage, real funding/fee validation, restart and failure recovery, and reviewed out-of-sample paper evidence. The existing readiness panel lists unfinished gates. No live button is enabled by a profitable paper run alone.

Official data references: [MEXC spot](https://www.mexc.com/api-docs/spot-v3/market-data-endpoints), [MEXC futures](https://www.mexc.com/api-docs/futures/market-endpoints), [DexScreener](https://docs.dexscreener.com/api/reference). These public market requests require no trading keys.
