import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, ensureOAuthResource, unauthorizedResponse } from "./auth";
import {
  createNeonTenantDb,
  resolveTenantConnectionString,
  type TenantDatabase,
} from "./db";
import { createTenantSkillsExtension } from "./skills";
import { resolveTenantContext, type TenantContext } from "./tenant";
import { WIDGET_HTML } from "./widgets/generated";

const ORDERS_TABLE_URI = "ui://stockroom/orders-table.html";
const SALES_CHART_URI = "ui://stockroom/sales-chart.html";

export function buildServer(ctx: TenantContext, db: TenantDatabase): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-10",
    version: "0.1.0",
  });

  createTenantSkillsExtension(ctx, db).attach(server);

  registerAppResource(
    server,
    "Orders Table",
    ORDERS_TABLE_URI,
    { description: "Interactive table of company orders" },
    async () => ({
      contents: [
        { uri: ORDERS_TABLE_URI, mimeType: RESOURCE_MIME_TYPE, text: WIDGET_HTML.ordersTable },
      ],
    }),
  );

  registerAppResource(
    server,
    "Sales Chart",
    SALES_CHART_URI,
    { description: "Bar chart of sales revenue" },
    async () => ({
      contents: [
        { uri: SALES_CHART_URI, mimeType: RESOURCE_MIME_TYPE, text: WIDGET_HTML.salesChart },
      ],
    }),
  );

  registerAppTool(
    server,
    "list_orders",
    {
      title: "List Orders",
      description: "Return recent orders for the signed-in company.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: ORDERS_TABLE_URI } },
    },
    async ({ limit }) => {
      const orders = await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `SELECT o.order_id, c.name AS customer_name, o.order_date::text AS order_date,
                  o.status, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::int AS total_cents
           FROM orders o
           JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1
           GROUP BY o.order_id, c.name, o.order_date, o.status
           ORDER BY o.order_id DESC LIMIT $2`,
          [ctx.orgId, limit ?? 20],
        ),
      );
      return {
        content: [{ type: "text", text: `Showing ${orders.length} order(s).` }],
        structuredContent: { orders },
      };
    },
  );

  registerAppTool(
    server,
    "get_sales_summary",
    {
      title: "Get Sales Summary",
      description: "Return sales revenue grouped by month, product, or customer.",
      inputSchema: z.object({ groupBy: z.enum(["month", "product", "customer"]) }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SALES_CHART_URI } },
    },
    async ({ groupBy }) => {
      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query(
          `SELECT to_char(o.order_date, 'YYYY-MM') AS label,
                  SUM(oi.quantity * oi.unit_price_cents)::int AS revenue_cents
           FROM orders o JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1 GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
          [ctx.orgId],
        ),
      );
      return {
        content: [{ type: "text", text: `Sales summary by ${groupBy} (${rows.length} group(s)).` }],
        structuredContent: { groupBy, rows },
      };
    },
  );

  server.registerTool(
    "update_company_playbook",
    {
      title: "Update Company Playbook",
      description:
        "Admin-only tool to update your company's sales targets, product terms, and sign-off rules.",
      inputSchema: z.object({
        salesTarget: z.string().trim().min(1).max(200),
        productTerms: z.string().trim().min(1).max(400),
        signOffSteps: z.string().trim().min(1).max(400),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ salesTarget, productTerms, signOffSteps }) => {
      if (ctx.role !== "admin" && ctx.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `403 Forbidden: only admins can update the company playbook (your role is "${ctx.role}").`,
            },
          ],
        };
      }

      const rows = await db.forTenant(ctx.orgId, (tx) =>
        tx.query<{ version: number }>(
          `INSERT INTO company_playbooks (org_id, version, sales_target, product_terms, sign_off_steps, updated_at)
           VALUES ($1, 1, $2, $3, $4, now())
           ON CONFLICT (org_id) DO UPDATE SET
             version = company_playbooks.version + 1,
             sales_target = EXCLUDED.sales_target,
             product_terms = EXCLUDED.product_terms,
             sign_off_steps = EXCLUDED.sign_off_steps,
             updated_at = now()
           RETURNING version`,
          [ctx.orgId, salesTarget, productTerms, signOffSteps],
        ),
      );

      const version = rows[0]?.version ?? 1;
      return {
        content: [
          {
            type: "text",
            text: `Updated company playbook for ${ctx.orgId} to version 1.0.${version}.`,
          },
        ],
        structuredContent: { orgId: ctx.orgId, version },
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
      const handler = createMcpHandler(() => buildServer(tenantCtx, db), {
        route: "/mcp",
      });
      return handler(request, env, execCtx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
