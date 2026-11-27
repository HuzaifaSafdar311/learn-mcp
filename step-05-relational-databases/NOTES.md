# Step 05: Relational Databases and Normal Forms with Neon — Notes

Live MCP URL: `https://learn-mcp-step-05.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## Normalization walkthrough (1NF → 2NF → 3NF)

1. **1NF:** `staging.flat_sales` packs multiple products into one `products_summary` cell (`"Cold Box 20L x2, Ice Pack x4"`). Splitting into `order_items` gives one product per row.
2. **2NF:** In `order_items` (composite PK `(org_id, order_id, product_id)`), customer and order-date columns depend only on `order_id`, so they move to `orders`. `unit_price_cents` stays on `order_items` as a **copy on purpose** so catalog price changes never rewrite past invoices.
3. **3NF:** Customer `name`/`email`/`city` move to `customers` (removing transitive dependency on `customer_id`, fixing `"Karachi"` vs `"KHI"` drift), and category names move to `categories`. Every table includes `org_id` in its PK and FKs.

```mermaid
erDiagram
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : referenced_by
  categories ||--o{ products : groups
```

## Neon setup & deploy

```bat
set NEON_URL=postgresql://...
npm run db:migrate
npx wrangler secret put NEON_URL
npm run typecheck
npm test
npm run deploy
```
