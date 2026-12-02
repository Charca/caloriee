import { describe, it, expect, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "./service";
import {
  createConversation,
  submitMessage,
  conversationDetail,
} from "./chat-store";
import {
  claimRun,
  processRun,
  runRow,
  executeRecordedTool,
  checkpoint,
} from "./agent";
vi.stubEnv("AI_API_KEY", "");
const ids: string[] = [],
  mealIds: string[] = [];
const date = "2098-08-02";
async function turn(conversationId: string, message: string) {
  const submitted = await submitMessage(conversationId, {
    clientMessageId: randomUUID(),
    message,
    date,
    category: "snack",
  });
  const run = await claimRun(submitted.runId);
  await processRun(run!);
  return submitted.runId;
}
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const id of ids) {
    const runs =
      await sql`SELECT id FROM agent_run WHERE conversation_id=${id}`;
    for (const r of runs)
      await sql`DELETE FROM mutation_request WHERE idempotency_key LIKE ${"agent:" + r.id + ":%"} AND operation='agent-tool'`;
    await sql`DELETE FROM conversation WHERE id=${id}`;
  }
  for (const id of mealIds) await sql`DELETE FROM meal_log WHERE id=${id}`;
  await sql.end();
});
describe("multi-turn agent", () => {
  it("resolves a specific previous item after reloading the conversation", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const runId = await turn(c.id, "Log a banana");
    const [call] =
      await sql`SELECT result FROM agent_tool_call WHERE run_id=${runId}`;
    mealIds.push(call.result.id);
    expect((await conversationDetail(c.id)).messages).toHaveLength(3);
    await turn(c.id, "make that 200 g");
    const [item] =
      await sql`SELECT quantity FROM meal_log_item WHERE meal_log_id=${call.result.id}`;
    expect(Number(item.quantity)).toBe(200);
    expect((await conversationDetail(c.id)).messages).toHaveLength(5);
  });
  it("replays a committed tool result after a simulated crash before checkpointing", async () => {
    const c = await createConversation();
    ids.push(c.id);
    const submitted = await submitMessage(c.id, {
      clientMessageId: randomUUID(),
      message: "Log a banana",
      date,
      category: "snack",
    });
    const run = (await claimRun(submitted.runId))!;
    const call = {
      id: "crash-test",
      type: "function" as const,
      function: {
        name: "log_meal",
        arguments: JSON.stringify({
          date,
          category: "snack",
          items: [
            {
              foodId: "10000000-0000-4000-8000-000000000002",
              quantity: 118,
              unit: "g",
            },
          ],
        }),
      },
    };
    await checkpoint(run, [
      { role: "user", content: "Log a banana" },
      { role: "assistant", content: "Logged banana", tool_calls: [call] },
    ]);
    const first = await executeRecordedTool(run, call);
    mealIds.push(JSON.parse(String(first.content)).id);
    await processRun(await runRow(run.id));
    const [count] =
      await sql`SELECT count(*) AS n FROM agent_tool_call WHERE run_id=${run.id}`;
    expect(Number(count.n)).toBe(1);
    const detail = await conversationDetail(c.id);
    expect(detail.runs[0].status).toBe("completed");
    expect(
      detail.messages.filter((m) => m.parts.some((p) => p.type === "meal")),
    ).toHaveLength(1);
  });
  it("uses native tool calls and supplies tool results before asking the model again", async () => {
    vi.stubEnv("AI_API_KEY", "test-key");
    const requests: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        const body = JSON.parse(init.body);
        requests.push(body);
        const message =
          requests.length === 1
            ? {
                content: null,
                tool_calls: [
                  {
                    id: "read-diary",
                    type: "function",
                    function: {
                      name: "get_diary",
                      arguments: JSON.stringify({ date }),
                    },
                  },
                ],
              }
            : { content: "Here is your current protein intake." };
        return new Response(JSON.stringify({ choices: [{ message }] }), {
          status: 200,
        });
      }),
    );
    try {
      const c = await createConversation();
      ids.push(c.id);
      await turn(c.id, "How is my protein?");
      expect(requests).toHaveLength(2);
      expect(
        requests[0].tools.some((t: any) => t.function.name === "log_meal"),
      ).toBe(true);
      expect(requests[1].messages.at(-1).role).toBe("tool");
      expect(requests[1].messages.at(-1).tool_call_id).toBe("read-diary");
      const history = await conversationDetail(c.id);
      expect(history.messages.at(-1)?.parts).toEqual([
        { type: "text", text: "Here is your current protein intake." },
      ]);
    } finally {
      vi.stubEnv("AI_API_KEY", "");
      vi.unstubAllGlobals();
    }
  });
});

it("assembles streamed tool arguments before exposing a complete call", async () => {
  const { modelTurn } = await import("./agent-provider");
  const chunks = [
    {
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: "streamed-call",
                type: "function",
                function: { name: "get_diary", arguments: '{"date":' },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, function: { arguments: '"2098-08-02"}' } },
            ],
          },
        },
      ],
    },
  ];
  const wire =
    chunks.map((c) => "data: " + JSON.stringify(c) + "\n\n").join("") +
    "data: [DONE]\n\n";
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(wire, {
          headers: { "Content-Type": "text/event-stream" },
        }),
    ),
  );
  try {
    const result = await modelTurn(
      [{ role: "user", content: "Read my diary" }],
      "test-model",
      async () => {},
    );
    expect(result.tool_calls?.[0].function.arguments).toBe(
      '{"date":"2098-08-02"}',
    );
    expect(result.tool_calls?.[0].id).toBe("streamed-call");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("preserves provider protocol keys across PostgreSQL round trips and subsequent turns", async () => {
  const { executionContext } = await import("./agent");
  const protocol = {
    role: "assistant" as const,
    content: null,
    tool_calls: [
      {
        id: "persisted-call",
        type: "function" as const,
        function: { name: "get_diary", arguments: JSON.stringify({ date }) },
      },
    ],
  };
  const payload = {
    messages: [
      protocol,
      { role: "tool", tool_call_id: "persisted-call", content: "{}" },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: "data:image/png;base64,aGVsbG8=" },
          },
        ],
      },
    ],
  };
  const [row] = await sql`SELECT ${sql.json(payload)} AS protocol_payload`;
  expect(row.protocolPayload).toEqual(payload);
  const c = await createConversation();
  ids.push(c.id);
  const prior = await submitMessage(c.id, {
    clientMessageId: randomUUID(),
    message: "Check my diary",
    date,
    category: "snack",
  });
  await sql`UPDATE agent_run SET status='completed',checkpoint=${sql.json([payload.messages[0], payload.messages[1], { role: "assistant", content: "Ready." }])} WHERE id=${prior.runId}`;
  const next = await submitMessage(c.id, {
    clientMessageId: randomUUID(),
    message: "And now?",
    date,
    category: "snack",
  });
  const context = await executionContext(await runRow(next.runId));
  expect(
    context.find((m) => m.role === "assistant" && m.tool_calls)?.tool_calls?.[0]
      .id,
  ).toBe("persisted-call");
  expect(context.find((m) => m.role === "tool")?.tool_call_id).toBe(
    "persisted-call",
  );
  expect(context.some((m) => "toolCalls" in m || "toolCallId" in m)).toBe(
    false,
  );
});
