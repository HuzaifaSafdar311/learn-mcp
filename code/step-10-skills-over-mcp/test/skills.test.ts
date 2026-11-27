import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-10 Skills over MCP", () => {
  it("serves shared and per-company skills privately and blocks members from updating playbook", async () => {
    const playbooks: Record<string, { version: number; sales_target: string; product_terms: string; sign_off_steps: string }> = {
      org_a: {
        version: 2,
        sales_target: "500000 PKR monthly",
        product_terms: "Net 15",
        sign_off_steps: "CEO approval",
      },
      org_b: {
        version: 1,
        sales_target: "200000 PKR monthly",
        product_terms: "Cash on delivery",
        sign_off_steps: "Branch lead approval",
      },
    };

    const mockDb: TenantDatabase = {
      async forTenant<T>(orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        const tx: QueryRunner = {
          async query<R extends Record<string, unknown>>(sql: string): Promise<R[]> {
            if (sql.includes("FROM company_playbooks")) {
              const row = playbooks[orgId];
              return (row ? [row] : []) as unknown as R[];
            }
            return [] as R[];
          },
        };
        return fn(tx);
      },
    };

    const callAs = (
      orgId: string,
      role: "admin" | "member",
      method: string,
      params: Record<string, unknown> = {},
    ) =>
      createMcpHandler(
        () =>
          buildServer({ orgId, userId: "u1", role, tier: "shared" }, mockDb),
        { route: "/mcp" },
      ).fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
      );

    // skills/list for org_a returns shared + org_a's playbook only
    const listA = await (await callAs("org_a", "member", "skills/list")).text();
    expect(listA).toContain("monthly-sales-review");
    expect(listA).toContain("company-playbook");
    expect(listA).toContain("org_a");
    expect(listA).not.toContain("org_b");

    // resources/read for org_b returns org_b's settings, never org_a's
    const readB = await (
      await callAs("org_b", "member", "resources/read", {
        uri: "skill://company-playbook/SKILL.md",
      })
    ).text();
    expect(readB).toContain("Cash on delivery");
    expect(readB).not.toContain("500000 PKR");

    // member cannot call update_company_playbook
    const memberUpdate = await (
      await callAs("org_a", "member", "tools/call", {
        name: "update_company_playbook",
        arguments: {
          salesTarget: "x",
          productTerms: "y",
          signOffSteps: "z",
        },
      })
    ).text();
    expect(memberUpdate).toContain("403 Forbidden");
  });
});
