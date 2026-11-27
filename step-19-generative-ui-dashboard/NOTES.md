# Step 19 — Generative UI Dashboard Notes

## Summary
- Added `src/widgets/KpiCard.tsx` and registered it in `scripts/build-widgets.ts` alongside `OrdersTable`, `SalesChart`, `OrderForm`, and `TaskStatus`.
- Added `get_kpis` tool in `src/index.ts` returning tenant-scoped KPI metrics.
- Added 20-prompt intent-to-UI eval suite (`evals/dashboard.json`) and `scripts/run-dashboard-evals.ts` (`npm run evals:dashboard`).

## Reflection: Generative UI vs Fixed UI
- **Generative / Composable MCP Widgets** shine when the user's question is open-ended ("show KPIs and recent orders", "plot weekly sales") because the host chooses and composes the right widget per turn without shipping a monolithic SPA.
- **Fixed UI** is better for dense multi-step workflows (e.g., full accounting reconciliation or bulk CSV mapping) where predictable layout, keyboard shortcuts, and complex local state outweigh conversational flexibility.
