# Recovery, accounting and exchange acceptance

This release is paper-only. Simulated adapter tests do not certify live MEXC operation.

## Implemented and exercised

- Durable deterministic client order IDs and persisted intent before submission.
- Atomic claim prevents competing submission calls. Lost replies or a crash after the
  claim require lookup, never blind resubmission. Unknown outcomes block new intents.
- Partial quantities, cancellation races, stale or contradictory receipts and conflicting
  exchange identities are checked. Reopening the SQLite database retains recovery state.
- Exact fixed-precision decimal accounting for normalized exchange cash movements.
  Duplicate IDs are counted once; conflicting duplicate records roll back the whole batch.
  Spot fees paid in base/other currencies retain their asset; they are not silently treated
  as USDT. Cash movements are not automatically labelled realized profit.
- MEXC JSON numeric tokens retain their original decimal/64-bit identity strings. Signed
  order lookup and selected account reads are available through a GET-only allowlist.
- Pure reconciliation requires complete balance/position/order/fill/funding/cash-flow/
  protection coverage, exact expected quantities, no unknown order outcomes and a verified
  exchange-held stop covering the position without loosening its required stop.
- A reviewed futures isolated limit-entry protocol blueprint includes an attached mark-price
  stop. It does not submit. The production adapter rejects all writes before network access.
- An isolated recovery drill runs daily and is visible under Research / Replay. It uses
  an in-memory database and a fake exchange adapter, with no account credentials or money.

## Still blocked before real money

The live order sender, cancellation/protection lifecycle, exchange event-stream importer,
fully paginated account reconciliation and accepted account-specific SL/TP behavior still
need end-to-end integration and verification. The new coordinator is an execution foundation,
not a completed live trading service. No dashboard control can bypass this restriction.

MEXC account credentials/permissions and IP restriction must be checked on the hosting server.
Actual fills, fees, funding and transfers must be reconciled against an established baseline;
normalizers alone do not establish that coverage. Read-only transfers may be observed; the bot
cannot initiate withdrawals or transfers. Both spot and futures need supported protection.
The current documented spot new-order parameters do not establish attached stop-loss support;
do not assume the website's trading controls are available through the API.

Official protocol sources checked November 2026:
- https://www.mexc.com/api-docs/futures/account-and-trading-endpoints/place-order
- https://www.mexc.com/api-docs/futures/account-and-trading-endpoints/get-order-by-external-id
- https://www.mexc.com/api-docs/futures/account-and-trading-endpoints/get-take-profitstop-loss-order-list
- https://www.mexc.com/api-docs/spot-v3/spot-account-trade/query-order
- https://www.mexc.com/api-docs/spot-v3/spot-account-trade/account-trade-list
- https://www.mexc.com/api-docs/spot-v3/spot-account-trade/new-order

## Changing markets and reporting

Trading P&L excludes AI/hosting bills intentionally. Profit is green, loss red, break-even
neutral; missing outcomes remain unknown. Costs in demo remain estimates, not actual MEXC fills.

Forward evaluation groups complete position totals by entry market condition and strategy
version over the last seven days versus the previous 21 days. Partial exits are not separate
winning trades and unknown legacy position totals are excluded. These are retrospective
results, not price forecasts or proof of profitability. Observing a price break through a prior
high does not establish a new guaranteed ceiling.

Observed price movement of at least 3% within one minute pauses new entries for five minutes,
with fresh observations extending the pause if rapid movement persists. Protective monitoring
continues. This is a conservative change detector, not a promise to capture every breakout.
No historical prices or outcomes are invented, and no risk rule is loosened by AI advice.
