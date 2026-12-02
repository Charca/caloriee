import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  Sparkles,
  Plus,
  Camera,
  PenLine,
  ChartNoAxesColumn,
  BookOpen,
  Send,
  Image as ImageIcon,
  ChevronDown,
  LoaderCircle,
  X,
  Trash2,
  RefreshCw,
  Square,
  History,
} from "lucide-react";
import {
  categories,
  type Category,
  type Conversation,
  type ConversationDetail,
  type SubmitMessage,
  type ChatMessage,
} from "@caloriee/core";
import { api } from "./api";
import { Mascot } from "./Mascot";
import { MealCard } from "./MealCard";
import type { Meal } from "@caloriee/core";
type Props = {
  date: string;
  category: Category;
  setCategory: (v: Category) => void;
  mode: "ai" | "local";
  draft: string;
  setDraft: (v: string) => void;
  image: string | undefined;
  setImage: (v: string | undefined) => void;
  open: boolean;
  setOpen: (v: boolean) => void;
  photo: () => void;
  onDiaryChanged: () => Promise<unknown>;
};
export function ChatPanel(p: Props) {
  const [list, setList] = useState<Conversation[]>([]);
  const [id, setId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const loadingOlder = useRef(false);
  const seen = useRef(new Set<string>());
  const change = useRef(p.onDiaryChanged);
  change.current = p.onDiaryChanged;
  const pending = useRef<{
    conversationId: string;
    body: SubmitMessage;
  } | null>(null);
  const creating = useRef<string | null>(null);
  const loadList = async () => {
    const rows = await api<Conversation[]>("/conversations");
    setList(rows);
    return rows;
  };
  useEffect(() => {
    let alive = true;
    loadList()
      .then((rows) => {
        if (!alive) return;
        const saved = localStorage.getItem("caloriee-conversation");
        const selected =
          saved === "new"
            ? null
            : (rows.find((c) => c.id === saved)?.id ?? rows[0]?.id ?? null);
        setId(selected);
        setLoading(false);
      })
      .catch((e) => {
        if (alive) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!id) {
      setDetail(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError("");
    const apply = (snapshot: ConversationDetail) => {
      if (!alive) return;
      setDetail((old) => {
        const messages =
          old?.id === snapshot.id
            ? [
                ...new Map(
                  [...old.messages, ...snapshot.messages].map((m) => [m.id, m]),
                ).values(),
              ].sort((a, b) => a.sequence - b.sequence)
            : snapshot.messages;
        return {
          ...snapshot,
          meals: {
            ...(old?.id === snapshot.id ? old.meals : {}),
            ...snapshot.meals,
          },
          messages,
          hasMore:
            old?.id === snapshot.id &&
            old.messages.length > snapshot.messages.length
              ? old.hasMore
              : snapshot.hasMore,
        };
      });
      for (const run of snapshot.runs) {
        if (
          ["completed", "failed", "cancelled"].includes(run.status) &&
          !seen.current.has(run.id)
        ) {
          seen.current.add(run.id);
          if (run.changedDiary) void change.current();
        }
      }
      setLoading(false);
    };
    api<ConversationDetail>(`/conversations/${id}`)
      .then(apply)
      .catch((e) => {
        if (alive) {
          setError(e.message);
          setLoading(false);
        }
      });
    const stream = new EventSource(`/api/conversations/${id}/events`);
    stream.addEventListener("snapshot", (event) => {
      try {
        apply(JSON.parse(event.data));
        setConnected(true);
      } catch {
        setError(
          "Could not read the conversation update. Reload the conversation.",
        );
      }
    });
    stream.onopen = () => setConnected(true);
    stream.onerror = () => {
      if (alive) setConnected(false);
    };
    return () => {
      alive = false;
      stream.close();
    };
  }, [id]);
  const active =
    detail?.runs.find((r) => r.status === "running") ??
    detail?.runs.find((r) => r.status === "queued");
  useEffect(() => {
    if (loadingOlder.current) {
      loadingOlder.current = false;
      return;
    }
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [detail?.messages.length, active?.partialText, active?.status]);
  const select = (value: string | null) => {
    pending.current = null;
    creating.current = null;
    setId(value);
    setDetail(null);
    setError("");
    setConnected(true);
    localStorage.setItem("caloriee-conversation", value ?? "new");
  };
  const send = async (text = p.draft) => {
    if (!text.trim() || submitting || active) return;
    setSubmitting(true);
    setError("");
    try {
      let conversationId = id;
      if (!conversationId) {
        const candidate = creating.current ?? crypto.randomUUID();
        creating.current = candidate;
        const created = await api<Conversation>("/conversations", {
          id: candidate,
        });
        conversationId = created.id;
        setId(conversationId);
        localStorage.setItem("caloriee-conversation", conversationId);
      }
      const previous = pending.current;
      const body: SubmitMessage =
        previous?.conversationId === conversationId &&
        previous.body.message === text &&
        previous.body.date === p.date &&
        previous.body.image === p.image
          ? previous.body
          : {
              clientMessageId: crypto.randomUUID(),
              message: text,
              date: p.date,
              category: p.category,
              ...(p.image ? { image: p.image } : {}),
            };
      pending.current = { conversationId, body };
      await api(`/conversations/${conversationId}/messages`, body);
      pending.current = null;
      p.setDraft("");
      p.setImage(undefined);
      setDetail(
        await api<ConversationDetail>(`/conversations/${conversationId}`),
      );
      await loadList();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };
  const control = async (runId: string, action: "retry" | "cancel") => {
    if (!id) return;
    try {
      setError("");
      await api(`/conversations/${id}/runs/${runId}/${action}`, {});
      setDetail(await api<ConversationDetail>(`/conversations/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const older = async () => {
    if (!id || !detail?.messages.length) return;
    try {
      const oldHeight = bodyRef.current?.scrollHeight ?? 0,
        oldTop = bodyRef.current?.scrollTop ?? 0;
      const data = await api<ConversationDetail>(
        `/conversations/${id}?before=${detail.messages[0].sequence}`,
      );
      loadingOlder.current = true;
      requestAnimationFrame(() => {
        if (bodyRef.current)
          bodyRef.current.scrollTop =
            oldTop + bodyRef.current.scrollHeight - oldHeight;
      });
      setDetail((old) =>
        old
          ? {
              ...old,
              meals: { ...old.meals, ...data.meals },
              messages: [...data.messages, ...old.messages],
              hasMore: data.hasMore,
            }
          : old,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const archive = async () => {
    if (!id) return;
    try {
      await api(`/conversations/${id}`, undefined, "DELETE");
      select(null);
      await loadList();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <button
        className="mobile-chat-toggle"
        aria-label="Open Caloriee assistant"
        onClick={() => p.setOpen(!p.open)}
      >
        <Sparkles size={21} />
      </button>
      <aside className={`assistant-panel ${p.open ? "mobile-open" : ""}`}>
        <div className="assistant-header">
          <div className="assistant-brand">
            <Sparkles size={24} />
            <strong>
              Caloriee <span>AI</span>
            </strong>
          </div>
          <button
            className="icon-button mobile-close"
            aria-label="Close assistant"
            onClick={() => p.setOpen(false)}
          >
            <X size={18} />
          </button>
          <span className="assistant-status">
            <span />
            {p.mode === "ai" ? "Your daily copilot" : "Local helper"}
            {!connected ? " · Reconnecting…" : ""}
          </span>
        </div>
        <div className="conversation-toolbar">
          <History size={15} />
          <select
            aria-label="Conversation history"
            value={id ?? ""}
            disabled={submitting || loading}
            onChange={(e) => select(e.target.value || null)}
          >
            <option value="">New conversation</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            title="New conversation"
            aria-label="New conversation"
            disabled={submitting}
            onClick={() => select(null)}
          >
            <Plus size={17} />
          </button>
          {id && (
            <button
              className="icon-button"
              title="Archive conversation"
              aria-label="Archive conversation"
              disabled={Boolean(active) || submitting}
              onClick={archive}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
        {error && (
          <div className="chat-error" role="alert">
            {error}
            <button
              aria-label="Dismiss chat error"
              onClick={() => setError("")}
            >
              <X size={13} />
            </button>
          </div>
        )}
        <div
          ref={bodyRef}
          className={`assistant-body ${detail?.messages.length ? "has-chat" : ""}`}
        >
          {loading ? (
            <div className="chat-thinking chat-loading">
              <LoaderCircle className="spin" size={16} />
              Loading conversation…
            </div>
          ) : !detail?.messages.length ? (
            <>
              <div className="assistant-welcome">
                <div className="mascot-glow" />
                <Mascot />
                <h2>
                  A little help,
                  <br />a healthier you.
                </h2>
                <p>
                  Your meals, your goals, your everyday.
                  <br />
                  Let’s make tracking feel effortless.
                </p>
              </div>
              <div className="suggestions">
                <button onClick={p.photo}>
                  <Camera size={18} />
                  <span>Log a meal from a photo</span>
                  <Plus size={14} />
                </button>
                <button
                  onClick={() =>
                    p.setDraft("Log 150 g of Greek yogurt and 30 g of berries")
                  }
                >
                  <PenLine size={18} />
                  <span>“Yogurt and berries for breakfast”</span>
                  <Plus size={14} />
                </button>
                <button onClick={() => send("How is my protein today?")}>
                  <ChartNoAxesColumn size={18} />
                  <span>How’s my protein today?</span>
                  <Plus size={14} />
                </button>
                <button onClick={() => send("Log half my yogurt bowl")}>
                  <BookOpen size={18} />
                  <span>Add half my usual yogurt bowl</span>
                  <Plus size={14} />
                </button>
              </div>
              <div className="assistant-tip">
                <Sparkles size={14} />
                <p>
                  {p.mode === "ai"
                    ? "Your conversation is saved. Pick up where you left off."
                    : "The local helper supports your library and simple follow-up edits. Connect an AI key for broader conversations."}
                </p>
              </div>
            </>
          ) : (
            <div className="chat-messages">
              {detail.hasMore && (
                <button className="text-button" onClick={older}>
                  Load earlier messages
                </button>
              )}
              {detail.messages.map((m) => (
                <div key={m.id} className={`chat-message ${m.role}`}>
                  <span>
                    {m.role === "assistant" ? <Sparkles size={14} /> : null}
                    {m.role === "assistant" ? "Caloriee" : "You"}
                  </span>
                  {m.parts.map((part, index) =>
                    part.type === "text" ? (
                      <p key={index}>{part.text}</p>
                    ) : part.type === "meal" ? (
                      <MealCard
                        key={index}
                        mealId={part.mealId}
                        meal={detail.meals[part.mealId]}
                        onUpdate={(id, meal) =>
                          setDetail((old) =>
                            old
                              ? { ...old, meals: { ...old.meals, [id]: meal } }
                              : old,
                          )
                        }
                        onDiaryChanged={() => change.current()}
                      />
                    ) : (
                      <a
                        key={index}
                        href={`/api/attachments/${part.attachmentId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <img
                          className="chat-photo"
                          alt="Attached meal"
                          src={`/api/attachments/${part.attachmentId}`}
                        />
                      </a>
                    ),
                  )}
                </div>
              ))}
              {active && (
                <div className="chat-live" aria-live="polite">
                  {active.partialText ? (
                    <div className="chat-message assistant">
                      <span>
                        <Sparkles size={14} />
                        Caloriee
                      </span>
                      <p>{active.partialText}</p>
                    </div>
                  ) : (
                    <div className="chat-thinking">
                      <LoaderCircle className="spin" size={15} />
                      {active.status === "queued"
                        ? "Waiting for this conversation’s turn…"
                        : active.stepCount
                          ? "Checking your foods and diary…"
                          : "Thinking it through…"}
                    </div>
                  )}
                  <button
                    className="text-button"
                    onClick={() => control(active.id, "cancel")}
                  >
                    <Square size={12} />
                    Stop
                  </button>
                </div>
              )}
              {detail.runs
                .filter(
                  (r) => r.status === "failed" || r.status === "cancelled",
                )
                .slice(0, 3)
                .map((r) => (
                  <div className="run-error" key={r.id}>
                    <p>
                      {r.error ??
                        "This turn did not finish. Completed meal changes remain saved."}
                    </p>
                    {r.status === "failed" && (
                      <button
                        className="text-button"
                        disabled={Boolean(active)}
                        onClick={() => control(r.id, "retry")}
                      >
                        <RefreshCw size={13} />
                        Retry turn
                      </button>
                    )}
                  </div>
                ))}
              <div ref={bottom} />
            </div>
          )}
        </div>
        <div className="composer-wrap">
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {p.image && (
              <div className="image-attachment">
                <img src={p.image} alt="Meal attachment" />
                <span>Photo attached</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Remove attached photo"
                  onClick={() => p.setImage(undefined)}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <textarea
              aria-label="Message Caloriee"
              placeholder="Log a meal or ask a little question…"
              value={p.draft}
              onChange={(e) => p.setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div className="composer-footer">
              <div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Attach meal photo"
                  onClick={p.photo}
                >
                  <ImageIcon size={19} />
                </button>
                <label className="chat-category">
                  <select
                    aria-label="Assistant meal category"
                    value={p.category}
                    onChange={(e) => p.setCategory(e.target.value as Category)}
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c[0].toUpperCase() + c.slice(1)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} />
                </label>
              </div>
              <button
                className="send-button"
                aria-label="Send message"
                disabled={
                  submitting || Boolean(active) || loading || !p.draft.trim()
                }
              >
                {submitting ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <Send size={17} />
                )}
              </button>
            </div>
          </form>
          <p className="composer-disclaimer">
            Saved across visits. Estimates are yours to adjust.
          </p>
        </div>
      </aside>
    </>
  );
}
