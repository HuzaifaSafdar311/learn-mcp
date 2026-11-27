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

describe("learn-mcp-step-02", () => {
  it("creates, lists, filters, gets, and deletes notes in KV", async () => {
    const created = await callTool(1, "create_note", {
      title: "Karachi Foods - price list",
      body: "Called Ali at Karachi Foods, wants updated price list on Friday.",
      category: "pricing",
    });
    expect(created.result?.isError).not.toBe(true);
    const note = created.result?.structuredContent?.note as { id: string };
    expect(note?.id).toBeTruthy();

    const listed = await callTool(2, "list_notes", { category: "pricing" });
    expect(listed.result?.isError).not.toBe(true);
    const notes = listed.result?.structuredContent?.notes as Array<{ id: string }>;
    expect(notes.some((n) => n.id === note.id)).toBe(true);

    const otherCategory = await callTool(3, "list_notes", { category: "call" });
    const otherNotes = otherCategory.result?.structuredContent?.notes as Array<{
      id: string;
    }>;
    expect(otherNotes.some((n) => n.id === note.id)).toBe(false);

    const fetched = await callTool(4, "get_note", { id: note.id });
    expect(fetched.result?.isError).not.toBe(true);
    expect(fetched.result?.content[0]?.text).toContain("Karachi Foods");

    const deleted = await callTool(5, "delete_note", { id: note.id });
    expect(deleted.result?.isError).not.toBe(true);
    expect(deleted.result?.structuredContent).toEqual({
      deleted: true,
      id: note.id,
    });

    const missing = await callTool(6, "get_note", { id: note.id });
    expect(missing.result?.isError).toBe(true);
    expect(missing.result?.content[0]?.text).toContain("list_notes");
  });

  it("returns a recoverable error when deleting a missing note", async () => {
    const res = await callTool(7, "delete_note", { id: "does-not-exist" });
    expect(res.result?.isError).toBe(true);
    expect(res.result?.content[0]?.text).toContain("list_notes");
  });
});
