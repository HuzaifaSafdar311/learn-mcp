import { env } from "cloudflare:test";
import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { buildServer } from "../src/index";
import { tenantObjectName } from "../src/tenant";
import type { DomainEvent } from "../src/user-state";

describe("learn-mcp-step-15 Events", () => {
  it("deduplicates repeated events and isolates events per company", async () => {
    const stubA = env.USER_STATE.get(
      env.USER_STATE.idFromName(tenantObjectName({ orgId: "org_a", userId: "u1" })),
    );
    const evt: DomainEvent = {
      eventId: "evt_dup1",
      type: "order.created",
      occurredAt: new Date().toISOString(),
      envelope: { orgId: "org_a", userId: "u1", requestId: "req_1" },
      payload: { orderId: "ord_1", totalCents: 14000, customerName: "Karachi Foods" },
    };

    const first = await stubA.recordEvent(evt);
    const second = await stubA.recordEvent(evt);
    expect(first.delivered).toBe(true);
    expect(second.delivered).toBe(false);

    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({ async query() { return []; } });
      },
    };

    // org_b sees 0 events
    const orgBEvents = await (
      await createMcpHandler(
        () => buildServer({ orgId: "org_b", userId: "u1", role: "member", tier: "shared" }, mockDb, env),
        { route: "/mcp" },
      ).fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_recent_events", arguments: {} } }),
        }),
      )
    ).text();
    expect(orgBEvents).toContain("Found 0 recent event");
  });
});
