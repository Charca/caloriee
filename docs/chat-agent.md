# Persistent chat agent implementation

Caloriee stores conversations in PostgreSQL and executes each user turn as a durable job. The model requests typed tools; the application validates their input and runs the same nutrition services used by the UI. Conversations survive page reloads, browser restarts, and API restarts.

## Read the commits in order

Use `git log --reverse --oneline` and `git show <commit>` to inspect each step.

1. `028cfd8` adds the storage model, ownership checks, ordered history, attachment storage, and idempotent message submission.
2. `13b54aa` introduces typed agent tools, the provider protocol, checkpoints, and atomic tool outcomes. Its recovery test simulates a crash between a meal commit and the next agent step.
3. `9ae4394` adds the queue worker, renewable leases, cancellation/retry, reconnectable updates, and context compaction. The old assistant endpoint becomes a compatibility adapter over this runtime.
4. `601dd41` hardens interrupted context and attachment retries, tests streamed tool arguments, and isolates the unit and browser databases.
5. The UI commit extracts `ChatPanel`, connects history and session switching, isolates automated tests, and adds browser checks for resuming conversations.

## Tables and responsibilities

- `conversation`: owner, title, message sequence counter, archive state, and context digest watermark.
- `chat_message`: ordered user and assistant content parts. Text and image references share one message representation.
- `chat_attachment`: image bytes, MIME type, size, and parent message. Images currently live in PostgreSQL; object storage can replace the bytes later.
- `agent_run`: one user turn, captured diary date/category/model, execution state, current protocol checkpoint, partial response, attempt count, lease, and error.
- `agent_tool_call`: provider call ID, validated tool identity, requested arguments, result, and completion state.
- Existing `mutation_request`: idempotent tool outcomes, committed in the same transaction as nutrition changes.

A browser session is not a conversation. The browser stores only its selected conversation ID in local storage. The server owns messages and run state. A new conversation receives its own history; personal food defaults and saved meals remain shared application state for that user.

## One turn from submission to completion

1. The client generates a stable conversation ID when necessary, plus a client message UUID. Retrying identical submission data returns the original message/run. Changing data under the same message UUID returns a conflict.
2. A short transaction locks the conversation, assigns an ordered message sequence, stores attachments, and creates a queued run.
3. The worker claims the earliest pending turn for that conversation. A partial unique index allows only one running turn per conversation.
4. The agent assembles instructions, captured date/timezone context, older digest, recent complete protocol exchanges, and the current user message.
5. The provider returns text or native function calls. Completed function-call arguments are persisted before any tool runs. Incomplete streamed arguments are never executed.
6. Each tool call executes through the existing application services. The tool's result, mutation idempotency record, and successful nutrition changes commit together.
7. The result is checkpointed as a matching provider tool message. The model can read it, request further tools, ask a clarification, or produce a final response.
8. Final assistant text and run completion commit together. The client refreshes diary data when the run reports successful changes.

Calls to the model run outside database transactions. The provider adapter uses OpenAI-compatible Chat Completions with native tools and streamed text; tool call IDs and their outputs are preserved between turns.

## Recovery and concurrency

The worker renews its 90-second lease every 15 seconds. An expired run can be reclaimed, with at most three automatic attempts. Each claim receives a new fencing token: an old worker cannot checkpoint or mutate after another worker owns the run.

A crash after a tool commits but before its result is checkpointed is safe to replay. The saved call ID produces the same idempotency key and retrieves the committed result. A failed tool uses a savepoint so validation failures become useful model-visible results without aborting unrelated completed steps.

Runs have a two-minute execution deadline and a 12-model-step limit. Cancel stops future steps; completed meal changes remain saved. A retry continues from its checkpoint. Retrying an older failed run is rejected if a later turn has already completed or is running, avoiding replay of stale context.

The API process currently hosts one worker. Multiple API processes can share the queue; claiming uses a short PostgreSQL advisory lock and row locks. This implementation does not require Redis.

## Streaming and reconnects

The SSE endpoint emits database snapshots when the conversation changes and heartbeat events while idle. During generation, partial text is saved at a throttled cadence. The UI automatically reconnects and replaces its visible state with the latest snapshot. Disconnecting the browser does not cancel the job.

This is snapshot-based streaming rather than an append-only event log. A client does not need to deduplicate token events or reconstruct a response from deltas after reconnecting.

## Context and memory

Recent complete exchanges are replayed with tool calls and outputs kept together. Prior failed or cancelled turns include committed results and a status note. The agent is instructed to reread current diary data before edits; historical tool results are context, not the current source of truth.

The recent-history budget is approximately 60,000 text characters. After 12 turns or when history exceeds that budget, older turns are condensed into a bounded factual digest containing user text, replies, tool arguments, results, and sequence references. This first implementation uses a deterministic digest, not an additional model-generated summary. It trades very old conversational detail for predictable cost. The full transcript and checkpoints remain stored for review. The two most recent photo turns retain their images in model context; older photos remain available in the UI.

Food preferences are explicitly saved through food-default tools. Conversation summaries never automatically become product defaults. A separate conversation does not inherit the first conversation's transcript.

## Local helper

With no AI key, the same durable pipeline runs a deliberately limited local helper. It supports existing food phrases, saved meals, and simple references such as `Log a banana` followed by `make that 200 g`. Broader clarification and reasoning require the configured model. It does not claim to understand arbitrary multi-turn requests.

## Endpoints

- `GET /api/conversations` lists active threads.
- `POST /api/conversations` creates a thread; optional `{id}` makes creation retryable.
- `GET /api/conversations/:id?before=N` retrieves paginated history and recent run states.
- `POST /api/conversations/:id/messages` accepts `{clientMessageId, message, date, category, image?}` and returns `{messageId, runId}` with HTTP 202.
- `GET /api/conversations/:id/events` streams persisted conversation snapshots.
- `POST /api/conversations/:id/runs/:runId/retry` resumes a failed run.
- `POST /api/conversations/:id/runs/:runId/cancel` cancels queued or running work.
- `DELETE /api/conversations/:id` archives an idle thread. Archiving retains its database records; it is not permanent erasure.
- `GET /api/attachments/:id` serves an owned attachment with private/no-store caching.

Every endpoint derives ownership from the current application user. Authentication remains deferred, so the development build uses the default test user.

## Automated tests

`npm test` initializes the separate `caloriee_test` database, runs migrations and seed, and executes PostgreSQL integration tests. Set `TEST_DATABASE_URL` for another test database; its name must end in `_test`.

Browser tests use a second database, `caloriee_e2e_test`, so their live worker cannot claim queued jobs created by unit tests. Run:

```sh
npm run test:e2e:setup
AI_API_KEY='' DATABASE_URL=postgres://caloriee:caloriee@127.0.0.1:55433/caloriee_e2e_test PORT=3003 npm run dev -w @caloriee/api
API_PROXY_TARGET=http://127.0.0.1:3003 npm run dev -w @caloriee/web -- --port 5174 --bypass-lock
npm run test:e2e
```

Use separate terminals for the servers. Browser tests default to ports 5174 and 3003 and clean up their test logs and conversations. Provider tests use controlled responses; they do not require a paid API key. Coverage includes duplicate submissions, attachments, ownership, history pagination, local follow-ups, native tool calling, tool recovery, queue ordering, lease fencing, context compaction, cancellation/retry, SSE snapshots, reload persistence, and switching conversations.

## Data retention

Full chat messages, image attachments, protocol checkpoints, tool arguments, and results are persisted. The configured AI provider receives the context assembled for each turn, including recent images. Archiving hides a conversation and prevents new access through normal endpoints while retaining its records. A dedicated permanent deletion/account deletion workflow remains future work.

## Default logging and editable meal cards

Food names, descriptions and lists default to logging: `a banana` or `a banana, a bowl of berries, half an avocado` need no command prefix. Questions, plans, recipes, negations, preference changes and corrections have their own intent. Missing quantities become labeled estimates rather than a sequence of confirmation questions. Sizes modify quantities, not catalog food identity.

The `estimate_food_quantity` tool provides consistent common-food portions. `log_meal` can also accept an omitted quantity with a `portionHint` for those foods. For other foods, the model supplies a labeled estimate. Stored quantities remain in g or ml; there is no portion table.

On a successful logging tool call, the server commits an assistant message part `{type: "meal", mealId}` in the same transaction as the meal and idempotency result. This card remains available if the final provider response fails. Retrying cannot create an extra card or meal for that call.

Conversation snapshots include a `meals` map hydrated from current owned diary records. Chat messages retain stable references rather than a second copy of nutrition. Removed meals resolve to null and render a removed-entry state.

The chat card previews nutrition while its slider moves, saves on release or keyboard adjustment, and accepts exact numeric quantities. Product replacement and removal use the same existing item APIs as the diary. Canonical units are shown explicitly; switching from a food measured in g to one measured in ml starts from an explicit 100 ml rather than equating grams and milliliters. Optimistic version checks reject stale edits and refresh the card. UI edits require no AI call, and later agent edits read the latest diary values.

The meal-card browser suite covers default lists, quantity assumptions, slider preview/save, reload persistence, size-only follow-ups, stale-edit conflicts, product replacement, removal, questions and mobile layout. It runs after the original browser suite through `npm run test:e2e`.
