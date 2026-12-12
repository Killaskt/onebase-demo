# Import anything into OneBase (0.8.0, story S1; photos, share, cost and metrics in 0.9.0)

Bring a CSV, TSV or JSON file, pasted text, or (0.9.0) a photo into one of your apps. The file is read on your device. The agent makes a first guess at
which table it belongs in and which column is which; you accept it, change it, or ask the agent a follow-up. Every import
is recorded and can be undone.

## The flow

1. **Start.** "Import data..." is in each app's menu (the drawer, or press and hold the app on Home; it preselects that
   app), next to "Your database" on Home, and in My Data. The sheet offers a file picker (`.csv .tsv .json`; on iOS it opens
   Files and iCloud) and a box to paste CSV, TSV or JSON text.
2. **Read on the device** (`js/import.js`, no network): RFC 4180 CSV (quoted fields, doubled quotes, line breaks inside
   quotes, CRLF, a UTF-8 BOM), the delimiter `,` `;` or tab detected, JSON as a list of flat objects (or an object with one
   list in it). Each column gets a type: number, date, boolean or text. Dates note whether they are month/day or day/month
   when the file settles it (a day above 12); otherwise you choose.
3. **Same columns as last time?** A confirmed mapping is saved (see below). The same column names (any order or case) into
   a table that still takes them go **straight in** with no questions, and a toast offers Undo. Changed columns ask again.
4. **"How should we read this?"** The sheet opens with a guess already filled in: the table, and each column's match
   (dropdowns; "Skip" leaves a column out). First the device guesses from names and types (instant, free). Then, if AI is
   available (your own key, or free AI) and you have agreed to the one-time AI disclosure, the AI refines it.
5. **Confirm.** "Import N rows" writes them. The toast says "Imported N, skipped M duplicates" with an Undo.

"New app from this file" (in the Into list, or when nothing fits) opens the builder and **sends** a description made from the
column names and types straight away (0.9.0; before, it only filled the box). It goes the same way as a typed message: the one-time AI
disclosure first, then free AI or your own key as usual. The file waits in memory; when the app is installed, the import sheet opens
on the new table. Only column names and types are in the description, never rows.

## Photos (0.9.0, L5)

"Take a photo" (camera) and "Choose a photo..." (library) are on the import sheet, below the file picker. They read a receipt, a
handwritten log or a printed table into rows for one of your tables. The AI is the only reader, so a photo needs free AI or your own key.

1. **Shrunk on the device** (`js/import-photo.js`): the photo is drawn onto a canvas with its long edge at most 1568 px and re-encoded
   as JPEG at about 0.8 quality, lowering quality and then size until it is at most **1.5 MB**. Re-encoding through a canvas is what
   **removes EXIF** (location, camera and time); the camera's rotation is applied first so the picture is upright.
2. **Pick the table, then a tap for this photo.** The sheet shows the photo, an "Into" list, and "**Send this photo to the AI to read
   it? It leaves your device.**" with Cancel and Send. This tap is asked **every time**, for every photo, on top of the one-time
   disclosure (`ensureAiConsent()` runs when you tap Send). Cancel sends nothing.
3. **What is sent:** the one shrunk photo and the **names and kinds of the columns** of the table you chose. No rows, no row counts, no
   other app. Own key: straight from the device to Anthropic with your chosen model (an image block and a text block, not streamed,
   `max_tokens` 4096). Free AI: the OneBase server, `kind: 'photo'`, counted as one edit (`docs/ai-server.md`).
4. **The answer is data, never code.** The AI returns `{"columns": [...], "rows": [[...], ...]}`: only columns of the table you chose,
   at most 40 columns and 200 rows, each cell a string (200 characters at most), number, true/false or null. The device checks it again
   (`checkPhotoTable`, the same rules as the server) and drops anything else.
5. **Then the usual steps.** The rows open "How should we read this?" as a normal import with source `photo` (the history says
   "Photo <date>"): the columns are the table's own, so they are matched by name; you see the first rows that were read, can change any
   column, and tap Import. A photo is never imported straight in, even when the same columns were saved before. Duplicates are skipped and
   Undo works as for any import. The photo itself is not kept anywhere.

HEIC and other formats the browser cannot decode give "Couldn't open that photo". A photo reads best when it is flat, close and bright.

## Share to OneBase from Android (0.9.0, L6)

On Android (Chrome, Edge, Samsung Internet) an installed OneBase appears in the share sheet for CSV, TSV, JSON and text files, plain
text, and images (the Web Share Target in `manifest.webmanifest`: a POST of `multipart/form-data` to `./share-target` with `title`, `text`
and `file`). iOS does not support this and nothing changes there.

- **`sw.js`** catches that POST (`js/share-core.js`, loaded with `importScripts`), keeps what was shared in IndexedDB (`onebase-share`, on the
  device only; only the latest share, forgotten after an hour), and answers **303 to `./?share=1`**. If it cannot read or keep the share it
  still redirects (`?share=0`) and the app says it could not read it. Files over 25 MB, or more than 5 files, are dropped.
- **The app** (`handleShareLanding` in `js/app.js`) takes the share, removes `?share` from the address, and opens the import sheet with it: a
  file or shared text goes into the reader as if chosen or pasted (the usual mapping, confirm and Undo); an **image goes to the photo path**
  above, with its per-send tap. A bare link and files OneBase cannot read get a short message and no sheet.
- Nothing is sent anywhere by sharing. If OneBase is open in another tab, the share waits and the app says so.

## Cost question and metrics (0.9.0, L11)

- **Before an AI call that may be dear**, the sheet asks "**This import may cost about 2.4¢. Continue?**" with **Continue** or **Use the
  device's guess** (no call is made). The estimate is made before sending from the text that will go (about 3.5 characters a token), the
  largest reply the request allows, and the price of the model that will answer (`js/ai-prices.js`: one small price map for the models the
  app offers; free AI is costed at its own model). It asks when the estimate is **over 2 cents**. A photo's "Send" card says "This may
  cost about X" in the same place when it is over 2 cents (there is no device guess for a photo).
  **Not done:** the second rule ("or over a third of the device's remaining free AI this month") needs the remaining free budget, which only
  the server knows (the app has no call that returns it), so today only the 2-cent rule applies. `needsCostConfirm()` already takes
  `remainingFreeUsd` and applies the rule when it is given a number; the app passes null until the server can report the remaining budget.
- **Metrics, on the device only, no network.** Every AI call made for importing is written to a hidden `_ob_import_ai` table (kind, own or
  free path, model, tokens, estimated cost) and linked to its import when the import is finished (a call whose import was never finished stays
  unlinked but still counts in the average). **Import history** (My Data, the app menu, or the import sheet) now starts with "**90% kept ·
  10 imports, 1 undone · average AI cost 0.8¢**" (kept = imports not undone; average = all import AI cost divided by all imports) and each
  import that used the AI shows "AI about 0.8¢". Prices are estimates, not what Anthropic billed; free AI costs you nothing but counts
  against the monthly free allowance.

## What goes to the AI, and when

- The AI is only asked after the one-time disclosure (`ensureAiConsent()`).
- It always gets: the file's **column names** and what each looks like (number, date, boolean, text; a date's day/month order
  when known), and your apps' **names, table names and column names with kinds** (from the interface summaries; no row counts).
- It gets **sample rows only after a separate tap, once per import**: "Send 5 sample rows to help the AI read this file?"
  **Yes** or **Just column names**. Yes sends the first 5 rows (fewer if the file is shorter), at most 20 cells each, each cell
  cut to 200 characters. "Just column names" sends no row at all. Follow-up questions reuse that answer.
- A follow-up you type ("the date column is day/month") is sent with the mapping as it stands, with the same limits.
- **Never the whole file.** The server refuses more than 5 sample rows, and any body over 32 KB (`docs/ai-server.md`).
- The device-side guess and the dropdowns send nothing. Declining the disclosure sends nothing and you still get the guess.
- Own key: the request goes straight from your device to Anthropic with the model you chose, not streamed, `max_tokens` 1024.
  Free AI: the OneBase server, `kind: 'map'`, Sonnet, counted as one edit against the same per-device caps.
- A photo is a separate path with its own tap every time (see Photos above); the sample-rows question does not apply to it.
- The AI returns a mapping as JSON. It is **data, never code**: it is checked strictly against the table's real columns
  (unknown columns, bad types and extra keys are rejected) and, if it is invalid, the device's guess stays. The loader is
  fixed code; nothing from a file or the AI is ever executed.

## The mapping

```
{ target: { interfaceId, table },
  columns: { "Source Col": { to: "target_col", as: "number|text|date|bool", dateFormat?: "MDY|DMY|YMD" } | null } }
```

`as` must fit the target column (number to a number column, date to a date or datetime column, bool to a boolean column; a text
column takes any). Targets are the tables of installed apps that have **write** access, with their real columns.

## Limits

- **10 MB or 50,000 rows** per import (and up to 60 columns). Over that, you get a friendly message suggesting to split it.
- Only UTF-8 (and Windows-1252 as a fallback) text; no Excel `.xlsx` yet (export to CSV first).

## Duplicates

A row is skipped when a normalized hash of its mapped values (trimmed, case and spacing ignored, numbers compared as numbers)
matches a row already in the table, or an earlier row in the same file. Only the mapped columns are compared. The result
reads "Imported N, skipped M duplicates".

## History and undo

Every import is recorded in `_ob_imports` (when, source name, file or paste, target, mapping, rows added, rows skipped,
active or undone) and each row it added in `_ob_import_rows` (table, rowid and a hash of the values as imported). The history
sheet (the app's menu, My Data, or the import sheet) lists imports newest first, each with **Undo**.

Undo removes exactly that import's rows, all or nothing, in one database batch together with marking the import undone. It uses
the same delete helpers as other deletes (`js/rows.js`), so rows linked to them in other tables go too (and it says so), unless
another app is not allowed to delete them, in which case nothing is removed. A row whose mapped values changed since the import
is **flagged**: "3 rows were changed since import - keep them or remove them too?" The default keeps them. Rows you already
deleted are noticed and skipped.

Saved mappings live in `_ob_import_mappings` (id, a signature of the sorted lower-case column names plus the target, the mapping
JSON, when it was confirmed). All three tables are hidden `_ob_*` tables, created idempotently like the others.

## Is Haiku good enough? The quality test (0.9.0, L8)

`tests/eval/import-quality.mjs` runs the real mapping prompt and the real photo prompt against fixtures with known answers, for each model
you name, and prints one table to compare them. It is how to decide whether `MAP_MODEL` and `PHOTO_MODEL` (Sonnet today) can become Haiku.

```
ANTHROPIC_API_KEY=... node --import ./tests/setup.mjs tests/eval/import-quality.mjs --models claude-haiku-5-5,claude-sonnet-5-5
  --only map|photo   --runs N (repeat each case, 1 to 5)   --verbose (a line per call)   --dry (the plan and an estimated cost; no key, no calls)
```

- **Fixtures** (`tests/fixtures/import-quality.mjs`): the three CSVs the import tests use (`strong-workouts.csv`, `bank-dmy.csv`,
  `goodreads.csv`), each against the same three tables (Gym, Expenses, Reading) with its expected mapping, so the model also has to pick the
  table; and three synthetic photos in `tests/fixtures/import/photos/` (a cafe receipt, a handwritten-style workout log, a printed bank
  table) with expected rows. Regenerate the photos with `node tests/eval/make-photo-fixtures.mjs` (needs a browser, no network, deterministic).
- **Score:** *map exact* = files mapped to the right table with every column exactly as expected (after the same date-format fill and strict
  validation the app does); *map cols* = columns right; *photo rows* = rows read exactly right, out of the larger of rows expected and rows
  read; *photo cells* = expected cells read right; *invalid* = answers that did not validate, or no rows; plus tokens and cost per call (at
  `js/ai-prices.js` prices; the photos are sent as PNG here, the app sends JPEG).
- **It spends money on your key and only runs by hand.** The key is read from `ANTHROPIC_API_KEY` only, never printed (errors are scrubbed),
  never written anywhere. It **refuses to start when `CI` is set**. `npm run test:unit` covers the harness with recorded answers and a
  throwing `fetch` (fixtures, scoring, the table, the CI refusal, the key never printed); no model is called in tests or CI.
- To switch a model after a run: change `MAP_MODEL` in `supabase/functions/_shared/map.js` together with `IMPORT_MODEL` in `js/import-ai.js`
  (and the pair for photos, `PHOTO_MODEL` in `_shared/photo.js` and `js/import-photo.js`), make sure `model_prices` has the price (Haiku
  already does), and run the tests.

## 0.18.4 fix: an open Import sheet is not replaced
After an import saves, the app asks the browser to keep its data (`requestPersistence`). The answer can arrive seconds
later, and it used to re-render the whole page. If the person had opened the Import sheet again by then, the sheet was
replaced and a file chosen in it was lost (seen as a CI flake on the re-import test, PR #44). Now that answer only
re-renders when no sheet is open (or when the person tapped "Ask the browser to keep it"). Test:
`tests/e2e/import.spec.mjs` "the browser's keep-my-data answer does not replace an open Import sheet".

## Server steps (not part of the code change)

For 0.8.0 (done when map reading was turned on): the map prompt hash in `allowed_prompt_hashes` and the `ai` function redeployed.
For **0.9.0** (photo reading; until these are done a photo on free AI answers "Reading photos for free isn't available on the server
yet", and an own key works at once):

1. Deploy the changed files of the `ai` function: `supabase/functions/ai/handler.js` and the new `supabase/functions/_shared/photo.js`
   (`verify_jwt = false`). `map.js`, `chat.js` and `http.js` are unchanged. No migration, no new secret, no new `ops_config` value.
2. `node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --photo` prints the photo prompt's SHA-256.
3. Add it to `ops_config.allowed_prompt_hashes` (SQL in `docs/ai-server.md`, "Each release"). Keep the earlier hashes.
4. Sonnet is already priced in `model_prices`; nothing to add. Photo requests count as edits (`edit_count`, `device_edit_per_day`) and their
   cost goes to the per-device monthly cap and the global caps like everything else.

## Not yet

Google Sheets link (L7), switching the model to Haiku (L8: the test exists, the decision and the constants are next), `.xlsx` files, share on
iOS (it has no share target), a server-reported "remaining free AI" for the second cost rule, and editing which columns are compared for
duplicates.
