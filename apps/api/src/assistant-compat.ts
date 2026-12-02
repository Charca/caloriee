import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { submitMessageSchema } from "@caloriee/core/chat";
import { sql, userId, AppError } from "./service";
import { submitMessage, conversationDetail } from "./chat-store";
import { claimRun } from "./agent";
import { runClaimed } from "./agent-worker";
// Compatibility for old callers. New clients submit to a persistent conversation and observe SSE.
export async function legacyAssistant(key: string | undefined, raw: unknown) {
  if (!key || key.length > 160)
    throw new AppError(400, "An Idempotency-Key header is required");
  const digest = createHash("sha256")
    .update(userId + ":legacy:" + key)
    .digest("hex");
  const id = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
  const input = submitMessageSchema.omit({ clientMessageId: true }).parse(raw);
  await sql`INSERT INTO conversation(id,user_id) VALUES(${id},${userId}) ON CONFLICT DO NOTHING`;
  const submitted = await submitMessage(id, { ...input, clientMessageId: id });
  const run = await claimRun(submitted.runId);
  if (run) await runClaimed(run);
  for (let attempt = 0; attempt < 240; attempt++) {
    const detail = await conversationDetail(id);
    const current = detail.runs.find((r) => r.id === submitted.runId)!;
    if (current.status === "completed") {
      const last = detail.messages.filter((m) => m.role === "assistant").at(-1);
      return {
        conversationId: id,
        runId: current.id,
        message:
          last?.parts
            .filter((p) => p.type === "text")
            .map((p) => (p.type === "text" ? p.text : ""))
            .join("\n") ?? "",
        logged: current.changedDiary,
      };
    }
    if (current.status === "failed" || current.status === "cancelled")
      throw new AppError(502, current.error ?? "Assistant turn failed");
    await delay(500);
  }
  throw new AppError(
    503,
    "The turn is still running. Open its conversation to resume observing it.",
  );
}
