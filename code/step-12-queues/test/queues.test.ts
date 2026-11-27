import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import schemaSql from "../migrations/0001_auth.sql?raw";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { parseCsvRows, processImportMessage } from "../src/imports";

describe("learn-mcp-step-12 queues", () => {
  beforeAll(async () => {
    const statements = schemaSql
      .split(";")
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Rep', 'rep@a.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO organization (id, name, slug, createdAt) VALUES ('org_a', 'Org A', 'org-a', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m1', 'org_a', 'u1', 'member', ?)`,
      ).bind(now),
    ]);
  });

  it("parses CSV, processes valid/invalid rows idempotently, and refuses removed users", async () => {
    const parsed = parseCsvRows("customerId,productId,quantity\ncust_1,prod_1,2\ncust_1,prod_1,-1");
    expect(parsed.rows.length).toBe(2);

    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({
          async query<R extends Record<string, unknown>>(sql: string): Promise<R[]> {
            if (sql.includes("FROM products")) {
              return [{ catalog_price_cents: 7000 }] as unknown as R[];
            }
            return [] as R[];
          },
        });
      },
    };

    const ok = await processImportMessage(
      {
        envelope: { orgId: "org_a", userId: "u1", requestId: "req_1" },
        importId: "imp_1",
        rows: parsed.rows,
      },
      mockDb,
      env.DB,
    );
    expect(ok).toEqual({ status: "completed", done: 1, failed: 1 });

    // Remove u1 mid-import -> next batch is refused
    await env.DB.prepare(`DELETE FROM member WHERE userId = 'u1'`).run();
    const refused = await processImportMessage(
      {
        envelope: { orgId: "org_a", userId: "u1", requestId: "req_2" },
        importId: "imp_1",
        rows: parsed.rows,
      },
      mockDb,
      env.DB,
    );
    expect(refused.status).toBe("refused");
  });
});
