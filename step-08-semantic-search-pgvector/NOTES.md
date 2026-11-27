# Step 08: Search by Meaning with pgvector — Notes

Live MCP URL: `https://learn-mcp-step-08.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `db/migrations/0005_pgvector_policies.sql`: enables `vector`, creates `policy_documents` and `policy_passages` (`vector(1024)`) with HNSW index and forced RLS, plus `products.description_embedding`.
- `src/embed.ts`: `@cf/baai/bge-m3` (1,024-dim) via `env.AI`, plus deterministic offline test embedder (`USE_TEST_EMBEDDER=true`).
- Tools: `search_sales_policy` (cites `document_id:line` or abstains below `0.55`), `find_products`, and admin-only `add_policy_document`.
- `evals/retrieval.json` + `npm run eval:retrieval` (12 questions across 2 companies).
