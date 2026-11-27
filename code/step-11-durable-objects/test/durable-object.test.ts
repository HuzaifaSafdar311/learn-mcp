import { env } from "cloudflare:test";
import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-11 UserState Durable Object", () => {
  it("isolates drafts per org+user, submits to Neon, and enforces 20/min rate limit", async () => {
    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({
          async query<R extends Record<string, unknown>>(sql: string): Promise<R[]> {
            if (sql.includes("FROM customers")) {
              return [{ customer_id: "cust_1" }] as unknown as R[];
            }
            if (sql.includes("FROM products")) {
              return [{ catalog_price_cents: 7000 }] as unknown as R[];
            }
            return [] as R[];
          },
        });
      },
    };

    const callTool = (orgId: string, userId: string, name: string, args: Record<string, unknown> = {}) =>
      createMcpHandler(
        () => buildServer({ orgId, userId, role: "admin", tier: "shared" }, mockDb, env),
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
            params: { name, arguments: args },
          }),
        }),
      );

    await callTool("org_a", "u1", "add_to_draft", {
      customerId: "cust_1",
      productId: "prod_1",
      quantity: 2,
    });

    // Same userId in org_b sees an empty draft
    const orgBDraft = await (await callTool("org_b", "u1", "view_draft")).text();
    expect(orgBDraft).toContain("empty");

    // Submit org_a's draft -> clears draft
    const submitted = await (await callTool("org_a", "u1", "submit_draft")).text();
    expect(submitted).toContain("14000 cents");
    const afterSubmit = await (await callTool("org_a", "u1", "view_draft")).text();
    expect(afterSubmit).toContain("empty");

    // Rate limit on org_c: 20 writes allowed, 21st rejected
    for (let i = 0; i < 20; i++) {
      const ok = await (
        await callTool("org_c", "u1", "add_to_draft", { productId: "prod_1", quantity: 1 })
      ).text();
      expect(ok).not.toContain("Rate limit exceeded");
    }
    const limited = await (
      await callTool("org_c", "u1", "add_to_draft", { productId: "prod_1", quantity: 1 })
    ).text();
    expect(limited).toContain("Rate limit exceeded");
  });
});
