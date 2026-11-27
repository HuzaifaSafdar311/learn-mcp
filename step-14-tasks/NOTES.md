# Step 14: Long-Running Work with Tasks — Notes

Live MCP URL: `https://learn-mcp-step-14.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- `generate_sales_report` backed by Step 13's `GenerateSalesReportWorkflow`, with `inputRequired` elicitation for reports spanning > 365 days.
- `get_report_status` and `cancel_report_task` scoped by `org_id` so guessed task IDs from another company are refused.
- `src/widgets/TaskStatus.tsx`: MCP App widget (`ui://stockroom/task-status.html`) showing task progress and summary.
