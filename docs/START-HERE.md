# Start here

Read [AI and maintainer handover](AI-HANDOVER.md) for the current architecture, storage policy, safety limits, validation commands and remaining work. It supersedes older prototype descriptions.

The dashboard supports MEXC spot/futures paper trading and research. Real-money execution remains disabled. Open your deployed Railway URL or use Start Trading Desk.cmd locally. Keep API keys private and use the local access key to sign in.

Settings, trades and research persist in data/. Use verified backup/export before migration; never commit this directory or .env. Automatic cleanup requires a recent verified backup and preserves trade accounting and strategy outcomes.
