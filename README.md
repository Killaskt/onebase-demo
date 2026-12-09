# OneBase demo

A clickable prototype of "Obsidian for apps": all your data lives in one SQLite database on your device, and the apps are small, swappable interfaces over it. Delete an interface and the data stays.

It is a static, installable PWA. No build step, no backend.

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765.

## How it works

- **Storage:** real SQLite (sql.js, vendored in `vendor/`), saved to IndexedDB after every write. `js/db.js` is the only module that touches it.
- **Interfaces:** each one is a declarative JSON spec (`needs` + `blocks`) that `js/render.js` turns into UI and parameterised SQL. `js/spec.js` validates specs and matches their needs against your tables.
- **Agent sessions:** `js/agent.js`. With a Claude API key (stored in `localStorage` on the device) it calls the API directly from the browser and sends only table and column names plus your messages. Without a key it runs scripted sessions.
- **Import:** `docs/import.md`. CSV, TSV, JSON, pasted text and (0.9.0) photos go into an app's table with a guessed, editable mapping and an Undo; on Android an installed OneBase is also in the share sheet (`js/share-core.js`, `sw.js`). Free AI for mapping and photos is described in `docs/ai-server.md`.
- **Offline:** `sw.js` precaches every file. Bump `VERSION` in `js/version.js` and `CACHE` in `sw.js` together (`onebase-<version>`, a unit test checks) and add any new file to `FILES` when you ship.
- **Look (Ledger):** colours, type and spacing are CSS variables at the top of `styles.css`, with a light set and an `html[data-theme="dark"]` set. Amber (`--signal`) is only for what is live or a new best.
- **Theme:** `js/theme.js` is a classic script in `<head>` that sets `data-theme` before the stylesheet paints. It follows `prefers-color-scheme` unless you pick Light or Dark (My Data, or the interface drawer); the choice is saved as `onebase.theme` in `localStorage`, and System removes it. It also sets the `theme-color` meta.
- **Floating nav (0.6.0):** a glass pill of tabs (the app tabs on Home / Marketplace / My Data, or an interface's own `tabs`) plus a detached round agent button, floating `max(12px, safe-area)` above the bottom. The button opens the Agent chat (0.7.0). The glass uses `--glass-bg`, `--glass-border` and `--glass-blur`, and falls back to a solid surface when `backdrop-filter` is unsupported, with `prefers-reduced-transparency`, `prefers-contrast: more`, or **Reduce glass** (Appearance; saved as `onebase.glass` and applied before first paint as `html[data-glass="off"]`, since iOS Safari has no reduced-transparency query).
- **Agent chat (0.7.0):** `js/chat.js` (step loop, Haiku, limits) and `js/tools.js` (interface tools). Each interface's spec may declare a compact `tools` list (`query`, `aggregate`, `insert`, `update`, `delete`, `navigate`; no JSON Schema in specs; the app derives a pinned subset at call time). Specs without `tools` get read and add tools derived from their stats, lists and forms. The model sees interface names, columns and row counts; every read or change shows a card with the exact parameters first (Always allow covers reads and small changes for one chat; deletes, linked rows, bulk changes and builds always ask). Reads send at most 25 rows and only the declared columns, and only with your own key. Actions are kept in `_ob_agent_log` with Undo. Built-in catalog interfaces' and the person's own interfaces' tools start on; only third-party marketplace interfaces' tools start off. With no key the chat gives scripted, on-device answers.
- **Fonts:** Instrument Sans and Geist Mono are self-hosted in `fonts/` (woff2, latin subset, SIL OFL 1.1; licences beside them) and precached. Nothing loads from a CDN.
- **Brand:** the wordmark and address come from `--brand-name` and `--brand-url` in `styles.css`; change them there to rename.

## Data safety

- **Unreadable storage never becomes a fresh start.** "No database yet" (nothing stored) is told apart from "the read failed". If IndexedDB can't be read or the stored file can't be opened, OneBase shows *Couldn't open your data* with **Try again** and writes nothing: no seed data, no save. The first save of a brand-new database is create-only, so it can't replace a record that turns up later.
- **One writer at a time.** `js/lock.js` uses the Web Locks API (BroadcastChannel fallback) so only one tab or window can change the database. Another tab shows *OneBase is open in another tab* with **Use OneBase here instead**, and opens by itself when the other tab closes. Each save is also checked against a writer claim inside the same IndexedDB transaction, so a tab that lost the lock can't save over the active tab's data.
- **Save errors are visible.** If a save fails (for example, the device is out of space), a red banner says so and offers **Retry**. The change stays on screen until it is saved.
- **Storage persistence.** OneBase asks the browser to keep its data (`navigator.storage.persist()`) after your first save, or when the installed app launches. My Data shows the status (*Persistent* or *Best effort*) and has a button to ask again.
- **iPhone: install first.** In iOS Safari (not when already installed) Home shows a dismissible card asking you to Add to Home Screen first. On iOS the Home Screen app keeps its own data, separate from Safari, and Safari can clear data for sites you haven't opened in a week.
- **Backup and restore.** My Data → **Export database** downloads `onebase.sqlite`. **Restore from a .sqlite file…** replaces everything on the device with a SQLite file (checked with sql.js first). A backup of the current database downloads before anything is replaced. Merging is not supported yet.

## Feedback inbox

Feedback is saved on the device first. Nothing leaves the device until the person accepts an on-device opt-in that warns that screenshots may show their data. After that, the app sends each report with one POST to a Supabase Edge Function (the public URL is in `js/feedback-config.js`). The function holds the privileges server-side, so there is no Supabase key in the app or in this repo. It checks the origin, validates the report, applies a per-network daily limit and a kill switch, then stores it in a private table and bucket. Set `endpoint` to an empty string to turn uploads off entirely.

See `docs/feedback-setup.md` for deploying the function and reading feedback.

## Reset the demo data

Clear the site's data in the browser (or delete and reinstall the home-screen app). The seed data is recreated on next open, but only when the browser reports that nothing is stored; a failed read never resets anything.

## Tests

Dev only: the shipped app (`index.html`, `js/`, `sw.js`) doesn't load anything from `package.json`, `tests/` or `node_modules/`. Needs Node 20+ (CI uses 24).

```bash
npm ci
npm run test:unit                 # node --test: spec validator, db.js (sql.js + fake-indexeddb), agent.js with fetch mocked, scripted fallback
npx playwright install chromium   # once
npm run test:e2e                  # Playwright Chromium: create → install → add a row → reload → row persists (own server on port 8787)
```

`npm test` runs both. CI (`.github/workflows/test.yml`) runs them on every push.

**Live API smoke test (opt-in, costs a few cents at most):** makes exactly one real request through `askModel()`, capped at `max_tokens` 150 with low effort, and prints only the HTTP status and token usage. It is skipped unless `ANTHROPIC_API_KEY` is set, refuses to run when `CI` is set, and is never run in CI.

```bash
ANTHROPIC_API_KEY=... npm run test:live
```

`npm run test:live` runs both live files (two requests). To run one: `node --test --import ./tests/setup.mjs tests/live/agent-chat-smoke.test.mjs` (one chat request through the own-key path, one tool call, run locally).

**Import quality check (L8):** `node --import ./tests/setup.mjs tests/eval/import-quality.mjs --models claude-haiku-5-5,claude-sonnet-5-5` compares models on the CSV mapping prompt and the photo prompt with your own `ANTHROPIC_API_KEY`. It spends money, never runs in CI (it refuses), and `--dry` prints the plan without a key. See `docs/import.md`.

**Chat quality check (D5):** `node --import ./tests/setup.mjs tests/eval/chat-quality.mjs` replays 10 prompts against a recorded fake model (no spend). Add `--live --model haiku` or `--model sonnet` to spend about 1 to 5 cents on 10 real requests (never in CI).
