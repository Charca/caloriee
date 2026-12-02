import { sql } from "./service";
import type { ProviderMessage } from "./agent-provider";
export const CONTEXT_CHAR_BUDGET = 60000;
// Preserve complete tool-call groups, never a dangling tool result. Older image bytes are retrieved
// for the two most recent turns; older photos remain visible in the UI through attachment IDs.
export function historyForModel(
  checkpoint: ProviderMessage[],
  preserveImages = false,
): ProviderMessage[] {
  return checkpoint.map((m) => ({
    ...m,
    content: Array.isArray(m?.content)
      ? m.content.map((p) =>
          p.type === "image_url" && !preserveImages
            ? { type: "text", text: "[Photo attached in this earlier turn]" }
            : p,
        )
      : m.content,
  }));
}
export async function contextHistory(
  conversationId: string,
  userMessageId: string,
) {
  const [c] =
    await sql`SELECT summary,summary_through_sequence FROM conversation WHERE id=${conversationId}`;
  const rows =
    await sql`SELECT r.id,r.status,r.checkpoint FROM agent_run r JOIN chat_message m ON m.id=r.user_message_id WHERE r.conversation_id=${conversationId} AND r.status IN ('completed','failed','cancelled') AND m.sequence>${c.summaryThroughSequence} AND m.sequence<(SELECT sequence FROM chat_message WHERE id=${userMessageId}) ORDER BY m.sequence DESC LIMIT 24`;
  let size = 0;
  const history: ProviderMessage[][] = [];
  for (const [index, row] of rows.entries()) {
    const persisted =
      await sql`SELECT provider_call_id,result FROM agent_tool_call WHERE run_id=${row.id} AND status IN ('completed','failed')`;
    const recovered = [...row.checkpoint] as ProviderMessage[];
    for (const call of recovered.flatMap((m) => m.tool_calls ?? [])) {
      if (
        !recovered.some((m) => m.role === "tool" && m.tool_call_id === call.id)
      ) {
        const done = persisted.find((p) => p.providerCallId === call.id);
        if (done)
          recovered.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(done.result),
          });
      }
    }
    const completedIds = new Set(
      recovered.filter((m) => m.role === "tool").map((m) => m.tool_call_id),
    );
    const valid = recovered.flatMap((m) => {
      if (!m.tool_calls) return [m];
      const finished = m.tool_calls.filter((t) => completedIds.has(t.id));
      return finished.length ? [{ ...m, tool_calls: finished }] : [];
    });
    if (row.status !== "completed")
      valid.push({
        role: "assistant",
        content: `[This earlier turn ${row.status}. Any successful tool results above were committed. Reread the diary before further actions.]`,
      });
    const items = historyForModel(valid, index < 2);
    const length = JSON.stringify(historyForModel(valid)).length;
    if (size + length > CONTEXT_CHAR_BUDGET) break;
    history.unshift(items);
    size += length;
  }
  return { summary: c.summary, history: history.flat() };
}
export async function compactConversation(id: string) {
  const [c] =
    await sql`SELECT summary,summary_through_sequence FROM conversation WHERE id=${id}`;
  const rows =
    await sql`SELECT m.sequence,m.parts AS user_parts,r.checkpoint FROM agent_run r JOIN chat_message m ON m.id=r.user_message_id WHERE r.conversation_id=${id} AND r.status IN ('completed','failed','cancelled') AND m.sequence>${c.summaryThroughSequence} ORDER BY m.sequence`;
  const size = rows.reduce(
    (n, r) => n + JSON.stringify(historyForModel(r.checkpoint)).length,
    0,
  );
  if (rows.length <= 12 && size < CONTEXT_CHAR_BUDGET) return;
  // Compact oldest complete turns, leaving recent turns intact. This deterministic digest is
  // deliberately factual: it never promotes an inferred preference into the user's food defaults.
  let retainedSize = 0;
  let keep = 0;
  for (const r of [...rows].reverse()) {
    const n = JSON.stringify(historyForModel(r.checkpoint)).length;
    if (keep >= 8 || retainedSize + n > 30000) break;
    retainedSize += n;
    keep++;
  }
  const older = rows.slice(0, rows.length - Math.max(keep, 1));
  if (!older.length) return;
  const entries = older.map((r) => {
    const items = r.checkpoint as ProviderMessage[];
    const text = (m: ProviderMessage | undefined) =>
      typeof m?.content === "string"
        ? m.content
        : Array.isArray(m?.content)
          ? m.content
              .filter((p) => p.type === "text")
              .map((p) => p.text)
              .join(" ")
          : "";
    return JSON.stringify({
      throughSequence: r.sequence,
      user: (
        text(items[0]) ||
        r.userParts
          .filter((p: any) => p.type === "text")
          .map((p: any) => p.text)
          .join(" ")
      ).slice(0, 1000),
      reply: text(items.at(-1)!).slice(0, 1500),
      tools: items
        .filter((m) => m.tool_calls)
        .flatMap((m) =>
          m.tool_calls!.map((t) => ({
            name: t.function.name,
            arguments: t.function.arguments.slice(0, 1500),
          })),
        ),
      results: items
        .filter((m) => m.role === "tool")
        .map((m) => ({
          callId: m.tool_call_id,
          result: String(m.content).slice(0, 2000),
        })),
    });
  });
  const summary = [c.summary ?? "", ...entries]
    .filter(Boolean)
    .join("\n")
    .slice(-14000);
  await sql`UPDATE conversation SET summary=${summary},summary_through_sequence=${older.at(-1)!.sequence} WHERE id=${id} AND summary_through_sequence=${c.summaryThroughSequence}`;
}
