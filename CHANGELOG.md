# Changelog

## 1.0.0

- Initial TypeScript CLI with MA-cross and grid strategies.
- MEXC contract REST client (Open API + web session auth).
- Dry-run mode and notional risk caps.

Funding recovery now accepts MEXC settlement-cycle transitions that agree with either adjacent record (two-minute tolerance); genuine schedule gaps still block new entries and require evidence. See [AI handover](docs/AI-HANDOVER.md) for the 12 November Railway incident and verification state.
