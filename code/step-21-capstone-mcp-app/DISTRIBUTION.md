# Distribution & Directory Submission Guide (Stockroom MCP)

## Marketplace Readiness
- **App Name**: Stockroom MCP
- **Transport**: Streamable HTTP (`/mcp`) with OAuth 2.1 + PKCE (`/.well-known/oauth-protected-resource`)
- **Pricing**: Free (100 ops/mo), Pro (\$49/mo, 5,000 ops/mo), Enterprise (\$299/mo, 100,000 ops/mo)
- **Billing**: Stripe Checkout (URL-mode elicitation) + signed `/webhooks/stripe` with idempotency and out-of-order protection
- **Privacy & Security**: Per-company RLS in Neon, per-company `org:<orgId>` DO metering, `SECURITY.md` threat model
