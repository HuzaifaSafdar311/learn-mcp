# Step 03: Resources and Prompts — Notes

Live MCP URL: `https://learn-mcp-step-03.huzaifa-mcp.workers.dev/mcp` *(update after deploying)*

## Primitive breakdown (Tool vs Resource vs Prompt)

- **Tools (`list_notes`, `get_note`, `create_note`, `delete_note`) — model-controlled:** The model decides when to search, read, create, or delete notes during a conversation.
- **Resources (`note://{id}` template) — app/user-controlled:** Read-only account notes addressed by URI so a user or host app can attach a specific note directly as conversation context.
- **Prompt (`summarize_notes`) — user-controlled:** A named message template with an optional `tag` argument that a user picks to kick off a weekly summary.

## Why prompts are rarely used today vs. Skills over MCP (Step 10)

MCP prompts require the user to manually pick a slash command, and client support varies. **Skills over MCP** (Step 10) publish reusable procedures as `skill://` resources that the model discovers and loads automatically when relevant, working consistently across clients.

## List-changed notifications on Workers

`create_note` and `delete_note` call `handler.notify.resourcesChanged()`. Because Workers are stateless and horizontally scaled, that notification only reaches clients with an active `subscriptions/listen` stream on the same Worker instance—which is expected here (Step 15 covers durable Events).
