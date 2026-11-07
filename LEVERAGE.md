# Paper leverage: 1x to 5x

Real execution remains disabled. Existing positions keep their entry leverage (legacy records mean 1x). Spot and independent what-if tickets remain unleveraged.

The fleet defaults to 1x. Futures research compares every supported integer level up to 5x. Development selects a level before the chronological holdout is evaluated. Promotion requires at least three non-overlapping datasets within 14 days and 30 holdout trades, consistent leverage and exit selection, complete funding history, positive holdout results exceeding the 1x study baseline, drawdown at most 5%, and no ambiguous candles or margin-guard exits. Up to ten independent datasets are considered. Policies expire after 24 hours and must match the configured exit target. Conflicting or stale evidence falls back to 1x for NEW positions; existing positions do not change leverage.

Above 1x, entry margin is at most 20% of current equity. Planned stop exposure including estimated trading costs is capped at 3% of current equity, and all open positions must still fit the remaining shared 10% day-start allowance. At least 20% of equity remains cash. Four entries per Lagos day and three simultaneous positions remain unchanged. These are planning limits, not guaranteed maximum losses during gaps.

Margin = entry notional / leverage. Entry and exit fees, funding and P&L use full position quantity, not margin. Partial exits release proportional margin. Losses are not forgiven if prices gap beyond margin; a negative futures wallet blocks further entries pending reconciliation. Ledger events and P&L details record leverage, entry margin and notional separately.

The paper margin guard uses the larger of 5% notional or the market's published maintenance margin rate, plus estimated exit costs and funding. It is a conservative stress boundary, NOT an actual MEXC liquidation price. It does not implement exchange mark-price liquidation, tiered risk limits, liquidation fees or insurance-fund mechanics. Exchange-native protective orders are not implemented.

The leverage study uses a simplified SMA/momentum strategy, a 20% maximum margin envelope and 3% planned entry risk at every tested level, historical funding rates with candle-open settlement estimates, current size rules, and adverse fill slippage. It is not an exact historical replay of scanner scores, AI reviews, order books or shared multi-market allocation. The main pre-existing strategy table remains 1x without historical funding; use the separately labelled leverage comparison for funded results. No performance or readiness is guaranteed.

See MEXC contract metadata: https://www.mexc.com/api-docs/futures/market-endpoints/get-contract-info
