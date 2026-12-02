import { createHash } from "node:crypto";
import { z } from "zod";
import { submitMessageSchema, type ChatPart } from "@caloriee/core/chat";
import { sql, userId, AppError, getMeal } from "./service";
import type { Query } from "@caloriee/db";
import type { ConversationDetail, ChatMessage, AgentRun } from "@caloriee/core";
export async function ownConversation(
  id: string,
  db: Query = sql,
  lock = false,
) {
  z.uuid().parse(id);
  const rows = lock
    ? await db`SELECT * FROM conversation WHERE id=${id} AND user_id=${userId} AND archived_at IS NULL FOR UPDATE`
    : await db`SELECT * FROM conversation WHERE id=${id} AND user_id=${userId} AND archived_at IS NULL`;
  if (!rows.length) throw new AppError(404, "Conversation not found");
  return rows[0];
}
export async function listConversations() {
  return sql`SELECT id,title,created_at,updated_at FROM conversation WHERE user_id=${userId} AND archived_at IS NULL ORDER BY updated_at DESC,id DESC LIMIT 100`;
}
export async function createConversation(requestedId?: string) {
  if (requestedId) z.uuid().parse(requestedId);
  const [c] =
    await sql`INSERT INTO conversation(id,user_id) VALUES(COALESCE(${requestedId ?? null}::uuid,gen_random_uuid()),${userId}) ON CONFLICT(id) DO UPDATE SET updated_at=conversation.updated_at WHERE conversation.user_id=${userId} AND conversation.archived_at IS NULL RETURNING id,title,created_at,updated_at`;
  if (!c) throw new AppError(404, "Conversation not found");
  return c;
}
export async function appendMessage(
  db: Query,
  conversationId: string,
  role: "user" | "assistant",
  parts: ChatPart[],
  clientMessageId: string | null = null,
) {
  const [c] =
    await db`UPDATE conversation SET next_sequence=next_sequence+1,updated_at=now() WHERE id=${conversationId} RETURNING next_sequence`;
  const [m] =
    await db`INSERT INTO chat_message(conversation_id,sequence,role,parts,client_message_id) VALUES(${conversationId},${c.nextSequence},${role},${db.json(parts)},${clientMessageId}) RETURNING *`;
  return m;
}
export async function conversationDetail(
  id: string,
  before?: number,
): Promise<ConversationDetail> {
  const c = await ownConversation(id);
  const rows =
    await sql`SELECT id,sequence,role,parts,created_at FROM chat_message WHERE conversation_id=${id} AND sequence<${before ?? 2147483647} ORDER BY sequence DESC LIMIT 61`;
  const runs =
    await sql`SELECT id,status,error,partial_text,changed_diary,created_at,step_count FROM agent_run WHERE conversation_id=${id} ORDER BY created_at DESC LIMIT 20`;
  const mealIds = [
    ...new Set(
      rows
        .slice(0, 60)
        .flatMap((r) =>
          (r.parts as ChatPart[]).flatMap((p) =>
            p.type === "meal" ? [p.mealId] : [],
          ),
        ),
    ),
  ];
  const meals = Object.fromEntries(
    await Promise.all(mealIds.map(async (id) => [id, await getMeal(id)])),
  );
  return {
    id: c.id,
    meals,
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messages: rows.slice(0, 60).reverse() as ChatMessage[],
    runs: runs as unknown as AgentRun[],
    hasMore: rows.length > 60,
  };
}
export async function submitMessage(conversationId: string, raw: unknown) {
  const input = submitMessageSchema.parse(raw);
  return sql.begin(async (db) => {
    const c = await ownConversation(conversationId, db, true);
    const [prior] =
      await db`SELECT r.*,m.parts FROM agent_run r JOIN chat_message m ON m.id=r.user_message_id WHERE r.conversation_id=${conversationId} AND m.client_message_id=${input.clientMessageId}`;
    if (prior) {
      const text = prior.parts.find((p: ChatPart) => p.type === "text")?.text;
      const [attachment] =
        await db`SELECT data,mime_type FROM chat_attachment WHERE message_id=${prior.userMessageId}`;
      const imageHash = (data: Buffer | string) =>
        createHash("sha256").update(data).digest("hex");
      const sameImage =
        Boolean(attachment) === Boolean(input.image) &&
        (!attachment ||
          (input.image!.startsWith(`data:${attachment.mimeType};`) &&
            imageHash(attachment.data) ===
              imageHash(Buffer.from(input.image!.split(",")[1], "base64"))));
      if (
        text !== input.message ||
        prior.diaryDate.toISOString().slice(0, 10) !== input.date ||
        prior.category !== input.category ||
        !sameImage
      )
        throw new AppError(
          409,
          "This message ID was already used for different input",
        );
      return { runId: prior.id, messageId: prior.userMessageId };
    }
    const active =
      await db`SELECT id FROM agent_run WHERE conversation_id=${conversationId} AND status IN ('queued','running')`;
    if (active.length >= 5)
      throw new AppError(
        409,
        "Wait for the pending messages to finish before sending more.",
      );
    const m = await appendMessage(
      db,
      conversationId,
      "user",
      [{ type: "text", text: input.message }],
      input.clientMessageId,
    );
    if (input.image) {
      const [head, data] = input.image.split(",");
      const bytes = Buffer.from(data, "base64");
      if (bytes.length > 5 * 1024 * 1024 || !bytes.length)
        throw new AppError(400, "Choose an image smaller than 5 MB");
      const [a] =
        await db`INSERT INTO chat_attachment(message_id,mime_type,data,size_bytes) VALUES(${m.id},${head.slice(5, head.indexOf(";"))},${bytes},${bytes.length}) RETURNING id`;
      await db`UPDATE chat_message SET parts=${db.json([
        { type: "text", text: input.message },
        { type: "image", attachmentId: a.id },
      ])} WHERE id=${m.id}`;
    }
    if (c.title === "New conversation")
      await db`UPDATE conversation SET title=${input.message.slice(0, 70)} WHERE id=${conversationId}`;
    const [run] =
      await db`INSERT INTO agent_run(conversation_id,user_message_id,diary_date,category,model) VALUES(${conversationId},${m.id},${input.date},${input.category},${process.env.AI_API_KEY ? (process.env.AI_MODEL ?? "gpt-4.1-mini") : "local-helper"}) RETURNING id`;
    return { runId: run.id, messageId: m.id };
  });
}
export async function archiveConversation(id: string) {
  return sql.begin(async (db) => {
    await ownConversation(id, db, true);
    const active =
      await db`SELECT id FROM agent_run WHERE conversation_id=${id} AND status IN ('queued','running')`;
    if (active.length)
      throw new AppError(
        409,
        "Finish or cancel pending runs before archiving this conversation",
      );
    await db`UPDATE conversation SET archived_at=now(),updated_at=now() WHERE id=${id}`;
    return { ok: true };
  });
}
export async function attachment(id: string) {
  z.uuid().parse(id);
  const [a] =
    await sql`SELECT a.data,a.mime_type FROM chat_attachment a JOIN chat_message m ON m.id=a.message_id JOIN conversation c ON c.id=m.conversation_id WHERE a.id=${id} AND c.user_id=${userId} AND c.archived_at IS NULL`;
  if (!a) throw new AppError(404, "Attachment not found");
  return a;
}
