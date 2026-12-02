import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { app } from "./app";
import { sql, userId } from "./service";
import {
  createConversation,
  submitMessage,
  conversationDetail,
  archiveConversation,
  appendMessage,
  ownConversation,
} from "./chat-store";
const ids: string[] = [];
afterAll(async () => {
  for (const id of ids) await sql`DELETE FROM conversation WHERE id=${id}`;
  await sql.end();
});
describe("durable conversations", () => {
  it("retains attachment bytes and rejects changed content for a repeated message ID", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const body = {
      clientMessageId: randomUUID(),
      message: "Log this photo",
      date: "2098-08-01",
      category: "snack",
      image:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGTkAAAAASUVORK5CYII=",
    };
    await submitMessage(c.id, body);
    const detail = await conversationDetail(c.id);
    const image = detail.messages[0].parts.find((p) => p.type === "image");
    expect(image?.type).toBe("image");
    if (image?.type !== "image") throw new Error("missing attachment");
    const response = await app.request(
      `/api/attachments/${image.attachmentId}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
    await expect(
      submitMessage(c.id, {
        ...body,
        image: body.image.replace("image/png", "image/jpeg"),
      }),
    ).rejects.toThrow("different input");
  });
  it("cancels queued runs and retries failed runs without another user message", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const submitted = await submitMessage(c.id, {
      clientMessageId: randomUUID(),
      message: "How is my protein?",
      date: "2098-08-01",
      category: "snack",
    });
    const path = `/api/conversations/${c.id}/runs/${submitted.runId}`;
    expect(
      (await app.request(path + "/cancel", { method: "POST" })).status,
    ).toBe(200);
    expect((await conversationDetail(c.id)).runs[0].status).toBe("cancelled");
    expect(
      (await app.request(path + "/retry", { method: "POST" })).status,
    ).toBe(409);
    await sql`UPDATE agent_run SET status='failed',error='Test failure' WHERE id=${submitted.runId}`;
    expect(
      (await app.request(path + "/retry", { method: "POST" })).status,
    ).toBe(200);
    const detail = await conversationDetail(c.id);
    expect(detail.messages).toHaveLength(1);
    expect(detail.runs[0].status).toBe("queued");
  });
  it("reconnects to an SSE snapshot from persisted history", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const response = await app.request(`/api/conversations/${c.id}/events`);
    expect(response.headers.get("Content-Type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain(c.id);
    await reader.cancel();
  });

  it("retains ordered messages and replays client IDs without duplicate runs", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const body = {
      clientMessageId: randomUUID(),
      message: "I had yogurt",
      date: "2098-08-01",
      category: "breakfast",
    };
    const [a, b] = await Promise.all([
      submitMessage(c.id, body),
      submitMessage(c.id, body),
    ]);
    expect(a).toEqual(b);
    const detail = await conversationDetail(c.id);
    expect(detail.messages).toHaveLength(1);
    expect(detail.messages[0].sequence).toBe(1);
    expect(detail.title).toBe(body.message);
    expect(detail.runs).toHaveLength(1);
    await expect(
      submitMessage(c.id, { ...body, message: "different" }),
    ).rejects.toThrow("different input");
  });
  it("protects another user’s conversations", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const other = randomUUID();
    await sql`INSERT INTO app_user(id,display_name) VALUES(${other},'Test other')`;
    await sql`UPDATE conversation SET user_id=${other} WHERE id=${c.id}`;
    try {
      await expect(ownConversation(c.id)).rejects.toThrow("not found");
    } finally {
      await sql`UPDATE conversation SET user_id=${userId} WHERE id=${c.id}`;
      await sql`DELETE FROM app_user WHERE id=${other}`;
    }
  });
  it("paginates messages without changing their sequence", async () => {
    const c = await createConversation();
    ids.push(c.id);
    await sql.begin(async (tx) => {
      for (let i = 0; i < 65; i++)
        await appendMessage(tx, c.id, "user", [
          { type: "text", text: String(i) },
        ]);
    });
    const recent = await conversationDetail(c.id);
    expect(recent.hasMore).toBe(true);
    expect(recent.messages[0].sequence).toBe(6);
    const older = await conversationDetail(c.id, 6);
    expect(older.messages.map((m) => m.sequence)).toEqual([1, 2, 3, 4, 5]);
    await archiveConversation(c.id);
    await expect(conversationDetail(c.id)).rejects.toThrow("not found");
  });
});
