# Client Setup Guide — Stockroom Inventory MCP

## Endpoint
`https://<your-worker>.workers.dev/mcp`

## Supported Clients
1. **ChatGPT Apps**: Add App -> MCP URL `https://<your-worker>.workers.dev/mcp` -> OAuth 2.1 PKCE (`/sign-in` + `/consent`).
2. **Claude Desktop / Web**: Add Custom Connector with the `/mcp` URL and complete OAuth sign-in.
3. **VS Code MCP**: Add HTTP server entry pointing to `https://<your-worker>.workers.dev/mcp`.
4. **MCP Inspector**: `npx @modelcontextprotocol/inspector` -> Streamable HTTP -> `/mcp`.
