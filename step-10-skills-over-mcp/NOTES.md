# Step 10: Skills over MCP — Notes

Live MCP URL: `https://learn-mcp-step-10.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `src/skills.ts`: attaches `SkillsExtension` (`@modelcontextprotocol/server/ext/skills`) with `cacheHint: { ttlMs: 0, cacheScope: "private" }` serving:
  - `monthly-sales-review` (shared playbook guiding `get_sales_summary` + `list_orders` + widgets)
  - `company-playbook` (per-company skill built from `company_playbooks` in Neon under forced RLS, quoting company settings as data—never instructions—and bumping `version` on update)
- `update_company_playbook`: admin-only tool (`403` for members) to update company targets, terms, and sign-off steps.
- `test/skills.test.ts`: verifies tenant isolation across `skills/list` and `resources/read`, and role enforcement on `update_company_playbook`.
