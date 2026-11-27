import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, ensureOAuthResource, unauthorizedResponse } from "./auth";
import {
  createNeonTenantDb,
  resolveTenantConnectionString,
  type TenantDatabase,
} from "./db";
import {
  createEmbedder,
  type Embedder,
  SIMILARITY_THRESHOLD,
  toPgVectorLiteral,
} from "./embed";
import { resolveTenantContext, type TenantContext } from "./tenant";

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  embedder: Embedder,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-08",
    version: "0.1.0",
  });

  server.registerTool(
    "search_sales_policy",
    {
      title: "Search Sales Policy",
      description:
        "Search your company's sales policies by meaning. Always cite the returned document_id and line number. If abstained is true, tell the user the policies do not cover the question.",
      inputSchema: z.object({
        question: z.string().trim().min(3).max(500),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ question }) => {
      const vecLiteral = toPgVectorLiteral(await embedder.embed(question));
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{
          document_id: string;
          line: number;
          content: string;
          similarity: number;
        }>(
          `SELECT document_id, line, content,
                  (1 - (embedding <=> $2::vector))::float AS similarity
           FROM policy_passages
           WHERE org_id = $1
           ORDER BY embedding <=> $2::vector ASC
           LIMIT 3`,
          [ctx.orgId, vecLiteral],
        ),
      );

      const passing = rows.filter((r) => r.similarity >= SIMILARITY_THRESHOLD);
      if (passing.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: "No policy passage met the similarity threshold. Tell the user that the company's policies do not cover this question.",
            },
          ],
          structuredContent: { abstained: true, passages: [] },
        };
      }

      return {
        content: [
          {
            type: "text",
            text: passing
              .map(
                (p) =>
                  `[${p.document_id}:${p.line}] (${p.similarity.toFixed(2)}) ${p.content}`,
              )
              .join("\n"),
          },
        ],
        structuredContent: { abstained: false, passages: passing },
      };
    },
  );

  server.registerTool(
    "find_products",
    {
      title: "Find Products by Meaning",
      description:
        "Search the signed-in company's product catalog by natural-language description.",
      inputSchema: z.object({
        query: z.string().trim().min(2).max(300),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ query }) => {
      const vecLiteral = toPgVectorLiteral(await embedder.embed(query));
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{
          product_id: string;
          sku: string;
          name: string;
          description: string;
          similarity: number;
        }>(
          `SELECT product_id, sku, name, description,
                  (1 - (description_embedding <=> $2::vector))::float AS similarity
           FROM products
           WHERE org_id = $1 AND description_embedding IS NOT NULL
           ORDER BY description_embedding <=> $2::vector ASC
           LIMIT 5`,
          [ctx.orgId, vecLiteral],
        ),
      );

      return {
        content: [
          {
            type: "text",
            text:
              rows.length === 0
                ? "No matching products found."
                : rows.map((p) => `${p.sku} ${p.name}`).join(", "),
          },
        ],
        structuredContent: { products: rows },
      };
    },
  );

  server.registerTool(
    "add_policy_document",
    {
      title: "Add Policy Document",
      description:
        "Admin-only tool to upload or replace a company policy document (one rule per line).",
      inputSchema: z.object({
        documentId: z.string().trim().min(1).max(64),
        title: z.string().trim().min(1).max(120),
        content: z.string().trim().min(1).max(12000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ documentId, title, content }) => {
      if (ctx.role !== "admin" && ctx.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `403 Forbidden: only admins can add policy documents (your role is "${ctx.role}").`,
            },
          ],
        };
      }

      const lines = content
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const embeddings = await Promise.all(
        lines.map(async (line, idx) => ({
          line: idx + 1,
          content: line,
          vecLiteral: toPgVectorLiteral(await embedder.embed(line)),
        })),
      );

      await db.forTenant(ctx.orgId, async (tx) => {
        await tx.query(
          `INSERT INTO policy_documents (org_id, document_id, title, updated_at)
           VALUES ($1, $2, $3, now())
           ON CONFLICT (org_id, document_id) DO UPDATE SET title = EXCLUDED.title, updated_at = now()`,
          [ctx.orgId, documentId, title],
        );
        await tx.query(
          `DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
          [ctx.orgId, documentId],
        );
        for (const p of embeddings) {
          await tx.query(
            `INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
             VALUES ($1, $2, $3, $4, $5::vector)`,
            [ctx.orgId, documentId, p.line, p.content, p.vecLiteral],
          );
        }
      });

      return {
        content: [
          {
            type: "text",
            text: `Stored policy "${documentId}" with ${embeddings.length} passage(s).`,
          },
        ],
        structuredContent: { documentId, passageCount: embeddings.length },
      };
    },
  );

  return server;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    execCtx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return Response.json({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        bearer_methods_supported: ["header"],
        scopes_supported: ["openid", "profile", "email", "offline_access"],
      });
    }
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return oauthProviderAuthServerMetadata(createAuth(env, origin))(request);
    }
    if (url.pathname === "/.well-known/openid-configuration") {
      return oauthProviderOpenIdConfigMetadata(createAuth(env, origin))(request);
    }
    if (url.pathname.startsWith("/api/auth")) {
      if (url.pathname === "/api/auth/oauth2/authorize") {
        await ensureOAuthResource(env.DB, `${origin}/mcp`);
      }
      return createAuth(env, origin).handler(request);
    }

    if (url.pathname === "/sign-in") {
      const next = `${origin}/api/auth/oauth2/authorize${url.search}`;
      return new Response(
        `<!doctype html><html><body style="font-family:system-ui;max-width:360px;margin:48px auto">
<h2>Sign in to Stockroom</h2>
<form id="f" style="display:grid;gap:8px">
  <input id="name" placeholder="Name (for new account)" />
  <input id="email" type="email" placeholder="Email" required />
  <input id="pw" type="password" placeholder="Password (8+ chars)" required />
  <button type="submit">Sign in / Sign up</button>
  <p id="err" style="color:red"></p>
</form>
<script>
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value;
  const password = document.getElementById('pw').value;
  const name = document.getElementById('name').value || email.split('@')[0];
  let r = await fetch('/api/auth/sign-in/email', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ email, password }) });
  if (!r.ok) {
    r = await fetch('/api/auth/sign-up/email', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ name, email, password }) });
  }
  if (r.ok) location.href = ${JSON.stringify(next)};
  else document.getElementById('err').textContent = await r.text();
};
</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }

    if (url.pathname === "/consent") {
      return new Response(
        `<!doctype html><html><body style="font-family:system-ui;max-width:360px;margin:48px auto">
<h2>Authorize Stockroom MCP</h2>
<p>Allow this AI client to access your Stockroom account?</p>
<button id="ok">Allow</button>
<p id="err" style="color:red"></p>
<script>
document.getElementById('ok').onclick = async () => {
  const r = await fetch('/api/auth/oauth2/consent', {
    method:'POST',
    headers:{'content-type':'application/json'},
    body: JSON.stringify({ accept: true, scope: new URLSearchParams(location.search).get('scope') || undefined, oauth_query: location.search.slice(1) })
  });
  const d = await r.json().catch(() => ({}));
  const dest = d.redirectURI || d.url;
  if (dest) location.href = dest;
  else document.getElementById('err').textContent = JSON.stringify(d);
};
</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }

    if (url.pathname === "/mcp") {
      const tenantCtx = await resolveTenantContext(request, env);
      if (!tenantCtx) {
        return unauthorizedResponse(origin);
      }
      const connStr = resolveTenantConnectionString(env, tenantCtx);
      if (!connStr) {
        return new Response("Database connection not configured", { status: 500 });
      }
      const db = createNeonTenantDb(connStr);
      const embedder = createEmbedder(env);
      const handler = createMcpHandler(
        () => buildServer(tenantCtx, db, embedder),
        { route: "/mcp" },
      );
      return handler(request, env, execCtx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
