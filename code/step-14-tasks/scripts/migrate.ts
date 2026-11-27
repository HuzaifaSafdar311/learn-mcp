import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

async function main(): Promise<void> {
  const url = process.env.NEON_URL;
  if (!url) {
    throw new Error("NEON_URL environment variable is required");
  }

  const sql = postgres(url, { max: 1 });
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;

    const dir = join(process.cwd(), "db", "migrations");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const seen = await sql`
        SELECT 1 FROM schema_migrations WHERE filename = ${file}
      `;
      if (seen.length > 0) {
        console.log(`skip ${file}`);
        continue;
      }

      const content = readFileSync(join(dir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(content);
        await tx.unsafe(
          `INSERT INTO schema_migrations (filename) VALUES ($1)`,
          [file],
        );
      });
      console.log(`applied ${file}`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
