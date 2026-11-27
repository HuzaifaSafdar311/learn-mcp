import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcToolResponse {
  jsonrpc: string;
  id: number;
  result?: {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string };
}

async function callTool(
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcToolResponse> {
  const response = await SELF.fetch("http://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  expect(response.status).toBe(200);
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    const text = await response.text();
    const dataLine = text
      .split(/\r?\n/)
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`No data event in SSE response: ${text}`);
    }
    return JSON.parse(dataLine.slice("data: ".length)) as JsonRpcToolResponse;
  }
  return (await response.json()) as JsonRpcToolResponse;
}

describe("learn-mcp-step-01", () => {
  it("handles 20 concurrent greet calls without mixing state", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User-${i + 1}`);
    const results = await Promise.all(
      names.map((name, i) => callTool(i + 1, "greet", { name })),
    );

    results.forEach((res, i) => {
      const expectedName = names[i];
      expect(res.error).toBeUndefined();
      expect(res.result?.content[0]?.text).toContain(expectedName);
      expect(res.result?.structuredContent).toEqual({
        greeting: `Hello, ${expectedName}! Welcome to Stockroom's MCP server.`,
        name: expectedName,
      });
    });
  });

  it("returns current time for a valid timezone and a recoverable error for an invalid one", async () => {
    const ok = await callTool(100, "get_time", { timezone: "Asia/Karachi" });
    expect(ok.result?.isError).not.toBe(true);
    expect(ok.result?.structuredContent?.timezone).toBe("Asia/Karachi");

    const bad = await callTool(101, "get_time", { timezone: "Mars/Olympus" });
    expect(bad.result?.isError).toBe(true);
    expect(bad.result?.content[0]?.text).toContain("Invalid IANA timezone");
  });
});
