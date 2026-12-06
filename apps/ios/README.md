# Caloriee for iOS

A native SwiftUI client for the Caloriee API. It covers the same diary, food library, saved meals, goals and weekly insights as the web app. This first version has no assistant: chat logging, photo estimates and nutrition-label reading are not included.

Requires Xcode 16 or later and iOS 17 or later.

## Run

1. Start the API from the repository root as described in the [main README](../../README.md) (`npm run db:up`, `npm run db:migrate`, `npm run db:seed`, `npm run dev`).
2. Open `apps/ios/Caloriee.xcodeproj` in Xcode.
3. Choose an iPhone simulator and run the **Caloriee** scheme.

The Simulator reaches the API on your Mac at the default address, `http://127.0.0.1:3001`.

### On a device

The API binds to loopback by default. Set `API_HOST=0.0.0.0` in `.env`, restart it, then enter your Mac's address (for example `http://192.168.1.20:3001`) under **Settings → Server** in the app. Select a development team under **Signing & Capabilities** first. The API has no authentication yet and uses the default test account, so only expose it on a trusted network.

Plain HTTP is allowed only for local-network addresses. Use HTTPS for anything else.

## Features

- **Today:** move between days, view a calorie ring and macro progress against effective-dated goals, and see meals grouped by category. Tap an item to adjust its quantity with a live nutrition preview. Swipe to remove or replace an item, or save a logged meal as a recipe.
- **Add food:** search the library, search Open Food Facts or USDA, scan a barcode with the camera (VisionKit) or type its digits, or create a personal food. Several foods can be added to a plate and logged together.
- **Foods:** browse and search the library, open a food's nutrition and source, set it as your usual product for a concept such as "Greek yogurt", or save a personal correction.
- **Saved meals:** create, edit and archive recipes with a serving yield, and log fractional servings to any meal category.
- **Insights:** a seven-day calorie chart with your goal, averages over logged days and per-day macros.
- **Settings:** daily goals, defaults, server address, appearance and data credits.

Unknown nutrients stay unknown. Totals that include them are marked with `*` instead of being treated as zero. Every change sends an `Idempotency-Key`, and requests that fail at the network level are retried with the same key, so a retry never logs a meal twice. Edits carry the meal's version. If the diary changed elsewhere, the app shows the API's conflict message and reloads the current state.

## Layout

```text
apps/ios/
  Caloriee.xcodeproj   App project; the Caloriee folder is a synchronized group
  Caloriee/            SwiftUI app: AppStore state, screens, assets
  Config/Info.plist    Settings not expressible as build settings (local networking)
  CalorieeKit/         Swift package: API client, models, decimal nutrition math, drafts
```

`CalorieeKit` has no UI dependencies and builds on macOS and Linux. Its models mirror `@caloriee/core`, and its nutrition arithmetic uses `Decimal` like the shared TypeScript package.

## Tests

```sh
cd apps/ios/CalorieeKit
swift test
```

The live tests exercise logging, idempotent replays, version conflicts, food replacement, saved meals, goals, history and defaults against a running server. They write data, so use a disposable database:

```sh
CALORIEE_API_URL=http://127.0.0.1:3001 swift test --filter LiveAPITests
```

CI (`.github/workflows/ios.yml`) runs the package tests on Linux and macOS and builds the app for the iOS Simulator.
