# Caloriee API reference

Base URL for local development: `http://127.0.0.1:3001/api`. JSON request and response bodies. All personal operations use the seeded default user; client-supplied user IDs are never used.

## Requests and errors

Send `Content-Type: application/json` for bodies. Logging, item mutations, food creation, template creation and edits, assistant requests, and goal changes require an `Idempotency-Key` header. Use a random UUID for a new action and reuse it when retrying that same action. Reusing a key with different input returns `409`.

Successful creates return `201`; reads and edits normally return `200`. Errors use `{ "error": "description" }`. Common statuses are `400` for invalid input, `404` for missing or inaccessible resources, `409` for stale edits or conflicting idempotency keys, `422` for unusable source data, and `502`/`503` for provider failures or missing configuration.

Quantities are positive numbers in g or ml. Nutrition fields are `calories` in kcal and `protein`, `carbs`, `fat` in grams, each per 100 units of the food's canonical measurement. `null` means unknown. Replacing a food takes a new snapshot; editing quantity alone preserves the original snapshot.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Database connectivity and default-user mode |
| GET | `/diary?date=YYYY-MM-DD` | User, meals, items, totals, completeness, effective target, assistant mode |
| GET | `/history?end=YYYY-MM-DD` | Diary data for logged days in a seven-day window |
| GET | `/foods?q=term` | Local shared and personal foods; defaults first |
| POST | `/foods` | Create a personal food |
| GET | `/foods/search?provider=usda&q=term` | External candidates; provider can also be `open_food_facts` |
| GET | `/foods/barcode/:code` | Local product or Open Food Facts import candidate |
| POST | `/foods/import` | Retain a selected external candidate locally |
| POST | `/foods/label` | Extract an image into an editable draft; does not save a food |
| GET | `/defaults` | Personal concept defaults |
| POST | `/defaults` | Set `{concept, foodId}` |
| DELETE | `/defaults/:conceptId` | Clear a concept default |
| GET | `/saved-meals` | Active recipes, ingredients, and nutrition per serving |
| POST | `/saved-meals` | Create a saved meal |
| PATCH | `/saved-meals/:id` | Replace template name, yield and ingredients |
| DELETE | `/saved-meals/:id` | Archive a template |
| POST | `/saved-meals/:id/log` | Copy scaled ingredients into a new diary log |
| POST | `/meals` | Create a log containing one or more items |
| PATCH | `/meals/:id/items/:itemId` | Edit quantity or replace food |
| DELETE | `/meals/:id/items/:itemId?version=N` | Remove an item; removes empty parent logs |
| DELETE | `/meals/:id?version=N` | Remove a meal and its items |
| POST | `/targets` | Set goals from an effective diary date |
| POST | `/assistant` | Interpret a message and perform a validated diary operation or reply |

Provider search candidates include the food fields, `provider`, `externalId`, `sourceUrl`, `sourceLicense`, and optional `barcode`. Imports are unique by provider and external ID. Providers remain separate; there is no automatic cross-provider merge.

## Examples

Create a personal food:

```json
{
  "name": "Plain Greek yogurt",
  "brand": "My usual brand",
  "unit": "g",
  "emoji": "🥣",
  "nutrition": { "calories": 73, "protein": 9.9, "carbs": 3, "fat": 2 }
}
```

Create a meal using the returned food ID:

```json
{
  "date": "2026-12-01",
  "category": "breakfast",
  "name": "Yogurt bowl",
  "items": [{ "foodId": "<food UUID>", "quantity": 150, "unit": "g" }]
}
```

Categories are `breakfast`, `lunch`, `dinner`, and `snack`. An estimated item can provide `estimate` instead of `foodId`, using the personal food shape above, plus `quantity`, `unit`, `quantitySource: "ai_estimated"`, and explanatory `quantityNotes`. It remains a one-off log item.

Edit a logged item:

```json
{ "quantity": 175, "version": 1 }
```

Optionally include `foodId` to replace the food at the same time. The replacement's canonical unit applies. Read the parent meal version from the diary response; stale versions return `409`.

Create or edit a saved meal:

```json
{
  "name": "My yogurt bowl",
  "yieldCount": 1,
  "items": [{ "foodId": "<food UUID>", "quantity": 150 }]
}
```

Log half a serving:

```json
{ "date": "2026-12-01", "category": "breakfast", "servings": 0.5 }
```

Set daily goals:

```json
{
  "effectiveFromDate": "2026-12-01",
  "calories": 2300,
  "protein": 160,
  "carbs": 250,
  "fat": 75
}
```

Macro targets can be null. Calorie targets must be positive.

Assistant request:

```json
{
  "date": "2026-12-01",
  "category": "snack",
  "message": "Log 150 g of Greek yogurt and 30 g of berries"
}
```

Assistant responses contain `{message, logged}`. `logged` also indicates successful edits and removals so clients know to refresh the diary. An optional `image` is a JPEG, PNG or WebP base64 data URL; image requests require a configured vision-capable AI provider. Label extraction accepts `{image}` and returns a food draft for review. Meal chat images are stored as conversation attachments; label extraction images are not persisted.

## Persistent conversations

Use the conversation/message/run endpoints documented in [the chat agent guide](chat-agent.md#endpoints) for multi-turn sessions. `/assistant` remains a compatibility endpoint; it creates a durable conversation keyed by its Idempotency-Key and waits for the result. New clients should submit messages and observe SSE snapshots instead.

Conversation message parts also support `{type: "meal", mealId}`. The conversation response includes a `meals` map of current owned entries; deleted entries are null. `GET /meals/:id` returns a current single meal for card refreshes. The agent tool schema allows missing quantities with a portion hint, while the public `/meals` API continues to require explicit positive quantities.
