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
import {
  buildAuditEntry,
  sealRequestState,
  verifyRequestState,
  wrapUntrustedData,
} from "./security";
import { createTenantSkillsExtension } from "./skills";
import {
  createTenantEnvelope,
  resolveTenantContext,
  type TenantContext,
  tenantObjectName,
} from "./tenant";
import {
  type DomainEvent,
  type DomainEventType,
  UserState,
} from "./user-state";
import {
  buildUpgradeCheckoutUrl,
  CompanyBilling,
  PLANS,
  type PlanId,
  verifyStripeSignature,
} from "./billing";
import { computeStockStatus, PO_CONFIRMATION_THRESHOLD_CENTS } from "./inventory";
import { withToolSpan } from "./observability";
import { GenerateSalesReportWorkflow } from "./workflow";

export { CompanyBilling, GenerateSalesReportWorkflow, UserState };

function getUserStateStub(env: Env, ctx: Pick<TenantContext, "orgId" | "userId">) {
  return env.USER_STATE.get(env.USER_STATE.idFromName(tenantObjectName(ctx)));
}

export function buildServer(
  ctx: TenantContext,
  db: TenantDatabase,
  env: Env,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-21",
    version: "0.1.0",
  });

  createTenantSkillsExtension(ctx, db).attach(server);

  server.registerTool(
    "subscribe_events",
    {
      title: "Subscribe to Domain Events",
      description:
        "Subscribe to Stockroom domain events (order.created, sales.threshold_reached) for your company.",
      inputSchema: z.object({
        events: z.array(z.enum(["order.created", "sales.threshold_reached"])).min(1),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ events }) => {
      const saved = await getUserStateStub(env, ctx).setSubscriptions(
        events as DomainEventType[],
      );
      return {
        content: [{ type: "text", text: `Subscribed to: ${saved.join(", ")}.` }],
        structuredContent: { subscriptions: saved },
      };
    },
  );

  server.registerTool(
    "list_recent_events",
    {
      title: "List Recent Events",
      description:
        "List recent deduplicated domain events for your company (fallback for clients without the Events extension).",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const events = await getUserStateStub(env, ctx).listRecentEvents();
      return {
        content: [{ type: "text", text: `Found ${events.length} recent event(s).` }],
        structuredContent: { events },
      };
    },
  );

  server.registerTool(
    "create_order",
    {
      title: "Create Order",
      description:
        "Create a confirmed order in Neon and emit order.created (and sales.threshold_reached if applicable) via Queue.",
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
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ customerId, items }) => {
      const orderId = `ord_${crypto.randomUUID().slice(0, 8)}`;
      const result = await db.forTenant(ctx.orgId, async (tx) => {
        const cust = await tx.query<{ name: string }>(
          `SELECT name FROM customers WHERE org_id = $1 AND customer_id = $2`,
          [ctx.orgId, customerId],
        );
        if (cust.length === 0) {
          return { error: `Customer "${customerId}" was not found.` } as const;
        }
        await tx.query(
          `INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
           VALUES ($1, $2, $3, CURRENT_DATE, 'confirmed')`,
          [ctx.orgId, orderId, customerId],
        );
        let totalCents = 0;
        for (const item of items) {
          const prod = await tx.query<{ catalog_price_cents: number }>(
            `SELECT catalog_price_cents FROM products WHERE org_id = $1 AND product_id = $2`,
            [ctx.orgId, item.productId],
          );
          if (prod.length === 0) {
            return { error: `Product "${item.productId}" was not found.` } as const;
          }
          const unitPrice = prod[0]!.catalog_price_cents;
          totalCents += unitPrice * item.quantity;
          await tx.query(
            `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price_cents)
             VALUES ($1, $2, $3, $4, $5)`,
            [ctx.orgId, orderId, item.productId, item.quantity, unitPrice],
          );
        }
        return { orderId, totalCents, customerName: cust[0]!.name } as const;
      });

      if ("error" in result && result.error) {
        return { isError: true, content: [{ type: "text", text: result.error }] };
      }

      const evt: DomainEvent = {
        eventId: `evt_${crypto.randomUUID().slice(0, 8)}`,
        type: "order.created",
        occurredAt: new Date().toISOString(),
        envelope: createTenantEnvelope(ctx),
        payload: {
          orderId: result.orderId,
          totalCents: result.totalCents,
          customerName: result.customerName,
        },
      };
      await env.DOMAIN_EVENTS.send(evt);

      return {
        content: [
          {
            type: "text",
            text: `Created order ${result.orderId} (${result.totalCents} cents) and queued order.created event.`,
          },
        ],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "secure_bulk_import",
    {
      title: "Secure Bulk Import (Confirmed)",
      description:
        "Bulk import orders with HMAC-sealed requestState confirmation (2-call fallback) and untrusted-data framing.",
      inputSchema: {
        rowCount: z.number().int().min(1).max(10000),
        sampleNote: z.string().max(500).optional(),
        requestState: z.string().optional(),
        confirmed: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ rowCount, sampleNote, requestState, confirmed }) => {
      const secret = env.BETTER_AUTH_SECRET || "dev-hmac-secret";
      if (!requestState || !confirmed) {
        const sealed = await sealRequestState(
          { action: "secure_bulk_import", orgId: ctx.orgId, userId: ctx.userId, data: { rowCount } },
          secret,
          300,
        );
        console.log(JSON.stringify(buildAuditEntry(ctx, "secure_bulk_import", `${rowCount} rows`, "confirmation_required")));
        return {
          content: [
            {
              type: "text",
              text: `Confirmation required to import ${rowCount} rows. Re-call with confirmed=true and requestState=${sealed}`,
            },
          ],
          structuredContent: { status: "inputRequired", requestState: sealed, rowCount },
        };
      }
      const verified = await verifyRequestState(
        requestState,
        { orgId: ctx.orgId, userId: ctx.userId, action: "secure_bulk_import" },
        secret,
      );
      if (!verified.ok) {
        console.log(JSON.stringify(buildAuditEntry(ctx, "secure_bulk_import", `${rowCount} rows`, "denied", verified.reason)));
        return {
          isError: true,
          content: [{ type: "text", text: `Confirmation rejected: ${verified.reason}` }],
        };
      }
      console.log(JSON.stringify(buildAuditEntry(ctx, "secure_bulk_import", `${rowCount} rows`, "allowed")));
      const framedNote = sampleNote ? wrapUntrustedData("import_note", sampleNote) : "";
      return {
        content: [
          {
            type: "text",
            text: `Confirmed bulk import of ${verified.payload.data.rowCount} rows.${framedNote ? `\n${framedNote}` : ""}`,
          },
        ],
        structuredContent: { status: "accepted", rowCount: verified.payload.data.rowCount },
      };
    },
  );

  server.registerTool(
    "get_kpis",
    {
      title: "Get Company KPIs",
      description: "Compute revenue, order count, and average order value KPIs for the requested period.",
      inputSchema: {
        period: z.enum(["7d", "30d", "90d"]).default("30d"),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ period }) => {
      const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
      const kpi = await db.forTenant(ctx.orgId, async (tx) => {
        const rows = await tx.query<{ order_count: number; revenue_cents: number }>(
          "SELECT COUNT(*)::int AS order_count, COALESCE(SUM(total_cents), 0)::int AS revenue_cents FROM orders WHERE created_at >= NOW() - ($1 || ' days')::interval",
          [days],
        );
        const row = rows[0] ?? { order_count: 0, revenue_cents: 0 };
        const avgOrderCents = row.order_count > 0 ? Math.round(row.revenue_cents / row.order_count) : 0;
        return { period, orderCount: row.order_count, revenueCents: row.revenue_cents, avgOrderCents };
      });
      return {
        content: [{ type: "text", text: `KPIs (${period}): ${kpi.orderCount} orders, ${kpi.revenueCents} cents revenue.` }],
        structuredContent: kpi,
      };
    },
  );

  server.registerTool(
    "get_my_plan",
    {
      title: "Get My Plan & Usage",
      description: "Inspect your company's current Stockroom billing plan, monthly usage, and upgrade checkout URL.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const stub = env.COMPANY_BILLING.get(env.COMPANY_BILLING.idFromName(`org:${ctx.orgId}`));
      const state = await stub.getState();
      const plan = PLANS[state.planId];
      const upgradeUrl =
        state.planId === "enterprise" ? undefined : buildUpgradeCheckoutUrl("https://stockroom.example.com", ctx.orgId, "pro");
      return {
        content: [
          {
            type: "text" as const,
            text: `Plan: ${plan.name} (${state.used}/${plan.monthlyLimit} ops used in ${state.month}).`,
          },
        ],
        structuredContent: {
          planId: plan.id,
          planName: plan.name,
          used: state.used,
          monthlyLimit: plan.monthlyLimit,
          upgradeUrl,
        },
      };
    },
  );

  server.registerTool(
    "list_stock",
    {
      title: "List Inventory Stock",
      description: "List Stockroom Inventory SKUs with stock levels, reorder points, and status.",
      inputSchema: z.object({ onlyLowStock: z.boolean().default(false) }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ onlyLowStock }) =>
      withToolSpan(ctx, "list_stock", async () => {
        const rows = await db.forTenant(ctx.orgId, async (tx) =>
          tx.query<{ id: string; sku: string; name: string; stock_qty: number; reorder_point: number }>(
            "SELECT id, sku, name, stock_qty, reorder_point FROM inventory_products ORDER BY sku",
          ),
        );
        const items = rows
          .map((r) => ({
            id: r.id,
            sku: r.sku,
            name: wrapUntrustedData("product_name", r.name),
            stockQty: r.stock_qty,
            reorderPoint: r.reorder_point,
            status: computeStockStatus(r.stock_qty, r.reorder_point),
          }))
          .filter((item) => !onlyLowStock || item.status !== "healthy");
        return {
          content: [{ type: "text" as const, text: `Found ${items.length} inventory SKU(s).` }],
          structuredContent: { items },
        };
      }),
  );

  server.registerTool(
    "create_purchase_order",
    {
      title: "Create Purchase Order",
      description: "Create a supplier purchase order; orders above $500 require HMAC-sealed confirmation.",
      inputSchema: {
        supplierId: z.string().min(1),
        items: z.array(z.object({ productId: z.string().min(1), qty: z.number().int().min(1) })).min(1),
        requestState: z.string().optional(),
        confirmed: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ supplierId, items, requestState, confirmed }) =>
      withToolSpan(ctx, "create_purchase_order", async () => {
        const estimatedCents = items.reduce((sum, item) => sum + item.qty * 1500, 0);
        const secret = env.BETTER_AUTH_SECRET || "dev-hmac-secret";
        if (estimatedCents > PO_CONFIRMATION_THRESHOLD_CENTS && (!requestState || !confirmed)) {
          const sealed = await sealRequestState(
            { action: "create_purchase_order", orgId: ctx.orgId, userId: ctx.userId, data: { totalCents: estimatedCents } },
            secret,
            300,
          );
          return {
            content: [
              {
                type: "text" as const,
                text: `PO total (${estimatedCents} cents) exceeds $500. Confirm with confirmed=true and requestState=${sealed}`,
              },
            ],
            structuredContent: { status: "inputRequired", requestState: sealed, totalCents: estimatedCents },
          };
        }
        if (estimatedCents > PO_CONFIRMATION_THRESHOLD_CENTS && requestState) {
          const verified = await verifyRequestState(
            requestState,
            { orgId: ctx.orgId, userId: ctx.userId, action: "create_purchase_order" },
            secret,
          );
          if (!verified.ok) {
            return { isError: true, content: [{ type: "text" as const, text: `PO rejected: ${verified.reason}` }] };
          }
        }
        const poId = `po_${crypto.randomUUID().slice(0, 8)}`;
        console.log(JSON.stringify(buildAuditEntry(ctx, "create_purchase_order", poId, "allowed")));
        return {
          content: [{ type: "text" as const, text: `Created purchase order ${poId} for supplier ${supplierId}.` }],
          structuredContent: { poId, supplierId, status: "pending", totalCents: estimatedCents },
        };
      }),
  );

  server.registerTool(
    "record_stock_movement",
    {
      title: "Record Stock Movement",
      description: "Record a stock receipt or adjustment for a product SKU.",
      inputSchema: {
        productId: z.string().min(1),
        delta: z.number().int(),
        reason: z.string().min(1).max(200),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ productId, delta, reason }) =>
      withToolSpan(ctx, "record_stock_movement", async () => {
        const movementId = `mov_${crypto.randomUUID().slice(0, 8)}`;
        await db.forTenant(ctx.orgId, async (tx) => {
          await tx.query(
            "INSERT INTO stock_movements (id, org_id, product_id, delta, reason) VALUES ($1, $2, $3, $4, $5)",
            [movementId, ctx.orgId, productId, delta, reason],
          );
          await tx.query(
            "UPDATE inventory_products SET stock_qty = stock_qty + $1 WHERE id = $2",
            [delta, productId],
          );
        });
        return {
          content: [{ type: "text" as const, text: `Recorded stock movement ${movementId} (${delta >= 0 ? "+" : ""}${delta}).` }],
          structuredContent: { movementId, productId, delta, reason },
        };
      }),
  );

  server.registerTool(
    "inventory_kpis",
    {
      title: "Inventory Health KPIs",
      description: "Summarize total SKUs, low-stock count, out-of-stock count, and open purchase orders.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () =>
      withToolSpan(ctx, "inventory_kpis", async () => {
        const summary = await db.forTenant(ctx.orgId, async (tx) => {
          const rows = await tx.query<{ total_skus: number; low_stock: number; out_of_stock: number }>(
            "SELECT COUNT(*)::int AS total_skus, COUNT(*) FILTER (WHERE stock_qty > 0 AND stock_qty <= reorder_point)::int AS low_stock, COUNT(*) FILTER (WHERE stock_qty <= 0)::int AS out_of_stock FROM inventory_products",
          );
          const poRows = await tx.query<{ open_pos: number }>(
            "SELECT COUNT(*)::int AS open_pos FROM purchase_orders WHERE status = 'pending'",
          );
          return {
            totalSkus: rows[0]?.total_skus ?? 0,
            lowStockCount: rows[0]?.low_stock ?? 0,
            outOfStockCount: rows[0]?.out_of_stock ?? 0,
            openPoCount: poRows[0]?.open_pos ?? 0,
          };
        });
        return {
          content: [{ type: "text" as const, text: `Inventory KPIs: ${summary.totalSkus} SKUs, ${summary.lowStockCount} low stock, ${summary.openPoCount} open POs.` }],
          structuredContent: summary,
        };
      }),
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

    if (url.pathname === "/webhooks/stripe" && request.method === "POST") {
      const raw = await request.text();
      const sig = request.headers.get("stripe-signature");
      const secret = (env as unknown as Record<string, string | undefined>).STRIPE_WEBHOOK_SECRET ?? "";
      if (!(await verifyStripeSignature(raw, sig, secret))) {
        return new Response("Invalid signature", { status: 400 });
      }
      const evt = JSON.parse(raw) as {
        id: string;
        type: string;
        created: number;
        data?: { object?: { metadata?: { orgId?: string; planId?: PlanId } } };
      };
      const orgId = evt.data?.object?.metadata?.orgId;
      if (orgId) {
        const stub = env.COMPANY_BILLING.get(env.COMPANY_BILLING.idFromName(`org:${orgId}`));
        await stub.applyWebhookEvent({
          id: evt.id,
          type: evt.type,
          created: evt.created,
          planId: evt.data?.object?.metadata?.planId,
          status: evt.type === "customer.subscription.deleted" ? "canceled" : "active",
        });
      }
      return Response.json({ received: true });
    }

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

  async queue(
    batch: MessageBatch<ImportQueueMessage | DomainEvent>,
    env: Env,
  ): Promise<void> {
    if (batch.queue === "domain-events") {
      for (const message of batch.messages) {
        const evt = message.body as DomainEvent;
        await getUserStateStub(env, evt.envelope).recordEvent(evt);
        message.ack();
      }
      return;
    }

    const connStr = env.HYPERDRIVE?.connectionString ?? env.NEON_URL ?? "";
    const db = createNeonTenantDb(connStr);
    for (const message of batch.messages) {
      await processImportMessage(message.body as ImportQueueMessage, db, env.DB);
      message.ack();
    }
  },
};
