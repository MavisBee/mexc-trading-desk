# Changelog

## 1.0.0

- Initial TypeScript CLI with MA-cross and grid strategies.
- MEXC contract REST client (Open API + web session auth).
- Dry-run mode and notional risk caps.

Funding reconciliation now reads MEXC's actual history schema (settlement time and rate; no `collectCycle`), follows history pagination, validates settlement spacing only over each trade's exposure window, and reports the block reason. Genuine missing coverage still blocks new entries. See [AI handover](docs/AI-HANDOVER.md) for incident details and deployment status.

On narrow screens, scanner, position, coin-result, activity and selected research tables now render as labeled cards with a details action; less-used comparison tables remain horizontally scrollable rather than squeezing words into single letters.
