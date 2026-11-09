# Automatic four versus eight comparison

The main demo remains capped at four entries. Two new private, persisted research
portfolios start with the same original demo seed and no positions. They never spend
real funds or inherit historical fills. They are monitored with the same quotes,
fees, funding estimates, stop/break-even/trailing exits, daily 10% loss gate,
20% reserve, three-position maximum, correlation rules and earned leverage.
Both use adaptive sizing; the daily cap (four or eight) is their only policy difference.
Cash paths and subsequent sizing can diverge after extra entries.

The research runner operates after main-demo decisions even when the main cap was
reached. One common AI approval is requested using the eight-entry branch context;
it applies to both branches, subject to each branch's independent portfolio checks.
At most one research review is attempted per cycle, sharing the existing 20-review
per-day and one-minute request budget. This can consume additional API credit up to
that existing cap. Missing approval, stale quotes, recovery or strategy pauses block
entries. No trade quota is imposed. Entry attempts are deduplicated by coin/candle.

See Research / Replay: Automatic four vs eight daily entries. Equity, realized P&L,
net after trading costs, fees, funding, observed drawdown and sample sizes update
from forward observations. Monetary AI cost is unknown and excluded from reported
net; no cost-benefit claim is made. Fourteen observed days and thirty closed trades
per arm, with fresh complete monitoring and no open positions, allow a provisional
numeric comparison, not a readiness claim or automatic policy promotion.
The 14 days need not span all market conditions. Further independent periods matter.

Gaps while holding positions invalidate a cohort. Monitoring and observed protective
exits continue, but no new study entries occur. Once flat, the incomplete cohort is
archived in events and a new matched cohort starts. This does not reset the main demo.
Historical missing prices/fills are never invented. Research results persist in the
same private SQLite database and backups. No live orders, withdrawals or transfers.
