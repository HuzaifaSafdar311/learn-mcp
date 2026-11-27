# Step 11: Per-User State with Durable Objects — Notes

Live MCP URL: `https://learn-mcp-step-11.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `src/user-state.ts`: `UserState` Durable Object named via `tenantObjectName(ctx)` (`org:<orgId>:user:<userId>`), holding per-user draft orders, a 20 writes/minute sliding-window rate limiter, and a 24-hour `alarm()` to expire stale drafts.
- Draft order tools (`add_to_draft`, `view_draft`, `clear_draft`, `submit_draft`) integrated with Neon `create_order` transaction logic.
- `test/durable-object.test.ts`: verifies cross-tenant DO isolation, draft submission & clearing, and 20/min rate limiting.
