# OneBase: project brief

This document describes the whole project: the problem, the vision, what is built today, and what is planned. Sections marked **planned** are not built. Items marked *(inferred)* are a reading of the intent, not decisions.

## One-liner

"Obsidian for apps": your personal data lives in one database you own, on your phone or in your own cloud database, and the "apps" are small, swappable interfaces over it. The data is permanent; the interfaces are disposable.

## The problem

There are two problems, and they share a cause.

1. **Your data is stranded inside apps.** Every app keeps its own copy. Stop using the app and the data goes with it; want a different view and you need a different app plus an export or re-entry job.
2. **You're stuck with the app maker's interface and algorithms.** This bites hardest in exercise and finance apps. The app decides how your fitness is scored, what counts as a "good" week, how spending is categorised and what the dashboard emphasises. If you disagree, your only options are to put up with it or leave, and leaving means losing your history.

The cause is that the data, the interface and the logic are welded together and owned by the vendor.

## Vision

Pull the three apart and give each to the user.

- **Data:** one database owned by the user, outliving any interface. The user chooses where it lives (see Storage modes).
- **Interfaces:** small and replaceable. Install one from a marketplace, have an agent generate one from a description, or swap one you dislike for another over the same data.
- **Algorithms:** visible and editable. If you don't like how something is ranked, scored or categorised, you change the rule or ask the agent to.
- **Connectors (planned):** a way to bring data from existing services into your database, so you can keep the sources you already have and put your own interfaces and rules on top.

## Who it's for

People who track things about their own lives (training, spending, habits, mileage, scores) and are unhappy with how their current apps present or judge that data. The early audience is the local-first, Obsidian-style crowd who already care about owning their files.

**Focus from 2026-12-12 (Shaz):** Fitness and Money first. The promise is "Bring the data your apps already have and get the tool you actually want; it keeps up to date." Data should come in without typing (Apple Health, bank exports, receipt photos), so the iPhone app moves up. The builder stays as the long-term goal but isn't the headline. Requirements: docs/native-v1.md.

## Core principles

1. **Data outlives interfaces.** Uninstalling an interface never deletes a row.
2. **One database, owned by the user.** On-device by default. A cloud database is the user's own, not a OneBase-hosted store. Backups (decided 2026-12-12): free copies go to the person's own iCloud Drive; paid sync stores only end-to-end encrypted data on our server, which we can't read (docs/native-v1.md, D14-D15).
3. **Interfaces are declarative specs, not code.** The app renders the spec; nothing generated is ever executed.
4. **Explicit data binding.** An interface says what it needs; the user picks which table it gets, with read or write access, and can deny.
5. **The user owns the algorithm.** Ranking, filtering and summary rules are part of the spec and editable.
6. **The agent never sees rows unless you allow it.** The builder gets table and column names plus your messages, and returns a spec. The agent chat also gets row counts and, only when you allow a specific read in that chat with your own key, up to 25 rows of the columns that interface declares. Changes always ask first, and deletes always ask, even with Always allow.

## Storage modes

| Mode | Where the data lives | Status |
|---|---|---|
| On-device | SQLite on the phone; works fully offline | Built (the demo) |
| Cloud | The user's own Supabase (or other cloud) database | Planned |
| Hybrid | A cloud or local database plus tables fed by connectors | Planned |

Interfaces should not care which mode is in use: they bind to tables with read or write access either way.

## Connectors (planned, not built)

A connector pulls the user's data from an outside source into a table in their database. Examples would be a fitness service, a bank or card export, a health app, or a CSV file. Once the rows are in the database, any interface can bind to them like any other table. In hybrid mode, connector data sits alongside the user's own tables, and interfaces can bind to either.

What this implies *(inferred, none of it decided)*:

- Each connector declares which tables and columns it writes, and goes through the same Allow/Deny step as an interface.
- Imports are one-way into the user's database; the source is never the system of record.
- Most real sources need sign-in and a server-side token exchange, which conflicts with having no backend. File import (CSV, exports) avoids that and is the natural first connector.
- Repeated imports need de-duplication, so imported rows need a stable source ID.

## What exists today

An installable, offline web app (PWA). It uses the on-device storage mode only.

### Status (updated 2026-12-12)

- **Native build (started 2026-12-12, dev branch, not on main):** React Native with Expo, chosen by Shaz (docs/native-plan.md; replaces the Expo vs Capacitor spike). Done: `mobile/` Expo app scaffold; `mobile/src/db.js` runs the shared core on expo-sqlite (seed, validator, import pipeline tested unchanged); `js/connectors.js` (one contract for outside data: declared tables, source ids, anchors, all-or-nothing pulls) and `js/connector-health.js` (Apple Health to workouts, steps_daily, body_weight); RN-6 slice 1: `js/render-model.js`, a browser-free view model the web now draws from with byte-identical HTML (golden test); RN-6 slice 2 + RN-7 slice 1: `js/render-actions.js` (phone tap handlers on the web's own save and flow code), `mobile/src/render/` (React Native components, light and dark) and the Home and open-an-app screens; the starters render and log rows (checked in the Expo web build); RN-7 slice 2: first run on the phone (goal, data, ready-made Fitness or Money app, no AI call; `js/native-apps.js`, kept in the database) and rows (edit sheet, Delete with Undo, on the web's own update/delete/restore code). 114 mobile tests, CI job `mobile`. Next: file import and Apple Health on the data screen, date pickers, add-a-starter list. HealthKit, share sheet and widget need a development build on Shaz's Mac.
- **Direction (approved 2026-12-12, not started): Native v1** (docs/native-v1.md). iPhone app wrapping today's code, with Apple Health import, share sheet (bank CSVs, receipt photos), one widget, and a goal → data → app first run. Then 5 TestFlight testers; green if 3+ still use it in week 2 with data that came in without typing. First build: a 1-2 day Expo vs Capacitor spike (needs Shaz's Mac and the Apple developer account). The web app is frozen to fixes plus one change: free chat can log entries without seeing rows (with Undo), and reading rows needs a consent tap. Bank feeds, Strava and Android are out of v1. Free iCloud Drive backup is in v1. Paid plan (decided, built after TestFlight): about 5x the free AI plus end-to-end encrypted sync, $4.99/month or $39/year; data and apps are never paywalled. This replaces the "Next" order below.

- **0.18.4 (fix):** the browser's "keep my data" answer after an import no longer re-renders over an open sheet, which could drop a file chosen in a re-opened Import sheet (the CI flake on PR #44). docs/import.md.
- **Tooling (no app change):** `npm run check` / `check:all` print a short test summary (known local-only e2e failures listed apart); release guards in the unit suite check that every prompt hash is in `supabase/allowed-prompt-hashes.json` and that VERSION matches the sw.js CACHE.
- **0.18.3:** the TEMPORARY tester refill button shows on every free device until the server refuses it once (so new installs see it); all 49 known devices are on the tester list; free allowance per device raised to $1/month (server setting, 2026-12-12).
- **0.18.2 (local branch `claude/v18-sonnet-edits`, not pushed):** free edits now use Sonnet (Shaz, 2026-12-11: Haiku edits made apps worse under the 0.18 rules). They run the normal build flow (validate, lint, repairs) and show "Changed with Sonnet"; the Haiku-first guard path only runs if `FREE_MODELS.edit` is set to Haiku (eval scripts). Chat stays on Haiku. A Sonnet edit costs roughly 15-20x a Haiku edit; prompt caching on the server makes back-to-back edits cheaper. No server change (Sonnet hash already allow-listed). The drawer edge light is more present (halo 22 x 76, line 4 x 40, 14px glow, hit area 44 x 88). Prompt hashes unchanged.
- **0.18.1 (local branch `claude/v18-gallery`, not pushed):** the Marketplace is the ten 0.18 Sonnet validation apps (`js/gallery.js`, generated by `tests/eval/publish.mjs --from`), the old versions (and the hand-written Training Log and Workout Cards) are gone from the list but kept as test fixtures; the three starters (Bowling Log, Sports Stats, Spend Log) are rebuilt by the 0.18 Sonnet builder (`js/starters.js`) and only fresh installs get them. Installed apps are untouched. Details in docs/toolkit-v2-implementation.md "0.18.1 marketplace and starters".
- **0.17.2 (TEMPORARY tester refill, remove before launch):** an owner-only "Refill free AI (testing)" button on My Base for devices listed in `ops_config.tester_devices`; resets that device's month only (global spend untouched). Server: migration `20261211_tester_refill.sql`, `kind: 'refill'` in the `ai` function. `#tester` in the URL shows the device id. See `docs/ai-server.md`.
- **0.17.1 (Toolkit v2 design pass 3d, merged #37):** old blocks on the spacing and type tokens, 44 px form fields, "6 days overdue" wording, toast at the bottom, edge-to-edge scrollers, dark-mode chip contrast. After-run eval: 9/10 valid, 9 layouts, but apps felt worse with real data (`docs/toolkit-v2/after-review.md`).
- **0.18.0 (PR open, merge approved by Shaz after the polish):** every-app requirements, requirement lint, per-tier builder prompts (Haiku/Sonnet/Opus; hashes allow-listed on the server), review bug fixes, eval with realistic data (`docs/toolkit-v2/v18-run.md`: Sonnet 78–80% of automatic checks vs 71% in 0.17; full add/see/fix/delete 89–100% vs 13%), then a polish from the screenshots: row/tile/board layout, no "Writes to" hints, 44 px controls, banned on-screen words (`lintWords`) with a plain default empty text. Rules: `docs/build-instructions.md`. Eval cost ~$6.40 (over the $3.20 estimate; Opus was most of it); the temporary Opus server price was removed afterwards. Backlog: "Try another design" button (Notion).
- **0.17.0 (Toolkit v2 PR D, merged; hash allow-listed):** the builder composes the toolkit: 12 prebuilt components (`js/components.js`, stored short, expanded when read), a rewritten builder prompt (compact reference + design principles; 2 of 7 varied worked examples picked per request in the request context, within +25% of the old size), `addMinVersion` before validating, structure lint (stock home on new builds; duplicate screens as a hint). New builder prompt hash `44220ca46035f783e7dbe1483c9be5d8b56a46a7c9e18b5b565c9179de04d9a3` (chat, map, photo unchanged) must be allow-listed before shipping. Real-model eval pending Shaz's cost OK. Details in docs/toolkit-v2-implementation.md.
- **0.16.0 (Toolkit v2 PR C):** Toolkit v2 PR C: pager, start and copy actions, insight, open another app; the builder does not use them yet, PR D. Details in docs/toolkit-v2-implementation.md.
- **0.15.0 (Toolkit v2 PR B):** matrix, board, calendar, heatmap, sparkline, time/weekday columns, update action, backlinks, sheets, goal/projection charts, derived values, sort by value; the builder does not use them yet (PR D). Details in docs/toolkit-v2-implementation.md.
- **0.14.0 (Toolkit v2 PR A):** Toolkit v2 PR A (docs/toolkit-v2-spec.md, docs/toolkit-v2-implementation.md). New containers (stack, row, grid, section, scroller) and elements (text, number with trend and `better`, badge, icon, ring, divider, spacer), a value grammar (table aggregates, trend, `$row` tokens, `where has`), screen headers (band, compact, hero, none), tags and long text columns, and design tokens (docs/app-look.md). Lint additions and `addMinVersion`. The builder does not use any of it yet; that is PR D.
- **Live on main: 0.13.0** (merged 2026-12-10, PR #32; `ai` server v9 deployed first).
- **0.13.0:** My Base replaces My Data (docs/my-base.md). The tab is "Base"; Home loses its database card. My Base shows the database (size, per-table bar, a 4-week activity grid, Explore, Import history, Back up / Restore with a 30-day nudge), the AI card (free: % of this month's free AI used, from new `x-onebase-free-used` / `x-onebase-free-resets` headers on free replies (`ai` v9); own key: an estimated $ and calls, masked key, Change / Remove), Reports and Settings (Appearance, Privacy, Send feedback, Agent details). Explore lists tables with the apps that use them and lookalike flags; a table view has search, filters, sort, summary tiles, Entries / Fields, Export CSV, Ask about this, and edit / delete with Undo. New files: `js/base.js` (pure rules), `js/base-data.js` (table queries), `js/my-base.js` (view), `js/ai-usage.js` (own-key estimate, the server's free share).
- **0.12.1 (PR #31):** the agent button takes a context colour: amber on Home, and inside an app a vivid opposite of the app's accent (a fixed, memoised candidate search in `js/fab-colors.js`; purple apps lean to green and teal; a lightness cap in dark mode), at 3:1 against the app's background, with a white icon wherever white reaches 3:1, else dark. A turning energy-beam ring sits just outside it, paused with the other idle motion and still under reduced motion. The drawer's grip tab is now a light seam in the button's colour with a 44 x 64 hit area (docs/nav-polish.md, "0.12.1").
- **0.12.0 (PR #30; `ai` v8 and the new chat prompt hash added 2026-12-10):** one agent, aware of where you are (docs/unified-agent.md). The agent button, the New interface tile and Edit with agent open the same chat sheet; builds show as a build card (plan, progress, full-screen preview, what changed with Undo, model note); an unsaved draft is pinned with Save and Discard and survives reload; free chat gains build/edit hand-off and `onebase__compare` (server deployed 2026-12-10). `js/unified.js` holds the pure routing and draft logic. The chat itself is now minimal (docs/unified-agent.md, "Chat look"): location pill, Chats list, inline permission cards with Ask first / Allow all, one summary line per turn, suggestion chips above the box, and the sheet grows out of the agent button. A fresh Home chat also shows the app idea cards (a tap starts a build).
- **Earlier:**
  - **0.11.1:** nav polish: a stronger edge and shadow on the floating nav; the agent button is a violet gradient with idle particles, a springy press with a burst, and best-effort haptics (docs/nav-polish.md, js/agent-fab.js).
  - **0.11.0:** free edits start on Haiku with a one-time Sonnet retry when a guard flags the result (the model picker and the "what changed" card say which model ran); "Ask your life" (`onebase__compare`, own-key chat only for now, docs/ask-your-life.md); opt-in evals for edit models and compare planning; the free server uses prompt caching (`ai` v7).
  - **0.10.0:** App look (S2 M1–M5): `spec.look`, layout B, Home as Modules tiles, the App look sheet, and the agent picks the look (M5, #27).
  - **0.9.0:** import phase 2: photo import, Android share target, a cost check for imports over 2¢, and an import quality harness.
  - **0.8.0:** CSV, TSV, JSON and paste import with AI-assisted mapping and undo.
  - **0.7.x:** agent chat with interface tools and per-action consent; free AI over our server with caps; free summary-only chat; a one-time AI notice.
  - **0.6.x:** floating glass nav and agent button.
  - **0.5.x:** richer blocks (choice, rating, slider, duration, timers, progress, calc values, search, reorder, share, calculator).
  - **0.4.x:** app-like screens and flows, model picker.
- **Free AI server:** the Supabase edge function `ai` (v9: prompt caching, free-usage share headers) serves build, edit, chat, import mapping and photo reading. Prompts must be on an allowlist of hashes, and spending is capped ($30 a month overall, $0.30 a month per device). See docs/ai-server.md.
- **Story S2, App look:** M1–M5 shipped in 0.10.0.
  - Parked: M4b (role colours, only if the watch item shows a need) and M6 (screenshot comparison, once the design settles).
  - See docs/app-look.md.
- **Proposed 2026-12-11, not started: Toolkit v2** (docs/toolkit-v2.md): layout pieces, base elements and data binding the agent composes freely, today's blocks kept as shortcuts; tested with the ten north-star prompts in `tests/eval/prompts.mjs`. Notion story S3. Shaz put it ahead of the native app; its order against swipe gestures is his call.
- **Next (superseded 2026-12-12 by Native v1 above; swipe gestures paused):** swipe gestures (swipe between tabs, swipe the agent sheet down, swipe the drawer, swipe back). Done: agent button (0.12.1), My Base (0.13.0). Later: builder grid/matrix (open question). An Expo trial is ticketed (Notion Story; web PWA and the Expo app supported side by side for about 3 months past MVP), not started. The name "Agent" stays for now.
- **Open:** run the L8 Haiku vs Sonnet import eval (needs a key); .xlsx import; connectors.
- **Tracking:** Notion "Tasks & Open Questions" (stories S1 Import and S2 App look, with tickets) and the Handoff log. Agents record what they did there. Coding agents start with `CLAUDE.md` and the skills in `.claude/skills/`.

- **Live:** https://killaskt.github.io/onebase-demo/
- **Code:** https://github.com/Killaskt/onebase-demo (public)

**Purpose of the demo:** prove one moment in under 60 seconds. Enter data in one interface, open another and the data is already there, delete the first and nothing is lost.

### Screens

- **Home:** installed interfaces as tiles on a slab (S2 M3; tinted by each app's look), a "New interface" slot, and a persistent "On this device" indicator.
- **Marketplace:** the seeded interfaces plus published test-run apps from the eval.
- **My Base (0.13.0, the Base tab):** the database (Back up, Restore, Import history, Explore every table and edit its entries with Undo), the AI card (free % or own-key estimate), Reports and Settings. See docs/my-base.md.
- **Interface view:** the app's own screens and tabs in a floating glass nav, with the amber agent button. The edge tab opens a drawer with Edit with agent, App look, Data & bindings, Version history, Import data, Import history and Send feedback.
- **App look (0.10.0):** an app can carry `spec.look`, five closed choices (colour, mood, surface, shape, density). It is then drawn in layout B: an app-colour header with the title and the screen's one main action, and the body on one sheet, on cards or flat. Apps without a look keep the plain look. See docs/app-look.md.

### Seeded interfaces

| Interface | Table | Access | What it does |
|---|---|---|---|
| Bowling Scorer | `games` | Read and write | Form to add a game (date, score, location); recent games list |
| Sports Stats | `games` | Read only | Average, best game, count, trend chart, "Best games" list with an editable ranking rule |
| Expense Log | `expenses` | Read and write | Form to add an expense (date, amount, category); total and recent list |

Seed data is 12 bowling games and 10 expenses.

### Data binding

- On install, a sheet lists what the interface needs, suggests a table, and lets the user pick another or create a new one.
- A table is only suggested when it clearly matches (same name as the slot, or every needed column present by name); otherwise the suggestion is a new table.
- Access is shown as read or read-and-write per table. Deny cancels the install.
- Bindings can be changed later from the interface's menu.

### Editable rule

In Sports Stats, "Edit ranking rule" changes the sort (highest, lowest, most recent, oldest), filters to one location, and sets how many to show. The list updates immediately.

### Agent sessions

- "New interface" opens the one agent chat in build mode (starter ideas); the build card shows the plan, progress and a full-screen preview; Save binds data and the app appears on Home. An unsaved draft stays pinned at the top of the chat. A second build request asks: save first or replace.
- Every interface has the same chat, scoped to it (Edit with agent) or reached from the agent button, which on Home builds a new app and inside an app edits that app; questions are answered by chat. Changes apply live.
- If a change needs more access (for example read to write), the binding sheet reopens for approval.
- Every change is a version; history has one-tap undo and restore.
- With your own Claude API key (stored only on the device, outside the database), it calls the model directly and you can pick the model. Without one, building and editing use the free server (capped): new apps are built with Sonnet, changes to an existing app use Haiku first and are redone once on Sonnet if the result fails a guard (see Model below). Chat is summary-only (Haiku). With the server off, it falls back to scripted sessions.
- Agent chat (0.7.0) can use an interface's tools (read, add, change, delete) with consent per action. Deletes always ask.

### Uninstall

Long-press an interface or use its menu. The confirmation names the tables and row counts that stay.

## How it works

- **Storage:** real SQLite in the browser (sql.js, bundled in `vendor/`), saved to the device's IndexedDB after every write. App bookkeeping (installed interfaces, bindings, versions, chats) lives in hidden `_ob_*` tables in the same database.
- **Spec:** JSON with `needs` (table slots with column kinds and read/write/delete access), `screens` or `blocks` (form, stats, chart, list, collection, card, button, action, timer, progress, filter, search, calculator, note), optional `tools` for the agent chat, and optional `look` (S2). A validator rejects anything outside that vocabulary.
- **Rendering:** a spec plus its bindings becomes screens and parameterised database queries.
- **Model:** your own key: pick Opus, Sonnet or Haiku, and it applies to everything. Free server: Sonnet builds new apps, maps imports and reads photos; Haiku makes edits to an existing app and runs summary chat. A free Haiku edit is checked by `guardEdit` (`js/edit-guard.js`): the spec must be valid, add no new lint problems and lose nothing the request did not ask to lose (a table binding, column, screen, block, a column the blocks used, or access on a table; skipped when the request says remove, delete, drop, rename, replace, get rid of or without). If it fails, or the answer does not parse, the same edit is sent once to Sonnet (`FREE_FALLBACK`), with the progress line "Double-checking this change…". The chat footer says this in one line, and the "What changed" card says "Made with Haiku" or "Redone with Sonnet after a check" (own key: "Made with <model>"). Why Haiku: `tests/eval/edit-eval.mjs` (opt-in, goes through the free server) ran the same edits on both models. Haiku: 22/22 valid, 0 destructive, 19/22 did what was asked, about 0.2 cents per edit. Sonnet: 11/13 did what was asked, about 4.4 cents per edit.
- **Offline and install:** a service worker caches every file; a web manifest and icons make it installable to a home screen.
- **No build step:** plain HTML, CSS and JavaScript, hosted on GitHub Pages.

| File | Role |
|---|---|
| `js/db.js` | The database: open, query, save, export |
| `js/spec.js` | Spec validation; matching needs to tables |
| `js/render.js` | Turns spec blocks into UI and queries |
| `js/agent.js` | Model call, scripted fallback, edits |
| `js/app.js` | Screens, sheets, install/uninstall, versions |
| `js/seed.js` | Seed data and the marketplace catalog |
| `js/look.js` | App look: spec.look into readable colours (S2) |
| `js/tools.js`, `js/chat.js`, `js/free-chat.js` | Agent chat tools, consent, the free summary chat |
| `js/unified.js` | The one chat's pure logic: routing, hand-offs, pinned draft, save-or-replace |
| `js/import*.js` | File, paste and photo import, mapping, undo |
| `js/base.js`, `js/base-data.js`, `js/my-base.js` | My Base: pure rules, table queries and edits, the view |
| `js/ai-usage.js` | Own-key estimate (counted on the phone) and the free % the server reports |
| `supabase/functions/ai/` | The free AI server (Deno edge function) |
| `sw.js`, `manifest.webmanifest` | Offline and home-screen install |

### What a second storage mode means for the code

Every query goes through `js/db.js`, which is the natural seam for a cloud mode. The queries that `js/render.js` builds are written for SQLite, so cloud mode (Supabase is Postgres) would need those reworked too.

## Verified and not verified

- **Verified:** both demo flows on the live site, data surviving reloads, loading with the server stopped, a valid SQLite export, and the model producing valid specs (run from Node).
- **Not verified:** installing on a physical iPhone or Android device, and the model call made from inside a browser.

## Known limits

- Only the on-device mode exists. There is no cloud database support and no way to switch modes.
- No connectors yet. Import exists since 0.8.0/0.9.0: CSV, TSV and JSON files, photos, and Android share (see docs/import.md).
- The "Offline · on this device" indicator is hard-coded, so it would be wrong in cloud mode.
- Rows can be edited and deleted (with undo) where the binding allows it.
- The only user-editable algorithm is list ranking (sort, one filter, count). Scoring formulas, categorisation rules and custom calculations are not expressible yet.
- Binding is per table; there is no column-level or row-level permission.
- Without an API key, AI use goes through the free server and is capped per device and per month.
- The marketplace is a fixed list in the code.

## Out of scope for the demo

Cloud storage modes, connectors, sync and accounts are in scope for the product but not the demo. A drag-and-drop builder and settings beyond the API key field are out of scope for both.

## Open questions

- How far does the spec need to grow to cover the algorithms people actually object to in exercise and finance apps (scores, budgets, categories)?
- Which connector comes first, and can connectors work without a server?
- In hybrid mode, is connector data copied into the user's database or queried live from the source? *(inferred)*
- Supabase is Postgres and the device is SQLite. Do specs target one common subset, or does each mode get its own query layer? *(inferred)*
- Does cloud mode need sign-in, and does the "agent never sees rows" rule hold the same way there? *(inferred)*
- Can a user move from on-device to cloud later without losing data or bindings?
- Is this a native app eventually, or does the web app stay the product?
- How are marketplace interfaces and connectors shared and trusted?
- What happens when interfaces want incompatible shapes for the same table?
