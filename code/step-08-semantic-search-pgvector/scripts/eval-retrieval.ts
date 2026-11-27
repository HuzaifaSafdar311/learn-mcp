import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cosineSimilarity, deterministicTestEmbed } from "../src/embed.ts";

interface EvalCase {
  orgId: string;
  question: string;
  expectedDocument: string;
  expectedLine: number;
}

const CORPUS: Record<string, Array<{ doc: string; line: number; text: string }>> = {
  org_a: [
    { doc: "discounts", line: 1, text: "Maximum discount for a new customer is 10 percent." },
    { doc: "discounts", line: 2, text: "Bulk order volume discount applies above 50 units." },
    { doc: "returns", line: 1, text: "Opened items return policy allows returns within 7 days." },
    { doc: "returns", line: 2, text: "Damaged shipment replacement is shipped within 48 hours." },
    { doc: "credit", line: 1, text: "Credit terms require invoice payment within 30 days." },
  ],
  org_b: [
    { doc: "discounts", line: 1, text: "Maximum discount for a new customer is 5 percent." },
    { doc: "discounts", line: 2, text: "Bulk order volume discount applies above 100 units." },
    { doc: "returns", line: 1, text: "Opened items return policy allows returns within 14 days." },
    { doc: "returns", line: 2, text: "Damaged shipment replacement requires photo proof." },
    { doc: "credit", line: 1, text: "Credit terms require invoice payment within 15 days." },
  ],
};

const cases = JSON.parse(
  readFileSync(join(process.cwd(), "evals", "retrieval.json"), "utf8"),
) as EvalCase[];

let passed = 0;
for (const c of cases) {
  const qVec = deterministicTestEmbed(c.question);
  const scored = (CORPUS[c.orgId] ?? [])
    .map((p) => ({
      ...p,
      sim: cosineSimilarity(qVec, deterministicTestEmbed(p.text)),
    }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, 3);

  const top = scored[0];
  if (c.expectedDocument === "abstain") {
    if (!top || top.sim < 0.25) passed++;
  } else if (
    scored.some(
      (p) => p.doc === c.expectedDocument && p.line === c.expectedLine,
    )
  ) {
    passed++;
  }
}

console.log(`Retrieval eval: ${passed}/${cases.length} passed`);
if (passed < cases.length) {
  process.exit(1);
}
