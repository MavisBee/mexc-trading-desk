# Automatic four versus eight comparison

The main demo remains capped at four entries. Two new private, persisted research
portfolios start with the same original demo seed and no positions. They never spend
real funds or inherit historical fills. They are monitored with the same quotes,
fees, funding estimates, stop/break-even/trailing exits, daily 10% loss gate,
20% reserve, three-position maximum, correlation rules and earned leverage.
Both use adaptive sizing; the daily cap (four or eight) is their only policy difference.
Cash paths and subsequent sizing can diverge after extra entries.

The research runner operates after main-demo decisions even when the main cap was
reached. Either arm may nominate a feasible opportunity. One common AI approval uses
a fixed reference portfolio, never either branch balance or history;
it applies to both branches, subject to each branch's independent portfolio checks.
At most one research review is attempted per cycle, with its own 20-review
per-day and one-minute request budget. Main-demo reviews keep their separate budget.
Research can consume additional API credit. Missing approval, stale quotes, recovery or strategy pauses block
entries. No trade quota is imposed. Entry attempts are deduplicated by coin/candle.

See Research / Replay: Automatic four vs eight daily entries. Equity, realized P&L,
net after trading costs, fees, funding, observed drawdown and sample sizes update
from forward observations. AI and hosting bills are outside trading P&L by design. Fourteen observed days and thirty closed trades
per arm, with fresh complete monitoring and no open positions, allow a provisional
numeric comparison, not a readiness claim or automatic policy promotion.
The 14 days need not span all market conditions. Further independent periods matter.

Gaps while holding positions invalidate a cohort. Monitoring and observed protective
exits continue, but no new study entries occur. Once flat, the incomplete cohort is
archived in events and a new matched cohort starts. This does not reset the main demo.
Method version 2 replaces the earlier branch-dependent review method. Old cohorts
are marked incomplete, monitored until flat and archived before a new cohort starts.
Historical missing prices/fills are never invented. Research results persist in the
same private SQLite database and backups. No live orders, withdrawals or transfers.
