# Step 01: Hello World — Notes

Live MCP URL: `https://learn-mcp-step-01.huzaifa-mcp.workers.dev/mcp`

## What was built

- A stateless remote MCP server (`learn-mcp-step-01`) on Cloudflare Workers serving Streamable HTTP at `/mcp` via `createMcpHandler` (`agents/mcp/server`) and `McpServer` (`@modelcontextprotocol/server` v2).
- Two tools:
  - `greet`: takes a required `name` string and returns a greeting.
  - `get_time`: takes an optional IANA `timezone` (defaulting to `UTC`) and returns the formatted time, or a recoverable error (`isError: true`) for invalid timezones.
- `createMcpHandler` is created once at module level, and its factory builds a fresh `McpServer` per request so no request or transport state is shared across concurrent calls. (Sharing a single `McpServer` instance at module level risks cross-request transport/context collisions under concurrent requests.)

## Run, inspect, test, and deploy

From `code/step-01-hello-world/` (use `npm.cmd` / `npx.cmd` in PowerShell if script execution is restricted):

```powershell
# Type-check (generates worker-configuration.d.ts + runs tsc)
npm.cmd run typecheck

# Run Vitest concurrency & tool tests in the Workers runtime
npm.cmd test

# Start local dev server at http://localhost:8787/mcp
npm.cmd run dev

# Inspect locally in another terminal
npx.cmd @modelcontextprotocol/inspector

# Log in and deploy to Cloudflare Workers
npx.cmd wrangler login
npm.cmd run deploy
```

## Connecting clients

1. **claude.ai / Claude Desktop:** Settings → Connectors → Add custom connector → paste your deployed `https://learn-mcp-step-01.<your-subdomain>.workers.dev/mcp` URL. Test with: *"Use the greet tool to say hello to Huzaifa."*
2. **ChatGPT:** ChatGPT Plugins (custom MCP server) → add your deployed `/mcp` URL, then invoke `@learn-mcp-step-01` to call `greet`.
