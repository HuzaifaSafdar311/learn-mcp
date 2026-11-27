import { type CallerContext, type CompanyRole, resolveCallerFromRequest } from "./auth";

export type TenantTier = "shared" | "dedicated";

export interface TenantContext extends CallerContext {
  tier: TenantTier;
}

export interface TenantEnvelope {
  orgId: string;
  userId: string;
  requestId: string;
}

export function tenantKey(
  ctx: Pick<TenantContext, "orgId">,
  ...parts: string[]
): string {
  return ["org", ctx.orgId, ...parts].join(":");
}

export function tenantObjectName(
  ctx: Pick<TenantContext, "orgId" | "userId">,
): string {
  return `org:${ctx.orgId}:user:${ctx.userId}`;
}

export function createTenantEnvelope(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  requestId: string = crypto.randomUUID(),
): TenantEnvelope {
  return { orgId: ctx.orgId, userId: ctx.userId, requestId };
}

export async function resolveTenantContext(
  request: Request,
  env: Env,
): Promise<TenantContext | null> {
  const caller = await resolveCallerFromRequest(request, env);
  if (!caller) {
    return null;
  }

  const org = await env.DB.prepare(
    `SELECT metadata FROM organization WHERE id = ? LIMIT 1`,
  )
    .bind(caller.orgId)
    .first<{ metadata: string | null }>();

  let tier: TenantTier = "shared";
  if (org?.metadata) {
    try {
      const parsed = JSON.parse(org.metadata) as { tier?: string };
      if (parsed.tier === "dedicated") {
        tier = "dedicated";
      }
    } catch {
      tier = "shared";
    }
  }

  return {
    orgId: caller.orgId,
    userId: caller.userId,
    role: caller.role as CompanyRole,
    tier,
  };
}
