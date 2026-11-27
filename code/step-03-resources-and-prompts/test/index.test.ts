import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcResponse {
  jsonrpc: string;
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

async function rpc(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<JsonRpcResponse> {
  const response = await SELF.fetch("http://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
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
    return JSON.parse(dataLine.slice("data: ".length)) as JsonRpcResponse;
  }
  return (await response.json()) as JsonRpcResponse;
}

describe("learn-mcp-step-03", () => {
  it("exposes notes as resources and provides summarize_notes prompt", async () => {
    const created = await rpc(1, "tools/call", {
      name: "create_note",
      arguments: {
        title: "Lahore Traders - delivery",
        body: "Confirm Tuesday delivery slot.",
        category: "follow-up",
      },
    });
    const note = (
      created.result?.structuredContent as { note: { id: string } }
    ).note;

    const listed = await rpc(2, "resources/list");
    const resources = listed.result?.resources as Array<{
      uri: string;
      name: string;
    }>;
    expect(resources.some((r) => r.uri === `note://${note.id}`)).toBe(true);

    const read = await rpc(3, "resources/read", {
      uri: `note://${note.id}`,
    });
    const contents = read.result?.contents as Array<{ text: string }>;
    expect(contents[0]?.text).toContain("Confirm Tuesday delivery slot.");

    const prompts = await rpc(4, "prompts/list");
    const promptList = prompts.result?.prompts as Array<{ name: string }>;
    expect(promptList.some((p) => p.name === "summarize_notes")).toBe(true);

    const promptRes = await rpc(5, "prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "follow-up" },
    });
    const messages = promptRes.result?.messages as Array<{
      content: { text: string };
    }>;
    expect(messages[0]?.content.text).toContain('tagged "follow-up"');
  });
});
