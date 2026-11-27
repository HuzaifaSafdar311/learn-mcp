# Tool Design Comparison: Bad vs. Good

| Aspect | Bad (`do_note` in `src/bad-tool-example.ts`) | Good (`list_notes`, `get_note`, `create_note`, `delete_note` in `src/index.ts`) |
| --- | --- | --- |
| **Naming & granularity** | One vague mega-tool (`do_note`) with an untyped `action` string. | Four focused tools with clear verb+noun names (`list_notes`, `get_note`, `create_note`, `delete_note`). |
| **Descriptions** | Missing—the model has to guess what `action` values exist. | Explicit descriptions explaining when to use each tool and how IDs flow between them. |
| **Input schemas** | Loose `z.string()` and `z.record(z.unknown())`—accepts invalid payloads. | Strict Zod schemas with `.trim().min().max()`, `z.enum(...)` categories, and field `.describe()` hints. |
| **Annotations** | None—host cannot tell reads from destructive deletes. | `readOnlyHint: true` on `list_notes`/`get_note`; `destructiveHint: true` on `delete_note`. |
| **Outputs & errors** | Returns `"ok"` and throws opaque `Error`s. | Returns both human-readable `content` and machine-readable `structuredContent`, plus recoverable `isError: true` guidance. |
| **State** | In-memory `Map`—loses notes across Worker isolates and restarts. | Cloudflare Workers KV (`env.NOTES`), shared across every Worker copy. |
