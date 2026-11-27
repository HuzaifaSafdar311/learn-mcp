import { env, SELF } from "cloudflare:test";
import { createMcpHandler } from "agents/mcp/server";
import { beforeAll, describe, expect, it } from "vitest";
import schemaSql from "../migrations/0001_auth.sql?raw";
import type { QueryRunner } from "../src/db";
import { buildServer } from "../src/index";

describe("learn-mcp-step-05", () => {
  beforeAll(async () => {
    const statements = schemaSql
      .split(";")
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("requires auth on /mcp", async () => {
    const res = await SELF.fetch("http://example.com/mcp", { method: "POST" });
    expect(res.status).toBe(401);
  });

  it("runs describe_schema, parameterized answer_business_question, and compare_designs", async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const mockDb: QueryRunner = {
      async query<T extends Record<string, unknown>>(
        sql: string,
        params: unknown[] = [],
      ): Promise<T[]> {
        calls.push({ sql, params });
        return [{ total: 18000 } as unknown as T];
      },
    };

    const handler = createMcpHandler(
      () =>
        buildServer({ userId: "u1", orgId: "org_demo", role: "admin" }, mockDb),
      { route: "/mcp" },
    );

    const req = (id: number, name: string, args: Record<string, unknown>) =>
      handler.fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id,
            method: "tools/call",
            params: { name, arguments: args },
          }),
        }),
      );

    const schemaRes = await req(1, "describe_schema", {});
    expect(schemaRes.status).toBe(200);

    const qRes = await req(2, "answer_business_question", {
      question: "monthly_revenue",
    });
    expect(qRes.status).toBe(200);
    expect(calls[0]?.params).toEqual(["org_demo"]);

    const cmpRes = await req(3, "compare_designs", {});
    expect(cmpRes.status).toBe(200);
    expect(calls.length).toBe(3);
  });
});
