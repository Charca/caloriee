import { z } from "zod";
import { AppError } from "./service";
import { toolDefinitions } from "./agent-tools";
export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
export type ProviderMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content:
    | string
    | null
    | { type: string; text?: string; image_url?: { url: string } }[];
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
const responseSchema = z.object({
  content: z.string().nullable().optional(),
  tool_calls: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        type: z.literal("function"),
        function: z.object({
          name: z.string().max(100),
          arguments: z.string().max(100000),
        }),
      }),
    )
    .max(10)
    .optional(),
});
export async function modelTurn(
  messages: ProviderMessage[],
  model: string,
  onText?: (text: string) => Promise<void>,
  signal?: AbortSignal,
): Promise<ProviderMessage> {
  let response: Response;
  try {
    response = await fetch(
      `${(process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.AI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          tools: toolDefinitions,
          parallel_tool_calls: false,
          stream: Boolean(onText),
          temperature: 0.2,
        }),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
          : AbortSignal.timeout(45000),
      },
    );
  } catch {
    throw new AppError(
      502,
      "The AI provider did not respond. Retry this turn to continue.",
    );
  }
  if (!response.ok)
    throw new AppError(
      502,
      `The AI provider returned ${response.status}. Check the configured key/model or retry later.`,
    );
  let result: unknown;
  if (!onText) {
    const data: any = await response.json();
    result = data.choices?.[0]?.message;
  } else {
    if (!response.body)
      throw new AppError(502, "The AI provider returned no stream");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "",
      text = "";
    const calls: Record<number, ToolCall> = {};
    const consume = async (line: string) => {
      if (!line.startsWith("data:")) return;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") return;
      const event = JSON.parse(data);
      if (event.error)
        throw new AppError(502, "The AI provider could not finish this turn");
      const delta = event.choices?.[0]?.delta;
      if (!delta) return;
      if (delta.content) {
        text += delta.content;
        await onText(text);
      }
      for (const c of delta.tool_calls ?? []) {
        const current = (calls[c.index] ??= {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        });
        if (c.id) current.id = c.id;
        if (c.function?.name) current.function.name += c.function.name;
        if (c.function?.arguments)
          current.function.arguments += c.function.arguments;
      }
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) await consume(line.replace(/\r$/, ""));
        if (done) {
          if (buffer) await consume(buffer);
          break;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    result = { content: text || null, tool_calls: Object.values(calls) };
  }
  const parsed = responseSchema.safeParse(result);
  if (
    !parsed.success ||
    (!parsed.data.content && !parsed.data.tool_calls?.length)
  )
    throw new AppError(
      502,
      "The AI provider returned an invalid response. No new tool was executed.",
    );
  return {
    role: "assistant",
    content: parsed.data.content ?? null,
    ...(parsed.data.tool_calls?.length
      ? { tool_calls: parsed.data.tool_calls }
      : {}),
  };
}
