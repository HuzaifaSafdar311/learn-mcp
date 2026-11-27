import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import {
  type CallerContext,
  createAuth,
  ensureOAuthResource,
  resolveCallerFromRequest,
  unauthorizedResponse,
} from "./auth";
import {
  createNeonTenantDb,
  resolveConnectionString,
  type TenantDatabase,
} from "./db";

export function buildServer(caller: CallerContext, db: TenantDatabase): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-06",
    version: "0.1.0",
  });

  server.registerTool(
    "list_orders",
    {
      title: "List Orders",
      description:
        "List orders for the signed-in company with optional status/date/customer filters and cursor pagination.",
      inputSchema: z.object({
        customerId: z.string().trim().min(1).optional(),
        status: z.enum(["draft", "confirmed", "shipped", "cancelled"]).optional(),
        fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().trim().min(1).optional(),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ customerId, status, fromDate, toDate, limit, cursor }) => {
      const pageSize = limit ?? 20;
      const rows = await db.forTenant(caller.orgId, (tx) =>
        tx.query<{
          order_id: string;
          customer_id: string;
          customer_name: string;
          order_date: string;
          status: string;
          total_cents: number;
        }>(
          `SELECT o.order_id, o.customer_id, c.name AS customer_name,
                  o.order_date::text AS order_date, o.status,
                  COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::int AS total_cents
           FROM orders o
           JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1
             AND ($2::text IS NULL OR o.customer_id = $2)
             AND ($3::text IS NULL OR o.status = $3)
             AND ($4::date IS NULL OR o.order_date >= $4::date)
             AND ($5::date IS NULL OR o.order_date <= $5::date)
             AND ($6::text IS NULL OR o.order_id < $6)
           GROUP BY o.order_id, o.customer_id, c.name, o.order_date, o.status
           ORDER BY o.order_id DESC
           LIMIT $7`,
          [
            caller.orgId,
            customerId ?? null,
            status ?? null,
            fromDate ?? null,
            toDate ?? null,
            cursor ?? null,
            pageSize + 1,
          ],
        ),
      );

      const hasMore = rows.length > pageSize;
      const orders = hasMore ? rows.slice(0, pageSize) : rows;
      const nextCursor = hasMore ? orders[orders.length - 1]?.order_id : undefined;

      return {
        content: [
          {
            type: "text",
            text: `Returned ${orders.length} order(s)${hasMore ? " (more available)" : ""}.`,
          },
        ],
        structuredContent: {
          orders,
          ...(nextCursor ? { nextCursor } : {}),
        },
      };
    },
  );

  server.registerTool(
    "get_sales_summary",
    {
      title: "Get Sales Summary",
      description:
        "Summarize total sales revenue and order counts grouped by month, product, or customer.",
      inputSchema: z.object({
        groupBy: z.enum(["month", "product", "customer"]),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ groupBy }) => {
      const queries: Record<typeof groupBy, string> = {
        month: `SELECT to_char(o.order_date, 'YYYY-MM') AS label,
                       COUNT(DISTINCT o.order_id)::int AS orders,
                       SUM(oi.quantity * oi.unit_price_cents)::int AS revenue_cents
                FROM orders o
                JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                WHERE o.org_id = $1
                GROUP BY 1 ORDER BY 1 DESC LIMIT 24`,
        product: `SELECT p.name AS label,
                         SUM(oi.quantity)::int AS units,
                         SUM(oi.quantity * oi.unit_price_cents)::int AS revenue_cents
                  FROM order_items oi
                  JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
                  WHERE oi.org_id = $1
                  GROUP BY p.name ORDER BY revenue_cents DESC LIMIT 20`,
        customer: `SELECT c.name AS label,
                          COUNT(DISTINCT o.order_id)::int AS orders,
                          SUM(oi.quantity * oi.unit_price_cents)::int AS revenue_cents
                   FROM orders o
                   JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
                   JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                   WHERE o.org_id = $1
                   GROUP BY c.name ORDER BY revenue_cents DESC LIMIT 20`,
      };

      const rows = await db.forTenant(caller.orgId, (tx) =>
        tx.query(queries[groupBy], [caller.orgId]),
      );

      return {
        content: [
          {
            type: "text",
            text: `Sales summary by ${groupBy}: ${rows.length} group(s).`,
          },
        ],
        structuredContent: { groupBy, rows },
      };
    },
  );

  server.registerTool(
    "create_order",
    {
      title: "Create Order",
      description:
        "Create a new confirmed sales order with one or more line items in a single transaction, copying current catalog prices.",
      inputSchema: {
        customerId: z.string().trim().min(1).max(100),
        items: z
          .array(
            z.object({
              productId: z.string().trim().min(1).max(100),
              quantity: z.number().int().min(1).max(10000),
            }),
          )
          .min(1)
          .max(50),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ customerId, items }) => {
      const result = await db.forTenant(caller.orgId, async (tx) => {
        const cust = await tx.query<{ customer_id: string }>(
          `SELECT customer_id FROM customers WHERE org_id = $1 AND customer_id = $2`,
          [caller.orgId, customerId],
        );
        if (cust.length === 0) {
          return { error: `Customer "${customerId}" was not found.` } as const;
        }

        const orderId = `ord_${crypto.randomUUID().slice(0, 8)}`;
        const today = new Date().toISOString().slice(0, 10);

        await tx.query(
          `INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
           VALUES ($1, $2, $3, $4::date, 'confirmed')`,
          [caller.orgId, orderId, customerId, today],
        );

        let totalCents = 0;
        for (const item of items) {
          const prod = await tx.query<{ catalog_price_cents: number }>(
            `SELECT catalog_price_cents FROM products WHERE org_id = $1 AND product_id = $2`,
            [caller.orgId, item.productId],
          );
          if (prod.length === 0) {
            return { error: `Product "${item.productId}" was not found.` } as const;
          }
          const unitPrice = prod[0]!.catalog_price_cents;
          totalCents += unitPrice * item.quantity;

          await tx.query(
            `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price_cents)
             VALUES ($1, $2, $3, $4, $5)`,
            [caller.orgId, orderId, item.productId, item.quantity, unitPrice],
          );
        }

        return { orderId, totalCents } as const;
      });

      if ("error" in result && result.error) {
        return {
          isError: true,
          content: [{ type: "text", text: result.error }],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `Created order ${result.orderId} (total ${result.totalCents} cents).`,
          },
        ],
        structuredContent: result,
      };
    },
  );

  return server;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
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
      const caller = await resolveCallerFromRequest(request, env);
      if (!caller) {
        return unauthorizedResponse(origin);
      }
      const connStr = resolveConnectionString(env);
      if (!connStr) {
        return new Response("HYPERDRIVE or NEON_URL must be configured", {
          status: 500,
        });
      }
      const db = createNeonTenantDb(connStr);
      const handler = createMcpHandler(() => buildServer(caller, db), {
        route: "/mcp",
      });
      return handler(request, env, ctx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
