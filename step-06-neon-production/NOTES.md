# Step 06: Production Data Tools on Neon — Notes

Live MCP URL: `https://learn-mcp-step-06.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- Hyperdrive binding (`HYPERDRIVE`) in `wrangler.jsonc` with `NEON_URL` local fallback.
- `db/migrations/0003_rls_and_roles.sql`: creates least-privilege `app_connector` role (no `BYPASSRLS`, no `TRUNCATE`) and enables + forces row-level security (`USING` + `WITH CHECK` on `current_setting('app.tenant_id', true)`) on all business tables.
- `forTenant(orgId, fn)` helper in `src/db.ts` sets `set_config('app.tenant_id', $1, true)` inside every transaction.
- Production tools: `list_orders` (filters + cursor pagination), `get_sales_summary` (`month | product | customer`), and transactional `create_order`.

## Hyperdrive & deploy commands

```bat
npx wrangler hyperdrive create learn-mcp-neon --connection-string="<connector-role-url>" --caching-disabled=true
npm run db:migrate
npm run typecheck
npm test
npm run deploy
```
