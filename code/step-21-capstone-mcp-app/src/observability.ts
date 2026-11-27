import type { TenantContext } from "./tenant";

export interface StructuredLog {
  ts: string;
  level: "info" | "warn" | "error";
  event: string;
  traceId: string;
  requestId: string;
  orgId: string;
  userId: string;
  tool?: string;
  durationMs?: number;
  status?: "ok" | "error";
  error?: string;
}

const REDACT_KEYS = /token|secret|password|authorization|api_key|stripe/i;

export function redactSensitive(value: string): string {
  return value.replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]");
}

export function sanitizeMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (REDACT_KEYS.test(k)) {
      out[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      out[k] = redactSensitive(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logStructured(entry: StructuredLog, sink: (line: string) => void = console.log): StructuredLog {
  sink(JSON.stringify(entry));
  return entry;
}

export async function withToolSpan<T>(
  ctx: Pick<TenantContext, "orgId" | "userId"> & { requestId?: string; traceId?: string },
  tool: string,
  fn: () => Promise<T>,
  sink: (line: string) => void = console.log,
): Promise<T> {
  const start = Date.now();
  const traceId = ctx.traceId ?? crypto.randomUUID();
  const requestId = ctx.requestId ?? crypto.randomUUID();
  try {
    const result = await fn();
    logStructured(
      {
        ts: new Date().toISOString(),
        level: "info",
        event: "mcp.tool.call",
        traceId,
        requestId,
        orgId: ctx.orgId,
        userId: ctx.userId,
        tool,
        durationMs: Date.now() - start,
        status: "ok",
      },
      sink,
    );
    return result;
  } catch (err) {
    const msg = err instanceof Error ? redactSensitive(err.message) : "Unknown error";
    logStructured(
      {
        ts: new Date().toISOString(),
        level: "error",
        event: "mcp.tool.call",
        traceId,
        requestId,
        orgId: ctx.orgId,
        userId: ctx.userId,
        tool,
        durationMs: Date.now() - start,
        status: "error",
        error: msg,
      },
      sink,
    );
    throw err;
  }
}
