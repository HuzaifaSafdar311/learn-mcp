import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface EvalCase {
  id: number;
  prompt: string;
  expectedTool: string;
}

const ROUTES: Array<{ match: RegExp; tool: string }> = [
  { match: /subscribe/i, tool: "subscribe_events" },
  { match: /recent.*event|order events/i, tool: "list_recent_events" },
  { match: /bulk import|import \d+ orders/i, tool: "secure_bulk_import" },
  { match: /import job/i, tool: "get_import_status" },
  { match: /add .*draft/i, tool: "add_to_draft" },
  { match: /clear .*draft/i, tool: "clear_draft" },
  { match: /draft order/i, tool: "get_draft_order" },
  { match: /cancel report/i, tool: "cancel_report_task" },
  { match: /approve .*report/i, tool: "approve_report" },
  { match: /status of report/i, tool: "get_report_status" },
  { match: /sales report/i, tool: "generate_sales_report" },
  { match: /similar to/i, tool: "semantic_search_products" },
  { match: /search products|low stock/i, tool: "search_products" },
  { match: /create .*note/i, tool: "create_note" },
  { match: /list .*notes/i, tool: "list_notes" },
  { match: /members/i, tool: "list_members" },
  { match: /kpi|total revenue/i, tool: "get_kpis" },
  { match: /look up customer/i, tool: "get_customer" },
  { match: /list.*orders|recent orders/i, tool: "list_orders" },
  { match: /create .*order|place an order/i, tool: "create_order" },
];

export function routePrompt(prompt: string): string | null {
  for (const r of ROUTES) {
    if (r.match.test(prompt)) return r.tool;
  }
  return null;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("run-evals.ts")) {
  const cases = JSON.parse(readFileSync(resolve("evals/prompts.json"), "utf8")) as EvalCase[];
  let passed = 0;
  for (const c of cases) {
    const actual = routePrompt(c.prompt);
    if (actual === c.expectedTool) passed++;
    else console.error(`FAIL #${c.id}: "${c.prompt}" -> got ${actual}, expected ${c.expectedTool}`);
  }
  console.log(`Evals: ${passed}/${cases.length} passed.`);
  if (passed !== cases.length) process.exit(1);
}
