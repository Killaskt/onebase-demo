# Slice 4 / release 0.4.0: base building blocks, Phase 1a (engine)

Approved by Shaz on 2026-12-04. The plan and the full discussion are on the Notion page
"Proposal: OneBase Base Building Blocks". This file is the build contract for **Phase 1a**.
Phase 1b (agent-facing) gets its own section when 1a has merged.

## Ground rules

- **0.4.0 is a one-time reset release.** Specs and data from before 0.4 do not need to keep
  working. Shaz resets his phone by deleting and re-adding the Home Screen app. Do **not** build
  any automatic wipe. From 0.4.0 on, every release must be backward compatible again.
- **Closed vocabulary.** The renderer writes every SQL statement, parameterised, and nothing a
  spec contains is executed. Unknown types, tokens or ops fail validation.
- **1a changes no agent prompt.** Leave `SYSTEM` in `js/agent.js` and the recipes unchanged.
  That means no prompt-hash change and no eval spend. The agent learns the new pieces in 1b.
- **Ownership.** Claude Code owns `js/spec.js`, `js/render.js`, `js/app.js` and `js/db.js` until
  1b merges.

## 1. Column kind `boolean`

- `{ "key": "done", "kind": "boolean" }`. Stored as SQLite `INTEGER` 0/1, declared type `BOOLEAN`.
  `kindOf('BOOLEAN')` returns `'boolean'`.
- When matching tables, a boolean need only matches a boolean column, never a number column.
- Forms show a switch, the edit sheet shows a switch, and lists show ✓ or empty.

## 2. Access level `delete`

- Need `access` is one of `read`, `write` (add and change rows) or `delete` (add, change and
  delete). `delete` includes `write`.
- Every delete path requires `delete` access on **every table it touches**, cascaded children
  included. That covers the `action` op `delete`, the edit sheet's Delete button, and cascades.
- The binding sheet shows `delete` in red: "Can add, change and delete rows".
- The validator rejects a spec where a delete path targets a slot without `delete` access.

## 3. Safe delete: recursive cascade and undo

- The **impact** of deleting row R of table T is found by walking ref columns recursively. The
  walk uses the bindings of **every installed interface**, not just the current one. Any column
  bound as `ref` into T, in any interface, counts. Depth is at most 3. A visited set of
  `(table, rowid)` avoids counting a row twice (the diamond case).
- If any touched table is bound **read-only** by some interface, the delete is blocked, and the
  reason names that interface.
- The confirm sheet lists counts per table, for example "Also deletes 3 exercises and 12 sets
  in sets, and 1 note used by PR Notes".
- Delete runs leaves first, in one `batch` (one transaction).
- **Forced confirm:** deleting a row that has any children always confirms, whatever the spec says.
- **Undo:** after a delete, a toast "Deleted · Undo" shows for about 8 seconds. Before deleting,
  capture every deleted row (all columns, including `id`). Undo re-inserts them with their
  original ids in one batch, parents first. Undo is lost after the toast times out, on navigation
  away from the interface, or on a reload.

## 4. Batched saves

- Today `persist()` exports the whole database after every write. Coalesce instead: at most
  one export every 400 ms. Flush right away on `visibilitychange` (hidden) and on `pagehide`.
- `whenSaved()` must flush any pending save and resolve when it is written. The tests and the
  restore flow rely on this.
- The red save-error banner still shows when a batched write fails. The writer-lock check runs
  on every flush.
- Test: 20 quick stepper taps cause no more than 3 exports, and the data survives a reload made
  right after the taps.

## 5. `minVersion` and the "needs a newer OneBase" screen

- A spec may carry `"minVersion": "0.4.0"`. The validator accepts specs whose `minVersion` is
  no higher than `VERSION` (`js/version.js`).
- When an installed interface fails validation, or needs a newer version, opening it shows
  "This interface needs a newer OneBase. Close and reopen the app to update." Never a blank screen.
- A client that can't validate a spec never re-saves or rewrites it.

## 6. New blocks

All of these can appear in a screen's `blocks` and inside templates. Only screen-level blocks
count toward the 8-block cap. Further caps: nesting depth 3; at most 6 children per template;
at most 60 nodes per screen, counting every node at every depth.

### 6.1 `collection`, a repeater

```json
{ "type": "collection", "slot": "sets", "scope": "parent", "sort": { "col": "at", "dir": "asc" },
  "where": [], "limit": 20, "empty": "No sets yet", "template": { "type": "line", "...": "..." } }
```

- `scope`:
  - `open`: rows belonging to the open flow, as in today's lists.
  - `row`: the screen's opened row.
  - `parent`: children of the enclosing template's row, through the slot's `ref` to that row's slot.
  - Omitted: all rows.
- `where`, `range` and `sort` work as they do on lists. `limit` defaults to 20, maximum 50.
- **One query per nesting level:** a nested collection fetches children for all visible
  parents at once (`WHERE ref IN (…)`), never one query per card. Test: 30 parents with 10
  children each render inside a fixed time budget.
- `empty` is shown when there are no rows.

### 6.2 Templates `card` and `line`

```json
{ "type": "card", "title": "$row.exercise", "subtitle": "$row.notes", "layout": "column",
  "children": [ ] }
{ "type": "line", "title": "$row.weight", "subtitle": null, "value": "$row.reps",
  "children": [ ] }
```

- `card` is a container with `layout: column` (the default) or `row` (children side by side,
  wrapping). It can also be used on its own on a screen. `title`, `subtitle`, `value` and
  `badge` take a token or plain text.
- `line` is a compact single row. It holds at most 3 inline children, which may be controls
  or actions only.

### 6.3 Controls on the enclosing row

- `{ "type": "toggle", "col": "done" }`: flips a boolean column on the enclosing row.
- `{ "type": "stepper", "col": "reps", "step": 1, "min": 0, "max": 999 }`: −/+ on a number
  column of the enclosing row. Reuse the Ledger stepper styles from PR #9.
- Both require `write` access on the row's slot, and both write through the batched save.

### 6.4 `action`

```json
{ "type": "action", "label": "+ Set", "op": "insert", "target": "sets",
  "set": { "exercise": "$parent", "at": "$now" }, "confirm": false, "style": "secondary" }
```

- Ops taught in 1a:
  - `insert` into `target` (a slot), with `set` values.
  - `delete` of `target: "row"`, the enclosing row, using the safe delete above.
  - `stamp` of `{ "cols": ["done_at"] }` on `target: "row"`, writing `$now`.
  - `finish` of `target: "row"` or a flow slot, which sets the flow's end column.
- `button` (`to`, or `action` with `start`/`finish`) stays as it is.
- `target` is a slot name or `"row"`. The validator checks statically that the target exists,
  has the access the op needs, and, for `finish`/`stamp`, has the flow or the named datetime
  columns.

### 6.5 Tokens (1a set)

- `$row` and `$row.col`: the enclosing template row.
- `$parent`: the row the target slot's ref points to, which is the enclosing row of that slot.
- `$open`: the open flow row of the slot that a ref points to.
- `$now`: now (a datetime, or today for a date column).
- A `ref` column in `set` accepts only `$parent`, `$open` or `$row`, never a literal.
- An unresolvable token writes NULL. If that column is required, the action fails with a
  message rather than crashing.
- `$last` and `$group` come in 1b.

## 7. Version and files

- `VERSION` is `0.4.0` and `CACHE` is `onebase-0.4.0`. New runtime files must be added to `FILES`
  in `sw.js`.
- Update the seeded apps and `trainingLog` in `js/seed.js` only as far as 1a needs. Agent-facing
  rewrites wait for 1b.

## 8. Tests (Definition of Done for 1a)

- Unit: every validator rule above (valid and invalid); boolean kind; access levels; tokens;
  cascade including the diamond case and the case across installed interfaces; the read-only
  block; undo with original ids; batched saves; `minVersion`.
- Render: collection SQL is parameterised, and nested levels use one query per level; card and
  line output.
- E2E: a Workout fixture built from 1a pieces works end to end. Open a session, see exercise
  cards with their sets inside, "+ Set", stepper, toggle, delete an exercise with confirm, undo
  it, reload, and the data matches.
- All existing tests are updated or removed as the reset allows, and everything passes.
- Screenshots of an exercise card and of the delete confirm, light and dark, at 390×844.
