import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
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
