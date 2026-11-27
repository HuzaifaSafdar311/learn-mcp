# Step 13: Durable Jobs with Cloudflare Workflows — Notes

Live MCP URL: `https://learn-mcp-step-13.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `src/workflow.ts` & `db/migrations/0008_reports.sql`: `GenerateSalesReportWorkflow` (`step.do("compute-summary")`, `step.waitForEvent("wait-for-approval")`, `step.do("publish-report")`).
- Tools: `start_sales_report`, `get_report_status`, and admin-only `approve_report`.
- Authority at run time: `publishReportWithAuthorityCheck()` re-checks D1 `member` right before publishing, refusing if the starter was removed or the approver was demoted.
