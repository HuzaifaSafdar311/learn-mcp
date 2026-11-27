import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";
import { D1Dialect } from "kysely-d1";

export type CompanyRole = "owner" | "admin" | "member";

export interface CallerContext {
  userId: string;
  orgId: string;
  role: CompanyRole;
}

export function createAuth(env: Env, origin: string) {
  return betterAuth({
    database: {
      dialect: new D1Dialect({ database: env.DB }),
      type: "sqlite",
    },
    secret: env.BETTER_AUTH_SECRET ?? "dev-only-secret-change-in-production-32chars",
    baseURL: env.BETTER_AUTH_URL ?? origin,
    emailAndPassword: { enabled: true },
    plugins: [
      jwt(),
      organization(),
      oauthProvider({
        loginPage: "/sign-in",
        consentPage: "/consent",
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        enforcePerClientResources: false,
        scopes: ["openid", "profile", "email", "offline_access"],
      }),
    ],
  });
}

export async function ensureOAuthResource(
  db: D1Database,
  resourceUri: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO oauthResource (id, identifier, name, disabled, createdAt, updatedAt)
       VALUES (?, ?, 'Stockroom MCP', 0, ?, ?)`,
    )
    .bind(`res_${crypto.randomUUID().slice(0, 8)}`, resourceUri, now, now)
    .run();
}

export async function ensurePersonalOrganization(
  db: D1Database,
  userId: string,
  name: string,
): Promise<string> {
  const existing = await db
    .prepare(
      `SELECT organizationId FROM member WHERE userId = ? ORDER BY createdAt ASC LIMIT 1`,
    )
    .bind(userId)
    .first<{ organizationId: string }>();

  if (existing) {
    return existing.organizationId;
  }

  const orgId = `org_${crypto.randomUUID().slice(0, 8)}`;
  const memberId = `mem_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const slug = `${orgId}`;

  await db.batch([
    db
      .prepare(
        `INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)`,
      )
      .bind(orgId, `${name}'s Company`, slug, now),
    db
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'admin', ?)`,
      )
      .bind(memberId, orgId, userId, now),
  ]);

  return orgId;
}

export async function resolveCallerFromRequest(
  request: Request,
  env: Env,
): Promise<CallerContext | null> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return null;
  }

  let userId: string | undefined;
  let referenceId: string | null = null;

  if (token.split(".").length === 3) {
    try {
      const origin = new URL(request.url).origin;
      const auth = createAuth(env, origin);
      const jwksRes = await auth.handler(
        new Request(`${origin}/api/auth/jwks`),
      );
      if (jwksRes.ok) {
        const jwks = (await jwksRes.json()) as JSONWebKeySet;
        const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
          issuer: `${origin}/api/auth`,
          audience: `${origin}/mcp`,
        });
        userId = typeof payload.sub === "string" ? payload.sub : undefined;
        referenceId =
          typeof payload.reference_id === "string" ? payload.reference_id : null;
      }
    } catch {
      return null;
    }
  } else {
    // Fallback for opaque OAuth access tokens stored in D1.
    const tokenRow = await env.DB.prepare(
      `SELECT userId, referenceId, expiresAt FROM oauthAccessToken WHERE token = ? LIMIT 1`,
    )
      .bind(token)
      .first<{ userId: string; referenceId: string | null; expiresAt: string | null }>();

    if (!tokenRow) {
      return null;
    }
    if (tokenRow.expiresAt && new Date(tokenRow.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    userId = tokenRow.userId;
    referenceId = tokenRow.referenceId;
  }

  if (!userId) {
    return null;
  }

  const user = await env.DB.prepare(`SELECT id, name FROM user WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<{ id: string; name: string }>();
  if (!user) {
    return null;
  }

  const orgId =
    referenceId ??
    (await ensurePersonalOrganization(env.DB, user.id, user.name));

  // Always re-check membership and role against D1 on every request.
  const membership = await env.DB.prepare(
    `SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1`,
  )
    .bind(orgId, user.id)
    .first<{ role: string }>();

  if (!membership) {
    return null;
  }

  const role: CompanyRole =
    membership.role === "owner" || membership.role === "admin"
      ? membership.role
      : "member";

  return { userId: user.id, orgId, role };
}

export function unauthorizedResponse(origin: string): Response {
  return new Response(
    JSON.stringify({
      error: "unauthorized",
      message: "Bearer token required. Authenticate via OAuth.",
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      },
    },
  );
}
