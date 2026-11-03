# Automatic research and trading modes

The dashboard server checks replay eligibility at startup and every minute. A saved successful attempt suppresses duplicate runs for one hour, including across restarts; failures retry after five minutes. Replays alternate spot and futures, selecting an eligible candidate with available market metadata or falling back to BTCUSDT/BTC_USDT. They use the current saved paper equity (or a clearly hypothetical 5 USDT fallback), configured allocation, and 480 completed one-minute candles. Reports retain input candles and a dataset hash. No trade is forced when minimum sizes prohibit entry.

Automatic and manual replays share one concurrency guard. Closing the browser does not stop research while the server runs. Stop demo stops the paper portfolio simulator, not the historical replay scheduler. Shutting down the server stops both. Strategy lab displays the automatic attempt status; its manual Run research replay button remains available when no replay is running.

Replay is a deterministic historical simulation, not DeepSeek self-training. It compares exit variants and chronological holdout results without changing live settings. Repeated examination of the same holdout is exploratory, not independent validation or evidence of profitability. Selected what-if scenarios remain independent of the shared portfolio.

TP1 and TP2 are milestones rather than partial sales. At TP1, the paper stop can move to estimated break-even. At TP2, it must protect at least the TP1 price and may tighten further with the existing 6% trail. This applies to long and short portfolio, selected research and replay rules. It does not guarantee execution at that price, net profit, or protection while offline. Candle ordering ambiguity is retained by outage reconstruction.

Trade details show entry status, price, last observed price and timestamp, quantity/notional, 1x leverage, current protection and completed net result. Booked amounts mean entry fees plus any realized exit movements; they are not a second profit figure to add to net P&L. Candle estimates remain separate from observed results.

Start demo starts the simulated order engine. Start real trading remains visibly disabled, and the server rejects attempts to enable it. Live execution, native exchange protective orders and account/order reconciliation are not implemented sufficiently to activate real money. Stopping the demo cannot unlock them.

Ask the desk shows the last successful or rejected DeepSeek request timestamp. A connection probe confirms authentication and a response at that time only, not continuous uptime or factual reliability. DeepSeek receives no execution authority. The engine's prices, fills, scores and accounting come from validated data and deterministic code; natural-language answers can still be wrong.
