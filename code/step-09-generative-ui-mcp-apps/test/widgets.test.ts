import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-09 MCP Apps widgets", () => {
  it("lists and reads ui:// resources and links tools to them", async () => {
    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({ async query() { return []; } });
      },
    };

    const handler = createMcpHandler(
      () =>
        buildServer(
          { orgId: "org_a", userId: "u1", role: "admin", tier: "shared" },
          mockDb,
        ),
      { route: "/mcp" },
    );

    const call = (method: string, params: Record<string, unknown> = {}) =>
      handler.fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
      );

    const listText = await (await call("resources/list")).text();
    expect(listText).toContain("ui://stockroom/orders-table.html");
    expect(listText).toContain("ui://stockroom/sales-chart.html");
    expect(listText).toContain("ui://stockroom/order-form.html");

    const readText = await (
      await call("resources/read", { uri: "ui://stockroom/orders-table.html" })
    ).text();
    expect(readText).toContain("<!doctype html>");

    const toolsText = await (await call("tools/list")).text();
    expect(toolsText).toContain("ui://stockroom/orders-table.html");
  });
});
