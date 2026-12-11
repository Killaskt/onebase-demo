# Build instructions (what every built app must do, and what each model may use)

Status: agreed with Shaz on 2026-12-11; built in 0.18.0 (see "Next PR" in `docs/toolkit-v2-implementation.md`).
Mirrored in Notion ("Build instructions"). This file is the source of truth; keep both in step.

The builder chooses the look. These rules fix what the person gets, not how it looks. They come from standard mobile
UX practice (Apple Human Interface Guidelines, Material Design, Nielsen's usability heuristics).

## 1. Every app must

| # | Requirement | Principle | Checked by |
|---|---|---|---|
| 1 | **Answer first.** The home screen answers the person's main question at a glance, from their own data. | Glanceability | Eval (judge) |
| 2 | **One main action, one tap from home.** It is obvious and within thumb reach. | Primary action | Lint (`req2_main_action`, error) |
| 3 | **Full loop for everything it stores.** Every kind of entry can be added, seen, fixed and deleted in the app. | User control | Lint (`req3_*`: add, seen and edit are errors; delete a warning, see below) |
| 4 | **Never lost.** Every screen is reachable and has a way back. With two or more destinations, navigation is always visible. | Clear navigation | Lint (`req4_*`, errors); back is built into the renderer |
| 5 | **Every action confirms, and mistakes can be undone.** | Feedback, error recovery | Renderer (built in) |
| 6 | **A useful first open.** With no data, each part says what to do and offers the main action. | Empty states | Lint (`req6_empty`, warning) + eval |
| 7 | **Fast entry.** The fewest fields, with sensible defaults (today's date, last value, the usual choice). | Minimal input | Lint (`req7_*`) + builder defaults (date fields start at today; quick_add stamps) |
| 8 | **Readable on a phone.** Key text is never cut off, nothing scrolls sideways, every button is finger-sized. | Legibility, touch targets | Renderer + e2e |
| 9 | **Numbers you can trust.** Every figure has a unit and a period, and matches the data. | Accuracy | Lint (`req9_*`, warnings: unit and period heuristics) + eval (matches the data) |
| 10 | **Honest about limits.** It says what it can't do yet. | Honesty | Builder (gaps) |
| 11 | **Say each thing once, do each thing one way.** No repeated figures; one way to add each kind of entry. | Consistency, minimalism | Lint (`req11_*`) |
| 12 | **What matters fits on the first screen.** Home is neither half empty nor many screens long; what needs attention comes first. | Visual hierarchy | Lint (`req12_*`: too short is an error, too long a warning) + eval |

How they are enforced:
- **Builder instructions** state these as the rules for every app and leave the look free.
- **Lint** checks what it can on the spec before the person sees the app; a failure goes back to the builder for repair.
- **Eval** scores each app pass or fail per requirement, with realistic data, on every screen.

### Requirement checks (0.18.0 stage 2)

`js/lint.js` `lintRequirements(spec)` runs on every new build and edit from a model, for every app shape, on the spec
with its components expanded. Each finding is `{ id, req, severity, message }`; the message is the repair hint the
builder gets. **Errors** go back to the builder with the lint problems (one repair; js/agent.js), and an edit is only held
to errors it adds. **Warnings** never cause a repair: they are heuristics, or a good saved app still trips them today.
No saved good app (baseline-specs, js/examples.js, the gallery, the Training Log) gets an error; a unit test keeps it so.

| Id | Sev. | Fails when | Can't see |
|---|---|---|---|
| `req2_main_action` | error | The app writes a table and home has no form, quick_add, primary button, button or tab to an add screen/sheet, add-matrix/calendar, or one-tap control on a row | Whether the action is the *right* one, or in thumb reach |
| `req3_add` | error | Nothing adds a row of a table the app writes (`req3_add_soft`, warning, when it only changes rows in place) | Rows another app adds |
| `req3_seen` | error | A written table is never shown row by row (list, collection, board, calendar, matrix, backlinks) | Whether a row can be found among many |
| `req3_edit` | error | No list with `edit: true`, update/stamp action, toggle, stepper, board move or toggle grid on the table | Which fields can be fixed |
| `req3_delete` | warn | No edit list with `"access": "delete"`, delete action on its rows, or toggle grid. With `"write"` the hint names the fix: `"access": "delete"` | Cascades from a parent's delete |
| `req4_unreachable` | error | A screen no button, tab, row, `open`, form `then` or flow start leads to | Dead ends inside a sheet |
| `req4_nav` | error | Two or more destinations besides home (screens reached by button or tab, not sheets, row details, flow screens or add pages) and no tabs | Back: the renderer always draws it |
| `req6_empty` | warn | A collection or board on home for a written table has no `empty` text (lists and the rest draw their own default line, counted as a pass) | Whether the words help |
| `req7_date_default` | error | A form leaves out its table's only date and something counts by that date (range, chart, calendar, heatmap, matrix, day calc). Date fields start at today; `stamp` fills one left out; flow columns and columns a stamp action fills later don't count | Dates that should default to something other than today |
| `req7_no_date` | warn | The same when nothing counts by the date (it only sorts or shows), or the table has several dates and none is filled | |
| `req9_unit` | warn | A sum/avg/min/max/latest of a plain number column with no `unit`, no currency/percent/duration format, and a label that doesn't name the column ("Average kg" passes). Counts and day calcs pass | Wrong units; figures inside row templates |
| `req9_period` | warn | A figure over a range whose label (or stats title, or a period filter on the screen) doesn't name a period | Whether the period is the right one |
| `req11_same_figure` | error | Two figures on home with the same value (calc/agg, table, column, filter, range), labels ignored | The same fact said in words |
| `req11_add_paths` | error | Two explicit ways on home to add the same table (an inline form and a button to a form; two forms) | Different tables are fine |
| `req11_add_paths_grid` | warn | A grid that adds on tap plus another add path for the same table on home | |
| `req12_short` | error | Home (no hero) holds at most one tiny thing: a button, note, text, number, filter or search | |
| `req12_long` | warn | Home estimated over 3 phone screens (600 px of content each, at 390 px wide, with 6 rows where rows show; `homeHeight` in js/lint.js) | Real row counts and text length |

Why `req3_delete` stays a warning (0.18.0 stage 3): promoting it would flag 10 of 16 gallery apps and 3 of 10 baseline
specs, almost all for `"access": "write"` (they add and edit but can't delete). The builder prompt and every example now
use `"delete"` for tables the person manages, so new builds meet it without a repair. `req3_edit` became an error: of the
saved apps only `baseline-specs/habit-squares` misses it (its habits table has no screen to fix a habit), and 4 tables in
the after-specs (budget income and categories, meal-week meals, timetable classes), which the review counted as faults.

Access levels (what a slot's `access` allows): `read` shows rows only; `write` adds and edits them (forms, edit lists,
update/stamp actions, toggles); `delete` also deletes them (the edit sheet's Delete, delete actions).

**For the eval:** `requirementReport(spec)` (js/lint.js) returns one entry per checked requirement, in order 2, 3, 4, 6,
7, 9, 11, 12: `{ req, title, status: 'pass' | 'fail' | 'na', findings: [{ id, severity, message }] }`. `fail` means any
finding, error or warning (severity only decides what is repaired). `na`: nothing to check (no written table for 2 and 3,
no form for 7, one screen for 4). Requirements 1, 5, 8 and 10 are not in it: the judge, the renderer and the builder own
them.

## 2. Toolkit by model

| Model | May use | Why |
|---|---|---|
| Haiku | Prebuilt components and the original blocks | Fewest ways to go wrong; shorter, cheaper instructions |
| Sonnet | Prebuilt first, plus simple base pieces to fill gaps | It handles simple pieces well; whole screens hand-assembled from pieces were its weak point |
| Opus | Everything, including the data-shaped base pieces | Most likely to compose them well |

The pieces:
- **Original blocks:** form, stats, chart, list, note, button, filter.
- **Prebuilt components:** stat_tiles, hero_number, quick_add, habit_grid, ring_set, week_planner, month_calendar,
  kanban, goal_chart, detail_header, timeline, top_bars.
- **Simple base pieces:** stack, row, grid, section, scroller; text, number, badge, icon, ring, divider, spacer.
- **Advanced base pieces:** pager, insight, matrix, board, calendar, heatmap, sparkline, backlinks.

| Pieces | Haiku | Sonnet | Opus |
|---|---|---|---|
| Original blocks | yes | yes | yes |
| Prebuilt components | yes | yes | yes |
| Simple base pieces | no | yes | yes |
| Advanced base pieces | no | no | yes |

Every model reads the same requirements. Each model gets instructions for its own pieces only, and the validator
refuses pieces outside the model's tier (sent back for repair). Apps built by a higher tier still open for everyone:
the renderer draws every piece.

How the gate works (0.18.0 stage 2): `validateSpec(spec, { tier, keep })` in `js/spec.js`. `tier` is `'haiku'`,
`'sonnet'` or `'opus'`; `js/agent.js` `tierOfModel(id)` maps `claude-haiku-*`, `claude-sonnet-*` and `claude-opus-*` (or
an id with "fable") and passes it for every build and edit a model sends, the free Haiku edit guard included. `keep` lists
the piece types the app already had, so an edit never has to remove them. The pieces are checked as written: a
`habit_grid` is a component, allowed for Haiku, even though it draws a matrix. Also allowed in every tier: `search`,
`calculator` and the older card pieces (collection, card, line, toggle, stepper, action, timer, progress). Without a tier
(saved apps, the renderer, imports) everything is allowed. Each out-of-tier type is one error naming where it is and the
pieces the tier may use.

### Tier prompts (0.18.0 stage 3)

The builder has one fixed system prompt per tier (`js/agent.js` `SYSTEMS`, built by `builderSystem(tier)`); `SYSTEM` is the
Opus one and serves a model with no tier. The request path picks the tier from the model that runs (`post()` with
`tierOfModel`): the own-key pick, the free new-build model (Sonnet), the free edit model (Sonnet since 0.18.2; Haiku only when an eval script sets `FREE_MODELS.edit`) and its Sonnet fallback.
Each prompt is the same text every time, so it caches and has its own hash; today's date, the schema, the picked examples
and the current app go in the request.

Order (stable first): the role; **the 12 requirements** (what the person gets, not how it looks); the reply format; the spec
shape (headers described as choices); the original blocks and card pieces; VALUE; the prebuilt components; the base pieces
(Sonnet: simple; Opus: simple and advanced); design guidance; the reply example. One source: a piece's reference line
(`PIECE_DOCS`) and each "structure the data has" hint (`STRUCTURES`) are left out of a tier's prompt exactly when
`js/spec.js` `tierRefuses(tier)` refuses that piece, so the text can't drift from the validator. Haiku gets no header
`none` (it needs a text) and a line to keep the pieces an edited app already has. The stock-home lint hint names only the
tier's pieces too (`lintSpec(spec, { tier })`).

| Tier | Characters | ~Tokens (chars/4) | Hash (`tests/eval/prompt-hash.mjs --tier <t>`) |
|---|---|---|---|
| Haiku | 19,968 | 4,992 | `ca2f40f47d7ac3f1750b67b7ae3b707c306a0bd532c1292e3d35138b196c90a2` |
| Sonnet | 21,373 | 5,343 | `84e5eabf01f9f551abc90106bc5a06424b2154b89a80cd67e1e91feb1b5602e7` |
| Opus | 22,888 | 5,722 | `6887ed3e6f21801baac26849ca33ebe41269099baa12c9c78335e2e2047c0839` |

All three must be in `ops_config.allowed_prompt_hashes` before the app ships (keep the old ones). Budgets are unchanged:
each prompt within `PROMPT_BUDGET.system` (26,865), each prompt plus its new-build context within `PROMPT_BUDGET.build`
(31,525; the largest eval request is 30,969 / 31,413 / 31,193 for Haiku / Sonnet / Opus).

**Examples policy** (`js/examples.js`): every example is labelled an illustration, passes `requirementReport` with no
finding at all, uses `"delete"` (or `"read"`) on every table, and validates in every tier it is shown to. An example's tier
is the lowest whose validator accepts it; a topic that needs Opus pieces has a lite version from components and blocks,
and each tier sees the most capable version it may use. Looks vary on purpose: band and hero headers (one compact
calculator, one dashboard with no header), tabs and single screens where they fit, and the main action in the header, an
inline quick_add, a grid or ring tap, or Start. `buildContext(text, tier)` shows the 2 most relevant that fit the budget
(if the best one only fits beside one domain note, the second note is dropped; if a picked one is too long, the next best
takes its place). Domain notes (`js/recipes.js`) can word a line per tier (`forTier`), so they never point a model at
pieces its tier can't use.

| Example | Tier | Look |
|---|---|---|
| habits | haiku | band, tabs (Today, History); ticks on the habit grid, two figures above it |
| board (Gigs) | haiku | band with New job in it, tabs; tiles, kanban, due soon with days left |
| budget (Envelopes) | haiku | hero (left this month), tabs; rings open an envelope to add a spend |
| weight | haiku | band, tabs; goal chart, inline one-field quick_add, tiles |
| calculator (Split) | haiku | compact, one screen, no tables |
| week / week-lite | opus / haiku | band, tabs; weekday-by-hour matrix (lite: week_planner by child) and this week's one-offs |
| journal / journal-lite | opus / haiku | band with Write, tabs; people cards with backlinks (lite: a list) |
| dashboard / dashboard-lite | opus / sonnet | no header with a pager (lite: band with a grid of tiles), one screen, read slots |
| session / session-lite | opus / haiku | hero with Start, tabs; heatmap (lite: recent workouts), the Training Log's screens |

## 3. Abilities to add

From the builder's own "couldn't do" notes and the review of real builds. General, in rough order of need.

| Ability | Before the native app? | Size |
|---|---|---|
| Lists the person can grow inside the app (new categories, new items to track) | Yes | Small |
| Time-since values ("N days ago") and filters on comparisons | Yes | Small ("N days ago" built in 0.18.0 stage 1: `days_since`) |
| Repeating entries (made when the app opens and one is due) | Yes | Small–medium |
| Lists made from other data (one table built from another) | Yes | Medium |
| Logging into another app's data from a summary screen | Yes | Medium |
| Templates with preset values, and copying a past entry as a template | Yes | Medium |
| Photos stored on the device | Yes | Medium–large |
| "Add to calendar" for due dates (the phone's calendar alerts) | Yes | Small |
| Reminders and notifications | Better after native | Large |
| Connectors (health, bank, calendar data pulled in) | After native or via server actions | Large |

## 4. How we write the builder's instructions

From Anthropic's current prompting guidance and what went wrong in 0.17.0.

- **No contradictions.** When two lines disagree, the model picks one, and not always the intended one. In 0.17.0
  "home's primary button sits in the coloured header" sat next to "use a compact header for tools"; the model
  followed the second.
- **Examples are the strongest signal.** The model copies their shape, length and look. Use several deliberately
  varied examples, label them as illustrations, and make sure each one meets every requirement. Pick the most relevant
  ones per request.
- **Length isn't the main risk; stale or conflicting rules are.** Our instructions are about 6–8k tokens, far below
  where length alone hurts. Still: one fact in one place, nothing the model already knows, the most important rules
  stated plainly near the top.
- **Plain statements, not shouting.** Avoid stacks of MUST / NEVER / CRITICAL; they make the model cautious and
  hedging. Say what to do and why.
- **Checks in code beat more prose.** Rules a checker can verify (lint, validator) should be checked and sent back for
  repair, not repeated in the prompt.
- **Stable first, changing last.** The fixed instructions come first so they can be cached; things that change per
  request (today's date, the person's data, the picked examples) go in the request, never in the fixed part.
- **Measure with real tasks, more than once.** The same prompt can give a good app one time and a weak one the next.
  Judge changes on the eval prompts with realistic data, ideally 2–3 runs each, and treat differences smaller than
  that spread as no result.
- **Every instruction change** gets a new prompt hash, added to the server allow-list before the app ships.

## 0.18.0 polish: wording and tap-size notes

- **Requirement 8, dense grid cells.** The eval (`tests/eval/reqs-lib.mjs`, `checkPhone`) holds every control to 44 px except a cell of a
  dense grid: a matrix, habit grid or calendar with 7 or more cells on a row, where each cell is at least 32 px both ways
  (`isDenseGridCell`; `shots.mjs` records `gridCols`). Seven columns cannot be 44 px wide on a 390 px phone without scrolling sideways. The report
  says how many cells were exempt. A grid with fewer than 7 columns, or any cell under 32 px, still fails. Everything else (filter chips, segmented
  controls, switches, rows, Remove and pencil controls) is now 44 px by padding, with the same look. "The row has a larger tap path" is
  not measured: it rests on the screen's main action and the row's own detail or edit control.
- **Everyday words (all requirements).** `lintSpec` (js/lint.js, `lintWords`) warns, and the builder's repair pass sends back, any shown text
  (titles, labels, button text, empty text, hints, placeholders, captions, tab and column labels) that says rule, slot, table, field, spec,
  schema, "the record" or a snake_case name: `The empty text "Nothing matches this rule" uses "rule". Rewrite it in everyday words.`
  Ids and data are never read, "Record weight" and a time slot in a timetable are fine. The renderer backs it up: an empty text that is missing or banned shows
  "Nothing here yet. Tap + to add one." (or "Nothing here yet." where the data is read only).

