import { Hono } from "hono";
import { z } from "zod";
import {
  listConversations,
  createConversation,
  conversationDetail,
  submitMessage,
  archiveConversation,
  attachment,
} from "./chat-store";
export const chatRoutes = new Hono();
chatRoutes.get("/conversations", async (c) =>
  c.json(await listConversations()),
);
chatRoutes.post("/conversations", async (c) =>
  c.json(await createConversation(), 201),
);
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
