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
import { type ImportQueueMessage, processImportMessage } from "./imports";
import { createTenantSkillsExtension } from "./skills";
import {
  createTenantEnvelope,
  resolveTenantContext,
  type TenantContext,
} from "./tenant";
import { UserState } from "./user-state";
import { GenerateSalesReportWorkflow } from "./workflow";

export { GenerateSalesReportWorkflow, UserState };

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  env: Env,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-13",
    version: "0.1.0",
  });

  createTenantSkillsExtension(ctx, db).attach(server);

  server.registerTool(
    "start_sales_report",
    {
      title: "Start Sales Report Workflow",
      description:
        "Start a durable Cloudflare Workflow that summarizes Neon sales data and waits for admin approval.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async () => {
      const runId = `rep_${crypto.randomUUID().slice(0, 8)}`;
      const envelope = createTenantEnvelope(ctx);
      await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `INSERT INTO reports (org_id, run_id, starter_user_id, status)
           VALUES ($1, $2, $3, 'running')`,
          [ctx.orgId, runId, ctx.userId],
        ),
      );
      await env.SALES_REPORT_WORKFLOW.create({
        id: runId,
        params: { envelope, tier: ctx.tier },
      });
      return {
        content: [{ type: "text", text: `Started sales report run ${runId}.` }],
        structuredContent: { runId, status: "running" },
      };
    },
  );

  server.registerTool(
    "get_report_status",
    {
      title: "Get Report Status",
      description: "Check status and summary of a sales report Workflow run for your company.",
      inputSchema: z.object({
        runId: z.string().trim().min(1).max(64),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ runId }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{
          status: string;
          summary: Record<string, unknown>;
          reason: string | null;
        }>(
          `SELECT status, summary, reason FROM reports WHERE org_id = $1 AND run_id = $2`,
          [ctx.orgId, runId],
        ),
      );
      if (rows.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Report "${runId}" was not found.` }],
        };
      }
      const r = rows[0]!;
      return {
        content: [{ type: "text", text: `Report ${runId}: ${r.status}.` }],
        structuredContent: { runId, ...r },
      };
    },
  );

  server.registerTool(
    "approve_report",
    {
      title: "Approve Sales Report",
      description: "Admin-only tool to approve and publish a waiting sales report Workflow.",
      inputSchema: z.object({
        runId: z.string().trim().min(1).max(64),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ runId }) => {
      if (ctx.role !== "admin" && ctx.role !== "owner") {
        return {
          isError: true,
          content: [{ type: "text", text: "403 Forbidden: only admins can approve reports." }],
        };
      }
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{ run_id: string }>(
          `SELECT run_id FROM reports WHERE org_id = $1 AND run_id = $2`,
          [ctx.orgId, runId],
        ),
      );
      if (rows.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Report "${runId}" was not found.` }],
        };
      }

      const instance = await env.SALES_REPORT_WORKFLOW.get(runId);
      await instance.sendEvent({
        type: "report-approved",
        payload: { approverUserId: ctx.userId },
      });

      return {
        content: [{ type: "text", text: `Sent approval event for report ${runId}.` }],
        structuredContent: { runId, approvedBy: ctx.userId },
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
