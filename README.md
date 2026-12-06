# Caloriee

A personal calorie and macro tracker with a React dashboard, Hono API, and PostgreSQL persistence. The interface follows the supplied light and dark references, with a food diary, saved meals, personal product defaults, and a conversational logging panel.

## Run locally

Requires Node.js 22.12+ and Docker with Compose.

```sh
npm install
cp .env.example .env
npm run db:up
npm run db:migrate
npm run db:seed
npm run dev
```

Open **http://127.0.0.1:5173**. The API listens on **http://127.0.0.1:3001**. PostgreSQL is exposed on `127.0.0.1:55433`, avoiding the usual local PostgreSQL port. `db:up` waits for the database health check.

The `.env` file is loaded from the repository root. Seeds are repeatable and do not reset an existing diary. The initial account is **Maxi**, in the `America/Los_Angeles` timezone. The first seed populates today's diary, 17 illustrative foods, two product defaults, three saved meals, and daily goals. These foods use sample nutrition values; verify them against labels before actual tracking.

Authentication is deliberately deferred. `ALLOW_DEFAULT_USER=true` explicitly enables the default test account. The API binds to loopback by default and refuses startup without this opt-in. This version is intended for local testing.

## Repository

```text
apps/
  web/          React, Vite, Lucide icons, responsive light and dark themes
  api/          Hono routes, application services, provider adapters, assistant
  ios/          Native SwiftUI app and CalorieeKit Swift package (no assistant yet)
packages/
  core/         Shared Zod contracts, types, decimal nutrition calculations
  db/           PostgreSQL client and versioned SQL migrations
scripts/
  e2e.mjs       Browser smoke test against running development servers
```

The iOS app is built with Xcode rather than npm; see [its README](apps/ios/README.md). Turborepo coordinates development, builds, type checks, and tests for the TypeScript packages. npm workspaces link the packages. The API is bundled with esbuild; Vite builds the web client.

## Features

- Diary navigation by date, daily calorie ring, macro progress, and seven-day intake history.
- Log multiple foods at once, edit quantities inline, click a food name to replace it, and remove items or whole meals.
- A food library with per-100 g or per-100 ml nutrition, personal corrections, and personal product defaults.
- Search the local library, search Open Food Facts or USDA, enter a barcode, or create a food manually.
- Read a nutrition-label photo into an editable food form when an AI key is configured. Saving requires reviewing the extracted values.
- Save a logged meal or build a recipe, edit its ingredients and yield, log fractional servings, and archive it.
- Effective-dated calorie and macro goals.
- Default food-list logging with labeled portion estimates and editable meal cards in chat. Sliders preview nutrition and save on release; exact quantities, product replacement and removal use the diary APIs.
- Assistant meal logging, quantity edits, item removal, saved-meal logging, and intake questions. The AI provider additionally supports broader descriptions, food replacement, and photo estimates.
- Historical nutrition snapshots, transactional writes, mutation idempotency, and version checks for diary edits.
- Mobile assistant drawer, accessible native dialogs, keyboard controls, and remembered theme preference.

## Optional providers

### Open Food Facts

Barcode lookup and product search work without a key. `OFF_USER_AGENT` identifies the application; set an appropriate contact identifier when using it beyond local testing. Search is submitted explicitly rather than on every keystroke. Selected products are retained locally; repeated barcode lookups can work without contacting the provider.

#### Local product catalog

Caloriee can search and look up barcodes from a local PostgreSQL catalog, separate from personal foods and diary records. Download the compressed CSV once, then import it from the repository root:

```sh
mkdir -p data/openfoodfacts
curl --fail --location --continue-at - --output data/openfoodfacts/products.csv.gz \
  https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz
npm run db:migrate
npm run off:import
```

Set `OFF_MODE=local` in `.env` and restart the API to use the catalog entirely offline. In local mode, an unmatched search returns no results and an unknown barcode returns a local not-found message. Set `OFF_MODE=hybrid` (also the default when unset) to allow online OFF fallback when the local catalog has no matching result. USDA search remains an independent online service.

The importer streams gzip/tab-separated CSV through PostgreSQL COPY, so it does not need a decompressed file or the whole dataset in memory. It imports all named products with valid 8–14 digit barcodes that fit Caloriee's name limit. NUL characters unsupported by PostgreSQL are removed from product names and brands. Invalid or absent nutrient values remain unknown; valid zeroes stay zero. Names, brands, units, calories, protein, carbohydrates, and fat are retained, with a barcode index and full-text name/brand index. Search matches whole words in any order, without stemming. Images are not downloaded.

**CSV unit limitation:** the standard export omits `nutrition_data_per`. An explicit volume in the serving size (or package quantity when serving size is absent) selects ml; otherwise the importer defaults to g. Review the basis against the label, especially for liquids, powders and prepared products. The import does not infer density or convert grams into milliliters.

To refresh, download a newer snapshot and run `npm run off:import` again. An alternate `.csv` or `.csv.gz` path can be supplied with `npm run off:import -- /path/to/export.csv.gz`. The importer loads staging data first, then publishes the complete replacement transactionally; errors preserve the previous catalog. Searches may wait during the final publication/index build. Refreshing does not overwrite already selected foods, diary snapshots, or personal corrections. Select a product to retain it in the ordinary food library with OFF attribution and the ODbL license.

`off_catalog_import` records the last successful import time, product count, and source filename. The download is ignored by Git. Allow additional disk space for PostgreSQL data, indexes, and staging during refreshes. No automatic refresh is scheduled.

Open Food Facts data is community-contributed and may have missing fields. Review product identity, nutrition, and whether values are per 100 g or per 100 ml. Unknown nutrients remain unknown; the diary marks affected subtotals incomplete.

### USDA FoodData Central

Set `USDA_API_KEY` in `.env` to enable USDA search. Obtain a key through the [FoodData Central API guide](https://fdc.nal.usda.gov/api-guide/). Keys remain on the API server.

### Assistant and label photos

Set these values in `.env` and restart the API:

```dotenv
AI_API_KEY=your_key
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4.1-mini
```

The integration uses an OpenAI-compatible chat completions endpoint supporting native tool calling and streamed responses. Label extraction also requires JSON output. Photo and label features require a vision-capable model. The provider receives the relevant food library, saved meals, selected diary, prompt, and any attached image. Meal chat images are retained with their conversation in PostgreSQL; nutrition-label extraction images are processed without being saved. Never commit API keys.

Without an AI key, a clearly labeled **local helper** supports common seeded foods and saved meals. Examples:

- `A banana, a bowl of berries, and half an avocado`
- `Log 150 g of Greek yogurt and 30 g of berries`
- `I ate a banana`
- `Log half my yogurt bowl`
- `Change banana to 150 g`
- `Remove banana`
- `How is my protein today?`

The helper estimates typical portions when quantities are absent. It declines unrecognized foods, ambiguous edits, and unsupported descriptions rather than pretending to understand everything. Photo features explain the missing configuration. Default and goal changes are made through the interface.

## Verification

```sh
npm run typecheck
npm run build
npm test
```

`npm test` automatically prepares an isolated `caloriee_test` database. Integration tests exercise real PostgreSQL transactions and clean up their records.

Browser tests use dedicated test servers and the separate `caloriee_e2e_test` database. See [the chat agent guide](docs/chat-agent.md#automated-tests) for setup commands. Run `npx playwright install chromium` once if needed. Screenshots are saved under ignored `output/playwright/`.

## Persistent conversations

Chat history now survives refreshes and browser sessions. Use the conversation selector to resume an earlier chat or the plus button to start another. The assistant executes typed tools through a background worker, with retry-safe actions, cancellation, reconnectable streaming, and bounded model context. Photos sent in chat are persisted with their messages.

Read [the chat agent implementation guide](docs/chat-agent.md) for the tables, request flow, failure recovery, limits, and a commit-by-commit walkthrough. Archiving hides a conversation while retaining its records.

## Data model and API

The [product specification](docs/product-spec.md) describes the domain model. The [API reference](docs/api.md) lists implemented endpoints and request conventions. The [initial migration](packages/db/migrations/001_initial.sql) is the concrete PostgreSQL schema.

The implementation stores nutrient values in separate numeric columns on foods and stores a JSON nutrition/source snapshot on each logged item. Totals are derived with decimal arithmetic and rounded only for display. No food portion table is used. The current API accepts a diary date; meals logged on another date use local noon for their occurrence timestamp.

Auth identities are deferred. The schema includes personal aliases for future management; the current UI manages concept defaults. Camera barcode decoding is also deferred: barcode lookup currently accepts typed or pasted digits. API provider errors do not prevent use of locally retained foods.

## Attribution

- [USDA FoodData Central](https://fdc.nal.usda.gov/): CC0 data, U.S. Department of Agriculture, Agricultural Research Service.
- [Open Food Facts](https://world.openfoodfacts.org/): database under ODbL. Preserve attribution and follow [reuse terms](https://world.openfoodfacts.org/terms-of-use), including applicable share-alike requirements for derived databases. Personal diary records are not submitted to either food provider.
- Decorative food photography: [Unsplash](https://unsplash.com/) and [Pexels](https://www.pexels.com/). The photographs illustrate meal categories and do not represent exact logged ingredients.
- The bunny illustration and app mark are local SVG artwork. Icons use Lucide. Typography uses DM Sans and Manrope, with sans-serif fallbacks.
