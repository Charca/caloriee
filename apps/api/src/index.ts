import { serve } from "@hono/node-server";
import { app } from "./app";
import { sql } from "./service";
import { startAgentWorker } from "./agent-worker";
if (process.env.ALLOW_DEFAULT_USER !== "true")
  throw new Error(
    "This build has no authentication. Set ALLOW_DEFAULT_USER=true for local testing only.",
  );
const port = Number(process.env.PORT ?? 3001);
const server = serve(
  { fetch: app.fetch, port, hostname: process.env.API_HOST ?? "127.0.0.1" },
  () =>
    console.log(
      `Caloriee API listening on http://127.0.0.1:${port} (default test user)`,
    ),
);
const stopWorker = startAgentWorker();
async function stop() {
  await stopWorker();
  server.close();
  if ("closeAllConnections" in server) server.closeAllConnections();
  await sql.end();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
