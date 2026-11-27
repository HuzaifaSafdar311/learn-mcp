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
  type ImportQueueMessage,
  parseCsvRows,
  processImportMessage,
} from "./imports";
import { createTenantSkillsExtension } from "./skills";
import {
  createTenantEnvelope,
  resolveTenantContext,
  type TenantContext,
} from "./tenant";
import { UserState } from "./user-state";

export { UserState };

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  env: Env,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-12",
    version: "0.1.0",
  });

  createTenantSkillsExtension(ctx, db).attach(server);

  server.registerTool(
    "bulk_import_orders",
    {
      title: "Bulk Import Orders",
      description:
        "Import orders from CSV text ('customerId,productId,quantity') asynchronously via Cloudflare Queues and return an importId.",
      inputSchema: z.object({
        csv: z.string().trim().min(10).max(50000),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ csv }) => {
      const parsed = parseCsvRows(csv);
      if (parsed.error) {
        return { isError: true, content: [{ type: "text", text: parsed.error }] };
      }

      const importId = `imp_${crypto.randomUUID().slice(0, 8)}`;
      const envelope = createTenantEnvelope(ctx);

      await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `INSERT INTO imports (org_id, import_id, user_id, status, total_rows)
           VALUES ($1, $2, $3, 'queued', $4)`,
          [ctx.orgId, importId, ctx.userId, parsed.rows.length],
        ),
      );

      for (let i = 0; i < parsed.rows.length; i += 50) {
        const msg: ImportQueueMessage = {
          envelope,
          importId,
          rows: parsed.rows.slice(i, i + 50),
        };
        await env.ORDER_IMPORTS.send(msg);
      }

      return {
        content: [
          {
            type: "text",
            text: `Queued import ${importId} (${parsed.rows.length} row(s)). Check progress with get_import_status.`,
          },
        ],
        structuredContent: { importId, totalRows: parsed.rows.length, status: "queued" },
      };
    },
  );

  server.registerTool(
    "get_import_status",
    {
      title: "Get Import Status",
      description: "Check rows done, failed rows, and reasons for a bulk import.",
      inputSchema: z.object({
        importId: z.string().trim().min(1).max(64),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ importId }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{
          status: string;
          total_rows: number;
          done_rows: number;
          failed_rows: number;
          failures: Array<{ rowNumber: number; reason: string }>;
          reason: string | null;
        }>(
          `SELECT status, total_rows, done_rows, failed_rows, failures, reason
           FROM imports WHERE org_id = $1 AND import_id = $2`,
          [ctx.orgId, importId],
        ),
      );

      if (rows.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Import "${importId}" was not found.` }],
        };
      }
      const r = rows[0]!;
      return {
        content: [
          {
            type: "text",
            text: `Import ${importId}: ${r.status} (${r.done_rows}/${r.total_rows} done, ${r.failed_rows} failed).`,
          },
        ],
        structuredContent: { importId, ...r },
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
      const handler = createMcpHandler(() => buildServer(tenantCtx, db, env), {
        route: "/mcp",
      });
      return handler(request, env, execCtx);
    }

    return new Response("Not Found", { status: 404 });
  },

  async queue(batch: MessageBatch<ImportQueueMessage>, env: Env): Promise<void> {
    const connStr = env.HYPERDRIVE?.connectionString ?? env.NEON_URL ?? "";
    const db = createNeonTenantDb(connStr);
    for (const message of batch.messages) {
      await processImportMessage(message.body, db, env.DB);
      message.ack();
    }
  },
};
