# Local key setup and current scope

**Updated transfer policy:** Own-wallet USDT SPOT↔FUTURES routing is authorized for future implementation. It is simulation-only today; leave transfer-write disabled until the live adapter and reconciliation are completed. Withdrawals and transfers to others remain prohibited. See docs/START-HERE.md for current scope; earlier setup notes below retain the present key restrictions.

1. MEXC: sign in at https://www.mexc.com/user/openapi . Create a dedicated bot key, named for this project. Enable account/balance/order queries. For eventual live use enable Spot trading and Futures trading only. Futures permission requires applicable KYC/eligibility. Do not enable withdrawals or transfers. Restrict IP addresses and trading pairs where available. A stable server IP is needed for reliable IP restrictions; this machine's IP has not been inspected.
2. DeepSeek: sign in at https://platform.deepseek.com/api_keys and create a dedicated API key. Existing API credit is billed when calling the service. Enter it locally, never in chat.
3. Edit .env locally: MEXC_API_KEY, MEXC_API_SECRET, DEEPSEEK_API_KEY. Never commit this file. Current paper code deliberately does not use MEXC private credentials. DeepSeek calls use only DEEPSEEK_API_KEY and public observations.
4. Keep BOT_DRY_RUN=true. Run npm.cmd run smoke, then npm.cmd run analyze within two minutes to test analysis. The second command uses paid DeepSeek credit. There is no auto-spending loop.
5. DexScreener has no key here. Configure DEX_CHAIN_ID and DEX_TOKEN_ADDRESS for the selected asset. Blank fields mean technical-only mode.

A 10% loss on starting equity of $5 is $0.50. The daily risk engine is currently tested against simulated equity. Whole-account spot/futures valuation, cash-flow reconciliation, live fills/fees, native protective orders, remain necessary before live activation. Portfolio scope must also account for any holdings in Earn, margin or other wallets rather than silently excluding them.

The user requested both spot and futures. With transfers disabled, wallet funding between spot and futures must be done manually. A $5 total balance may fail exchange minimums; the bot must skip, not increase leverage or size to force a trade.

Sources: https://www.mexc.io/api-docs/spot-v3/introduction , https://www.mexc.io/api-docs/futures/integration-guide , https://api-docs.deepseek.com/

Confirmed policy: spot buys/sells and futures opens/closes allowed. Withdrawals and transfers prohibited. This is recorded in src/risk/permissions.ts; future live adapters must enforce it as well as API-key restrictions.
