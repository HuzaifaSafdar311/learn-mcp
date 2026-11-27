# Observability Guide (Stockroom MCP)

## Structured Logging
Every MCP tool call emits one JSON log line via `withToolSpan()` in `src/observability.ts` with:
- `ts`, `level`, `event` (`mcp.tool.call`)
- `traceId`, `requestId`, `orgId`, `userId`
- `tool`, `durationMs`, `status` (`ok` | `error`), and redacted `error` on failure

## Redaction Policy
- `Bearer ...` tokens are masked via `redactSensitive()`.
- Keys matching `/token|secret|password|authorization|api_key|stripe/i` are replaced with `[REDACTED]` via `sanitizeMeta()`.

## Key SLOs
- Tool p95 latency: `< 500ms` (excluding async Workflows/Tasks)
- Tool error rate: `< 1%`
- Eval suite pass rate (`npm run evals`): `100%` on 30 golden prompts
