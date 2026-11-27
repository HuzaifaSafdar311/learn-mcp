import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { createNeonTenantDb, type TenantDatabase } from "./db";
import type { TenantEnvelope } from "./tenant";

export interface ReportWorkflowParams {
  envelope: TenantEnvelope;
  tier: "shared" | "dedicated";
}

export async function publishReportWithAuthorityCheck(
  orgId: string,
  runId: string,
  starterUserId: string,
  approverUserId: string,
  db: TenantDatabase,
  authDb: D1Database,
): Promise<{ status: "published" | "refused"; reason?: string }> {
  const starter = await authDb
    .prepare(
      `SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1`,
    )
    .bind(orgId, starterUserId)
    .first<{ role: string }>();

  const approver = await authDb
    .prepare(
      `SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1`,
    )
    .bind(orgId, approverUserId)
    .first<{ role: string }>();

  if (!starter) {
    const reason = "Report starter is no longer a member of this company.";
    await db.forTenant(orgId, (tx) =>
      tx.query(
        `UPDATE reports SET status = 'refused', reason = $3 WHERE org_id = $1 AND run_id = $2`,
        [orgId, runId, reason],
      ),
    );
    return { status: "refused", reason };
  }

  if (!approver || (approver.role !== "admin" && approver.role !== "owner")) {
    const reason = "Approver no longer holds admin authority.";
    await db.forTenant(orgId, (tx) =>
      tx.query(
        `UPDATE reports SET status = 'refused', reason = $3 WHERE org_id = $1 AND run_id = $2`,
        [orgId, runId, reason],
      ),
    );
    return { status: "refused", reason };
  }

  await db.forTenant(orgId, (tx) =>
    tx.query(
      `UPDATE reports SET status = 'published', published_at = now() WHERE org_id = $1 AND run_id = $2`,
      [orgId, runId],
    ),
  );
  return { status: "published" };
}

export class GenerateSalesReportWorkflow extends WorkflowEntrypoint<
  Env,
  ReportWorkflowParams
> {
  async run(
    event: WorkflowEvent<ReportWorkflowParams>,
    step: WorkflowStep,
  ): Promise<{ status: string }> {
    const { envelope, tier } = event.payload;
    const runId = event.instanceId;
    const connStr =
      tier === "dedicated"
        ? (this.env.HYPERDRIVE_ENTERPRISE?.connectionString ??
          this.env.NEON_URL ??
          "")
        : (this.env.HYPERDRIVE?.connectionString ?? this.env.NEON_URL ?? "");
    const db = createNeonTenantDb(connStr);

    await step.do("compute-summary", async () => {
      await db.forTenant(envelope.orgId, async (tx) => {
        const totals = await tx.query<{
          order_count: number;
          revenue_cents: number;
        }>(
          `SELECT COUNT(DISTINCT o.order_id)::int AS order_count,
                  COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::int AS revenue_cents
           FROM orders o
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1`,
          [envelope.orgId],
        );
        const summary = totals[0] ?? { order_count: 0, revenue_cents: 0 };
        await tx.query(
          `INSERT INTO reports (org_id, run_id, starter_user_id, status, summary)
           VALUES ($1, $2, $3, 'waiting_approval', $4::jsonb)
           ON CONFLICT (org_id, run_id) DO UPDATE SET status = 'waiting_approval', summary = EXCLUDED.summary`,
          [envelope.orgId, runId, envelope.userId, JSON.stringify(summary)],
        );
      });
    });

    const approval = await step.waitForEvent<{ approverUserId: string }>(
      "wait-for-approval",
      { type: "report-approved", timeout: "24 hours" },
    );

    const outcome = await step.do("publish-report", async () => {
      return publishReportWithAuthorityCheck(
        envelope.orgId,
        runId,
        envelope.userId,
        approval.payload.approverUserId,
        db,
        this.env.DB,
      );
    });

    return { status: outcome.status };
  }
}
