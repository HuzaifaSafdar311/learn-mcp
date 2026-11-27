import { DurableObject } from "cloudflare:workers";

export type PlanId = "free" | "pro" | "enterprise";

export interface PlanInfo {
  id: PlanId;
  name: string;
  monthlyLimit: number;
  priceCents: number;
}

export const PLANS: Record<PlanId, PlanInfo> = {
  free: { id: "free", name: "Free", monthlyLimit: 100, priceCents: 0 },
  pro: { id: "pro", name: "Pro", monthlyLimit: 5000, priceCents: 4900 },
  enterprise: { id: "enterprise", name: "Enterprise", monthlyLimit: 100000, priceCents: 29900 },
};

export interface BillingState {
  planId: PlanId;
  status: "active" | "past_due" | "canceled";
  lastEventCreated: number;
  month: string;
  used: number;
}

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

/** Company-scoped Durable Object named `org:<orgId>` for atomic metering and plan state. */
export class CompanyBilling extends DurableObject<Env> {
  async getState(): Promise<BillingState> {
    const month = currentMonthKey();
    const stored = await this.ctx.storage.get<BillingState>("billing");
    if (!stored) {
      return { planId: "free", status: "active", lastEventCreated: 0, month, used: 0 };
    }
    if (stored.month !== month) {
      stored.month = month;
      stored.used = 0;
      await this.ctx.storage.put("billing", stored);
    }
    return stored;
  }

  async consumeQuota(units = 1): Promise<{ allowed: boolean; used: number; limit: number; planId: PlanId }> {
    const state = await this.getState();
    const limit = PLANS[state.planId].monthlyLimit;
    if (state.status !== "active" || state.used + units > limit) {
      return { allowed: false, used: state.used, limit, planId: state.planId };
    }
    state.used += units;
    await this.ctx.storage.put("billing", state);
    return { allowed: true, used: state.used, limit, planId: state.planId };
  }

  async applyWebhookEvent(event: {
    id: string;
    type: string;
    created: number;
    planId?: PlanId;
    status?: BillingState["status"];
  }): Promise<{ applied: boolean; reason?: string; state: BillingState }> {
    const seen = (await this.ctx.storage.get<Record<string, number>>("seenEvents")) ?? {};
    if (seen[event.id]) {
      return { applied: false, reason: "duplicate_event", state: await this.getState() };
    }
    const state = await this.getState();
    if (event.created < state.lastEventCreated) {
      return { applied: false, reason: "stale_out_of_order_event", state };
    }
    if (event.planId && PLANS[event.planId]) state.planId = event.planId;
    if (event.status) state.status = event.status;
    state.lastEventCreated = event.created;
    seen[event.id] = event.created;
    await this.ctx.storage.put("billing", state);
    await this.ctx.storage.put("seenEvents", seen);
    return { applied: true, state };
  }
}

export async function verifyStripeSignature(
  rawBody: string,
  sigHeader: string | null,
  webhookSecret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!sigHeader || !webhookSecret) return false;
  const parts = Object.fromEntries(
    sigHeader.split(",").map((kv) => {
      const [k, v] = kv.trim().split("=");
      return [k ?? "", v ?? ""];
    }),
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1 || Math.abs(nowSec - ts) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${rawBody}`));
  const expectedHex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expectedHex.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) diff |= expectedHex.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

export function buildUpgradeCheckoutUrl(origin: string, orgId: string, plan: PlanId): string {
  return `${origin}/billing/checkout?org=${encodeURIComponent(orgId)}&plan=${encodeURIComponent(plan)}`;
}
