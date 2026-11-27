# Step 02: Designing Good Tools — Notes

Live MCP URL: `https://learn-mcp-step-02.huzaifa-mcp.workers.dev/mcp`

## What was built

- Refactored the server into a Stockroom account-notes toolset (`list_notes`, `get_note`, `create_note`, `delete_note`) backed by Cloudflare Workers KV (`env.NOTES`).
- Added tight Zod schemas (`.trim().min().max()`, `category` enum: `"call" | "follow-up" | "pricing" | "general"`), structured outputs alongside text summaries, tool annotations (`readOnlyHint`, `destructiveHint`), and recoverable `isError: true` messages.
- Added `src/bad-tool-example.ts` and `TOOL_DESIGN_COMPARISON.md` contrasting a vague in-memory `do_note` tool with the well-designed KV toolset.

## Create KV namespace before deploying

From `code/step-02-tool-design/`:

```bat
npx wrangler kv namespace create NOTES
```

Copy the returned `id` into `code/step-02-tool-design/wrangler.jsonc` under `kv_namespaces[0].id`, then deploy:

```bat
npm run typecheck
npm test
npm run deploy
```

## Five test prompts for Claude and ChatGPT

1. *"Save a pricing note: Called Ali at Karachi Foods, wants an updated price list on Friday."* (`create_note`)
2. *"Show me all our pricing notes."* (`list_notes` with `category: "pricing"`)
3. *"Open the full details of that Karachi Foods note."* (`get_n
ote`)
4. *"Save a follow-up note: Lahore Traders asked to confirm delivery next Tuesday."* (`create_note` with `category: "follow-up"`)
5. *"Delete the note with ID does-not-exist."* (`delete_note` returning a recoverable error, or delete a real note ID to verify the destructive confirmation)