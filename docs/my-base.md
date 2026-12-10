# My Base (0.13.0)

My Base replaces the My Data tab. The tab is labelled **Base**; the page is **My Base**, "Your data, your AI, your settings. All on this phone." Home no longer has a database card (the interface drawer keeps its data-used line).

Code: `js/base.js` (pure rules, no imports, unit tested), `js/base-data.js` (table queries and edits on `js/db.js`), `js/my-base.js` (HTML for the page, Explore, the table view and its sheets), `js/ai-usage.js` (the on-phone AI usage ledger). Wiring lives in `js/app.js` (actions after the "My Base" comment). Tests: `tests/unit/my-base.test.mjs`, `tests/e2e/my-base.spec.mjs`.

Everything read from the database is untrusted text and is escaped when drawn (table names, column names, values, app names).

## The page

1. **DATABASE** header with **Import** and **Back up**. The card shows `onebase.sqlite`, its size, the per-table bar, "N tables · N entries · biggest: X", a 4-week activity grid ("active N of 28 days"; a day is active when any dated row was added that day, levels in ink shades), the backup nudge, **Explore your data →**, **Import history** ("N imports ›") and **Restore** ("backed up N days ago ›").
2. **AI** card (see below).
3. **REPORTS**: Things OneBase couldn't do yet (the existing gaps list, in a sheet).
4. **SETTINGS**: Appearance (theme and Reduce glass), Privacy (storage and the AI data sharing switch), Send feedback (write feedback, plus the saved feedback list and its switches) and Agent details (Detailed / Minimal, the same `onebase.agentDetail` setting as the chat's ⋯ menu). Each opens an existing screen in a sheet.

Sheets are dialogs with a label, keep focus inside (Tab wraps), close on Escape and return focus to the row that opened them.

## Back up and Restore

- **Back up** makes the existing export file (`onebase-backup-YYYYMMDD-HHMM.sqlite`). If the browser can share files (`navigator.canShare({ files })`) it opens the share sheet; otherwise it downloads. The time is stored on the phone in `localStorage['onebase.lastBackup']` (ISO). Cancelling the share sheet records nothing.
- **Nudge** (`needsBackupNudge`): shown when the last backup is more than 30 days old, or when there has never been one and there is real data. Real data means any table beyond the starter seed rows (games 12, expenses 10) or any other user table with rows.
- **Restore** picks a backup file, inspects it and asks "Replace this phone's data?", showing what is on the phone now and what is in the file. Nothing changes until the person confirms. Before replacing, a safety copy of the current data downloads. Data is never wiped automatically. There is no per-day breakdown page.

## The AI card and where the free % comes from

- **Free plan:** "N% of this month's free AI used", a bar, "Plenty left" (under 75%), "Running low" (75% or more) or "Used up" (100%), and "Refills in N days · <date>" (the free allowance resets on the 1st, UTC). No cents, dollar caps or daily counts are shown. "Use your own key" opens the add-key sheet.
- **Own key:** "$X used this month (estimate)", "Counted on this phone from each reply. Your Anthropic bill is the exact number.", AI calls this month, the masked key with Change, and Remove key. No model row.
- **Add-key sheet:** No daily limits / Pick any model / You pay Anthropic, Save key (must start with `sk-ant-`), and "Where do I get a key? ›" (Anthropic console).

**Source of the free %:** the server does not tell the app how much of the month it has used. So every AI reply (builds, edits, chat, imports, free and own key) records its token usage on the phone in `localStorage['onebase.aiUsage']` (`{ month, free: { usd, calls }, own: { usd, calls }, capped }`), priced with `js/ai-prices.js`. The free % is that month's free spend against the per-device cap the server enforces ($0.30 per UTC month, `ops_config.device_month_cap_usd`, hard-coded as `FREE_MONTH_USD` in `js/base.js`). A `device_cap` error from the server sets the month to 100%. Any usage above zero shows at least 1%.

Limits of the local count: it misses use from other installs or before a reinstall, prices cached tokens at the full rate (errs high), and must be kept in step with the server cap by hand.

**What the server would need for an exact %** (not built; needs review and a deploy): the free endpoints (or a small quota endpoint) return the device's month-to-date share, for example `{ used_pct, resets_at }` (or `used_usd` and `cap_usd`), read from the same per-device ledger that enforces `device_month_cap_usd`. The app would then prefer the server number and keep the local count as the fallback.

## Explore and the table view

- **Explore** lists tables "Used by your apps" and "Not used by any app", each with entries, the apps that use it, an estimated size ("about N KB"; sql.js has no per-table size) and when an entry was last added (from a created/added-style column, else the first date column). A table that looks like another (same base name, or mostly the same fields) is flagged "Looks a lot like X".
- **Table view:** search, a period filter, a filter on one text field, sort (newest, oldest, number high/low, A-Z), summary tiles (entries, average and top of the first number field), Entries / Fields tabs, **Export CSV** (cells that start like a formula are prefixed with an apostrophe) and **Ask about this** (opens the agent chat with a question about the table's app prefilled).
- **Edit and delete (v1):** tap an entry to edit it. The id is never editable; number fields need a number; an empty field clears the value. Saving shows Undo. Delete removes only that entry; if other entries link to it, the sheet warns "N entries in X point to this one. They stay, but won't be linked to anything." Delete shows Undo, which puts the entry back with its id.
