import postgres from "postgres";

export interface QueryRunner {
  query<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
}

export function createNeonRunner(connectionString: string): QueryRunner {
  return {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ): Promise<T[]> {
      const client = postgres(connectionString, { prepare: false });
      try {
        const rows = await client.unsafe<T[]>(
          sql,
          params as (string | number | boolean | null)[],
        );
        return [...rows];
      } finally {
        await client.end();
      }
    },
  };
}
