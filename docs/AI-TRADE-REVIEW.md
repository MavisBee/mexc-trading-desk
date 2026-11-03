# DeepSeek-assisted paper entry review

Enabled in the three-scanner paper fleet. No live orders are enabled by this change.

## Sequence

1. Deterministic scanners validate real market evidence and rank qualified candidates.
2. A preflight on an isolated copy checks portfolio freshness, three daily entries, existing holdings, cash reserve, minimum size, available depth, fees and remaining planned stop risk. Impossible entries do not consume AI credit.
3. DeepSeek receives only a bounded paper snapshot: market identifiers, direction, numeric indicators, score, paper equity/cash/budget, position count, today's entry count and aggregate closed/win/realized totals. No API credentials, real account balance, full database, chat history or arbitrary tool access is included.
4. DeepSeek returns exactly a request ID, take/wait/reject, one allowed reason code and a nonempty list of allowed evidence fields. Unknown fields, invented prices, changed request IDs and malformed responses are rejected. Referencing valid fields does not establish that its judgment is correct.
5. Wait, reject, missing key, request-budget exhaustion, HTTP errors, network failure or invalid responses mean no new entry. Requests time out after 15 seconds. Maximum 20 automatic review requests per Lagos day, at least 60 seconds apart, persisted across restart. This budget is separate from interactive chat's budget; API credit is consumed.
6. Take expires after 45 seconds. The engine refreshes and re-scores the market, verifies the same direction and candle, checks the approval still applies, and runs all spending/risk gates again. A take never guarantees a fill.
7. Position monitoring continues through monitorDuring while the AI request is pending, with its existing five-second target. Network latency can delay checks; these remain local paper stops, not guaranteed exchange protection. No AI response is required for an exit.

## Audit and evaluation

The What-if journal's DeepSeek decision review panel shows recent recommendations, reason codes, referenced fields and actual execution outcomes. Full records persist in `ai_trade_reviews` and `ai_review_outcomes`; successful paper entry events include the review ID. Inputs are recorded for reproducibility. They contain private paper financial data: keep the database out of Git.

The current comparison is between rules-qualified/preflight-approved opportunities and the AI recommendation, followed by the actual execution gate outcome. It is NOT a matched rules-only versus AI portfolio return experiment. It cannot show that AI improves profitability. A separate parallel portfolio experiment and forward observations would be needed for that claim. Aggregate recent outcomes are context, not training or proof of a stable edge.

Initial evaluation: 97 automated tests passed, including strict-schema rejection, expired/changed approvals, failed fresh eligibility, take/wait/reject, network failures, HTTP rejection and API budget blocking. Existing portfolio risk and monitor-during tests also passed. Three synthetic-only real-endpoint probes were run: two were blocked by strict validation (one inspected response referenced disallowed evidence names); after the prompt explicitly enumerated allowed names, the third returned a valid take. Validation was not weakened. These are contract/integration checks, not real trading performance or proof of model reliability.

## Hosting tomorrow

Deploy the latest main branch and retain the `/app/data` volume. Set `DEEPSEEK_API_KEY` in the hosting service's private variables; never in GitHub. The currently verified model is `deepseek-flash`; `DEEPSEEK_MODEL` can specify that model. Without a usable key, new paper entries will remain blocked, while existing monitoring and historical replay continue. Existing daily counts and recorded history must be migrated, not reset. The key consumes your DeepSeek credit.

After deployment check the AI review panel, Activity, market-data timestamps, automatic replay status and saved history. An empty review panel can be normal when no affordable qualified trade exists or today's three entries are already used. A successful AI call does not establish live readiness. Withdrawals and real transfers remain unavailable.
