import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "./service";
import {
  createConversation,
  submitMessage,
  conversationDetail,
} from "./chat-store";
import { claimNextRun, runClaimed } from "./agent-worker";
import { contextHistory, compactConversation } from "./chat-context";
vi.stubEnv("AI_API_KEY", "");
const ids: string[] = [];
const send = (id: string, message = "How is my protein?") =>
  submitMessage(id, {
    clientMessageId: randomUUID(),
    message,
    date: "2098-08-03",
    category: "snack",
  });
afterAll(async () => {
  for (const id of ids) {
    const runs =
      await sql`SELECT id FROM agent_run WHERE conversation_id=${id}`;
    for (const r of runs)
      await sql`DELETE FROM mutation_request WHERE idempotency_key LIKE ${"agent:" + r.id + ":%"}`;
    await sql`DELETE FROM conversation WHERE id=${id}`;
  }
  vi.unstubAllEnvs();
  await sql.end();
});
describe("durable run scheduling", () => {
  it("claims only one turn per conversation and processes queued turns in order", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const first = await send(c.id),
      second = await send(c.id);
    const a = (await claimNextRun(c.id))!;
    expect(a.id).toBe(first.runId);
    expect(await claimNextRun(c.id)).toBeUndefined();
    await runClaimed(a);
    const b = (await claimNextRun(c.id))!;
    expect(b.id).toBe(second.runId);
    await runClaimed(b);
    expect(
      (await conversationDetail(c.id)).runs.every(
        (r) => r.status === "completed",
      ),
    ).toBe(true);
  });
  it("recovers an expired lease and rejects writes by the previous worker", async () => {
    const c = await createConversation();
    ids.push(c.id);
    await send(c.id);
    const old = (await claimNextRun(c.id))!;
    await sql`UPDATE agent_run SET lease_until=now()-interval '1 second' WHERE id=${old.id}`;
    const replacement = (await claimNextRun(c.id))!;
    expect(replacement.id).toBe(old.id);
    expect(replacement.leaseToken).not.toBe(old.leaseToken);
    await runClaimed(old);
    expect((await conversationDetail(c.id)).runs[0].status).toBe("running");
    await runClaimed(replacement);
    expect((await conversationDetail(c.id)).runs[0].status).toBe("completed");
  });
  it("compacts older turns while preserving their audit history", async () => {
    const c = await createConversation();
    ids.push(c.id);
    for (let i = 0; i < 14; i++) {
      await send(c.id, `How is my protein? Turn ${i}`);
      await runClaimed((await claimNextRun(c.id))!);
    }
    await compactConversation(c.id);
    const [summary] =
      await sql`SELECT summary,summary_through_sequence FROM conversation WHERE id=${c.id}`;
    expect(summary.summary).toContain("protein");
    expect(summary.summaryThroughSequence).toBeGreaterThan(0);
    const next = await send(c.id);
    const [r] =
      await sql`SELECT user_message_id FROM agent_run WHERE id=${next.runId}`;
    const ctx = await contextHistory(c.id, r.userMessageId);
    expect(ctx.summary).toBeTruthy();
    expect(JSON.stringify(ctx.history).length).toBeLessThan(60000);
    expect((await conversationDetail(c.id)).messages.length).toBe(29);
    await runClaimed((await claimNextRun(c.id))!);
  });
});
