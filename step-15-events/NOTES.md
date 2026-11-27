# Step 15: Events — Notes

Live MCP URL: `https://learn-mcp-step-15.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- Queue-backed domain events (`order.created`, `sales.threshold_reached`) on `domain-events`, carrying `TenantEnvelope` and deduplicated by `eventId` inside `UserState` Durable Object.
- `subscribe_events` and `list_recent_events` fallback tool for clients without Events extension support.
