# Step 09: Generative UI with MCP Apps — Notes

Live MCP URL: `https://learn-mcp-step-09.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## What was built

- Three portable React widgets built with `@modelcontextprotocol/ext-apps/react` (`useApp`, `useDocumentTheme`, `useHostStyleVariables`) and bundled into self-contained HTML via `npm run build:widgets` (`esbuild`):
  - `ui://stockroom/orders-table.html` (`OrdersTable.tsx`, linked to `list_orders`)
  - `ui://stockroom/sales-chart.html` (`SalesChart.tsx`, linked to `get_sales_summary`)
  - `ui://stockroom/order-form.html` (`OrderForm.tsx`, linked to `open_order_form`, calls `create_order` back through `app.callServerTool`)
- No client-specific APIs (works in both Claude and ChatGPT).
