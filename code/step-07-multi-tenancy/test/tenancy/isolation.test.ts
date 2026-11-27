import { env, SELF } from "cloudflare:test";
import { createMcpHandler } from "agents/mcp/server";
import { beforeAll, describe, expect, it } from "vitest";
import schemaSql from "../../migrations/0001_auth.sql?raw";
import type { QueryRunner, TenantDatabase } from "../../src/db";
import { buildServer } from "../../src/index";
import {
  createTenantEnvelope,
  tenantKey,
  tenantObjectName,
} from "../../src/tenant";

describe("learn-mcp-step-07 cross-tenant isolation", () => {
  beforeAll(async () => {
    const statements = schemaSql
      .split(";")
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }

    const now = new Date().toISOString();
    const future = new Date(Date.now() + 3600_000).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_a', 'Alice', 'alice@a.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_b', 'Bob', 'bob@b.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO organization (id, name, slug, createdAt, metadata) VALUES ('org_a', 'Org A', 'org-a', ?, '{"tier":"shared"}')`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_a', 'org_a', 'u_a', 'admin', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_b', 'org_a', 'u_b', 'member', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO oauthAccessToken (id, token, clientId, userId, referenceId, expiresAt, createdAt, scopes) VALUES ('t_a', 'tok_a', 'c1', 'u_a', 'org_a', ?, ?, 'openid')`,
      ).bind(future, now),
      env.DB.prepare(
        `INSERT INTO oauthAccessToken (id, token, clientId, userId, referenceId, expiresAt, createdAt, scopes) VALUES ('t_b', 'tok_b', 'c1', 'u_b', 'org_a', ?, ?, 'openid')`,
      ).bind(future, now),
    ]);
  });

  it("builds tenant-scoped keys, DO names, and envelopes", () => {
    const ctx = { orgId: "org_a", userId: "u_a" };
    expect(tenantKey(ctx, "settings")).toBe("org:org_a:settings");
    expect(tenantObjectName(ctx)).toBe("org:org_a:user:u_a");
    expect(createTenantEnvelope(ctx, "req_1")).toEqual({
      orgId: "org_a",
      userId: "u_a",
      requestId: "req_1",
    });
  });

  it("blocks member from admin tools and revokes access immediately on removal", async () => {
    const mockDb: TenantDatabase = {
      async forTenant<T>(_orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T> {
        return fn({ async query() { return []; } });
      },
    };

    // Bob (member) cannot update settings
    const memberUpdate = await createMcpHandler(
      () =>
        buildServer(
          { orgId: "org_a", userId: "u_b", role: "member", tier: "shared" },
          mockDb,
          env,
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
          params: {
            name: "update_company_settings",
            arguments: {
              currency: "USD",
              fiscalYearStartMonth: 1,
              salesAlertThresholdCents: 50000,
            },
          },
        }),
      }),
    );
    expect(await memberUpdate.text()).toContain("403 Forbidden");

    // Remove Bob from org_a in D1 -> his next /mcp request fails with 401
    await env.DB.prepare(`DELETE FROM member WHERE userId = 'u_b'`).run();
    const afterRemoval = await SELF.fetch("http://example.com/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer tok_b",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    expect(afterRemoval.status).toBe(401);
  });
});
