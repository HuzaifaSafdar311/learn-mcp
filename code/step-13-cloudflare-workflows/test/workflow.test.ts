import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import schemaSql from "../migrations/0001_auth.sql?raw";
import type { QueryRunner, TenantDatabase } from "../src/db";
import { publishReportWithAuthorityCheck } from "../src/workflow";

describe("learn-mcp-step-13 workflows authority check", () => {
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
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_rep', 'Rep', 'rep@a.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_admin', 'Admin', 'admin@a.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO organization (id, name, slug, createdAt) VALUES ('org_a', 'Org A', 'org-a', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_rep', 'org_a', 'u_rep', 'member', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_admin', 'org_a', 'u_admin', 'admin', ?)`,
      ).bind(now),
    ]);
  });

  it("publishes when both starter and admin remain valid, and refuses if admin is demoted", async () => {
    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({ async query() { return []; } });
      },
    };

    const ok = await publishReportWithAuthorityCheck(
      "org_a",
      "rep_1",
      "u_rep",
      "u_admin",
      mockDb,
      env.DB,
    );
    expect(ok.status).toBe("published");

    // Demote admin before publish -> refused
    await env.DB.prepare(
      `UPDATE member SET role = 'member' WHERE userId = 'u_admin'`,
    ).run();
    const refused = await publishReportWithAuthorityCheck(
      "org_a",
      "rep_2",
      "u_rep",
      "u_admin",
      mockDb,
      env.DB,
    );
    expect(refused.status).toBe("refused");
  });
});
