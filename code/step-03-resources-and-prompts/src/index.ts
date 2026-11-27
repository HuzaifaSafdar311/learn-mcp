import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const NOTE_PREFIX = "note:";

const NoteCategory = z.enum(["call", "follow-up", "pricing", "general"]);
type NoteCategory = z.infer<typeof NoteCategory>;

interface NoteRecord {
  id: string;
  title: string;
  body: string;
  category: NoteCategory;
  createdAt: string;
  updatedAt: string;
}

interface NoteListMetadata {
  title: string;
  category: NoteCategory;
  createdAt: string;
}

function noteKey(id: string): string {
  return `${NOTE_PREFIX}${id}`;
}

function buildServer(env: Env, onResourcesChanged: () => void): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "0.1.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Account Notes",
      description:
        "List saved Stockroom account notes (id, title, category, createdAt). Use this to find note IDs before calling get_note or delete_note, or to review recent rep activity. Optionally filter by category.",
      inputSchema: z.object({
        category: NoteCategory.optional().describe(
          "Filter notes by category: 'call', 'follow-up', 'pricing', or 'general'",
        ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximum number of notes to return (1-50, default 20)"),
        cursor: z
          .string()
          .min(1)
          .optional()
          .describe("Pagination cursor returned by a previous list_notes call"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ category, limit, cursor }) => {
      const page = await env.NOTES.list<NoteListMetadata>({
        prefix: NOTE_PREFIX,
        limit: limit ?? 20,
        cursor,
      });

      const notes = page.keys
        .map((entry) => ({
          id: entry.name.slice(NOTE_PREFIX.length),
          title: entry.metadata?.title ?? "(untitled)",
          category: entry.metadata?.category ?? ("general" as NoteCategory),
          createdAt: entry.metadata?.createdAt ?? "",
        }))
        .filter((note) => (category ? note.category === category : true));

      const nextCursor = page.list_complete ? undefined : page.cursor;
      const summary =
        notes.length === 0
          ? "No notes found."
          : `Found ${notes.length} note(s): ${notes
              .map((n) => `[${n.id}] ${n.title} (${n.category})`)
              .join("; ")}`;

      return {
        content: [{ type: "text", text: summary }],
        structuredContent: {
          notes,
          count: notes.length,
          ...(nextCursor ? { nextCursor } : {}),
        },
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Account Note",
      description:
        "Fetch the full text and metadata of a single account note by its ID. Call list_notes first if you do not have the note ID.",
      inputSchema: z.object({
        id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("The note ID returned by create_note or list_notes"),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await env.NOTES.get<NoteRecord>(noteKey(id), "json");
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note "${id}" was not found. Call list_notes to see available note IDs.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `[${note.id}] ${note.title} (${note.category})\n${note.body}`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Account Note",
      description:
        "Save a new account note for a Stockroom sales rep (for example, call summaries, follow-up reminders, or pricing requests).",
      inputSchema: z.object({
        title: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .describe("Short note title, e.g. 'Karachi Foods - Friday price list'"),
        body: z
          .string()
          .trim()
          .min(1)
          .max(4000)
          .describe("Full note details"),
        category: NoteCategory.optional().describe(
          "Note category: 'call', 'follow-up', 'pricing', or 'general' (defaults to 'general')",
        ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, body, category }) => {
      const id = crypto.randomUUID().slice(0, 8);
      const now = new Date().toISOString();
      const resolvedCategory: NoteCategory = category ?? "general";

      const note: NoteRecord = {
        id,
        title,
        body,
        category: resolvedCategory,
        createdAt: now,
        updatedAt: now,
      };

      const metadata: NoteListMetadata = {
        title,
        category: resolvedCategory,
        createdAt: now,
      };

      await env.NOTES.put(noteKey(id), JSON.stringify(note), { metadata });
      onResourcesChanged();

      return {
        content: [
          {
            type: "text",
            text: `Created note [${id}] "${title}" (${resolvedCategory}).`,
          },
        ],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Account Note",
      description:
        "Permanently delete an account note by ID. Verify the ID with list_notes or get_note before deleting.",
      inputSchema: z.object({
        id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("The note ID to delete"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const existing = await env.NOTES.get(noteKey(id));
      if (existing === null) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Cannot delete note "${id}" because it does not exist. Call list_notes to check current note IDs.`,
            },
          ],
        };
      }

      await env.NOTES.delete(noteKey(id));
      onResourcesChanged();

      return {
        content: [{ type: "text", text: `Deleted note "${id}".` }],
        structuredContent: { deleted: true, id },
      };
    },
  );

  server.registerResource(
    "account-note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const page = await env.NOTES.list<NoteListMetadata>({
          prefix: NOTE_PREFIX,
          limit: 50,
        });
        return {
          resources: page.keys.map((entry) => {
            const id = entry.name.slice(NOTE_PREFIX.length);
            const title = entry.metadata?.title ?? id;
            const category = entry.metadata?.category ?? "general";
            return {
              uri: `note://${id}`,
              name: title,
              description: `Stockroom account note (${category})`,
              mimeType: "text/plain",
            };
          }),
        };
      },
    }),
    {
      title: "Stockroom Account Note",
      description: "Read-only account note stored in Workers KV.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      const note = id
        ? await env.NOTES.get<NoteRecord>(noteKey(id), "json")
        : null;
      if (!note) {
        throw new Error(`Note "${id ?? ""}" not found`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `${note.title} [${note.category}]\nCreated: ${note.createdAt}\n\n${note.body}`,
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Account Notes",
      description:
        "Prepare a concise summary of Stockroom account notes, optionally filtered by tag/category.",
      argsSchema: {
        tag: z
          .string()
          .optional()
          .describe(
            "Optional category tag to focus on: 'call', 'follow-up', 'pricing', or 'general'",
          ),
      },
    },
    async ({ tag }) => {
      const scope = tag ? `tagged "${tag}"` : "across all categories";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Summarize our Stockroom account notes ${scope}. First call list_notes${
                tag ? ` (category: "${tag}")` : ""
              }, then read any relevant notes with get_note or attached note://{id} resources, and group action items by customer and due date.`,
            },
          },
        ],
      };
    },
  );

  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    let notifyResourcesChanged = (): void => {};
    const handler = createMcpHandler(
      () => buildServer(env, () => notifyResourcesChanged()),
      { route: "/mcp" },
    );
    notifyResourcesChanged = () => handler.notify.resourcesChanged();
    return handler(request, env, ctx);
  },
};
