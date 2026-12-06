# Caloriee product and data model specification

Status: Initial specification for v1  
Date: December 1, 2026

Caloriee is a web application for logging food, tracking calories and macros, and comparing daily intake with personal targets. Users can log and edit the same data through a minimal interface or an AI assistant. Personal food defaults let expressions such as “Greek yogurt” resolve to the specific product a user normally eats.

## Implementation decisions

The initial implementation uses an npm-workspaces Turborepo with a React and Vite web app, a Hono API, and PostgreSQL. Authentication is deferred at the user's request; local testing uses the seeded default user. A native SwiftUI iOS client in `apps/ios` uses the same API; its first version omits the assistant. The production authentication requirements below remain future scope. See [the setup guide](../README.md) and [API reference](api.md) for current capabilities and configuration.

## Scope

V1 includes:

- User accounts and authenticated access to personal data.
- Calories, protein, carbohydrates, and fat tracking.
- Daily calorie targets and optional macro targets.
- Food search and barcode lookup using USDA FoodData Central and Open Food Facts.
- Personal foods entered manually or extracted from nutrition labels for user confirmation.
- Personal defaults linking food concepts to specific products.
- Saved meals containing reusable combinations of foods and quantities.
- Meal logging, editing, and deletion through both the interface and assistant.
- AI quantity estimates and, when necessary, estimated meal nutrition.

Weight tracking, exercise tracking, nested recipes, and automatic calorie target recommendations are outside v1. UI layouts will be specified separately.

## Core decisions

1. A food is a nutritional item; a default is a user's preference; a saved meal is a template; a meal log records an actual eating occasion.
2. Quantities use grams (`g`) or milliliters (`ml`) only. Each food has one canonical unit. There is no `food_portion` table in v1.
3. Nutrition is normalized to 100 units: per 100 g or per 100 ml. The assistant translates descriptions such as “one banana” into an estimated quantity in the food's unit.
4. Selected external foods are imported into a permanent local catalog on demand. Temporary search caches are separate from those durable food records.
5. Saved meals reference specific foods. Changing a personal default does not change existing saved meals.
6. Logged items contain nutrition snapshots. Catalog changes, template edits, and default changes do not change past logs.
7. UI actions and assistant tools use the same application services and validation rules.
8. Quantity provenance and nutrition provenance are independent. An estimated quantity may use label-derived nutrition.

## User behavior

### Default logging intent

Food descriptions and lists imply logging unless wording or conversation context identifies a question or another action. Missing quantities use labeled reasonable estimates. Log immediately and show a persisted editable meal card; avoid extra size and confirmation turns. Questions about food or diary totals, recipes, future plans, hypothetical examples, and preference changes do not create unintended logs. Corrections update the existing entry. Card sliders preview nutrition and save on release, using the same versioned item APIs as the diary.

### Resolve and log a food

For “I ate 150 g of Greek yogurt and 30 g of mixed berries,” resolve each food to the user's default if available, calculate nutrition, and create one meal log with two items. Show which products were used.

Resolution order is:

1. An explicitly selected food, product name, or barcode.
2. A personal alias identifying a specific food.
3. A matching food concept with a personal default.
4. Local catalog results, followed by external search if needed.
5. A generic food or clearly labeled estimate when a precise product is unavailable.

An explicit product choice takes precedence over a default. When multiple plausible products would materially change the result, request clarification or present a proposed selection. Never silently label a generic fallback as the user's usual product.

“I ate a banana” can resolve to a generic banana and an AI-estimated edible weight. The user can replace that quantity with a measured weight. Raw versus cooked state and edible versus packaged weight must be respected when selecting foods and estimating quantities.

### Set and override defaults

Scanning a yogurt barcode imports or finds a food. “Make this my default Greek yogurt” then links the Greek yogurt concept to that food for that user.

These are separate operations:

- Use a different food for one logged item.
- Change the default for future resolution.
- Replace an ingredient in a saved meal.

None implicitly performs either of the other operations.

### Save and reuse meals

A user can save a combination such as “My yogurt bowl,” containing 150 g of a specific yogurt, 30 g of specific berries, and 20 g of specific cereal. A template defaults to a yield of one serving but may describe a batch with multiple servings.

Logging a saved meal copies its ingredients into a new log. The scale factor is requested servings divided by template yield. For a one-serving bowl, “half my yogurt bowl” scales every ingredient by 0.5. Editing the resulting log does not edit the template. Renaming or archiving the template does not affect past logs.

### Estimate an unknown meal

“I ate a restaurant salad” may produce an estimated item without a catalog food reference. Store its assumptions, quantity, unit, and estimated nutritional basis. Do not publish this one-off estimate into the shared catalog.

A portion slider scales quantity and nutrients proportionally. Changing ingredients or dressing requires a new nutritional estimate rather than simple scaling. Users can save an estimate as a personal food explicitly for reuse.

## Logical data model

The model is relational and independent of a specific database or ORM. IDs are opaque stable identifiers. Every table has `created_at` and `updated_at` timestamps unless it is managed by the authentication provider. Optional fields are marked nullable. Nutrient and quantity fields use decimal arithmetic.

### Users and authentication

`user`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Application user identity |
| `display_name` | Text, nullable | Display preference |
| `timezone` | Text | IANA timezone used for diary dates |

`auth_identity` is a logical mapping that may live entirely in the chosen auth service.

| Field | Type | Meaning |
| --- | --- | --- |
| `user_id` | FK to user | Application identity |
| `provider` | Text | Google, GitHub, or email authentication |
| `provider_subject` | Text | Stable identity supplied by that provider |

The pair `(provider, provider_subject)` is unique. Account linking must use the auth service's verified linking flow; matching email strings alone is insufficient. Credentials, password reset, verification, and sessions belong to the auth service. Do not store passwords in the application user table.

Required capability: social sign-in and an email sign-in option. The auth vendor, initial social providers, and email password versus passwordless flow remain open choices.

### Food catalog

`food`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Durable local food identity |
| `owner_user_id` | FK to user, nullable | Null for shared imported foods; set for private personal foods |
| `name` | Text | Specific product or generic food description |
| `brand` | Text, nullable | Product brand |
| `unit` | Enum: g, ml | Canonical measurement unit |
| `calories_kcal_per_100` | Decimal, nullable | Energy per 100 units |
| `protein_g_per_100` | Decimal, nullable | Protein per 100 units |
| `carbs_g_per_100` | Decimal, nullable | Carbohydrates per 100 units |
| `fat_g_per_100` | Decimal, nullable | Fat per 100 units |
| `nutrition_source` | Enum | usda, open_food_facts, user_entry, label_extraction, ai_estimate |
| `nutrition_notes` | Text, nullable | Preparation state, assumptions, or correction context |
| `source_external_id` | Text, nullable | Provider record identifier |
| `source_url` | Text, nullable | Original record reference |
| `source_license` | Text, nullable | Source reuse license |
| `source_updated_at` | Timestamp, nullable | Provider's record timestamp |
| `last_fetched_at` | Timestamp, nullable | Most recent successful import or refresh |
| `derived_from_food_id` | FK to food, nullable | Original food for a personal correction |
| `archived_at` | Timestamp, nullable | Removes a personal food from normal selection |

The nutritional basis is always 100 of `unit`; a separate basis amount is unnecessary in v1. Preserve calories independently rather than deriving them exclusively from macros. Unknown nutrients remain null; they are never silently converted to zero.

Imported shared records have a unique `(nutrition_source, source_external_id)` pair. Personal corrections create private records with their own IDs and retain provenance through `derived_from_food_id`. A personal correction must not overwrite a shared imported food.

`food_barcode`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Barcode association |
| `food_id` | FK to food | Associated catalog record |
| `barcode` | Text | Normalized barcode, preserving leading zeros |

Index `barcode` and make `(food_id, barcode)` unique. The same barcode may occur in separate provider records or personal corrections; it is not a cross-provider food primary key. Provider-specific barcode normalization belongs in the adapter.

### Concepts and personal defaults

`food_concept`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Generic concept identity |
| `name` | Text | Greek yogurt, mixed berries, banana |
| `normalized_name` | Text, unique | Canonical lookup key |

`user_food_default`

| Field | Type | Meaning |
| --- | --- | --- |
| `user_id` | FK to user | Preference owner |
| `food_concept_id` | FK to food_concept | Concept being resolved |
| `food_id` | FK to food | Preferred specific food |

The primary key is `(user_id, food_concept_id)`. Each concept has at most one active default per user. The selected food must be shared or owned by that user.

`user_food_alias`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Personal phrase mapping |
| `user_id` | FK to user | Alias owner |
| `normalized_alias` | Text | For example, “my usual yogurt” |
| `food_id` | FK to food, nullable | Direct specific-food target |
| `food_concept_id` | FK to food_concept, nullable | Concept target resolved through defaults |

Require exactly one target and unique `(user_id, normalized_alias)`. Direct aliases stay tied to their food; concept aliases follow the current default. Saved meal names are resolved separately. An ambiguous match between a saved meal and a food alias requires clarification.

### Saved meals

`saved_meal`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Template identity |
| `user_id` | FK to user | Template owner |
| `name` | Text | User-facing meal name |
| `description` | Text, nullable | Optional notes |
| `yield_count` | Decimal greater than zero | Servings produced by the listed ingredients |
| `archived_at` | Timestamp, nullable | Hides template without deleting historical references |

`saved_meal_item`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Ingredient identity |
| `saved_meal_id` | FK to saved_meal | Parent template |
| `food_id` | FK to food | Specific ingredient |
| `quantity` | Positive decimal | Ingredient amount in the food's canonical unit |
| `position` | Integer | Display order |

Saved meals cannot contain other saved meals in v1. They use current catalog nutrition when logged; each resulting log captures that nutrition as a snapshot. Food quantity units cannot be changed in place after use; a correction requiring another canonical unit creates a new food record.

### Meal logs

`meal_log`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Eating occasion |
| `user_id` | FK to user | Diary owner |
| `eaten_at` | Timestamp | Actual occurrence, stored as a UTC instant |
| `local_date` | Date | Diary day assigned using the log's timezone |
| `timezone` | Text | IANA timezone used for that assignment |
| `category` | Enum, nullable | breakfast, lunch, dinner, snack |
| `name` | Text, nullable | Optional meal title |
| `notes` | Text, nullable | User notes |
| `entry_channel` | Enum: ui, assistant | Original entry channel |
| `version` | Integer | Concurrency control for edits |

Changing the user's profile timezone does not move historical meals between diary days. Explicitly changing a log's timestamp or timezone recomputes its local date. A log contains at least one item; adding, replacing, or removing items and updating its version is transactional.

`meal_log_item`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Logged item identity |
| `meal_log_id` | FK to meal_log | Parent eating occasion |
| `food_id` | FK to food, nullable | Catalog origin; null for one-off estimates |
| `source_saved_meal_id` | FK to saved_meal, nullable | Template origin |
| `name_snapshot` | Text | Food name at logging time |
| `brand_snapshot` | Text, nullable | Brand at logging time |
| `quantity` | Positive decimal | Amount in g or ml |
| `unit` | Enum: g, ml | Unit captured at logging time |
| `quantity_source` | Enum | user_provided, ai_estimated, saved_meal |
| `quantity_notes` | Text, nullable | For example, “Assumed one medium banana” |
| `nutrition_source_snapshot` | Enum | Same source vocabulary as food |
| `nutrition_is_estimated` | Boolean | Whether nutrition itself is estimated |
| `nutrition_notes_snapshot` | Text, nullable | Estimate assumptions or source context |
| `source_external_id_snapshot` | Text, nullable | External provenance at logging time |
| `source_url_snapshot` | Text, nullable | Source reference at logging time |
| `source_license_snapshot` | Text, nullable | Reuse attribution context |
| `calories_kcal_per_100_snapshot` | Decimal, nullable | Nutritional basis at logging time |
| `protein_g_per_100_snapshot` | Decimal, nullable | Nutritional basis at logging time |
| `carbs_g_per_100_snapshot` | Decimal, nullable | Nutritional basis at logging time |
| `fat_g_per_100_snapshot` | Decimal, nullable | Nutritional basis at logging time |
| `original_description` | Text, nullable | Relevant input, without storing an entire conversation |
| `position` | Integer | Display order |

Item totals are derived from quantity and the snapshot basis, avoiding independently editable duplicate values:

`item nutrient = quantity / 100 × nutrient per 100`

Meal and day totals sum item totals. If any item is missing a nutrient, expose that nutrient's known subtotal as incomplete. Do not display it as a complete total or claim a target was met using incomplete data. Round only for display.

Changing quantity preserves the item's snapshot basis and recalculates totals. Explicitly replacing a food captures a new basis. Editing an estimate's ingredients produces a revised basis. Catalog refreshes never recalculate existing logs automatically.

### Nutrition targets

`nutrition_target`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ID, primary key | Target identity |
| `user_id` | FK to user | Target owner |
| `effective_from_date` | Date | First diary day using this target |
| `calories_kcal` | Positive decimal | Daily calorie goal |
| `protein_g` | Nonnegative decimal, nullable | Optional daily macro goal |
| `carbs_g` | Nonnegative decimal, nullable | Optional daily macro goal |
| `fat_g` | Nonnegative decimal, nullable | Optional daily macro goal |

Unique `(user_id, effective_from_date)`. For a diary day, choose the most recent target effective on or before that day. A day without an applicable target still shows intake. A target change normally creates a new effective-dated row; retroactive changes must be explicit. Macro goals are independent gram targets and need not exactly match the calorie goal.

### Reliable mutations

`mutation_request`

| Field | Type | Meaning |
| --- | --- | --- |
| `user_id` | FK to user | Actor |
| `idempotency_key` | Text | Stable identifier reused for the same attempted action |
| `operation` | Text | Application operation name |
| `payload_hash` | Text | Detects reuse with different input |
| `result_reference` | JSON | IDs and response needed to replay a successful result |

The primary key is `(user_id, idempotency_key)`. Commit the mutation and its successful request record atomically. Repeating the same request returns its original result; reusing its key with different input fails. This prevents duplicate meals after retries. Reject stale edits using the meal's `version` instead of silently overwriting another change.

## Relationships and access rules

- A user has many identities, defaults, aliases, personal foods, saved meals, meal logs, and targets.
- A concept has many user defaults; each default selects one food.
- A food has many barcode associations and can be referenced by defaults, template items, and logged items.
- A saved meal has many template items, each referencing one food.
- A meal log has many items; an item may reference a catalog food and a saved meal, but its nutritional snapshot is self-contained.

Every request derives the acting user from the authenticated session. The assistant cannot choose or override the acting user. All private references must belong to that user. Shared catalog records are readable by authenticated users and writable only through controlled import services. Index diary queries on `(user_id, local_date)` and all frequently used foreign keys.

Archive referenced foods and templates instead of deleting them through ordinary editing. User-requested account deletion removes private diary data, templates, preferences, aliases, targets, identities, and personal foods in dependency order. Shared imported food records do not contain account data and remain in the catalog.

## External food integration

### Provider responsibilities

Use USDA FoodData Central primarily for generic foods, with branded search available as a fallback. Its API supports food search and details, requires an API key, and its data is published under CC0. Keep the key server-side. [USDA API guide](https://fdc.nal.usda.gov/api-guide/)

Use Open Food Facts primarily for packaged-product barcode lookup and branded search. Its product data is community-contributed, so missing or inconsistent nutrition must be handled. Follow its API usage requirements, identify the application, and respect endpoint-specific rate limits. Avoid a remote request on every search keystroke. [Open Food Facts API documentation](https://openfoodfacts.github.io/openfoodfacts-server/api/)

Open Food Facts uses ODbL for the database, including attribution and share-alike obligations. Preserve source attribution and include a data credits view. Keep provider records identifiable and do not automatically merge cross-provider products. This separation is an engineering decision, not a claim that license obligations disappear. Before publicly distributing a derived or combined catalog, determine the applicable ODbL publication requirements. No user diary data is uploaded to either provider by this integration. [Open Food Facts licensing guidance](https://openfoodfacts.github.io/openfoodfacts-server/api/tutorials/license-be-on-the-legal-side/)

### Lookup and import flow

1. Check personal defaults, aliases, and the local catalog.
2. Search or look up the external provider when necessary.
3. Present identifiable results with brand, preparation state, and source.
4. Import the selected result using a provider adapter, upserting on provider identity.
5. Normalize nutrients to 100 g or 100 ml and validate quantities and nutrient values.
6. Save barcode associations and provenance.
7. Reference the durable local food in defaults, templates, and future logs.

Adapters must distinguish kcal from kJ, per-serving values from per-100 values, and prepared from unprepared food. Do not assume a gram equals a milliliter. If the source only supplies a serving basis without a usable weight or volume, request missing information or retain an explicitly estimated conversion before importing a canonical basis. Do not mix nutrients from different provider products into one record automatically.

Search responses and unsuccessful barcode lookups may have short-lived caches. Selected foods are retained independently of cache expiration. Concurrent imports of the same external ID must converge on one shared record. Provider failure must not prevent logging an already imported food, using a saved meal, or creating a personal food.

Refresh imported foods on demand or through a later background refresh policy. Refreshes update catalog values for future logs and keep canonical units stable. Historical logs retain their snapshots. Exact cache durations and refresh cadence are implementation choices.

## Application operations and assistant boundary

Expose shared application operations for:

- Searching and importing foods, including barcode lookup.
- Creating or correcting personal foods.
- Setting or clearing a default and managing personal aliases.
- Creating, editing, archiving, and logging saved meals.
- Creating, reading, editing, and deleting meal logs and their items.
- Reading daily intake and effective targets.
- Setting effective-dated targets.

The assistant interprets language and proposes structured input. Application services own authentication, authorization, unit validation, calculations, transactions, and idempotency. The model must not write directly to database tables or invent catalog IDs. Calculation results come from application code, not model arithmetic.

An explicit request such as “log my yogurt bowl” authorizes the corresponding log operation without an extra confirmation. Ask for clarification when the food or requested edit remains ambiguous. Clearly identify estimates in the resulting UI and assistant response. Do not change defaults, saved meals, or targets as a side effect of logging.

## Acceptance criteria

1. Two users can select different defaults for Greek yogurt without affecting each other.
2. Scanning a known barcode imports the provider food once; later logging can use it while that provider is unavailable.
3. Logging 150 g of yogurt uses its per-100 g basis multiplied by 1.5, with identical results through the UI and assistant.
4. “One banana” creates an editable estimated quantity in grams; supplied catalog nutrition is not incorrectly labeled as AI-estimated nutrition.
5. Switching yogurt for one entry changes only that entry. Changing a default affects future concept resolution only.
6. Logging half of a one-serving saved meal halves every ingredient. Template edits do not change previously logged meals.
7. Refreshing a catalog food changes future calculations without changing historical totals. Editing an old item's quantity continues to use its stored nutritional basis.
8. An uncertain salad can be logged with assumptions, scaled, and corrected without creating a shared catalog product.
9. Missing fat data produces an incomplete fat subtotal, rather than recording zero fat.
10. A drink logs in ml without assuming a weight conversion. Invalid or incompatible units are rejected.
11. Repeating a mutation with the same idempotency key creates one result. A stale edit is rejected with a conflict that can be resolved from current data.
12. A meal near midnight is assigned to the correct diary day in its recorded timezone. Changing the user's profile timezone does not reassign historical meals.
13. Effective-dated targets preserve historical comparisons. Intake remains available on days without targets.
14. Neither UI nor assistant operations can read or modify another user's private foods, defaults, templates, logs, or targets.

## Open implementation choices

- Hosting. The initial stack is React, Vite, Hono, PostgreSQL with SQL migrations, and Turborepo.
- Authentication service, initial social providers, and email authentication method.
- AI provider and model, label extraction method, and conversation retention policy.
- Barcode scanning library and supported browser camera behavior.
- Exact search ranking, search cache durations, and catalog refresh cadence.
- UI layouts and how estimates, assumptions, and incomplete totals are presented.

These choices should preserve the domain behavior and data boundaries above. Weight tracking can later be introduced as a separate measurement history without changing food or meal-log semantics.
