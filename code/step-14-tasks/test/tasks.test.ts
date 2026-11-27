import { env } from "cloudflare:test";
import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-14 Tasks", () => {
  it("refuses cross-company task lookup/cancel and triggers elicitation for >365 day reports", async () => {
    const mockDb: TenantDatabase = {
      async forTenant<T>(orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({
          async query<R extends Record<string, unknown>>(): Promise<R[]> {
            return (orgId === "org_a" ? [{ run_id: "rep_a1", status: "running", summary: {} }] : []) as unknown as R[];
          },
        });
      },
    };

    const callAs = (orgId: string, name: string, args: Record<string, unknown>) =>
      createMcpHandler(
        () => buildServer({ orgId, userId: "u1", role: "admin", tier: "shared" }, mockDb, env),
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

    // org_b cannot see or cancel org_a's task
    const crossGet = await (await callAs("org_b", "get_report_status", { taskId: "rep_a1" })).text();
    expect(crossGet).toContain("was not found");

    const crossCancel = await (await callAs("org_b", "cancel_report_task", { taskId: "rep_a1" })).text();
    expect(crossCancel).toContain("was not found");

    // >365 day report returns input_required elicitation
    const large = await (await callAs("org_a", "generate_sales_report", { rangeDays: 730 })).text();
    expect(large).toContain("confirmLargeReport");
  });
});
