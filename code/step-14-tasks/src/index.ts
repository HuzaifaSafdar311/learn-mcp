import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { inputRequired, McpServer } from "@modelcontextprotocol/server";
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
import { WIDGET_HTML } from "./widgets/generated";

export { GenerateSalesReportWorkflow, UserState };

const TASK_STATUS_URI = "ui://stockroom/task-status.html";

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  env: Env,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-14",
    version: "0.1.0",
  });

  createTenantSkillsExtension(ctx, db).attach(server);

  registerAppResource(
    server,
    "Task Status",
    TASK_STATUS_URI,
    { description: "Progress and summary for long-running report tasks" },
    async () => ({
      contents: [
        { uri: TASK_STATUS_URI, mimeType: RESOURCE_MIME_TYPE, text: WIDGET_HTML.taskStatus },
      ],
    }),
  );

  registerAppTool(
    server,
    "generate_sales_report",
    {
      title: "Generate Sales Report",
      description:
        "Start a long-running sales report task backed by Cloudflare Workflows. Reports over 365 days require user confirmation.",
      inputSchema: z.object({
        rangeDays: z.number().int().min(1).max(1825).default(365),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: TASK_STATUS_URI } },
    },
    async ({ rangeDays }, serverCtx) => {
      if (rangeDays > 365) {
        const confirmSchema = z.object({ confirmLargeReport: z.boolean() });
        const responses = serverCtx.mcpReq.inputResponses;
        const confirmed = responses?.confirmLargeReport as { action?: string; content?: { confirmLargeReport?: boolean } } | undefined;
        if (confirmed?.action !== "accept" || confirmed?.content?.confirmLargeReport !== true) {
          return inputRequired({
            inputRequests: {
              confirmLargeReport: inputRequired.elicit({
                message: `This report spans ${rangeDays} days (> 1 year) and will scan many orders. Confirm to start?`,
                requestedSchema: confirmSchema,
              }),
            },
          });
        }
      }

      const taskId = `rep_${crypto.randomUUID().slice(0, 8)}`;
      const envelope = createTenantEnvelope(ctx);

      await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `INSERT INTO reports (org_id, run_id, starter_user_id, status)
           VALUES ($1, $2, $3, 'running')`,
          [ctx.orgId, taskId, ctx.userId],
        ),
      );

      await env.SALES_REPORT_WORKFLOW.create({
        id: taskId,
        params: { envelope, tier: ctx.tier },
      });

      return {
        content: [
          {
            type: "text",
            text: `Started sales report task ${taskId}. Poll with get_report_status.`,
          },
        ],
        structuredContent: { taskId, status: "working" },
      };
    },
  );

  registerAppTool(
    server,
    "get_report_status",
    {
      title: "Get Report / Task Status",
      description:
        "Check status and result of a sales report task for your company (fallback for clients without Tasks).",
      inputSchema: z.object({
        taskId: z.string().trim().min(1).max(64),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: TASK_STATUS_URI } },
    },
    async ({ taskId }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{ status: string; summary: Record<string, unknown>; reason: string | null }>(
          `SELECT status, summary, reason FROM reports WHERE org_id = $1 AND run_id = $2`,
          [ctx.orgId, taskId],
        ),
      );
      if (rows.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Task "${taskId}" was not found.` }],
        };
      }
      const r = rows[0]!;
      return {
        content: [{ type: "text", text: `Task ${taskId}: ${r.status}.` }],
        structuredContent: { taskId, ...r },
      };
    },
  );

  server.registerTool(
    "cancel_report_task",
    {
      title: "Cancel Report Task",
      description: "Cancel a running sales report task owned by your company.",
      inputSchema: z.object({
        taskId: z.string().trim().min(1).max(64),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ taskId }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{ run_id: string }>(
          `SELECT run_id FROM reports WHERE org_id = $1 AND run_id = $2`,
          [ctx.orgId, taskId],
        ),
      );
      if (rows.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Task "${taskId}" was not found.` }],
        };
      }
      const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
      await instance.terminate();
      await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `UPDATE reports SET status = 'refused', reason = 'Cancelled by user' WHERE org_id = $1 AND run_id = $2`,
          [ctx.orgId, taskId],
        ),
      );
      return {
        content: [{ type: "text", text: `Cancelled task ${taskId}.` }],
        structuredContent: { taskId, status: "cancelled" },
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
