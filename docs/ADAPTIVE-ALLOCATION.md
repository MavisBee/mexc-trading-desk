# Adaptive allocation — paper mode

Select Adaptive in Settings → Position sizing. It uses current freshly marked equity rather than initial seed. Keep 20% of equity in cash, then divide remaining cash equally among up to three distinct qualifying opportunities, selected by deterministic score and market ID. Existing holdings reduce free cash and available position slots. This is a configurable mode, not a learned or proven optimal policy.

For a flat 5 USDT paper account, two qualifying trades receive cash envelopes of about 2 USDT each and 1 USDT stays reserved. One qualifying trade may receive up to 4 USDT. For a flat 100 USDT account, two envelopes are about 40 USDT each with 20 USDT reserved. Envelopes include entry fees; rounding, exchange size rules, depth and the remaining daily risk allowance may reduce or reject an order. No opportunity means no trade. A failed entry does not cause another entry to absorb its unused allocation automatically in that scan.

Existing risk checks still enforce the shared 10% day-start-equity allowance, including planned stop exposure and estimated costs. Reserve cash is not a guarantee against loss; price gaps, funding and execution differences can exceed modeled losses. Futures remains 1x in this simulation. Simulated wallet movements do not permit real transfers or withdrawals. Real execution remains disabled.

Ask the desk receives the recorded paper capital plan plus allowlisted candidate indicators (averages, momentum, spread, turnover and candle timestamp). DeepSeek can explain comparisons, sizing and uncertainty when asked. It does not choose a numerical win probability, alter the reserve, override validation, or automatically optimize policy. There is no autonomous learning claim. Scores are filters, not likelihoods of profit. API answers may be wrong.

Automatic replay uses an 80% single-market allocation when adaptive mode is selected. This is a simplified single-market research scenario, not a full replay of the multi-market allocator. Selected what-if tickets still use their independent 5 USDT scenario and do not spend the shared portfolio.

Activation on this computer is a local settings change, not a database reset. Deployment code updates do not overwrite another host's saved settings; select Adaptive on that host too. Paper results must be evaluated before any live deployment.
