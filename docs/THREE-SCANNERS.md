# Three scanners, one paper portfolio

Start the demo from the local dashboard, or run `npm run fleet`. Run one cycle with `npm run fleet:once`. The computer and process must stay running. This update does not enable live execution.

The spot and futures scouts rotate through BTC, ETH, XRP, DOGE, LTC, ADA, AVAX, DOT and BCH, checking up to three eligible markets each per cycle. Eligibility requires supported exchange metadata and at least 1 million USDT daily turnover. Futures uses 1× notional collateral and can simulate longs or shorts. Solana discovery and SOL entries are disabled. The third scanner checks up to three MEXC-listed meme or momentum markets across both venues: SHIB, PEPE, FLOKI, BABYDOGE, TURBO, MEME, LINK, UNI, AAVE, ATOM, NEAR, SUI, ARB, OP and INJ. Watchlist membership is not a claim of investment quality or safety.

All three submit candidates to one executor and SQLite ledger. They do not each receive a separate $5. There is a maximum of three open positions and no duplicate underlying asset across venues. Paper cash may move between simulated spot and futures wallets; no actual transfer or withdrawal endpoint is available.

## Decisions and protection

The exchange scouts use 21 completed 15-minute candles, SMA9/SMA21, four-candle momentum, spread and turnover. The deterministic score has a 70/100 cutoff. Evidence is visible beside each candidate. DeepSeek is commentary only and does not generate orders. A score is a rule-based ranking, not a probability of profit.

Allocations use current equity and preserve existing settings. At 1%, a $5 portfolio allows only $0.05 per entry, which usually fails exchange minimums. The bot must skip; it cannot increase leverage or size to force trades. Profits may increase subsequent sizing. The daily allowance remains 10% of the day's baseline, in Africa/Lagos, and does not expand with same-day profits. Shared planned stop exposure plus estimated costs must fit the remaining allowance.

Initial stops are 6%. At +6%, stops tighten to estimated break-even including costs. After a 12% gain, a 6% trailing stop activates and never loosens. New entries also have a configurable fixed TP, default 24% (0 disables it). These defaults are not validated optimal thresholds. Trend reversals also exit; these are additional paper strategy rules compared with the quoted memecoin prompt's stop-only exits. Daily locks and pending partial exits block new entries. Stops are checked on cycles, with at least 60 seconds between cycles, not exchange-hosted guarantees. Gaps, illiquidity and polling can exceed any loss threshold. See [phone recovery and monitoring](PHONE-RECOVERY.md).

## DexScreener and missing evidence

The opportunity scanner compares DexScreener liquidity, volume, buy/sell counts and price against MEXC when exchange metadata supplies a unique EVM contract address. It checks Ethereum, BSC and Base and displays the highest-liquidity exact-address match. Chain identity is not independently certified, so this is context only; it does not alter entry scores or authorize trades. Missing DEX data remains labelled unavailable. All paper entries still require fresh MEXC candles, order books, metadata and the shared risk controller.

The archived Solana implementation remains in source but is not called. Its missing authority, LP, holder, developer and bundle checks still prevent entries if evaluated independently. Whale identity, holder growth and smart-wallet identification are not implemented; book size or buy counts do not prove whale activity. This does not implement the complete quoted six-agent memecoin system or on-chain swap execution.

## Paper accuracy and readiness

Fills walk observed order-book depth, round exchange quantities, allow partial fills, estimate metadata taker fees and add 0.05% adverse slippage. Funding uses the last observed funding rate; missing settlement coverage blocks further risk. No complete liquidation, latency or queue model is present. Ledger tests validate bookkeeping; they do not prove profitability. There is no honest fixed time at which paper testing automatically makes this strategy ready.

Live remains blocked pending authenticated execution/reconciliation, reliable protective orders, full account coverage, real funding/fee validation, restart and failure recovery, and reviewed out-of-sample paper evidence. The existing readiness panel lists unfinished gates. No live button is enabled by a profitable paper run alone.

Official data references: [MEXC spot](https://www.mexc.com/api-docs/spot-v3/market-data-endpoints), [MEXC futures](https://www.mexc.com/api-docs/futures/market-endpoints), [DexScreener](https://docs.dexscreener.com/api/reference). These public market requests require no trading keys.
