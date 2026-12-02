import { randomUUID } from "node:crypto";
import { sql } from "./service";
import { processRun, type RunRow } from "./agent";
import { compactConversation } from "./chat-context";
export async function claimNextRun(
  conversationId?: string,
): Promise<RunRow | undefined> {
  return sql.begin(async (db) => {
    // This short lock serializes claims across API processes, not across model requests.
    await db`SELECT pg_advisory_xact_lock(7821360)`;
    await db`UPDATE agent_run SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,error=CASE WHEN attempts>=3 THEN 'Execution interrupted repeatedly. Review completed actions, then retry.' ELSE error END,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE status='running' AND lease_until<now() AND (${conversationId ?? null}::uuid IS NULL OR conversation_id=${conversationId ?? null})`;
    const [next] =
      await db`SELECT r.id FROM agent_run r JOIN chat_message m ON m.id=r.user_message_id JOIN conversation c ON c.id=r.conversation_id WHERE r.status='queued' AND (${conversationId ?? null}::uuid IS NULL OR r.conversation_id=${conversationId ?? null}) AND c.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM agent_run active WHERE active.conversation_id=r.conversation_id AND active.status='running') AND NOT EXISTS(SELECT 1 FROM agent_run earlier JOIN chat_message em ON em.id=earlier.user_message_id WHERE earlier.conversation_id=r.conversation_id AND earlier.status='queued' AND em.sequence<m.sequence) ORDER BY r.created_at,m.sequence FOR UPDATE OF r SKIP LOCKED LIMIT 1`;
    if (!next) return;
    const [run] =
      await db`UPDATE agent_run SET status='running',lease_token=${randomUUID()},lease_until=now()+interval '90 seconds',attempts=attempts+1,error=NULL,partial_text='',updated_at=now() WHERE id=${next.id} RETURNING *`;
    return run as RunRow;
  });
}
export async function runClaimed(run: RunRow, shutdown?: AbortSignal) {
  const controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(120000),
    ...(shutdown ? [shutdown] : []),
  ]);
  let lastSave = 0;
  const heartbeat = setInterval(() => {
    void sql`UPDATE agent_run SET lease_until=now()+interval '90 seconds' WHERE id=${run.id} AND status='running' AND lease_token=${run.leaseToken} RETURNING id`
      .then((rows) => {
        if (!rows.length) controller.abort();
      })
      .catch(() => controller.abort());
  }, 15000);
  try {
    await processRun(
      run,
      async (text) => {
        if (Date.now() - lastSave < 150) return;
        lastSave = Date.now();
        const rows =
          await sql`UPDATE agent_run SET partial_text=${text},updated_at=now() WHERE id=${run.id} AND status='running' AND lease_token=${run.leaseToken} RETURNING id`;
        if (!rows.length) throw new Error("Run cancelled");
      },
      signal,
    );
    // Compaction is optional maintenance: a failure must not turn a successful meal into a failed run.
    await compactConversation(run.conversationId).catch((e) =>
      console.error("Conversation compaction failed:", e.message),
    );
  } catch (e) {
    await sql`UPDATE agent_run SET status=${shutdown?.aborted ? "queued" : "failed"},error=${shutdown?.aborted ? null : e instanceof Error ? e.message : "Run failed"},lease_until=NULL,partial_text='',updated_at=now(),finished_at=CASE WHEN ${Boolean(shutdown?.aborted)} THEN NULL ELSE now() END WHERE id=${run.id} AND status='running' AND lease_token=${run.leaseToken}`;
  } finally {
    clearInterval(heartbeat);
  }
}
export function startAgentWorker() {
  const shutdown = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = Promise.resolve();
  const tick = () => {
    if (shutdown.signal.aborted) return;
    active = (async () => {
      try {
        const run = await claimNextRun();
        if (run) await runClaimed(run, shutdown.signal);
      } catch (e) {
        console.error(
          "Agent worker:",
          e instanceof Error ? e.message : "Database unavailable",
        );
      } finally {
        if (!shutdown.signal.aborted) timer = setTimeout(tick, 400);
      }
    })();
  };
  tick();
  return async () => {
    shutdown.abort();
    clearTimeout(timer);
    await active;
  };
}
