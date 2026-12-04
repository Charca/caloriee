import { createReadStream } from "node:fs";
import { resolve, basename } from "node:path";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import { sql } from "./index";
import { catalogRow } from "./off-csv";

const file = resolve(process.argv[2] ?? "data/openfoodfacts/products.csv.gz");
const columns = [
  "barcode",
  "name",
  "brand",
  "unit",
  "calories",
  "protein",
  "carbs",
  "fat",
] as const;
const escape = (v: unknown) =>
  v === null
    ? "\\N"
    : String(v)
        .replaceAll("\\", "\\\\")
        .replaceAll("\t", "\\t")
        .replaceAll("\n", "\\n")
        .replaceAll("\r", "\\r");
try {
  await sql.begin(async (tx) => {
    // Serialize importers, while leaving the published catalog available to readers.
    await tx`SELECT pg_advisory_xact_lock(7821352)`;
    await tx`CREATE TEMP TABLE off_stage (LIKE off_catalog INCLUDING DEFAULTS) ON COMMIT DROP`;
    const parser = parse({
      delimiter: "\t",
      columns: (header: string[]) => {
        for (const field of [
          "code",
          "product_name",
          "proteins_100g",
          "carbohydrates_100g",
          "fat_100g",
          "energy-kcal_100g",
        ]) {
          if (!header.includes(field))
            throw new Error(`Missing CSV column: ${field}`);
        }
        const keep = new Set([
          "code",
          "product_name",
          "brands",
          "nutrition_data_per",
          "serving_size",
          "quantity",
          "energy-kj_100g",
          "energy-kcal_100g",
          "energy_100g",
          "proteins_100g",
          "carbohydrates_100g",
          "fat_100g",
        ]);
        return header.map((field) => (keep.has(field) ? field : null));
      },
      bom: true,
    });
    let read = 0,
      kept = 0;
    async function* records() {
      let chunk = "";
      for await (const p of parser) {
        read++;
        const row = catalogRow(p);
        if (!row) continue;
        kept++;
        if (kept % 250000 === 0)
          console.log(
            `Read ${read.toLocaleString()}, accepted ${kept.toLocaleString()} products`,
          );
        chunk += columns.map((c) => escape(row[c])).join("\t") + "\n";
        if (chunk.length >= 65536) {
          yield chunk;
          chunk = "";
        }
      }
      if (chunk) yield chunk;
    }
    const writable =
      await tx`COPY off_stage (barcode,name,brand,unit,calories,protein,carbs,fat) FROM STDIN`.writable();
    // Await both pipelines so file, gzip, parser, and database failures roll back.
    const input = createReadStream(file);
    const source = file.endsWith(".gz")
      ? [input, createGunzip(), parser]
      : [input, parser];
    const abort = new AbortController();
    let firstError: unknown;
    const stop = (error: unknown) => {
      firstError ??= error;
      abort.abort();
      throw error;
    };
    const results = await Promise.allSettled([
      pipeline(source, { signal: abort.signal }).catch(stop),
      pipeline(Readable.from(records()), writable, {
        signal: abort.signal,
      }).catch(stop),
    ]);
    if (firstError) throw firstError;
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    if (!kept)
      throw new Error("No usable products; existing catalog was preserved");
    console.log("Publishing catalog and building search index…");
    await tx`TRUNCATE off_catalog`;
    await tx`DROP INDEX off_catalog_search_idx`;
    await tx`INSERT INTO off_catalog (barcode,name,brand,unit,calories,protein,carbs,fat)
      SELECT DISTINCT ON (barcode) barcode,name,brand,unit,calories,protein,carbs,fat FROM off_stage ORDER BY barcode`;
    await tx`CREATE INDEX off_catalog_search_idx ON off_catalog USING gin(search_vector)`;
    const [count] = await tx`SELECT count(*)::int AS n FROM off_catalog`;
    await tx`INSERT INTO off_catalog_import(id,product_count,source_file) VALUES(true,${count.n},${basename(file)})
      ON CONFLICT(id) DO UPDATE SET imported_at=now(),product_count=excluded.product_count,source_file=excluded.source_file`;
    console.log(
      `Imported ${count.n.toLocaleString()} products (${(read - kept).toLocaleString()} skipped).`,
    );
  });
  await sql`ANALYZE off_catalog`;
} finally {
  await sql.end();
}
