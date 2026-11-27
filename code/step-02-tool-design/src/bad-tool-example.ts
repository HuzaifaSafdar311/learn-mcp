import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately poorly designed tool for comparison (not registered on the live server).
export function registerBadTool(server: McpServer, store: Map<string, string>): void {
  server.registerTool(
    "do_note",
    {
      inputSchema: z.object({
        action: z.string(),
        data: z.record(z.string(), z.unknown()).optional(),
      }),
    },
    async ({ action, data }) => {
      if (action === "add") {
        const key = String(Math.random());
        store.set(key, JSON.stringify(data ?? {}));
        return { content: [{ type: "text", text: "ok" }] };
      }
      throw new Error("bad action");
    },
  );
}
