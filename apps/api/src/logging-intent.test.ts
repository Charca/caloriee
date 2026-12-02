import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { callTool } from "./agent-tools";
import { assistantPlan } from "./assistant";
import {
  createConversation,
  submitMessage,
  conversationDetail,
} from "./chat-store";
import { claimRun, processRun, executeRecordedTool, checkpoint } from "./agent";
import { sql, getDiary, updateLoggedItem, userId } from "./service";
vi.stubEnv("AI_API_KEY", "");
const conversations: string[] = [],
  meals: string[] = [];
const date = "2098-08-04";
afterAll(async () => {
  for (const id of conversations) {
    const runs =
      await sql`SELECT id FROM agent_run WHERE conversation_id=${id}`;
    for (const r of runs)
      await sql`DELETE FROM mutation_request WHERE idempotency_key LIKE ${"agent:" + r.id + ":%"}`;
    await sql`DELETE FROM conversation WHERE id=${id}`;
  }
  for (const id of meals) await sql`DELETE FROM meal_log WHERE id=${id}`;
  vi.unstubAllEnvs();
  await sql.end();
});
describe("default food logging and live meal references", () => {
  it("treats size descriptions as portion hints during catalog search", async () => {
    const results = await callTool(
      "search_foods",
      { query: "two large bananas" },
      sql,
    );
    expect(Array.isArray(results)&&results.some((f: any) => f.name === "Banana")).toBe(true);
  });
  it.each(["a banana", "I just ate a banana", "a large banana"])(
    "logs %s without requesting confirmation",
    async (text) => {
      const plan = await assistantPlan(text, date, "snack");
      expect(plan.action).toBe("log");
      if (plan.action === "log") {
        expect(plan.items[0].quantity).toBe(text.includes("large") ? 136 : 118);
        expect(plan.items[0].quantitySource).toBe("ai_estimated");
      }
    },
  );
  it("estimates each food independently in a spoken-style list", async () => {
    const plan = await assistantPlan(
      "a banana, a bowl of berries, and half an avocado",
      date,
      "snack",
    );
    expect(plan.action).toBe("log");
    if (plan.action === "log")
      expect(plan.items.map((i) => i.quantity).sort((a, b) => a - b)).toEqual([
        70, 100, 118,
      ]);
  });
  it.each([
    "How many calories are in a banana?",
    "How many grams of protein did I eat today?",
    "I might eat a banana tomorrow",
    "Save my yogurt bowl",
    "Do not log a banana",
    "a recipe with banana and berries",
  ])("does not log %s", async (text) => {
    expect((await assistantPlan(text, date, "snack")).action).toBe("reply");
  });
  it("keeps a card after a later agent failure and hydrates the current quantities", async () => {
    const c = await createConversation();
    conversations.push(c.id);
    const submitted = await submitMessage(c.id, {
      clientMessageId: randomUUID(),
      message: "a banana",
      date,
      category: "snack",
    });
    const run = (await claimRun(submitted.runId))!;
    const call = {
      id: "log-default",
      type: "function" as const,
      function: {
        name: "log_meal",
        arguments: JSON.stringify({
          date,
          category: "snack",
          items: [
            {
              foodId: "10000000-0000-4000-8000-000000000002",
              unit: "g",
              portionHint: "medium banana",
            },
          ],
        }),
      },
    };
    await checkpoint(run, [
      { role: "user", content: "a banana" },
      { role: "assistant", content: null, tool_calls: [call] },
    ]);
    const result = await executeRecordedTool(run, call);
    const mealId = JSON.parse(String(result.content)).id;
    meals.push(mealId);
    await executeRecordedTool(run, call);
    await sql`UPDATE agent_run SET status='failed',error='Simulated response failure' WHERE id=${run.id}`;
    let detail = await conversationDetail(c.id);
    expect(
      detail.messages.filter((m) => m.parts.some((p) => p.type === "meal")),
    ).toHaveLength(1);
    expect(detail.meals[mealId]?.items[0].quantity).toBe(118);
    const meal = detail.meals[mealId]!;
    await sql.begin((db) =>
      updateLoggedItem(db, mealId, meal.items[0].id, {
        version: meal.version,
        quantity: 200,
      }),
    );
    detail = await conversationDetail(c.id);
    expect(detail.meals[mealId]?.items[0].quantity).toBe(200);
    expect(detail.meals[mealId]?.nutrition.calories).toBe(178);
    await sql`DELETE FROM meal_log WHERE id=${mealId}`;
    expect((await conversationDetail(c.id)).meals[mealId]).toBeNull();
  });
});
