import { it, expect, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { sql } from "@caloriee/db";
const exec = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));
afterAll(async () => {
  await sql.end();
});
it("imports quoted gzip TSV, replaces a snapshot, and preserves it on truncated gzip", async () => {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM off_catalog`;
  // Do not replace a preexisting test fixture catalog.
  expect(n).toBe(0);
  const dir = await mkdtemp(join(tmpdir(), "caloriee-off-"));
  const file = join(dir, "fixture.csv.gz");
  const header =
    "code\tproduct_name\tbrands\tenergy-kcal_100g\tproteins_100g\tcarbohydrates_100g\tfat_100g\n";
  const run = () =>
    exec(
      process.execPath,
      ["--import", "tsx", "packages/db/src/import-off.ts", file],
      {
        cwd: root,
        env: { ...process.env },
        timeout: 15000,
      },
    );
  try {
    await writeFile(
      file,
      gzipSync(
        header +
          '0012345678901\t"Quoted\tname\nwith newline"\tBrand\0\t100\t\t5\t0\n',
      ),
    );
    await run();
    const [row] = await sql`SELECT * FROM off_catalog`;
    expect(row).toMatchObject({
      barcode: "0012345678901",
      name: "Quoted\tname\nwith newline",
      calories: 100,
      protein: null,
      fat: 0,
    });
    await run();
    expect((await sql`SELECT count(*)::int AS n FROM off_catalog`)[0].n).toBe(
      1,
    );
    const broken = gzipSync(
      header + "0012345678902\tNew product\tBrand\t200\t1\t2\t3\n",
    );
    await writeFile(file, broken.subarray(0, broken.length - 8));
    await expect(run()).rejects.toThrow();
    expect(
      (await sql`SELECT barcode FROM off_catalog`).map((r) => r.barcode),
    ).toEqual(["0012345678901"]);
    await writeFile(
      file,
      gzipSync(header + "0012345678902\tReplacement\tBrand\t200\t1\t2\t3\n"),
    );
    await run();
    expect(
      (await sql`SELECT barcode FROM off_catalog`).map((r) => r.barcode),
    ).toEqual(["0012345678902"]);
  } finally {
    await sql`TRUNCATE off_catalog, off_catalog_import`;
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
