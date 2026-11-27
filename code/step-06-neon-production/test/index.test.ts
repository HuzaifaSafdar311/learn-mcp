import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-06", () => {
  it("scopes every query via forTenant and creates orders transactionally", async () => {
    const tenantCalls: string[] = [];
    const mockDb: TenantDatabase = {
      async forTenant<T>(orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        tenantCalls.push(orgId);
        const tx: QueryRunner = {
          async query<R extends Record<string, unknown>>(sql: string): Promise<R[]> {
            if (sql.includes("FROM customers")) {
              return orgId === "org_a"
                ? ([{ customer_id: "cust_1" }] as unknown as R[])
                : [];
            }
            if (sql.includes("FROM products")) {
              return [{ catalog_price_cents: 7000 }] as unknown as R[];
            }
            return [] as R[];
          },
        };
        return fn(tx);
      },
    };

    const callAs = (orgId: string, name: string, args: Record<string, unknown>) =>
      createMcpHandler(
        () => buildServer({ userId: "u1", orgId, role: "admin" }, mockDb),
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

    // org_a creates order for cust_1
    const ok = await callAs("org_a", "create_order", {
      customerId: "cust_1",
      items: [{ productId: "prod_1", quantity: 2 }],
    });
    expect(ok.status).toBe(200);
    const okText = await ok.text();
    expect(okText).toContain("14000 cents");

    // org_b trying to use org_a's cust_1 gets identical not-found error
    const cross = await callAs("org_b", "create_order", {
      customerId: "cust_1",
      items: [{ productId: "prod_1", quantity: 1 }],
    });
    expect(cross.status).toBe(200);
    const crossText = await cross.text();
    expect(crossText).toContain('Customer \\"cust_1\\" was not found');
    expect(tenantCalls).toEqual(["org_a", "org_b"]);
  });
});
