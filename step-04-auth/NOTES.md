# Step 04: Adding Authorization with Better Auth and D1 — Notes

Live MCP URL: `https://learn-mcp-step-04.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- OAuth 2.1 + Organization auth using Better Auth (`better-auth`, `@better-auth/oauth-provider`, `kysely-d1`) backed by Cloudflare D1 (`env.DB`, `migrations/0001_auth.sql`).
- OAuth metadata endpoints: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration`, and `/api/auth/*`.
- `/mcp` rejects unauthenticated requests with `401` and `WWW-Authenticate: Bearer resource_metadata="..."`.
- Notes in Workers KV are prefixed by company and user (`org:<orgId>:user:<userId>:note:<noteId>`).
- Added admin-only `list_company_members` tool returning a clear `403` error for `member` users.

## D1 & secrets setup before deploying

From `code/step-04-auth/`:

```bat
npx wrangler d1 create learn-mcp-auth
```

Update `database_id` in `code/step-04-auth/wrangler.jsonc`, then:

```bat
npx wrangler d1 migrations apply learn-mcp-auth --remote
npx wrangler secret put BETTER_AUTH_SECRET
npm run typecheck
npm test
npm run deploy
```

## Enterprise-Managed Authorization vs. SSO

- **Company SSO (`@better-auth/sso`):** Staff sign in interactively with their company's OIDC/SAML IdP; Better Auth issues your server's session/OAuth token.
- **Enterprise-Managed Authorization (ID-JAG):** No interactive consent screen—the company's IdP issues an ID-JAG assertion that your auth server validates (IdP JWKS keys, issuer, audience, expiry), maps to a user & company, and exchanges for an access token.
