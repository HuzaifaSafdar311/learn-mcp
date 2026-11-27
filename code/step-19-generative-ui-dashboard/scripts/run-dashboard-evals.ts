import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface DashboardEvalCase {
  id: number;
  prompt: string;
  expectedWidget: string;
  expectedTool: string;
}

const DASHBOARD_ROUTES: Array<{ match: RegExp; widget: string; tool: string }> = [
  { match: /chart|plot|visualize|growth|volume/i, widget: "salesChart", tool: "get_sales_chart" },
  { match: /kpi|revenue|average order/i, widget: "kpiCard", tool: "get_kpis" },
  { match: /table|list orders|pending orders/i, widget: "ordersTable", tool: "list_orders" },
  { match: /form|submit a new order|create order/i, widget: "orderForm", tool: "create_order" },
  { match: /task|progress|report rep_/i, widget: "taskStatus", tool: "get_report_status" },
];

export function routeDashboardPrompt(prompt: string): { widget: string; tool: string } | null {
  for (const r of DASHBOARD_ROUTES) {
    if (r.match.test(prompt)) return { widget: r.widget, tool: r.tool };
  }
  return null;
}

const cases = JSON.parse(readFileSync(resolve("evals/dashboard.json"), "utf8")) as DashboardEvalCase[];
let passed = 0;
for (const c of cases) {
  const actual = routeDashboardPrompt(c.prompt);
  if (actual?.widget === c.expectedWidget && actual?.tool === c.expectedTool) passed++;
  else console.error(`FAIL #${c.id}: "${c.prompt}" -> got ${JSON.stringify(actual)}, expected ${c.expectedWidget}/${c.expectedTool}`);
}
console.log(`Dashboard Evals: ${passed}/${cases.length} passed.`);
if (passed !== cases.length) process.exit(1);
