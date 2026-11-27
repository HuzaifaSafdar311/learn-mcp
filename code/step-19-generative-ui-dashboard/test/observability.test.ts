import { describe, expect, it } from "vitest";
import { redactSensitive, sanitizeMeta, withToolSpan } from "../src/observability";

describe("Testing & Observability (Step 17)", () => {
  it("emits structured JSON span logs on success and redacts secrets on failure", async () => {
    const lines: string[] = [];
    const res = await withToolSpan(
      { orgId: "org_a", userId: "user_1", traceId: "tr_1", requestId: "req_1" },
      "create_order",
      async () => "ok",
      (line) => lines.push(line),
    );
    expect(res).toBe("ok");
    const okLog = JSON.parse(lines[0]!);
    expect(okLog.event).toBe("mcp.tool.call");
    expect(okLog.status).toBe("ok");
    expect(okLog.orgId).toBe("org_a");

    await expect(
      withToolSpan(
        { orgId: "org_a", userId: "user_1", traceId: "tr_2", requestId: "req_2" },
        "create_order",
        async () => {
          throw new Error("Failed with Bearer secret_abc123");
        },
        (line) => lines.push(line),
      ),
    ).rejects.toThrow();

    const errLog = JSON.parse(lines[1]!);
    expect(errLog.status).toBe("error");
    expect(errLog.error).toBe("Failed with Bearer [REDACTED]");
  });

  it("redacts sensitive keys in metadata", () => {
    expect(redactSensitive("Authorization: Bearer tok_xyz")).toBe("Authorization: Bearer [REDACTED]");
    expect(sanitizeMeta({ api_key: "sk_live_123", orgId: "org_1" })).toEqual({
      api_key: "[REDACTED]",
      orgId: "org_1",
    });
  });
});
