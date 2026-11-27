import type { TenantContext } from "./tenant";

export interface BearerClaims {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  scope?: string;
}

export interface SealedStatePayload {
  action: string;
  orgId: string;
  userId: string;
  exp: number;
  data: Record<string, string | number | boolean>;
}

export function verifyBearerClaims(
  claims: BearerClaims,
  expectedIssuer: string,
  expectedAudience: string,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true } | { ok: false; reason: string } {
  if (!claims.sub) return { ok: false, reason: "Missing subject claim" };
  if (claims.iss !== expectedIssuer) return { ok: false, reason: "Invalid token issuer" };
  const audList = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (!audList.includes(expectedAudience)) return { ok: false, reason: "Invalid token audience" };
  if (typeof claims.exp !== "number" || claims.exp <= nowSec) {
    return { ok: false, reason: "Token expired" };
  }
  return { ok: true };
}

export function requireScopes(
  grantedScopeString: string | undefined,
  requiredScopes: string[],
): { ok: true } | { ok: false; missing: string[] } {
  const granted = new Set((grantedScopeString ?? "").split(/\s+/).filter(Boolean));
  const missing = requiredScopes.filter((s) => !granted.has(s));
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Seal an action confirmation token bound to orgId, userId, action, and expiry. */
export async function sealRequestState(
  payload: Omit<SealedStatePayload, "exp">,
  secret: string,
  ttlSec = 300,
): Promise<string> {
  const full: SealedStatePayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(full)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encoded));
  return `${encoded}.${toBase64Url(new Uint8Array(sig))}`;
}

/** Verify an HMAC-sealed requestState and enforce tenant, user, action, and expiry bindings. */
export async function verifyRequestState(
  token: string,
  expected: { orgId: string; userId: string; action: string },
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<{ ok: true; payload: SealedStatePayload } | { ok: false; reason: string }> {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "Malformed requestState" };
  }
  const [encoded, sigB64] = parts;
  const key = await importHmacKey(secret);
  let validSig = false;
  try {
    validSig = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(sigB64),
      new TextEncoder().encode(encoded),
    );
  } catch {
    return { ok: false, reason: "Invalid requestState signature encoding" };
  }
  if (!validSig) return { ok: false, reason: "Invalid requestState signature" };

  const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded))) as SealedStatePayload;
  if (parsed.exp <= nowSec) return { ok: false, reason: "requestState expired" };
  if (parsed.orgId !== expected.orgId || parsed.userId !== expected.userId) {
    return { ok: false, reason: "requestState tenant or user mismatch" };
  }
  if (parsed.action !== expected.action) {
    return { ok: false, reason: "requestState action mismatch" };
  }
  return { ok: true, payload: parsed };
}

/** Frame untrusted DB/CSV text so embedded instructions cannot impersonate system prompts. */
export function wrapUntrustedData(label: string, raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return `<untrusted_data source="${label}">\n${cleaned}\n</untrusted_data>`;
}

export interface AuditEntry {
  ts: string;
  orgId: string;
  userId: string;
  action: string;
  target: string;
  outcome: "allowed" | "denied" | "confirmation_required";
  detail?: string;
}

export function buildAuditEntry(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  action: string,
  target: string,
  outcome: AuditEntry["outcome"],
  detail?: string,
): AuditEntry {
  return {
    ts: new Date().toISOString(),
    orgId: ctx.orgId,
    userId: ctx.userId,
    action,
    target,
    outcome,
    detail,
  };
}
