# Import anything into OneBase (0.8.0, story S1)

Bring a CSV, TSV or JSON file into one of your apps. The file is read on your device. The agent makes a first guess at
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

"New app from this file" (in the Into list, or when nothing fits) opens the builder with a description made from the
columns and their types. Send it as usual; when the app is installed, the file is waiting and the import sheet opens on the
new table.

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

## Server steps (not part of the code change)

1. `node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --map` prints the map prompt's SHA-256.
2. Add it to `ops_config.allowed_prompt_hashes` (SQL in `docs/ai-server.md`, "Each release").
3. Redeploy the `ai` function (`verify_jwt = false`). No migration. Map requests count as edits (`edit_count`,
   `device_edit_per_day`).

Until then free import reading answers "isn't available on the server yet" and the device guess is used.

## Not yet

Photos (L5), Android share (L6), Google Sheets link (L7), switching the model to Haiku after a quality test (L8), `.xlsx` files,
and editing which columns are compared for duplicates.
