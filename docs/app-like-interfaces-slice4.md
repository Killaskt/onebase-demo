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

---

# Phase 1b (agent-facing): build contract

Phase 1a shipped as 0.4.0 (PR #10). Phase 1b ships as **0.4.1**, and it must be backward
compatible with 0.4.0: every spec that validates on 0.4.0 still validates and renders the same.
Specs that use the new 1b fields set `"minVersion": "0.4.1"`.

## 9. Nested child flow

- A child slot can declare its own `flow` (`start`, `end`, `screen: null`) when it has a `ref`
  to a slot that also has a flow. Example: `exercises` with `flow: { start: "started_at",
  end: "done_at", screen: null }` and `workout` ref → `workouts`.
- An open child is a row whose `end` is NULL and whose ref points at the open parent. Any
  number of children can be open at once.
- `action` ops on a child flow:
  - `start` with `target: "<child slot>"` inserts a child row with `start` set to `$now`, the
    ref set to the open parent, plus any `set` values.
  - `finish` with `target: "row"` sets the child's `end`.
- Only the top-level flow drives the Resume bar and app resume.
- Finishing the parent while children are still open asks "N exercises are still open. Finish
  them too?". Yes finishes them as well (sets `end`); Cancel finishes nothing.

## 10. Two refs on one row

- A slot may have two refs. For example `sets` has `workout` → `workouts` and `exercise` →
  `exercises`, where `exercises.workout` → `workouts`. Then session-level stats and lists keep
  `scope: "open"` through `workout`, and cards nest sets through `exercise`.
- When an `action insert` fills both refs, the renderer checks at write time that
  `exercise.workout` equals the `workout` being written. If not, the write is refused with a
  message. The validator checks statically that both ref columns are in `set`, or are filled by
  scope.

## 11. Tokens `$last` and `$group`

- `$last.col` is the given column of the newest row of the target slot with the same parent
  (same ref value as the row being inserted). If there is none, it falls back to the newest row
  of that slot across all parents, then to NULL. A ref column never takes a value from `$last`.
- `$group` is the value of the enclosing `groupBy` group.

## 12. `groupBy` on `collection`

- `"groupBy": "col"` (a text column, or a ref) renders one header per distinct value. The
  template repeats inside each group, with the same SQL rules: parameterised and one query.
- Optional `"groupTemplate"`: a `card` with up to 6 children that wraps each group. Inside it,
  `$group` is available, so an action can insert a row into that group
  (`set: { exercise_name: "$group" }`).

## 13. Minimal `when`

- On any node, or on a form field: `"when": { "col": "done_at", "op": "empty" | "notEmpty" }`
  or `{ "col": "kind", "op": "eq", "value": "strength" }`. `col` is a column of the enclosing
  row (`$row`). On a form field it is another field's current value.
- The node is not rendered when the condition is false.

## 14. Agent, catalog, recipes and examples

- `SYSTEM` in `js/agent.js` teaches the 1a and 1b vocabulary compactly, as one short paragraph
  and a tiny example per piece.
- Change the worked example (`trainingLog`) to the card style. The no-key scripted workout and
  the Marketplace Training Log are the same object, so they change with it.
- Recipes load only the relevant extra examples (workout: cards, child flow, `$last`).
- Lint:
  - A logging app with an open flow should show its children as a collection on the flow screen.
  - A child flow should have a finish or stamp control.
  - A write collection should have an insert action or a form.
  - No two primary actions on one card.
  - Delete paths need `delete` access.
- Every prompt change gives a new prompt hash. Record it in the PR description and add it to
  `ops_config.allowed_prompt_hashes` at deploy time (the server is still off).
- Rebuild the gallery (`js/gallery.js`) after the real-model check, from its output.

## 15. Tests for 1b

- Composition fixtures in `tests/fixtures/composition/` (workout, packing, reading), built from
  1a+1b pieces. They must pass `validateSpec` and render without errors in e2e.
- Unit tests:
  - child flows: open, finish, finishing the parent with open children;
  - the two-ref agreement check;
  - `$last` fallbacks;
  - `groupBy` SQL;
  - `when`;
  - lint rules.
- Backward compatibility: every spec in `js/seed.js` and in `js/gallery.js`, plus the 0.4.0
  Workout Cards spec, still validates.
- E2E: the workout fixture end to end. Start workout, start two exercises, + Set copies the
  last set (`$last`), finish one exercise (its Done hides via `when`), finish the workout with
  one still open, answer "Finish them too", reload, and check the database.
- The 4-prompt real-model check (fresh workout, verbatim v4 edit, packing, one old prompt) runs
  once after merge, when the key is available. It is opt-in and never in CI.
