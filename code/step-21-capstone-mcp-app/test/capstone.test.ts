import { describe, expect, it } from "vitest";
import { calculateReorderQty, computeStockStatus, PO_CONFIRMATION_THRESHOLD_CENTS } from "../src/inventory";
import { sealRequestState, verifyRequestState } from "../src/security";

describe("Stockroom Inventory Capstone (Step 21)", () => {
  it("computes stock status and reorder quantities accurately", () => {
    expect(computeStockStatus(0, 10)).toBe("out_of_stock");
    expect(computeStockStatus(5, 10)).toBe("low_stock");
    expect(computeStockStatus(25, 10)).toBe("healthy");
    expect(calculateReorderQty(4, 10, 7, 2)).toBe(20);
    expect(calculateReorderQty(30, 10, 7, 2)).toBe(0);
    expect(PO_CONFIRMATION_THRESHOLD_CENTS).toBe(50_000);
  });

  it("enforces HMAC-sealed requestState for high-value POs and blocks cross-tenant replay", async () => {
    const secret = "capstone-test-secret";
    const sealed = await sealRequestState(
      { action: "create_purchase_order", orgId: "org_alpha", userId: "u_1", data: { totalCents: 75000 } },
      secret,
      300,
    );
    expect(
      (await verifyRequestState(sealed, { orgId: "org_alpha", userId: "u_1", action: "create_purchase_order" }, secret)).ok,
    ).toBe(true);
    expect(
      (await verifyRequestState(sealed, { orgId: "org_beta", userId: "u_1", action: "create_purchase_order" }, secret)).ok,
    ).toBe(false);
  });
});
