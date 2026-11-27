import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// Build a fresh McpServer per request so no request or session state is shared in module scope.
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });

  server.registerTool(
    "greet",
    {
      title: "Greet",
      description: "Return a friendly greeting for the given name.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("Name of the person to greet"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom's MCP server.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting, name },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get Time",
      description:
        "Return the current date and time, optionally formatted for an IANA timezone (e.g. 'UTC', 'Asia/Karachi', 'America/New_York').",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe("Optional IANA timezone name; defaults to UTC"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const tz = timezone ?? "UTC";
      const now = new Date();
      let formatted: string;
      try {
        formatted = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone "${tz}". Try a standard identifier like "UTC", "Asia/Karachi", or "America/New_York".`,
            },
          ],
        };
      }

      const iso = now.toISOString();
      return {
        content: [{ type: "text", text: `${formatted} (${tz})` }],
        structuredContent: { timezone: tz, iso, formatted },
      };
    },
  );

  return server;
}

const handler = createMcpHandler(() => createServer(), {
  route: "/mcp",
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handler(request, env, ctx);
  },
};
