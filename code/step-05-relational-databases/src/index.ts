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
import { createNeonRunner, type QueryRunner } from "./db";

const BusinessQuestion = z.enum([
  "monthly_revenue",
  "top_products",
  "best_customers",
  "orders_by_status",
  "revenue_by_category",
  "average_order_value",
  "customer_city_counts",
  "recent_orders",
  "product_catalog",
  "order_line_count",
]);
type BusinessQuestion = z.infer<typeof BusinessQuestion>;

const FIXED_QUERIES: Record<BusinessQuestion, string> = {
  monthly_revenue: `
    SELECT to_char(o.order_date, 'YYYY-MM') AS month,
           SUM(oi.quantity * oi.unit_price_cents) AS revenue_cents
    FROM orders o
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE o.org_id = $1
    GROUP BY 1
    ORDER BY 1 DESC`,
  top_products: `
    SELECT p.product_id, p.name, SUM(oi.quantity) AS units_sold,
           SUM(oi.quantity * oi.unit_price_cents) AS revenue_cents
    FROM order_items oi
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    WHERE oi.org_id = $1
    GROUP BY p.product_id, p.name
    ORDER BY revenue_cents DESC
    LIMIT 10`,
  best_customers: `
    SELECT c.customer_id, c.name, c.city,
           SUM(oi.quantity * oi.unit_price_cents) AS total_spent_cents
    FROM orders o
    JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE o.org_id = $1
    GROUP BY c.customer_id, c.name, c.city
    ORDER BY total_spent_cents DESC
    LIMIT 10`,
  orders_by_status: `
    SELECT status, COUNT(*)::int AS order_count
    FROM orders WHERE org_id = $1 GROUP BY status`,
  revenue_by_category: `
    SELECT cat.name AS category, SUM(oi.quantity * oi.unit_price_cents) AS revenue_cents
    FROM order_items oi
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    JOIN categories cat ON cat.org_id = p.org_id AND cat.category_id = p.category_id
    WHERE oi.org_id = $1
    GROUP BY cat.name ORDER BY revenue_cents DESC`,
  average_order_value: `
    SELECT COALESCE(AVG(order_total), 0)::int AS avg_order_cents
    FROM (
      SELECT o.order_id, SUM(oi.quantity * oi.unit_price_cents) AS order_total
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY o.order_id
    ) t`,
  customer_city_counts: `
    SELECT city, COUNT(*)::int AS customer_count
    FROM customers WHERE org_id = $1 GROUP BY city ORDER BY customer_count DESC`,
  recent_orders: `
    SELECT o.order_id, o.order_date, o.status, c.name AS customer_name
    FROM orders o
    JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
    WHERE o.org_id = $1 ORDER BY o.order_date DESC LIMIT 20`,
  product_catalog: `
    SELECT p.product_id, p.sku, p.name, p.catalog_price_cents, c.name AS category
    FROM products p
    JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
    WHERE p.org_id = $1 ORDER BY p.name`,
  order_line_count: `
    SELECT COUNT(*)::int AS line_count FROM order_items WHERE org_id = $1`,
};

const SCHEMA_SUMMARY = [
  {
    table: "customers",
    primaryKey: ["org_id", "customer_id"],
    columns: ["org_id", "customer_id", "name", "email", "city", "created_at"],
  },
  {
    table: "categories",
    primaryKey: ["org_id", "category_id"],
    columns: ["org_id", "category_id", "name"],
  },
  {
    table: "products",
    primaryKey: ["org_id", "product_id"],
    columns: [
      "org_id",
      "product_id",
      "category_id",
      "sku",
      "name",
      "description",
      "catalog_price_cents",
    ],
  },
  {
    table: "orders",
    primaryKey: ["org_id", "order_id"],
    columns: ["org_id", "order_id", "customer_id", "order_date", "status"],
  },
  {
    table: "order_items",
    primaryKey: ["org_id", "order_id", "product_id"],
    columns: [
      "org_id",
      "order_id",
      "product_id",
      "quantity",
      "unit_price_cents (copied at sale time)",
    ],
  },
];

export function buildServer(caller: CallerContext, db: QueryRunner): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-05",
    version: "0.1.0",
  });

  server.registerTool(
    "describe_schema",
    {
      title: "Describe Sales Schema",
      description:
        "Return the normalized 3NF sales tables, columns, and composite tenant-scoped keys.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => ({
      content: [
        {
          type: "text",
          text: `3NF sales schema has ${SCHEMA_SUMMARY.length} tables: ${SCHEMA_SUMMARY.map(
            (t) => t.table,
          ).join(", ")}. Every primary and foreign key includes org_id.`,
        },
      ],
      structuredContent: { tables: SCHEMA_SUMMARY },
    }),
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer Business Question",
      description:
        "Run one of ten pre-approved, parameterized SQL queries for the signed-in company.",
      inputSchema: z.object({
        question: BusinessQuestion.describe("The named business question to answer"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ question }) => {
      const rows = await db.query(FIXED_QUERIES[question], [caller.orgId]);
      return {
        content: [
          {
            type: "text",
            text: `Answered "${question}" for company ${caller.orgId} (${rows.length} row(s)).`,
          },
        ],
        structuredContent: { question, orgId: caller.orgId, rows },
      };
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare Flat vs 3NF Designs",
      description:
        "Compare customer city consistency between staging.flat_sales and the normalized 3NF customers table.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const flatRows = await db.query(
        `SELECT customer_email, COUNT(DISTINCT customer_city)::int AS distinct_cities
         FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_email`,
        [caller.orgId],
      );
      const normRows = await db.query(
        `SELECT email, city FROM customers WHERE org_id = $1`,
        [caller.orgId],
      );
      return {
        content: [
          {
            type: "text",
            text: `Compared flat staging (${flatRows.length} customer group(s)) vs 3NF customers (${normRows.length} row(s)).`,
          },
        ],
        structuredContent: { flatRows, normRows },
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
      if (!env.NEON_URL) {
        return new Response("NEON_URL secret is not configured", { status: 500 });
      }
      const db = createNeonRunner(env.NEON_URL);
      const handler = createMcpHandler(() => buildServer(caller, db), {
        route: "/mcp",
      });
      return handler(request, env, ctx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
