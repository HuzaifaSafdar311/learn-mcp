# Step 21 — Stockroom Inventory Capstone Notes

## Architecture
```mermaid
flowchart LR
  Client["ChatGPT / Claude / VS Code"] -->|OAuth 2.1 + MCP| Worker["Cloudflare Worker (/mcp)"]
  Worker --> Auth["Better Auth + D1"]
  Worker --> DO["Durable Objects (UserState + CompanyBilling)"]
  Worker --> Neon["Neon Postgres + RLS (Inventory & POs)"]
  Worker --> Queue["Queues + Workflows"]
```

## Implemented Scope
- **3NF + RLS Schema (`db/migrations/0010_inventory_capstone.sql`)**: `suppliers`, `inventory_products`, `stock_movements`, `purchase_orders`, `po_items`.
- **Core Tools (`src/index.ts`, `src/inventory.ts`)**: `list_stock`, `create_purchase_order` (HMAC-sealed confirmation above \$500), `record_stock_movement`, `inventory_kpis`.
- **MCP App Widgets (`src/widgets/`)**: `StockTable`, `ReorderForm`, `PurchaseOrderCard`, `KpiDashboard` (plus `PlanUsage`, `KpiCard`, `OrdersTable`, `SalesChart`, `OrderForm`, `TaskStatus`).
- **Extras**: Company-scoped Skills (`src/skills.ts`), Workflows + Queues + DO metering (`CompanyBilling`), Security hardening (`SECURITY.md`), Observability (`src/observability.ts`), and 25-prompt eval suite (`evals/capstone.json`).

## Pricing & Packaging
- Free: 100 ops/mo (\$0)
- Pro: 5,000 ops/mo (\$49/mo)
- Enterprise: 100,000 ops/mo (\$299/mo)

## Demo Script
1. Connect in ChatGPT/Claude via OAuth 2.1 PKCE.
2. Ask "Which products are low on stock?" -> `list_stock` + `StockTable` widget.
3. Ask "Reorder 50 units of prod_1 from sup_1" -> `create_purchase_order` -> HMAC confirmation if > \$500 -> `PurchaseOrderCard`.
4. Ask "Show inventory health KPIs" -> `inventory_kpis` + `KpiDashboard`.
