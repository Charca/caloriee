import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { sql } from "./index";
const path = fileURLToPath(new URL("../migrations/", import.meta.url));
try {
  await sql`CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  for (const name of (await readdir(path))
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(7821351)`;
      const found =
        await tx`SELECT name FROM schema_migration WHERE name=${name}`;
      if (found.length) return;
      await tx.unsafe(await readFile(`${path}/${name}`, "utf8"));
      await tx`INSERT INTO schema_migration(name) VALUES (${name})`;
      console.log(`Applied ${name}`);
    });
  }
} finally {
  await sql.end();
}
