import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { cosineSimilarity, deterministicTestEmbed } from "../src/embed";
import { buildServer } from "../src/index";

describe("learn-mcp-step-08 retrieval", () => {
  it("cites matching passages, abstains below threshold, and isolates tenants", async () => {
    const passages = [
      {
        org_id: "org_a",
        document_id: "discounts",
        line: 1,
        content: "Maximum discount for a new customer is 10 percent.",
      },
      {
        org_id: "org_b",
        document_id: "discounts",
        line: 1,
        content: "Maximum discount for a new customer is 5 percent.",
      },
    ];

    const mockDb: TenantDatabase = {
      async forTenant<T>(orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        const tx: QueryRunner = {
          async query<R extends Record<string, unknown>>(
            _sql: string,
            params: unknown[] = [],
          ): Promise<R[]> {
            const vecStr = String(params[1] ?? "[]");
            const qVec = JSON.parse(vecStr) as number[];
            return passages
              .filter((p) => p.org_id === orgId)
              .map((p) => ({
                document_id: p.document_id,
                line: p.line,
                content: p.content,
                similarity: cosineSimilarity(
                  qVec,
                  deterministicTestEmbed(p.content),
                ),
              }))
              .sort((a, b) => b.similarity - a.similarity) as unknown as R[];
          },
        };
        return fn(tx);
      },
    };

    const callSearch = (orgId: string, question: string) =>
      createMcpHandler(
        () =>
          buildServer(
            { orgId, userId: "u1", role: "member", tier: "shared" },
            mockDb,
            { embed: async (t) => deterministicTestEmbed(t) },
          ),
        { route: "/mcp" },
      ).fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "search_sales_policy", arguments: { question } },
          }),
        }),
      );

    const aRes = await (
      await callSearch("org_a", "maximum discount for a new customer")
    ).text();
    expect(aRes).toContain("10 percent");
    expect(aRes).not.toContain("5 percent");

    const abstainRes = await (
      await callSearch("org_a", "office wifi password")
    ).text();
    expect(abstainRes).toContain("do not cover");
  });
});
