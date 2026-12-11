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
| 3 | **Full loop for everything it stores.** Every kind of entry can be added, seen, fixed and deleted in the app. | User control | Lint (`req3_*`: add and seen are errors; edit and delete warnings for now) |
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
| `req3_edit` | warn | No list with `edit: true`, update/stamp action, toggle, stepper, board move or toggle grid on the table | Which fields can be fixed |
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
