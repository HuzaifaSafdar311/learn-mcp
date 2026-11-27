# Step 07: Multi-Tenant MCP Servers and Databases — Notes

Live MCP URL: `https://learn-mcp-step-07.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- [TENANCY.md](../../code/step-07-multi-tenancy/TENANCY.md): isolation model decision (shared schema + RLS for `shared` tier, dedicated Neon DB via `HYPERDRIVE_ENTERPRISE` for `dedicated` tier).
- `src/tenant.ts`: resolves `{ orgId, userId, role, tier }` from the verified token and D1 `member` table on every request; provides `tenantKey()`, `tenantObjectName()`, and `createTenantEnvelope()`.
- Company tools: `list_my_companies`, `get_company_settings` (cached in KV under `org:<orgId>:settings`), `update_company_settings` (admin only, invalidates cache), `remove_member` (admin only).
- Cross-tenant isolation suite in `test/tenancy/isolation.test.ts` verifying role enforcement and immediate revocation upon member removal.
