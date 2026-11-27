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
  resolveTenantContext,
  type TenantContext,
  tenantKey,
} from "./tenant";

interface CompanySettings {
  currency: string;
  fiscal_year_start_month: number;
  sales_alert_threshold_cents: number;
}

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  env: Env,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-07",
    version: "0.1.0",
  });

  server.registerTool(
    "list_my_companies",
    {
      title: "List My Companies",
      description:
        "List companies the signed-in user belongs to. To switch companies, reconnect the MCP client and select another company during OAuth.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const rows = await env.DB.prepare(
        `SELECT o.id, o.name, m.role
         FROM member m
         JOIN organization o ON o.id = m.organizationId
         WHERE m.userId = ?`,
      )
        .bind(ctx.userId)
        .all<{ id: string; name: string; role: string }>();

      const companies = rows.results ?? [];
      return {
        content: [
          {
            type: "text",
            text: `Active company: ${ctx.orgId} (${ctx.tier} tier). You belong to ${companies.length} company(ies). Reconnect to switch companies.`,
          },
        ],
        structuredContent: { activeOrgId: ctx.orgId, tier: ctx.tier, companies },
      };
    },
  );

  server.registerTool(
    "get_company_settings",
    {
      title: "Get Company Settings",
      description: "Get currency, fiscal year start, and sales threshold for your company.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const cacheKey = tenantKey(ctx, "settings");
      const cached = await env.SETTINGS.get<CompanySettings>(cacheKey, "json");
      if (cached) {
        return {
          content: [{ type: "text", text: `Settings (cached): ${cached.currency}` }],
          structuredContent: { settings: cached, cached: true },
        };
      }

      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<CompanySettings & Record<string, unknown>>(
          `SELECT currency, fiscal_year_start_month, sales_alert_threshold_cents
           FROM company_settings WHERE org_id = $1`,
          [ctx.orgId],
        ),
      );
      const settings: CompanySettings = rows[0] ?? {
        currency: "PKR",
        fiscal_year_start_month: 7,
        sales_alert_threshold_cents: 100000,
      };
      await env.SETTINGS.put(cacheKey, JSON.stringify(settings), {
        expirationTtl: 60,
      });

      return {
        content: [{ type: "text", text: `Settings: ${settings.currency}` }],
        structuredContent: { settings, cached: false },
      };
    },
  );

  server.registerTool(
    "update_company_settings",
    {
      title: "Update Company Settings",
      description: "Admin-only tool to update currency, fiscal year start month, and sales alert threshold.",
      inputSchema: z.object({
        currency: z.string().trim().length(3).toUpperCase(),
        fiscalYearStartMonth: z.number().int().min(1).max(12),
        salesAlertThresholdCents: z.number().int().min(0),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ currency, fiscalYearStartMonth, salesAlertThresholdCents }) => {
      if (ctx.role !== "admin" && ctx.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `403 Forbidden: only admins can update company settings (your role is "${ctx.role}").`,
            },
          ],
        };
      }

      await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `INSERT INTO company_settings (org_id, currency, fiscal_year_start_month, sales_alert_threshold_cents, updated_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (org_id) DO UPDATE SET
             currency = EXCLUDED.currency,
             fiscal_year_start_month = EXCLUDED.fiscal_year_start_month,
             sales_alert_threshold_cents = EXCLUDED.sales_alert_threshold_cents,
             updated_at = now()`,
          [ctx.orgId, currency, fiscalYearStartMonth, salesAlertThresholdCents],
        ),
      );

      await env.SETTINGS.delete(tenantKey(ctx, "settings"));

      return {
        content: [{ type: "text", text: `Updated settings for ${ctx.orgId}.` }],
        structuredContent: {
          updated: true,
          currency,
          fiscalYearStartMonth,
          salesAlertThresholdCents,
        },
      };
    },
  );

  server.registerTool(
    "remove_member",
    {
      title: "Remove Company Member",
      description: "Admin-only tool to remove a member from your company by email.",
      inputSchema: z.object({
        email: z.string().trim().email(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ email }) => {
      if (ctx.role !== "admin" && ctx.role !== "owner") {
        return {
          isError: true,
          content: [{ type: "text", text: "403 Forbidden: only admins can remove members." }],
        };
      }

      const target = await env.DB.prepare(
        `SELECT m.id FROM member m JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ? AND u.email = ? LIMIT 1`,
      )
        .bind(ctx.orgId, email)
        .first<{ id: string }>();

      if (!target) {
        return {
          isError: true,
          content: [{ type: "text", text: `Member "${email}" was not found.` }],
        };
      }

      await env.DB.prepare(`DELETE FROM member WHERE id = ? AND organizationId = ?`)
        .bind(target.id, ctx.orgId)
        .run();

      return {
        content: [{ type: "text", text: `Removed ${email} from company.` }],
        structuredContent: { removed: true, email },
      };
    },
  );

  server.registerTool(
    "list_orders",
    {
      title: "List Orders",
      description: "List orders for the signed-in company.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ limit }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `SELECT order_id, customer_id, order_date::text AS order_date, status
           FROM orders WHERE org_id = $1 ORDER BY order_id DESC LIMIT $2`,
          [ctx.orgId, limit ?? 20],
        ),
      );
      return {
        content: [{ type: "text", text: `Found ${rows.length} order(s).` }],
        structuredContent: { orders: rows },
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
};
