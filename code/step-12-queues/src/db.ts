import postgres from "postgres";
import type { TenantContext } from "./tenant";

export interface QueryRunner {
  query<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
}

export interface TenantDatabase {
  forTenant<T>(orgId: string, fn: (tx: QueryRunner) => Promise<T>): Promise<T>;
}

export function resolveTenantConnectionString(
  env: Env,
  ctx: Pick<TenantContext, "tier">,
): string {
  if (ctx.tier === "dedicated") {
    return (
      env.HYPERDRIVE_ENTERPRISE?.connectionString ??
      env.NEON_ENTERPRISE_URL ??
      env.NEON_URL ??
      ""
    );
  }
  return env.HYPERDRIVE?.connectionString ?? env.NEON_URL ?? "";
}

export function createNeonTenantDb(connectionString: string): TenantDatabase {
  return {
    async forTenant<T>(
      orgId: string,
      fn: (tx: QueryRunner) => Promise<T>,
    ): Promise<T> {
      const client = postgres(connectionString, { prepare: false });
      try {
        return await client.begin(async (tx) => {
          await tx.unsafe(`SELECT set_config('app.tenant_id', $1, true)`, [
            orgId,
          ]);
          const runner: QueryRunner = {
            async query<R extends Record<string, unknown>>(
              sql: string,
              params: unknown[] = [],
            ): Promise<R[]> {
              const rows = await tx.unsafe<R[]>(
                sql,
                params as (string | number | boolean | null)[],
              );
              return [...rows];
            },
          };
          return await fn(runner);
        }) as T;
      } finally {
        await client.end();
      }
    },
  };
}
