# Architecture

CLI -> public MEXC contract metadata, ticker and closed candles -> SMA9/21 -> optional exact-token DEX veto -> in-memory paper broker -> JSONL journal.

No authenticated traffic or real orders are permitted. All private requests are blocked by mexcRequest. Legacy upstream execution modules are not used by the runner.
