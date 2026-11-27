import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface CapstoneEval {
  id: number;
  prompt: string;
  expectedTool: string;
}

const CAPSTONE_ROUTES: Array<{ match: RegExp; tool: string }> = [
  { match: /plan|quota|upgrade link/i, tool: "get_my_plan" },
  { match: /inventory health|below reorder|open purchase orders/i, tool: "inventory_kpis" },
  { match: /purchase order|reorder \d+|issue emergency po/i, tool: "create_purchase_order" },
  { match: /stock receipt|adjust stock|shipment/i, tool: "record_stock_movement" },
  { match: /stock|sku/i, tool: "list_stock" },
  { match: /subscribe/i, tool: "subscribe_events" },
  { match: /recent domain events/i, tool: "list_recent_events" },
  { match: /sales kpis/i, tool: "get_kpis" },
  { match: /sales report/i, tool: "generate_sales_report" },
  { match: /status of report/i, tool: "get_report_status" },
  { match: /create .*note/i, tool: "create_note" },
  { match: /list .*notes/i, tool: "list_notes" },
  { match: /members/i, tool: "list_members" },
];

function routeCapstone(prompt: string): string | null {
  for (const r of CAPSTONE_ROUTES) {
    if (r.match.test(prompt)) return r.tool;
  }
  return null;
}

const cases = JSON.parse(readFileSync(resolve("evals/capstone.json"), "utf8")) as CapstoneEval[];
let passed = 0;
for (const c of cases) {
  const actual = routeCapstone(c.prompt);
  if (actual === c.expectedTool) passed++;
  else console.error(`FAIL #${c.id}: "${c.prompt}" -> got ${actual}, expected ${c.expectedTool}`);
}
console.log(`Capstone Evals: ${passed}/${cases.length} passed.`);
if (passed !== cases.length) process.exit(1);
