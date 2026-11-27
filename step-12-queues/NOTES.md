# Step 12: Background Work with Queues — Notes

Live MCP URL: `https://learn-mcp-step-12.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `src/imports.ts` & `db/migrations/0007_imports.sql`: `bulk_import_orders` + `get_import_status` backed by Cloudflare Queues (`order-imports` + `order-imports-dlq`).
- Every message carries `TenantEnvelope` (`{ orgId, userId, requestId }`); the `queue()` consumer re-checks D1 `member` before writing (refusing if removed) and uses deterministic `ord_<importId>_<rowNumber>` keys with `ON CONFLICT DO NOTHING` for idempotency.

## Queue setup before deploying

```bat
npx wrangler queues create order-imports
npx wrangler queues create order-imports-dlq
npm run db:migrate
npm run deploy
```
