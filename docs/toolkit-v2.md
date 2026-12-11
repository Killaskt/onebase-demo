# Toolkit v2: a toolkit, not a pattern (design brief and handoff)

Status: **proposed 2026-12-11, not started.** Owner decision by Shaz: give the agent base pieces that compose into rich
apps, instead of fixed patterns. Nothing here is built. The lists below are the starting point; the first job is to
finalise them with Shaz before any code.

## The problem (found 2026-12-11)

- Every app is drawn the same way: coloured header, one column of full-width blocks, bottom tabs (Layout B in
  `docs/app-look.md`). `spec.look` changes colour, corners and spacing, never structure.
- The builder prompt (`SYSTEM` in `js/agent.js`) prescribes a layout per shape. "Track X" is a log, and a log gets home
  stats, History and Progress. 10 of the 16 gallery apps have a Home / History / Progress-style tab set.
- The prompt has one worked example (the workout tracker). Models copy it.
- About 15 block types. No grid, matrix, calendar, board, heatmap, ring, photo; no screen that reads several apps'
  tables; nothing an app does by itself.

## Goal

Ten very different apps from the ten north-star prompts (`tests/eval/prompts.mjs`, `PROMPTS`), each close to its `ideal`
note, still as declarative JSON drawn by the fixed renderer. Generated code is still never executed.

## The defined lists (draft; finalise with Shaz first)

### 1. Spacing and sizing (the renderer owns the values; the model picks names)

| Thing | Choices |
| --- | --- |
| Space steps (`gap`, `pad`) | `none` 0, `xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 24 px; scaled by look density |
| Align / justify (in a row or stack) | `start`, `center`, `end`, `stretch` / `start`, `center`, `end`, `between` |
| Width of a row child | `fit` or `grow` 1–4 |
| Grid | `columns` 2–4; a tile may `span` 1–4; the renderer drops columns when tiles would be under about 96 px wide |
| Aspect (tiles, photos) | `square`, `wide`, `tall`, `auto` |
| Type roles (no sizes) | `display`, `title`, `body`, `caption`, `number` |
| Tone | `default`, `muted`, `accent`, `good`, `warn`, `bad` |
| Container surface | `plain`, `card`, `sunk`, `accent` |
| Screen header | `band` (today's), `compact`, `hero` (one big number or photo), `none` |
| Screen navigation | `tabs`, `pager`, `none` |
| Hard limits | touch targets at least 44 px; nesting 4 deep; about 80 nodes per screen; no horizontal page scroll |

### 2. Fundamental structures (containers; nest freely within the limits)

| Structure | What it is | North-star prompt that needs it |
| --- | --- | --- |
| `stack` | children top to bottom (today's default, now explicit) | all |
| `row` | children side by side, wraps when too narrow | habit-squares, budget-left |
| `grid` | 2–4 columns of tiles; any element in a tile | my-day, plants-photos |
| `section` | heading, optional action, optional collapse | timetable, my-day |
| `pager` | swipeable pages with dots | routines |
| `sheet` | pop-up opened by an action; holds a form or anything | meal-week |
| `scroller` | one row that scrolls sideways (cards, chips) | plants-photos |
| `repeat` | today's `collection`, generalised: any template per row, laid out as stack, row or grid | most |
| `matrix` | rows by columns from data (days by meals), a cell template, tap a cell to add or edit | meal-week, timetable |
| `board` | a column per value of a choice column; a card moves between columns | job-hunt |
| `calendar` | month or week view from a date column, a dot or template per day | timetable, habit-squares |
| `divider`, `spacer` | separation | — |

### 3. Base elements (go inside any structure, card, tile or cell)

`text`, `number` (big figure with unit and optional trend arrow), `badge`, `chip`, `icon` (emoji), `image` / `photo`
(kept on the device), `ring`, `bar` (today's progress), `sparkline`, `heatmap` (a cell per day), `avatar` (initial or
photo), `field` (edit one column in place), `link` (open a screen, another app or a URL), `empty` (what to show with no
data). Existing and kept: `toggle`, `stepper`, `action`, `timer`.

### 4. Data: one way to feed any element

- A `value` on any element: `{ from: slot, agg, col, where, range, groupBy }`, plus today's `calc` kinds.
- New derived values: compare with the previous period (trend), ratio of two values, sum against a per-row limit, next
  due (last date plus an interval column), days left, projection to a goal date.
- Cross-app: a slot may bind to a table another app uses (slots already bind to the user's tables at install; check
  what stops a dashboard app from binding read-only to several). No server.
- New actions: `update` (set a column, used to move a board card), `open sheet`, `copy rows` (a routine into a workout),
  `open app`.

### 5. Prebuilt components (shortcuts that expand to the pieces above)

Kept as they are: `list`, `form`, `stats`, `chart`, `collection` / `card` / `line`, `calculator`, `filter`, `search`,
`timer`, `progress`, `note`, `button`.

To add: stat tiles (a grid of numbers with trends), hero number, quick-add bar (one-line add), habit heatmap, ring set
(a ring per category against its limit), week planner (matrix), month calendar, board, photo gallery, goal chart (line,
goal line, projection), insight card (uses `onebase__compare`), detail header (photo, title, badges), timeline, top-N
bars. Chart kinds to add: donut, stacked bar, area, scatter.

A cheap model should be able to build a good app from the prebuilt components alone; a stronger model composes freely.

## Instructions rewrite

- Replace the per-shape layouts in `SYSTEM` with principles (what the home screen is for, one main action, show the
  answer before the history) and five or six very different worked examples. Rotate or pick examples by request, as
  `js/recipes.js` already does, to keep the prompt small.
- Every prompt change needs its hash on the server allow list before release (`/onebase-ai-deploy`).
- Checks grow with the toolkit (`js/lint.js`): tiles too small, a row with too many children, rings without limits,
  empty tiles, a grid of one, nesting too deep.

## Tests and the model question

1. **Baseline first.** Run the ten north-star prompts on today's build and keep the outputs and screenshots. This is
   the "before". About 50¢ per run of ten; it needs Shaz's OK because the server caps are raised for it and restored
   after (see `docs/ai-server.md`).
2. **Score each run** per prompt: valid spec; lint count; match to `ideal` 0–3 (read by the lead, with a screenshot);
   and across the ten, distinctness: how many different home layouts (a signature of the home screen's structure and
   element types) and how many share the same tab labels.
3. **Haiku vs Sonnet for builds** (Shaz is undecided; this test decides). Same ten prompts, four arms: each model with
   the full toolkit, and each model told to use prebuilt components first. Record score, cost and time per arm. Never
   label Haiku output as Sonnet. Suggested rule: Haiku builds free apps only if its prebuilt-first arm is within half a
   point of Sonnet on `ideal` and has no more invalid specs.
4. No live model calls in CI. Unit tests cover the validator, renderer and lint for every new piece; e2e covers a
   seeded app per structure at phone width, light and dark.

## Scoring a run

After `tests/eval/run.mjs` has written one JSON file per prompt (no model is called from here on):

```
node --import ./tests/setup.mjs tests/eval/score.mjs --dir tests/eval/out --prompts north --label baseline --shots
```

- `--prompts north|legacy|subset` picks the prompt list (`ideal` and `needs` come from it); `--label` names the outputs.
- `--shots` starts `tests/serve.mjs` on a free port (8801 or `PORT` up), installs each valid spec into a fresh Pixel 7
  page with a few sample rows per table, and screenshots the home screen. Where Playwright's own browser is missing,
  set `CHROME_PATH` (as for e2e). The server is always stopped.
- Writes `<dir>/score-<label>.json` and `<dir>/score-<label>.md`, plus `<dir>/shots/<slug>-light.png`, `-dark.png`
  and `shots/sheet-<label>.png` (every app, light, one grid).
- Per prompt: valid, errors, lint, screens, blocks, tabs, gaps. Across the run (distinctness): how many different home
  signatures (tab count, header, ordered home block types with nesting, names ignored; also a coarser count with
  repeated types merged), tab sets and tab labels shared by two or more apps, and every block type used.
- **The human fills in** the "Ideal match (0-3):" line per prompt in the `.md`, reading the shot against `ideal`.
- No model, no baseline yet? `node --import ./tests/setup.mjs tests/eval/gallery-to-run.mjs <dir> --prompts legacy`
  writes the gallery as a run to score. Legacy gallery (2026-12-11): 9/9 valid, 7 home layouts of 9 (4 merged), no
  identical tab sets, but "history" is a tab in 7 of 9 and "progress" in 4.

## Suggested order (each a PR, each with Shaz's go)

1. Baseline run and final lists (this doc updated, no app change).
2. Spacing names plus `row`, `grid`, `section`, and elements `text`, `number`, `badge`, `icon`, `ring`, `sparkline`,
   `divider`; header and navigation variants. Hand-written seeded apps prove them.
3. `value` data binding, cross-app read, derived values; `matrix`, `board`, `calendar`, `heatmap`, `photo`, `sheet`,
   `pager`; new actions.
4. Prebuilt components, the instructions rewrite, new hashes, lint.
5. The Haiku vs Sonnet test and the after run; gallery rebuilt from the north-star set.

## Out of scope here

Reminders, connectors, server actions, in-app AI beyond the insight card, sandboxed generated code, and the native app.
They come later and are tracked separately. Note what each north-star prompt still lacks because of them (job-hunt and
plants-photos want reminders).

## Handoff prompt (paste into a new agent session)

```
You are picking up OneBase "Toolkit v2". Read CLAUDE.md, then docs/toolkit-v2.md (the whole brief), then only the
files a step needs. Follow CLAUDE.md's hard rules; merge and anything that costs money need Shaz's explicit OK.

Why: builds look the same and can't do much (one layout, patterns prescribed per shape, about 15 blocks). Shaz wants a
toolkit of base pieces the agent composes, with today's blocks kept as shortcuts.

Do, in order, stopping for Shaz's approval after steps 1 and 2:
1. Ask Shaz for the OK to run the baseline (about 50 cents): the ten north-star prompts in tests/eval/prompts.mjs
   (PROMPTS) on the current build through the free server, caps raised and restored as docs/ai-server.md says. Save
   the outputs and phone screenshots, and score them as docs/toolkit-v2.md "Tests" describes.
2. Finalise the three lists with Shaz (spacing and sizing; fundamental structures; prebuilt components), plus base
   elements and data binding. Check each north-star prompt against the lists: say what each still cannot do. Update
   docs/toolkit-v2.md with the agreed lists and the exact spec shape for each piece.
3. Build in the order under "Suggested order", one PR each, using /onebase-delegate for implementation and
   /onebase-release to ship. Old specs must keep working (minVersion on new pieces). The renderer owns spacing and
   type; the model only picks names.
4. Rewrite the builder instructions as principles plus five or six varied examples; add the new prompt hashes with
   /onebase-ai-deploy before release; grow js/lint.js with the toolkit.
5. Run the Haiku vs Sonnet build test (four arms, in the doc) and the after run; report scores, cost and a
   recommendation to Shaz. Rebuild the gallery from the north-star set once he approves.
After each step, update Notion with /onebase-handoff (story "Toolkit v2").
```
