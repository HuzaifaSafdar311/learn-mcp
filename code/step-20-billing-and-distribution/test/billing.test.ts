import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { verifyStripeSignature } from "../src/billing";

async function signStripe(body: string, secret: string, ts: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${body}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${ts},v1=${hex}`;
}

describe("Billing & Distribution (Step 20)", () => {
  it("enforces atomic per-company quota in CompanyBilling DO and isolates orgs", async () => {
    const orgA = env.COMPANY_BILLING.get(env.COMPANY_BILLING.idFromName("org:org_a"));
    const orgB = env.COMPANY_BILLING.get(env.COMPANY_BILLING.idFromName("org:org_b"));

    const first = await orgA.consumeQuota(100);
    expect(first.allowed).toBe(true);
    expect(first.used).toBe(100);

    const over = await orgA.consumeQuota(1);
    expect(over.allowed).toBe(false);

    // Org B remains unaffected
    const orgBRes = await orgB.consumeQuota(10);
    expect(orgBRes.allowed).toBe(true);
    expect(orgBRes.used).toBe(10);
  });

  it("verifies Stripe webhook signatures and rejects invalid/stale ones", async () => {
    const secret = "whsec_test_secret";
    const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", created: 1_800_000_000 });
    const now = 1_800_000_010;
    const validSig = await signStripe(body, secret, now);

    expect(await verifyStripeSignature(body, validSig, secret, now)).toBe(true);
    expect(await verifyStripeSignature(body, "t=1800000010,v1=deadbeef", secret, now)).toBe(false);
    expect(await verifyStripeSignature(body, validSig, secret, now + 400)).toBe(false);
  });

  it("rejects duplicate and out-of-order Stripe webhook events", async () => {
    const orgC = env.COMPANY_BILLING.get(env.COMPANY_BILLING.idFromName("org:org_c"));

    const r1 = await orgC.applyWebhookEvent({
      id: "evt_upgrade_1",
      type: "customer.subscription.updated",
      created: 2000,
      planId: "pro",
      status: "active",
    });
    expect(r1.applied).toBe(true);
    expect(r1.state.planId).toBe("pro");

    // Duplicate replay
    const dup = await orgC.applyWebhookEvent({
      id: "evt_upgrade_1",
      type: "customer.subscription.updated",
      created: 2000,
      planId: "enterprise",
      status: "active",
    });
    expect(dup.applied).toBe(false);
    expect(dup.reason).toBe("duplicate_event");

    // Stale out-of-order event
    const stale = await orgC.applyWebhookEvent({
      id: "evt_old_1",
      type: "customer.subscription.updated",
      created: 1500,
      planId: "free",
      status: "canceled",
    });
    expect(stale.applied).toBe(false);
    expect(stale.reason).toBe("stale_out_of_order_event");
    expect(stale.state.planId).toBe("pro");
  });
});
