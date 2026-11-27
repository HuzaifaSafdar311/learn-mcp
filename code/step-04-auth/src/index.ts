import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import {
  type CallerContext,
  createAuth,
  ensureOAuthResource,
  resolveCallerFromRequest,
  unauthorizedResponse,
} from "./auth";

const NoteCategory = z.enum(["call", "follow-up", "pricing", "general"]);
type NoteCategory = z.infer<typeof NoteCategory>;

interface NoteRecord {
  id: string;
  orgId: string;
  userId: string;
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

function userNotesPrefix(caller: CallerContext): string {
  return `org:${caller.orgId}:user:${caller.userId}:note:`;
}

function userNoteKey(caller: CallerContext, id: string): string {
  return `${userNotesPrefix(caller)}${id}`;
}

function buildServer(
  env: Env,
  caller: CallerContext,
  onResourcesChanged: () => void,
): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "0.1.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Account Notes",
      description:
        "List your saved Stockroom account notes in the current company. Optionally filter by category.",
      inputSchema: z.object({
        category: NoteCategory.optional().describe(
          "Filter notes by category: 'call', 'follow-up', 'pricing', or 'general'",
        ),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().min(1).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ category, limit, cursor }) => {
      const prefix = userNotesPrefix(caller);
      const page = await env.NOTES.list<NoteListMetadata>({
        prefix,
        limit: limit ?? 20,
        cursor,
      });

      const notes = page.keys
        .map((entry) => ({
          id: entry.name.slice(prefix.length),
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
        "Fetch one of your account notes by ID. Call list_notes first if you do not have the ID.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await env.NOTES.get<NoteRecord>(
        userNoteKey(caller, id),
        "json",
      );
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note "${id}" was not found. Call list_notes to see your notes.`,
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
      description: "Save a new personal account note in your current company.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(120),
        body: z.string().trim().min(1).max(4000),
        category: NoteCategory.optional(),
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
        orgId: caller.orgId,
        userId: caller.userId,
        title,
        body,
        category: resolvedCategory,
        createdAt: now,
        updatedAt: now,
      };

      await env.NOTES.put(userNoteKey(caller, id), JSON.stringify(note), {
        metadata: { title, category: resolvedCategory, createdAt: now },
      });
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
      description: "Permanently delete one of your account notes by ID.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const key = userNoteKey(caller, id);
      const existing = await env.NOTES.get(key);
      if (existing === null) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Cannot delete note "${id}" because it does not exist.`,
            },
          ],
        };
      }
      await env.NOTES.delete(key);
      onResourcesChanged();
      return {
        content: [{ type: "text", text: `Deleted note "${id}".` }],
        structuredContent: { deleted: true, id },
      };
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "Admin-only tool that lists members and roles in the signed-in user's company.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      if (caller.role !== "admin" && caller.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `403 Forbidden: only company admins can list company members (your role is "${caller.role}").`,
            },
          ],
        };
      }

      const rows = await env.DB.prepare(
        `SELECT u.id AS userId, u.name, u.email, m.role
         FROM member m
         JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ?
         ORDER BY m.createdAt ASC`,
      )
        .bind(caller.orgId)
        .all<{ userId: string; name: string; email: string; role: string }>();

      const members = rows.results ?? [];
      return {
        content: [
          {
            type: "text",
            text: `Company ${caller.orgId} has ${members.length} member(s).`,
          },
        ],
        structuredContent: { orgId: caller.orgId, members },
      };
    },
  );

  server.registerResource(
    "account-note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const prefix = userNotesPrefix(caller);
        const page = await env.NOTES.list<NoteListMetadata>({
          prefix,
          limit: 50,
        });
        return {
          resources: page.keys.map((entry) => {
            const id = entry.name.slice(prefix.length);
            return {
              uri: `note://${id}`,
              name: entry.metadata?.title ?? id,
              mimeType: "text/plain",
            };
          }),
        };
      },
    }),
    { title: "Stockroom Account Note", mimeType: "text/plain" },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      const note = id
        ? await env.NOTES.get<NoteRecord>(userNoteKey(caller, id), "json")
        : null;
      if (!note) {
        throw new Error(`Note "${id ?? ""}" not found`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `${note.title} [${note.category}]\n\n${note.body}`,
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Account Notes",
      description: "Summarize your Stockroom account notes.",
      argsSchema: { tag: z.string().optional() },
    },
    async ({ tag }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Summarize my Stockroom account notes${
              tag ? ` tagged "${tag}"` : ""
            } using list_notes and get_note.`,
          },
        },
      ],
    }),
  );

  return server;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return Response.json({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        bearer_methods_supported: ["header"],
        scopes_supported: ["openid", "profile", "email", "offline_access"],
      });
    }

    if (url.pathname === "/.well-known/oauth-authorization-server") {
      const auth = createAuth(env, origin);
      return oauthProviderAuthServerMetadata(auth)(request);
    }

    if (url.pathname === "/.well-known/openid-configuration") {
      const auth = createAuth(env, origin);
      return oauthProviderOpenIdConfigMetadata(auth)(request);
    }

    if (url.pathname.startsWith("/api/auth")) {
      if (url.pathname === "/api/auth/oauth2/authorize") {
        await ensureOAuthResource(env.DB, `${origin}/mcp`);
      }
      const auth = createAuth(env, origin);
      return auth.handler(request);
    }

    if (url.pathname === "/sign-in") {
      const next = `${origin}/api/auth/oauth2/authorize${url.search}`;
      return new Response(
        `<!doctype html><html><body style="font-family:system-ui;max-width:360px;margin:48px auto">
<h2>Sign in to Stockroom</h2>
<form id="f" style="display:grid;gap:8px">
  <input id="name" placeholder="Name (for new account)" />
  <input id="email" type="email" placeholder="Email" required />
  <input id="pw" type="password" placeholder="Password (8+ chars)" required />
  <button type="submit">Sign in / Sign up</button>
  <p id="err" style="color:red"></p>
</form>
<script>
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value;
  const password = document.getElementById('pw').value;
  const name = document.getElementById('name').value || email.split('@')[0];
  let r = await fetch('/api/auth/sign-in/email', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ email, password }) });
  if (!r.ok) {
    r = await fetch('/api/auth/sign-up/email', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ name, email, password }) });
  }
  if (r.ok) location.href = ${JSON.stringify(next)};
  else document.getElementById('err').textContent = await r.text();
};
</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }

    if (url.pathname === "/consent") {
      return new Response(
        `<!doctype html><html><body style="font-family:system-ui;max-width:360px;margin:48px auto">
<h2>Authorize Stockroom MCP</h2>
<p>Allow this AI client to access your Stockroom account?</p>
<button id="ok">Allow</button>
<p id="err" style="color:red"></p>
<script>
document.getElementById('ok').onclick = async () => {
  const r = await fetch('/api/auth/oauth2/consent', {
    method:'POST',
    headers:{'content-type':'application/json'},
    body: JSON.stringify({ accept: true, scope: new URLSearchParams(location.search).get('scope') || undefined, oauth_query: location.search.slice(1) })
  });
  const d = await r.json().catch(() => ({}));
  const dest = d.redirectURI || d.url;
  if (dest) location.href = dest;
  else document.getElementById('err').textContent = JSON.stringify(d);
};
</script></body></html>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }

    if (url.pathname === "/mcp") {
      const caller = await resolveCallerFromRequest(request, env);
      if (!caller) {
        return unauthorizedResponse(origin);
      }

      let notifyResourcesChanged = (): void => {};
      const handler = createMcpHandler(
        () => buildServer(env, caller, () => notifyResourcesChanged()),
        { route: "/mcp" },
      );
      notifyResourcesChanged = () => handler.notify.resourcesChanged();
      return handler(request, env, ctx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
