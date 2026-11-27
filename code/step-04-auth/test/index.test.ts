import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import schemaSql from "../migrations/0001_auth.sql?raw";
import schemaSql2 from "../migrations/0002_oauth_provider_schema.sql?raw";

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: {
    isError?: boolean;
    content?: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string };
}

async function callMcp(
  token: string,
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
  const response = await SELF.fetch("http://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(response.status).toBe(200);
  const ct = response.headers.get("content-type") ?? "";
  if (ct.includes("text/event-stream")) {
    const text = await response.text();
    const dataLine = text
      .split(/\r?\n/)
      .find((line) => line.startsWith("data: "));
    if (!dataLine) throw new Error(`No SSE data: ${text}`);
    return JSON.parse(dataLine.slice("data: ".length)) as JsonRpcResponse;
  }
  return (await response.json()) as JsonRpcResponse;
}

describe("learn-mcp-step-04", () => {
  beforeAll(async () => {
    for (const fileSql of [schemaSql, schemaSql2]) {
      const statements = fileSql
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      for (const stmt of statements) {
        await env.DB.prepare(stmt).run();
      }
    }

    const now = new Date().toISOString();
    const future = new Date(Date.now() + 3600_000).toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_admin', 'Admin User', 'admin@stockroom.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_member', 'Member User', 'member@stockroom.test', 1, ?, ?)`,
      ).bind(now, now),
      env.DB.prepare(
        `INSERT INTO organization (id, name, slug, createdAt) VALUES ('org_1', 'Karachi Foods', 'karachi-foods', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_1', 'org_1', 'u_admin', 'admin', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_2', 'org_1', 'u_member', 'member', ?)`,
      ).bind(now),
      env.DB.prepare(
        `INSERT INTO oauthAccessToken (id, token, clientId, userId, referenceId, expiresAt, createdAt, scopes) VALUES ('t_1', 'tok_admin', 'c1', 'u_admin', 'org_1', ?, ?, 'openid')`,
      ).bind(future, now),
      env.DB.prepare(
        `INSERT INTO oauthAccessToken (id, token, clientId, userId, referenceId, expiresAt, createdAt, scopes) VALUES ('t_2', 'tok_member', 'c1', 'u_member', 'org_1', ?, ?, 'openid')`,
      ).bind(future, now),
    ]);
  });

  it("rejects unauthenticated requests with 401 and discovery metadata", async () => {
    const res = await SELF.fetch("http://example.com/mcp", { method: "POST" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      "/.well-known/oauth-protected-resource",
    );

    const meta = await SELF.fetch(
      "http://example.com/.well-known/oauth-protected-resource",
    );
    expect(meta.status).toBe(200);
    const json = (await meta.json()) as { resource: string };
    expect(json.resource).toBe("http://example.com/mcp");

    const asMeta = await SELF.fetch(
      "http://example.com/.well-known/oauth-authorization-server",
    );
    expect(asMeta.status).toBe(200);
  });

  it("isolates notes per user and enforces admin role on list_company_members", async () => {
    const created = await callMcp("tok_admin", 1, "create_note", {
      title: "Admin private note",
      body: "Confidential pricing",
      category: "pricing",
    });
    const noteId = (
      created.result?.structuredContent as { note: { id: string } }
    ).note.id;

    // Member cannot read admin's note
    const memberRead = await callMcp("tok_member", 2, "get_note", {
      id: noteId,
    });
    expect(memberRead.result?.isError).toBe(true);

    // Member gets 403-style error on admin-only tool
    const memberList = await callMcp("tok_member", 3, "list_company_members", {});
    expect(memberList.result?.isError).toBe(true);
    expect(memberList.result?.content?.[0]?.text).toContain("403");

    // Admin can list company members
    const adminList = await callMcp("tok_admin", 4, "list_company_members", {});
    expect(adminList.result?.isError).not.toBe(true);
    const members = adminList.result?.structuredContent?.members as Array<{
      userId: string;
    }>;
    expect(members.length).toBe(2);
  });
});
