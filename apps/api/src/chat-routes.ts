import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { sql, AppError } from "./service";
import { z } from "zod";
import {
  listConversations,
  createConversation,
  conversationDetail,
  submitMessage,
  archiveConversation,
  attachment,
  ownConversation,
} from "./chat-store";
export const chatRoutes = new Hono();
chatRoutes.get("/conversations", async (c) =>
  c.json(await listConversations()),
);
chatRoutes.post("/conversations", async (c) => {
  const input = z
    .object({ id: z.uuid().optional() })
    .parse(await c.req.json().catch(() => ({})));
  return c.json(await createConversation(input.id), 201);
});
chatRoutes.get("/conversations/:id", async (c) =>
  c.json(
    await conversationDetail(
      c.req.param("id"),
      c.req.query("before")
        ? z.coerce.number().int().positive().parse(c.req.query("before"))
        : undefined,
    ),
  ),
);
chatRoutes.post("/conversations/:id/messages", async (c) =>
  c.json(await submitMessage(c.req.param("id"), await c.req.json()), 202),
);
chatRoutes.delete("/conversations/:id", async (c) =>
  c.json(await archiveConversation(c.req.param("id"))),
);
chatRoutes.get("/attachments/:id", async (c) => {
  const a = await attachment(c.req.param("id"));
  return new Response(new Uint8Array(a.data), {
    headers: {
      "Content-Type": a.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// Runs belong to the current user through their conversation. Clients can resume observation
// after a tab reload; the database snapshot, including streamed partial text, is authoritative.
chatRoutes.get("/conversations/:id/events", async (c) => {
  const id = c.req.param("id");
  await ownConversation(id);
  return streamSSE(c, async (stream) => {
    let last = "";
    while (!stream.aborted) {
      const detail = await conversationDetail(id);
      const value = JSON.stringify(detail);
      if (value !== last) {
        await stream.writeSSE({ event: "snapshot", data: value });
        last = value;
      } else await stream.writeSSE({ event: "heartbeat", data: "{}" });
      await stream.sleep(600);
    }
  });
});
chatRoutes.post("/conversations/:id/runs/:runId/retry", async (c) => {
  const id = c.req.param("id"),
    runId = z.uuid().parse(c.req.param("runId"));
  return c.json(
    await sql.begin(async (db) => {
      await ownConversation(id, db, true);
      const [r] =
        await db`SELECT status FROM agent_run WHERE id=${runId} AND conversation_id=${id} FOR UPDATE`;
      if (!r) throw new AppError(404, "Run not found");
      if (r.status !== "failed")
        throw new AppError(409, "Only a failed turn can be retried");
      const later =
        await db`SELECT r.id FROM agent_run r JOIN chat_message m ON m.id=r.user_message_id WHERE r.conversation_id=${id} AND r.status IN ('completed','running') AND m.sequence>(SELECT sequence FROM chat_message WHERE id=(SELECT user_message_id FROM agent_run WHERE id=${runId}))`;
      if (later.length)
        throw new AppError(
          409,
          "A later turn has already run. Send a new message to avoid replaying stale context.",
        );
      await db`UPDATE agent_run SET status='queued',model=CASE WHEN model='local-helper' AND ${Boolean(process.env.AI_API_KEY)} THEN ${process.env.AI_MODEL ?? "gpt-4.1-mini"} ELSE model END,error=NULL,attempts=0,step_count=0,partial_text='',finished_at=NULL,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=${runId}`;
      return { runId };
    }),
  );
});
chatRoutes.post("/conversations/:id/runs/:runId/cancel", async (c) => {
  const id = c.req.param("id"),
    runId = z.uuid().parse(c.req.param("runId"));
  await ownConversation(id);
  const updated =
    await sql`UPDATE agent_run SET status='cancelled',error='Cancelled. Any completed food changes remain saved.',lease_token=NULL,lease_until=NULL,partial_text='',finished_at=now(),updated_at=now() WHERE id=${runId} AND conversation_id=${id} AND status IN ('queued','running') RETURNING id`;
  if (!updated.length) throw new AppError(409, "Run is no longer active");
  return c.json({ ok: true });
});
