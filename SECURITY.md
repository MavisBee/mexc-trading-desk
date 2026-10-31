# Security controls and limits

- Dashboard binds only to loopback. Login uses a local bootstrap key and expiring HttpOnly SameSite=Strict session cookie. Mutations require exact Origin and CSRF token. Host checks, CSP, bounded bodies, throttling and action allowlists are enforced.
- Settings are separate from .env and cannot enable live execution or modify keys. Process locks prevent competing paper loops. DeepSeek receives only allowlisted public observations and has no execution authority; paid calls are rate limited.
- Exchange writes remain disabled. Current permission checks still reject transfer-write keys. Future authorization covers only own-wallet USDT spot/futures routing; withdrawals and transfers to others remain forbidden.
- .env and data/dashboard-access.key are local secrets, accessible to anyone with sufficient filesystem permissions. Protect your Windows account and disk. Never publish data/, logs/, access URLs or keys. Revoke exposed API keys.
- iPhone access is not configured. Do not expose port 4317 publicly. Authenticated HTTPS/private networking is required for remote access.
- Real risk monitoring is read-only, lacks full wallet and cashflow reconciliation, and fails closed. Demo tests do not establish profitability or guarantee a maximum loss. These controls are not a formal security audit.
