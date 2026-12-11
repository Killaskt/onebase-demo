# Phase 2a building blocks (OneBase 0.5.0): build contract

Source: the approved "Proposal: OneBase Base Building Blocks" (Notion), Phase 2 list, plus the additions
in "Input for Phase 2 planning" on the research page (Shaz's feedback reports, the first real-model eval,
and a mobile-controls audit). Shaz approved going ahead on 2026-12-05 ("move onto phase 2 ... merge it after
testing"). Deferred to Phase 2b: calendar `repeat`, `grid`, typed form, `sheet` op, swipe actions, pager,
video/link embed, the remaining composition fixtures.

## Ground rules (same as 1a/1b)

- Declarative only. The renderer draws specs; nothing generated is executed. All SQL stays parameterised,
  table and column names come from bindings only.
- Backward compatible: every spec valid on 0.4.4 still validates and renders the same (seed specs, the
  gallery, `tests/fixtures/**`). New fields are optional.
- A spec that uses anything below should carry `"minVersion": "0.5.0"`; lint (`js/lint.js`) adds a soft
  note when it is missing. The validator itself accepts the features regardless of minVersion.
- Every new runtime file goes in `sw.js` FILES. `js/version.js` = `0.5.0`, `sw.js` CACHE `onebase-0.5.0`;
  update the version unit tests (`tests/unit/slice4.test.mjs`, `tests/unit/slice4c.test.mjs`).
- Accessible: every control has a label, works with keyboard and screen readers, hit targets >= 44 px.
- Phone first (390 px wide). Light and dark themes use the existing CSS tokens in `styles.css`.

## A. Inputs and controls

### A1. Whole numbers
Column field `"whole": true` on a `number` column. Forms and the edit sheet use `inputmode="numeric"`,
`step="1"` (unless the field sets `step`), and the write rounds to an integer (reject non-finite as today).
Without `whole`, keep today's `inputmode="decimal"`.

### A2. Steppers in any form
Form field `"control": "stepper"` on a number column draws the same − / input / + stepper the docked log
sheet uses (reuse that markup and the `data-act="step"` handler), in normal forms and in the edit sheet.
Step = field `step` or 1; respect `min`/`max`.

### A3. The edit sheet honours field settings
When a list's edit sheet opens a row, each column uses the settings of the first form field for that
column on any screen of the same interface (options, control, min, max, step, placeholder, label). Today
it falls back to raw kinds, so options become plain text and min/max/step are lost.

### A4. Column kind `choice`
`{ "key": "kind", "kind": "choice", "options": ["Strength", "Technique", "Cardio"] }`. SQLite TEXT.
Options: 2–12 unique non-empty strings, each <= 40 chars. Binding sheet lists it as a choice column and
accepts a TEXT column. Forms and the edit sheet draw a **segmented control** when there are <= 4 options
and every option is <= 12 chars, otherwise **chips** (wrapping, single select). Both are radio groups
(`role="radiogroup"`, arrow keys move). Optional fields add a "None" state; required ones preselect the
first option. Writes reject a value not in options. Lists, cards and `when ... eq` treat it as text. A
field `options` on a text column keeps working as today (native select).

### A5. `rating` control
Form field `"control": "rating"` on a number column: 1–5 stars (`max` may set 3–10), tap a star to set,
tap the same star again to clear (optional fields only). Radio group semantics. Lists/cards show the
number unless the list `cols.value` column has `"format": "stars"` on the column, then ★★★☆☆.

### A6. `slider` control
Form field `"control": "slider"` on a number column with required `min`, `max` (and optional `step`):
an `<input type="range">` with the current value shown beside it. Default value: the column `default`,
else the middle of the range rounded to step.

### A7. Column kind `duration`
Stored as INTEGER seconds. Input accepts `m:ss`, `h:mm:ss`, or a plain number of minutes ("90" = 90 min).
It uses the default text keyboard (a numeric keypad has no colon key), with the placeholder "min or m:ss". Display everywhere (lists, cards, stats, charts axis
labels, `$last`) formats as `m:ss` under an hour, `h:mm:ss` from an hour. Aggregates (sum/avg/min/max) work
on the seconds. Binding accepts a number/INTEGER column.

### A8. Chat box
The message box stays a multi-line textarea that grows; raise the cap to about 8 lines. On touch devices
the return key must say "return" (insert a new line), not "send": drop `enterkeyhint="send"` on coarse
pointers (keep Enter-to-send on desktop as today).

## B. Calculations and time

### B1. `calc` values
Anywhere a card/line `title`, `subtitle`, `value` or `badge` takes a column or token, it may take a calc:
```json
{ "calc": "count", "of": "sets", "where": [{ "col": "done", "op": "eq", "value": 1 }] }
{ "calc": "sum", "of": "sets", "col": "weight" }
{ "calc": "max", "of": "sets", "col": "weight" }
{ "calc": "latest", "of": "sets", "col": "reps" }
{ "calc": "product", "a": "weight", "b": "reps" }
{ "calc": "diff", "a": "end_odometer", "b": "start_odometer" }
{ "calc": "elapsed", "from": "started_at", "to": "ended_at" }
{ "calc": "volume", "of": "sets", "a": "weight", "b": "reps" }
{ "calc": "streak", "of": "workouts", "col": "started_at" }
{ "calc": "days_since", "of": "workouts", "col": "started_at" }
```
- Rollups `count|sum|avg|min|max|latest` and `volume` (sum of a×b) read the child rows of the enclosing
  row: `of` is a slot whose `ref` column points at the enclosing row's slot (exactly one such ref, else a
  validation error). `where` uses the existing where ops. `latest` = value of the newest child row (by its
  first datetime column, else rowid).
- Row derives `product|diff|elapsed` read columns of the enclosing row; `elapsed` with no `to` counts up
  to now and refreshes with the timer tick; shown as a duration.
- `streak` = number of consecutive calendar days, ending today or yesterday, that have at least one row of
  `of` (by `col`, local date). `days_since` = whole days since the newest row's `col` (empty when none).
  Neither needs an enclosing row; both are also allowed as `stats` items: `{ "label": "Streak", "calc":
  "streak", "of": "workouts", "col": "started_at" }`.
- Any calc object may carry `"label"` (1-16 characters) and `"unit"` (1-8). In title, subtitle and value the result shows as
  "<number> <unit>" with the label as a small caption under it. A badge shows the number only; with a label it gets
  `role="img"`, `aria-label="<label>: <n>"` and a `title`. (Stats items keep their own `label` as the caption.)
- One parameterised query per calc per render of a collection level (batch by parent id, like the
  collection per-parent limit), never one query per row per calc where avoidable.
- Validation: `of` must be a slot in `needs`; columns must exist and be numbers (dates for elapsed/streak/
  days_since); `a`/`b` numbers. Nested calc is not allowed.

### B2. `timer` node
Allowed in cards and lines, and as a screen block.
- Count up: `{ "type": "timer", "from": "started_at" }` counts from that datetime column of the enclosing
  row (or, as a screen block on a flow screen, of the open flow row). Shows `m:ss` / `h:mm:ss`.
- Countdown: `{ "type": "timer", "from": "rest_at", "seconds": 90, "label": "Rest" }` counts down to
  `from + seconds`, shows 0:00 and a done state at the end (with `navigator.vibrate` if available). Empty
  `from` shows the full time, idle. An `action` with `op: "stamp"` on that column (re)starts it.
- One shared 1 s ticker updates text in place (no full render); it stops when no timer is on screen.
  Reload resumes because the start is a stored column. Request a Screen Wake Lock while a countdown runs
  and the page is visible, release after.

### B3. `progress` node
`{ "type": "progress", "label": "Weekly goal", "value": <column|calc>, "goal": 3 }` (goal: number literal
or a column). A bar with "value / goal", capped visually at 100%, `role="progressbar"` with aria values.
Allowed in cards and as a screen block (where `value` may be a stats-style calc).

### B. As built (0.5.0)
- `js/timers.js` (new, in `sw.js` FILES) holds the pure timer maths; the renderer draws a timer's first state with it and the
  app's one 1 s interval updates `[data-timer]` text in place with the same functions. The interval starts after a render that
  puts a timer on screen and stops itself when none is left. Elapsed calcs without an end (`elapsed` with no `to`, or an empty
  `to` column) are drawn as live count-up timers.
- Countdown precision: a `stamp` action on a column that a countdown reads (`timer` with `seconds`) writes `YYYY-MM-DDTHH:MM:SS`
  (every other stamp stays minute precision), so a rest timer does not lose up to a minute. Count-ups from a flow's start are minute
  precision (the stored start has no seconds).
- Buzz-once memory is per page (a re-render of a finished countdown does not buzz again). The wake lock is requested while a
  countdown runs and the page is visible, released otherwise; errors are ignored.
- A timer outside a template row reads the open row of the flow slot whose `flow.screen` is the current screen (or the flow slot
  named by an optional `slot`); with nothing open it draws nothing. Use `when` to hide a timer on a finished row.
- Calc outside an enclosing row: rollups (count/sum/avg/min/max/latest/volume) then run over the whole slot (with `where`/`range`),
  which lets a screen-level `progress` use them; streak/days_since never need a row. Inside a row, `of` must have exactly one ref
  to the enclosing slot. A calc badge is drawn as a plain count (no "settled" check mark or green card).
- `progress.value` is a column of the enclosing row (`"reps"` or `"$row.reps"`) or a calc; `goal` is a number above 0 or such a column.
  `aria-valuenow` is capped at the goal; the text shows the real "value / goal".

## C. Lists

### C1. Reorder
List or collection field `"reorder": "position"` naming a number column of that slot. Rows sort by it
(ascending, ties by rowid). Each row shows a grab handle: pointer drag to move (with a placeholder gap and
auto-scroll near edges), and accessible "Move up" / "Move down" buttons revealed for keyboard and screen
readers (and as the long-press fallback). A move rewrites `position` for the affected rows in one batch
(no undo needed). Inserting into such a slot without a position sets max(position)+1 in the same scope.
Needs write access on the slot.

### C2. `search` block
`{ "type": "search", "slot": "books", "cols": ["title", "author"], "placeholder": "Search books" }`
filters every list, collection and stats block on the same screen and slot (like the existing `filter`
block) with a case-insensitive contains match over the named text/choice columns (parameterised LIKE with
escaped %_). Typing updates results in place without losing focus (debounce ~150 ms). Clear button.

### C3. Share or copy as text
List field `"share": { "line": "{date} · {minutes} min · {miles} mi", "date": "ddd D MMM", "title": "Runs" }`.
Adds a Share button to the list header: builds plain text (title line, then one line per row currently
shown, honouring filters/search/range), then `navigator.share({ text })` when available, else copies to
the clipboard and toasts "Copied". Placeholders are column keys only. Date formats (closed list):
`YYYY-MM-DD`, `D MMM`, `D MMM YYYY`, `ddd D MMM`, `dddd D MMMM`. Durations format as in A7.

### C. As built (0.5.0)
- Reorder: `reorder` is validated on lists and collections (number column of the slot, write access). Deviations: it is an error to combine it with `sort`, `groupBy` or a ranking `rule` (reorder replaces them), and a reorder list defaults to `limit` 200 instead of 5. Rows sort by `position IS NULL, position, rowid` (rows with no position go last). Each row gets a 44 px handle (`touch-action: none` on the handle only, pointer events with pointer capture, transforms only, one render after the drop) and visually hidden Move up / Move down buttons that show while focused; disabled at the ends and focus returns to the same button after a move. The write sends "before" or "after" a neighbour row id; the server reads the whole scope (same parent ref when the list/collection is scoped, else the slot) and rewrites positions to 1..n in one batch, touching only rows whose value changed.
- New rows: form submits and `insert`/`start` actions into a reorder slot get max(position)+1 in that scope when position is not set. The scope's parent comes from the ref being written; a form with no scope into a scoped list counts the whole slot. `startFlow` (the bare Start button) does not set it.
- Search: `search` is a screen-level block (kept out of `BLOCK_TYPES` so old error messages stay identical; max 2 per screen; 1-4 unique text/choice columns; optional `placeholder` <= 60). It filters list, collection, stats and chart blocks of the same slot through `extraConds`. LIKE is `LIKE ? ESCAPE '\'` with the pattern bound, so it is case-insensitive for ASCII only (SQLite default). The text lives in `view.filters[ref]` (survives re-renders, not restarts). Typing re-renders only the affected blocks (`renderScreenParts(..., { only, tag })` and `data-bref`), 150 ms debounce; Enter closes the keyboard.
- Share: list `share: { line, date?, title? }`; line <= 200 chars, placeholders are non-ref column keys, title <= 60. Without `date` the format is `D MMM`; date and datetime columns use it (day only); durations use `m:ss`/`h:mm:ss`, numbers as displayed, empty values are blank. The rows come from the same query as the list (`listRows`). `navigator.share({ title, text })` when it exists and the page is a secure context (title = share.title or the interface name); `AbortError` does nothing; any other failure, or no share, copies with the existing copy helper ("Copied"). An empty list toasts "Nothing to share".

## D. Calculator block (0.5.1)

A "type numbers, see answers instantly" block, for what-ifs and quick maths (stock gains, tips, unit prices). Source: a user asked for
an app "to simply calculate stock what-ifs" and the agent could only build a data log. Bumps the app to 0.5.1 (`js/version.js`, `sw.js`
CACHE `onebase-0.5.1`, `js/expr.js` in `sw.js` FILES). A spec using it should carry `"minVersion": "0.5.1"`; `FEATURES_0_5_1` in
`js/spec.js` ("calculator blocks") is the predicate, and `js/lint.js` must list it as `['0.5.1', FEATURES_0_5_1]` in `FEATURES_BY_VERSION` for the soft note.

```json
{ "type": "calculator", "title": "What if",
  "inputs": [
    { "key": "buy", "label": "Buy price", "kind": "currency", "default": 288 },
    { "key": "gain", "label": "Gain", "kind": "percent", "default": 800 },
    { "key": "invested", "label": "Amount invested", "kind": "currency", "default": 1000 } ],
  "outputs": [
    { "key": "target", "label": "Price after gain", "expr": "buy * (1 + gain / 100)", "format": "currency" },
    { "key": "worth", "label": "Worth", "expr": "invested * (1 + gain / 100)", "format": "currency", "big": true },
    { "label": "Profit", "expr": "worth - invested", "format": "currency" },
    { "label": "Shares", "expr": "invested / buy", "format": "number" } ],
  "save": { "slot": "scenarios", "label": "Save scenario", "cols": { "buy": "buy_price", "gain": "gain_pct", "worth": "worth" } } }
```

### Shape
- Screen-level block, at most 2 per screen, on any screen and in single-screen specs. Not allowed in card/collection templates. Kept out of
  `BLOCK_TYPES` like `search`, so the old "type must be one of ..." message is unchanged. It needs no slot of its own (but a spec still needs at
  least one need, as always).
- `title` optional, 40 characters at most.
- `inputs` 1-8: `key` (`/^[a-z][a-z0-9_]{0,23}$/`, unique across inputs and outputs), `label` (40), `kind` `number` (default) | `currency` | `percent` |
  `whole`, optional `default` (finite), `min`, `max`, `step` (> 0), `placeholder` (30), `control` `field` (default) | `stepper` | `slider` (slider needs `min`
  and `max`). A percent input's value in expressions is the number as typed (800 means 800%). `default` must lie within `min`/`max` when both are given.
- `outputs` 1-8: optional `key` (same rules), `label` (40), `expr` (200 characters), `format` `number` (default, up to 2 decimals) | `currency` | `percent`
  (value plus "%") | `whole`, `big: true` (at most 2), `note` (80, drawn small under the value). An output may use inputs and EARLIER outputs' keys only.
- `save` optional: `slot` (write access), `label` (the button), `cols` (1-8 entries, input or output key -> a number column of the slot, no column twice), optional
  `stamp` (a datetime column of the slot that gets "now").

### Expression grammar (`js/expr.js`)
```
expr = term (("+"|"-") term)*      term = unary (("*"|"/") unary)*      unary = ("-"|"+") unary | power
power = primary ("^" unary)?       primary = number | name | call | "(" expr ")"
call = fn "(" expr ("," expr)* ")"   fn: min(a,b,...) max(...) round(x) round(x, 0..6) floor ceil abs sqrt pow(a,b)
```
Numbers are `123`, `1.5`, `.5` (no exponent form). `^` is right-associative and binds tighter than `* /`; `-2^2` is -4. Names must be in the allowed set
passed to the parser; anything else (`alert(1)`, `buy.constructor`, `__proto__`, `a;b`, `buy buy`) is an error with a position, for example
`position 1: unknown name "price" (use one of: buy, gain, invested)`. Limits: 200 characters, nesting depth 20 (brackets, calls, unary signs and `^` chains),
64 nodes. `parseExpr(src, names)` returns `{ ast }` or `{ error }`; `evalExpr(ast, env)` returns a number or `null` (blank input, division by zero, a result that is
not finite such as `sqrt(-1)`). The env is a null-prototype object read with `Object.hasOwn`; there is no eval, Function, `with` or property access anywhere.
`round` rounds halves away from zero (`round(1.005, 2)` is 1.01).

### Behaviour
- Inputs are compact rows (label left, field right): `$` prefix for currency, `%` suffix for percent, `inputmode="decimal"` (`numeric` for whole; whole input values are
  rounded when used). `stepper` reuses the `- / +` buttons and the `data-act="step"` handler; `slider` is a range input with its value beside it (values are clamped to min/max).
  A stepper clamps to min/max, a plain field does not.
- Results card below: big outputs first (large mono, stats-like), then one line per output (label left, value right in mono). A blank result is an em dash. The card is
  `role="group"` with `aria-live="polite"`. Currency shows `$2,592.00` (negatives `-$8.00`), the same style as columns with `format: "currency"`.
- Typing recomputes the results card in place on every `input` event (no render, no debounce): focus and caret stay. Steppers and sliders fire the same event.
- Values are kept as typed text in `calcStore` (`js/app.js`), keyed by interface id, then `<screen id>.<block index>` then input key, so they survive re-renders and
  leaving and returning, and mirrored into `localStorage` (`onebase.calc.<interface id>`, every access in try/catch; it works without it). A cleared field stays blank (it does
  not fall back to the default). "Reset" (a small link in the block head) drops that block's values and re-renders with the defaults.
- Save (a secondary-style wide button, only when `save` is set) inserts one row with just the mapped values (rounded to 6 decimals), plus `stamp` when set, through the
  same insert path as actions (so `reorder` slots still get a position). It refuses with a toast ("Gain has no value yet, so there is nothing to save.") when a saved value is
  blank. Then the usual "Saving to ..." / "Saved to ..." toast and a render, so lists of that slot refresh. The typed values stay.
- 390 px: label and field share a row; the label wraps; nothing overflows.

### Deviations and notes
- `renderScreenParts` takes `opts.calc` (the value store for the interface) so the renderer stays a pure function of its inputs.
- Output keys may not repeat an input key (one key space), and a key may be any valid identifier, including `constructor`, because values are only ever own keys of a
  null-prototype env.
- There is no `when`, no percent-of-column or lookup into table data: a calculator only does arithmetic on what is typed.
- The save button writes numbers only (number columns); there is no way to save text notes with it.

## E. Agent, examples, marketplace (Claude Code)

- SYSTEM teaches A1–C3 briefly with when-to-use guidance; the workout worked example uses `whole`,
  `choice`, a rest countdown and `volume`/`max` calcs; recipes and lint updated; new prompt hash recorded
  and added to the server allowlist.
- Real-model check: the 4 SUBSET prompts through the free server; failures fixed and rerun.
- The generated apps from that run replace the Marketplace entries tied to those prompts (`training`,
  `workout-cards`, `gen-reading`); other entries stay. Each shows the prompt and reply that made it, the run
  date and the OneBase version.
  (0.18.1: the whole gallery was replaced by the 0.18 Sonnet apps; see "0.18.1 marketplace and starters" in
  docs/toolkit-v2-implementation.md.)

## F. Tests (Definition of Done)

- Unit: validator accept/reject for every new field; calc SQL results on fixture data (rollups, volume,
  streak across a gap and ending yesterday, days_since empty); duration parse/format; choice write
  rejection; reorder position rewrite; search LIKE escaping; share text building and date formats;
  backward compatibility over seeds, gallery and fixtures.
- E2E (Playwright, 390 px): whole-number keypad attribute; stepper in a normal form and the edit sheet;
  edit sheet keeps options; segmented control and chips by keyboard and tap; rating set/clear; slider;
  duration entry and display; card with calc values updating after + Set; count-up timer ticking and a
  countdown restarted by a stamp action (use fake clock where needed); progress bar values; drag reorder
  and Move up/down persisting after reload; search filtering without losing focus; share falling back to
  clipboard; touch return key adds a new line in the chat box.
- Full unit + e2e green, the e2e suite run twice with no flakes.

## Prompt structure since 0.17.0 (Toolkit v2 PR D)

The builder SYSTEM prompt (`js/agent.js`) is now a compact reference (old blocks, toolkit containers and elements, data
containers, prebuilt components from `js/components.js`) plus short design principles. It holds no worked example. A new
build's request context (`buildContext`) carries the schema, the checklist, the domain recipes (`js/recipes.js`) and 1-2
worked examples from `js/examples.js`, picked for the request and added only within `PROMPT_BUDGET.build` (the 0.16.0 size
+25%; SYSTEM alone is capped at `PROMPT_BUDGET.system`). Edits carry the current spec instead. Because the examples live in
the request, picking different ones never changes the prompt hash. The builder adds `minVersion` itself (`addMinVersion`)
before validating, and lint hints ("Hint: ...") never cause a repair. Tests: `tests/unit/prompt.test.mjs`.

Since 0.18.0 stage 3 there is one fixed builder prompt per toolkit tier (Haiku, Sonnet, Opus; `js/agent.js` `SYSTEMS`), each
opening with the 12 "every app must" requirements and naming only that tier's pieces; the request path picks it from the
model that runs, and the examples and domain notes follow the same tier. Details, sizes and hashes:
`docs/build-instructions.md` "Tier prompts".
