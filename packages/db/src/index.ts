import postgres from "postgres";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
config({
  path: fileURLToPath(new URL("../../../.env", import.meta.url)),
  quiet: true,
});
export const sql = postgres(
  process.env.DATABASE_URL ??
    "postgres://caloriee:caloriee@127.0.0.1:55433/caloriee",
  {
    // Map SQL column names only. JSONB includes external wire protocols whose keys
    // (tool_calls, tool_call_id, image_url) must survive persistence unchanged.
    transform: { column: postgres.camel.column },
    max: 10,
  },
);
export const DEFAULT_USER_ID = "00000000-0000-4000-8000-000000000001";
export type Db = typeof sql;

export type Query = postgres.Sql<{}> | postgres.TransactionSql<{}>;

export type Transaction = postgres.TransactionSql<{}>;
