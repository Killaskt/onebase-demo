# Native build plan: React Native with Expo

Status: **started 2026-12-12** (Shaz chose React Native with Expo over a WebView wrap; this replaces the N1
"Expo vs Capacitor" spike in `docs/native-v1.md`). Requirements and success bar: `docs/native-v1.md`.
Notion: Story "iPhone v1, your Fitness and Money data in without typing", tickets RN-1 to RN-12.

## The shape of it

```
onebase-demo/
  js/            shared core (plain ES modules). The web app keeps using it unchanged.
  mobile/        the Expo app (TypeScript screens, native connectors). Imports the shared core from ../js.
    src/db.js    the same API as js/db.js (query, run, batch, whenSaved, userTables, columns, ...) on expo-sqlite
    src/connectors/  Apple Health, share sheet, (later) Strava and bank feeds, all through one contract
    app/         expo-router screens: first run, Home, an app, My Base, chat
    targets/widget/  the home-screen widget (SwiftUI, via @bacons/apple-targets)
```

### 1. Porting the code: share the core, rewrite only the drawing
About 25 of the 56 modules in `js/` never touch the browser (spec rules, toolkit, values, base, import parsing, looks,
starters, gallery, examples, recipes, expressions, ...). About 15 more touch only `js/db.js`. Those move over as they
are: Metro bundles them from `../js`, and imports of `./db.js` resolve to `mobile/src/db.js`, which offers the same
functions on expo-sqlite's synchronous API. One spec format, one set of rules, one validator, one builder prompt, so
the web app and the iPhone app can't drift, and prompt hashes stay the same.

What is rewritten:
- **Drawing.** `render.js` builds HTML strings and mixes in the data work (queries, flows, periods, formatting). We
  split it: a new shared `js/render-model.js` turns a block plus the database into a plain description of what to
  show (rows, numbers, labels, actions). The web keeps turning that into HTML and the iPhone turns it into React
  Native views. Done block by block, starting with the blocks the Fitness and Money starters use. The 72-screen golden
  test guards that the web looks exactly the same after each block moves.
- **The shell.** `app.js` (tabs, sheets, toasts) becomes expo-router screens. Its import, My Base and chat logic is
  moved into shared modules as we touch it, so the web shrinks too.
- **Storage, locks, service worker.** Not needed on the phone: the database is a file in the app's Documents
  folder (so Apple's device backup includes it), and there is only one "tab".

Guard: a unit test checks that every shared module the phone imports stays free of `document`, `window`,
`localStorage` and other browser-only names.

### 2. The new approach to data: connectors feed tables, apps sit on top
Every outside source goes through one contract (`mobile/src/connectors/`, the pure part shared in `js/connectors.js`):

- A connector **declares** the tables and columns it writes (shown to the person before the first pull, like an
  app's Allow / Deny).
- Each row keeps a **stable source id** (HealthKit sample UUID, a bank row fingerprint) in an `_ob_source_rows`
  table, so a repeat pull or a re-shared file never duplicates.
- It keeps a **sync anchor** (last pulled sample or date) in `_ob_connectors`, so each pull only fetches what's new.
- Pulls run on app open and, where iOS allows, in the background. A pull is one database batch: all or nothing.
- Mapping from the source's shape to rows is a **pure function** (tested in CI without a phone). Only the thin
  native call is device-only.

First connectors:
| Connector | Tables | How it arrives |
|---|---|---|
| Apple Health | `workouts` (type, start, minutes, km, kcal), `steps_daily` (day, steps), `body_weight` (day, kg) | `@kingstinct/react-native-healthkit`, per-type permission, anchored queries |
| Share sheet: files | the table the person picks (existing import mapping) | `expo-share-intent`, then the shared import pipeline (`js/import.js`, `js/import-store.js`) |
| Share sheet: receipt photo | `spending` (or the table picked) | the existing free photo path (prompt hash already allowed) |
| Later (paid) | Strava, bank feeds | same contract, server token exchange |

**Building on that data:** the builder already sees only table and column names. Connector tables are ordinary
tables, so "make me a running app" binds straight to `workouts`. First run uses ready-made apps (no AI) bound to the
connector tables: a Fitness app on `workouts` + `steps_daily` + `body_weight`, a Money app on `spending`.

### 3. Testing: yes, Metro, but in a development build
- **Metro is still the bundler and dev server** with fast refresh, as you're used to.
- **Expo Go won't work for this app.** HealthKit, the share extension and the widget are native code that Expo Go
  doesn't contain. Instead we make a **development build** (`expo-dev-client`) once: `npx expo run:ios` on your Mac
  (Xcode), or EAS Build in the cloud. Install it on your iPhone, start Metro (`npx expo start`), and it reloads like
  Expo Go. Rebuild it only when native modules or config change.
- **In CI and in cloud sessions** (no Mac): Jest (`jest-expo`) for screens and connectors with native modules mocked;
  `node --test` for the shared core and the db adapter (run against Node's built-in SQLite, same SQL); a bundle check
  (`npx expo export`) so a broken import fails before it reaches your phone.
- **No Mac (Shaz's setup, decided 2026-12-12): EAS Build on Expo's cloud Macs**, from the Windows laptop.
  `mobile/eas.json` has three profiles: `development` (dev client, internal/ad hoc), `preview` (internal) and
  `production` (TestFlight via `eas submit`). One-time steps on the laptop: Node 22, clone the repo, `cd mobile && npm ci`,
  `npm i -g eas-cli`, `eas login`, `eas init`, set the real bundle id in `app.json`, `eas device:create` (open the link
  on the iPhone to register it), then `eas build -p ios --profile development` (Shaz signs in to Apple in that prompt
  himself; never share Apple or Expo credentials). Install from the build link, turn on iPhone Developer Mode, then
  `npx expo start --tunnel` on the laptop and open it in the dev client. Rebuild only when native modules or config
  change. No iOS simulator without a Mac, so device checks run on the phone.
- **On the device:** Maestro flows (first run, import, open an app) once the dev build exists.

## Tickets (order of work)

| # | Ticket | Needs a Mac? | Done when |
|---|---|---|---|
| RN-1 | Plan and decisions (this doc) | no | Shaz has read it; tickets in Notion |
| RN-2 | Scaffold `mobile/` (Expo SDK 58, TypeScript, expo-router, dev client) + CI job | no | `npm test` and the bundle check pass in CI; root tests untouched |
| RN-3 | Shared core wiring: Metro reads `../js`; `mobile/src/db.js` on expo-sqlite; browser-free guard | no | spec validation, starters and a query run in Jest/node tests through the adapter |
| RN-4 | Connector contract (`js/connectors.js`): declare, source ids, anchors, all-or-nothing pull | no | unit tests: first pull, repeat pull adds only new rows, failed pull writes nothing |
| RN-5 | Apple Health mapping (pure) + native wiring | wiring yes | mapping tests in CI; on the phone, Health history shows in the Fitness app |
| RN-6 | Render model: split `render.js` block by block, RN renderer for the starter blocks | no | web golden test unchanged; RN renders the three starters + Fitness and Money apps |
| RN-7 | Native shell: tabs, Home tiles, open an app, first run (goal, data, app) | no (web preview) | a fresh install reaches a working app in 3 screens with no AI call |
| RN-8 | Share sheet: files and receipt photos into the import pipeline | yes | sharing a CSV or a receipt lands rows with Undo |
| RN-9 | My Base on the phone: tables, export (share sheet), restore, iCloud Drive backup | iCloud yes | reinstall + restore brings everything back |
| RN-10 | Widget: one figure from a chosen app | yes | updates after new data, at the latest on next open |
| RN-11 | Agent and chat: build, edit, chat logging with Undo, consent to read (`expo/fetch` streaming, same server) | no | builds and chat work through the free server; tests mock the server |
| RN-12 | TestFlight: EAS Build and Submit, 5 testers | Apple + Expo accounts | build installed by the 5 testers |

**What only Shaz can do:** the Apple developer account ($99/year), signing in to Expo/EAS (never share tokens with
me), running `npx expo run:ios` once on the Mac (or approving EAS Build), and testing on the phone.

## Risks
- iCloud Drive writes need an iCloud container entitlement and a small native module; check during RN-9.
- Background Health pulls are limited by iOS; pulling on app open is the baseline.
- The renderer split is the largest job (render.js is about 2,100 lines). Doing it block by block keeps the web safe.
- Context7 docs were unavailable when this was written (quota); library APIs are taken from the installed packages'
  type definitions, not from memory.

## Progress
- 2026-12-12: plan written; RN-2 to RN-4 started (see git log).
- 2026-12-12: RN-4 and RN-5 (pure part) tested: mobile/test/connectors.test.mjs (contract + Apple Health normalizer), browser-free guard test, CI job `mobile` (Node 22: npm ci, npm test, tsc). Fixed connector bugs: column/table name case clashes, empty-values insert, null steps/kg written as 0, negative minutes, bare-date day shift, numeric activity strings.
- 2026-12-12: RN-6 slice 1: `js/render-model.js` (browser-free view model) covers form, stats, filter, search, chart, list, button and the toolkit nodes the starters use (grid, number, plus stack, row, scroller, section, text, badge, icon, ring, divider, spacer); the web draws them from the model with byte-identical HTML (golden + new `render-model` equality test). Model tests run on the mobile adapter (`mobile/test/render-model.test.mjs`). Shape: `docs/app-like-interfaces.md` section 5.
- 2026-12-12: RN-6 slice 2 + RN-7 slice 1: the phone draws an app from the model. `js/render-actions.js` (browser-free; the web does not import it) turns the model's `{ act, args }` descriptors into results: `submit-form` runs the web's own `submitForm`, plus filter, search, go, open-row, tabs and flow start/finish; `mobile/src/render/` draws every modelled block and toolkit node with plain React Native views (bars and lines too, no chart library; "Not on the phone yet" card for the rest; light/dark in one theme file); `mobile/src/store.js` runs the web's first run on expo-sqlite; Home (`src/app/index.tsx`) lists the apps, `src/app/app/[id].tsx` opens one. Tests: `mobile/test/render-actions.test.mjs`. Not yet: edit, delete and Undo (the model has no descriptor for them), the pickers for date fields (typed text for now), the add-a-starter list for the gallery apps.
- 2026-12-12: RN-7 slice 2: first run on the phone and rows. `welcome.tsx`: goal (Fitness, Money, Something else), data (Apple Health and file import shown disabled, "I'll type it in"), then a ready-made app installed with no AI call and no network; completion is kept in the database (`_ob_meta`). Fitness is a new spec in `js/native-apps.js` bound to the Apple Health tables (no gallery spec fit workouts, steps and weight together); Money is the Spend Log starter on an empty table; Something else installs the starters. A fresh database now starts with no apps (the starters used to be installed on first open). Rows: tapping a list row (lists with `edit: true`) opens an edit sheet with Save and Delete; Delete shows an Undo toast; `js/render-actions.js` gained `edit-row`, `update-row`, `delete-row` (asks first when linked rows would go too) and `undo` on the web's own `updateRow`, `deleteRows` and `restoreRows`. Search box: no inner outline on the web build. Tests: `mobile/test/first-run.test.mjs`, `tests/unit/native-apps.test.mjs`. Not yet: file import and Apple Health on screen 2, date pickers, the add-a-starter list.
