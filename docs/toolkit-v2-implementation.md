# Toolkit v2: plan and implementation log (for review)

This is the running record of how Toolkit v2 is planned and built, written so a reviewer (Fable, or any agent) can check
the implementation against the plan without rereading the session. Newest entries go at the bottom of the log.
The brief is `docs/toolkit-v2.md`; the contract (exact spec shapes) is `docs/toolkit-v2-spec.md`.

## How to review

1. Read `docs/toolkit-v2-spec.md`. Every built piece must match its shape there; a difference must be recorded under
   "Deviations" below with the reason.
2. For each PR in the log: read the diff, check its tests exist and test behaviour (not just that it renders), run
   `npm run test:unit` and the e2e suite (known local-only failures: `floating-nav.spec.mjs` ~344 and ~376).
3. Check the hard rules in `CLAUDE.md` hold. In particular: old specs unchanged (regression test over every gallery and
   seed spec), no money or caps in the free UI, no generated code executed, no rows sent to a model, every changed
   prompt hash on the server before release.
4. Check the eval numbers in the log against the saved reports (paths are given per run).

## Plan

| Step | What | Gate |
| --- | --- | --- |
| 1 | Baseline: ten north-star prompts on today's build (Sonnet), scored, with screenshots | Shaz OK for cost (given 2026-12-11) |
| 2 | Final lists and exact spec shapes (`docs/toolkit-v2-spec.md`) | Approved 2026-12-11 |
| 3a | PR A, 0.14.0, foundations: shared attributes, `stack` `row` `grid` `section` `scroller`, `collection.layout`, elements `text` `number` `badge` `icon` `ring` `divider` `spacer`, VALUE grammar (table aggregates + `trend`), screen `header`, column kinds `tags` + `longtext`, design tokens, minVersion gating, lint basics. No prompt change, so no server step | Shaz merges |
| 3b | PR B, 0.15.0, data structures: `matrix` `board` `calendar` `heatmap` `sparkline`, `time` + `weekday` kinds, `update` action, `backlinks`, sheet screens, chart `goal` / `projection` / new kinds, `left` `next_due` `days_left` `projection` `ratio` | Shaz merges |
| 3c | PR C, 0.16.0: `pager`, `copy` on start, `insight`, `open` app | Shaz merges |
| 3d | Design pass (after 3c, before the prompt rewrite): tune token values and each new piece's look against screenshots of the ten north-star apps; move today's blocks from hard-coded px onto the same tokens, with before/after screenshots of every gallery app (the parked S2 M6 item) | Shaz approves the look |
| 4 | PR D: `js/components.js` expansions, builder prompt rewritten as principles + 5-6 varied examples picked per request, new prompt hashes deployed first, lint grown, eval `schema` for my-day | Shaz merges; server hash before merge |
| 5 | Four-arm test (Haiku/Sonnet × full toolkit/prebuilt-first) and the after run; gallery rebuilt from the north-star set | Shaz OK for cost (~$1.50), then approves the gallery |

Each PR: implemented by an Opus subagent in its own worktree (`/onebase-delegate`), reviewed by the lead (diff, tests
rerun, screenshots), shipped with `/onebase-release`. Notion updated after each step (`/onebase-handoff`, story S3).

### Engineering approach (applies to every PR)

- **Validator first.** Each new piece is added to `js/spec.js` with precise error messages (they are sent back to the
  model for one repair), then the renderer, then lint, then the prompt.
- **Pure core, thin DOM.** Layout and data logic are pure functions (value resolution, matrix bucketing, board columns,
  next-due dates, projection maths) with unit tests; the renderer only turns them into HTML.
- **Regression net.** A unit test renders every gallery and seed spec before and after, and asserts identical HTML for
  specs without new pieces.
- **Seeded showcase specs.** Each PR adds hand-written specs that use the new pieces (`js/seed.js` or a test fixture),
  drawn in e2e at Pixel 7 in light and dark, with screenshots in the PR.
- **Design tokens first, visual tuning last** (Shaz, 2026-12-11: adapt the design system after everything is built, so
  nothing is redone). Today colours, radius and motion are tokens (`js/look.js` derives each app's palette into CSS
  variables), but spacing and type sizes are hard-coded px across `styles.css` (only `--look-gap` follows density).
  PR A therefore adds a token layer: `--sp-xs`…`--sp-xl`, `--t-display`…`--t-caption` (+ `--t-number`), tones mapped to the
  existing palette, all scaled by density, set to about today's values. Every new piece uses only these tokens; no
  new hard-coded px. Spec names map to tokens, so specs never change when values do. Step 3d then tunes the values and
  moves the old blocks onto the tokens.
- **Mobile limits.** Grid and row degrade on narrow screens; every tap target is at least 44 px; no horizontal page
  scroll (an e2e check measures `scrollWidth`).

## Log

### 2026-12-11: picked up (lead, Claude Code)

- Read the Handoff page ("Update 2026-12-11", "Next agent: start here"), story S3 and `docs/toolkit-v2.md`.
- Shaz asked for Opus-level subagents for implementation, and for this document so Fable can check the work.
- Started an Opus subagent (branch `claude/toolkit-eval`, worktree `/home/user/onebase-eval`) on the scoring tool:
  `tests/eval/score-lib.mjs` + `score.mjs` (home-layout signatures, distinctness, sample rows, Pixel 7 screenshots and
  a contact sheet), unit tests, and a no-cost proof on the legacy gallery.
- Shaz approved the Sonnet-only baseline (~50¢). The per-device monthly cap was raised from 0.30 to 2 for the run
  (to be restored right after; recorded below when done). Month spend before the run: $2.43 of $30.
- Wrote the step 2 draft: `docs/toolkit-v2-spec.md`. Finding: cross-app data needs no new mechanism, because slots
  already bind to existing tables at install. But the eval sends an empty schema, so my-day can't show existing data
  in the eval; the north-star prompts need an optional schema (planned in PR D, with a 5¢ rerun of my-day's baseline).

- Shaz liked comparing the current toolkit and instructions against the next. Decision on the design system: tokens in
  PR A, visual tuning and migrating the old blocks in one design pass (step 3d) after all pieces exist.

- Scoring tool (Opus subagent, commit `27209fe`, merged into the dev branch as `73d8f60`): reviewed by the lead (pure
  helpers, generic walking of node types, 20 unit tests; unit 1341 passing). It uses `CHROME_PATH` when set: this
  container's Playwright expects a newer Chromium build than the one installed, so runs here use
  `CHROME_PATH=/opt/pw-browsers/chromium`.
- Baseline scored; sheet, report and the ten specs saved under `docs/toolkit-v2/`. Stopped for Shaz's step-2 approval.

### 2026-12-11: step 2 approved (Shaz)

- Lists approved with three additions: `tags` and `longtext` (PR A) and `backlinks` (PR B), for "Obsidian for your
  life" (tagging, journals, "mentioned in").
- Photos moved to their own PR right after Toolkit v2 (use case: progress photos and collections).
- Swipe gestures after Toolkit v2.
- PR A may start. Handoff prompt for the agent doing it: "Handoff prompt: PR A" below.

## Deviations from the spec

None yet.

## Eval results

| Run | Date | Model | Valid | Lint-clean | Distinct home layouts | Shared tab sets | Ideal match (avg 0-3) | Cost | Report |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| legacy gallery (no model) | — | — | — | — | (pending) | (pending) | — | 0 | (pending) |
| baseline | 2026-12-11 | Sonnet | 10/10 | 8/10 | 9 by the tool's signature, **1 by eye** (see below) | 9/10 have tabs; "history" in 5 | **0.9** | 54¢ | `docs/toolkit-v2/baseline-sheet.png`, `baseline-score.md`, `baseline-specs/` |

### Baseline, 2026-12-11 (Sonnet, today's toolkit and instructions)

- **Run notes:** the first pass stopped after 6 builds on the server's per-device daily build limit (10 new builds a
  day; repair attempts count). The other 4 ran under a separate eval device id through `installServerFetch`'s `device`
  option. The per-device cap was raised to 2 for both passes and restored to 0.30 after each. Total 54¢.
- **Sameness, confirmed:** 9 of 10 home screens are the same structure: stats, one main button, a list or a collection
  of cards. The tenth (budget) is a calculator plus stats plus a list. 9 of 10 have bottom tabs, and Today/History/Progress
  (or Weight/History/Goal) recurs.
- **Screenshots** (`docs/toolkit-v2/baseline-sheet.png`): every app is the same picture: colour band with the title,
  one big pill button, pairs of stat boxes, a list, bottom tabs. The tool's exact signature counts 9 layouts because it
  is order-sensitive ("stats,button,list" differs from "stats,list,button"); by eye it is one. **For the after run,
  judge distinctness from the sheet, and treat the signature count as an upper bound.** A future improvement:
  a signature over the set of container and element types (order-free).
- **Ideal match** (lead, 0 = misses the point, 1 = a generic tracker of the right data, 2 = the key idea is there,
  3 = matches the ideal): my-day 1, habit-squares 0, meal-week 0, job-hunt 1, budget-left 1, plants-photos 1,
  weight-goal 1, coffee-sleep 2 (it compares nights with and without late coffee, which is the key idea), timetable 1,
  routines 1. **Average 0.9.**
- **The model's own gaps match the spec draft almost one to one:**

| Prompt | Home screen (structure) | Gaps the model reported | Piece in `toolkit-v2-spec.md` that answers it |
| --- | --- | --- | --- |
| my-day | 4 × stats, list, button | no combined view across tables | grid + table aggregates (and an eval schema) |
| habit-squares | 2 × stats, cards, button | no GitHub-style grid; no streak per habit | `heatmap`, `habit_grid`, streak with `scope` |
| meal-week | filter, stats, button, list | shopping list not made from meals | `matrix` (the derived shopping list stays a gap) |
| job-hunt | stats, button, cards | no reminder; no "older than 7 days" filter | `board`, `days_left` (reminders later) |
| budget-left | calculator, stats, list, button | no "left" per category; no monthly reset | `left`, child rollups with `range`, `ring_set` |
| plants-photos | stats, button, cards | no photos; next watering not computed | `photo`, `next_due` |
| weight-goal | cards, stats, chart, button | no on-track verdict; no target line | `projection`, chart `goal` |
| coffee-sleep | 2 × stats, button, list, note | no correlation; no time of the last coffee | `insight`, `time` kind |
| timetable | stats, button, 2 × cards | no clock-time field; no reminders | `time` + `weekday` kinds, `matrix` (reminders later) |
| routines | stats, button, list | can't start a workout from a routine | `copy` on `start` |

### 2026-12-11, 1:25 AM ET: standing approval (Shaz)

- Build PR A through PR D in order, and **merge each to main once CI is green** (squash; reset the dev branch after).
  PR D's new prompt hash may go on the server before its merge. Anything that costs model money (the step 5 eval)
  still needs Shaz. The after-run comparison stays at the end (step 5), as planned.
- If usage runs low: write the handoff here and in Notion. Resume reminders are set for 3:05 AM and 8:05 AM ET
  (scheduled tasks "Resume Toolkit v2").
- Model use per `/token-saving`: stage 1 of PR A on Opus (validator and value grammar); later stages on Sonnet unless
  core logic needs Opus.

### 2026-12-11: PR A stage 1 done (Opus subagent), reviewed and accepted by the lead

- Commits on `claude/toolkit-pr-a`: `317657c` (golden HTML fixture from the unchanged renderer: 72 screens of every
  gallery and seed spec), `909938d` (regression test), `bdb0032` (`js/toolkit.js`, `js/values.js`, `js/tags.js`;
  `spec.js` and `render.js` changes; version 0.14.0). Unit 1579 passing; e2e green except the two known local-only.
- Review: render.js changes are small and additive (exports, a `has` where op, tags/longtext formatting, trend and
  table aggregates routed to `values.js`); old specs render identical HTML.
- Deviations (accepted): `checkToolkitNode` takes a hooks object to avoid an import cycle; `trend` takes optional
  `date` and `where`, refuses `range`; table aggregates follow the screen's filter and search like stats (trend does
  not); tag matching is case-insensitive for ASCII only.
- **Decision for PR D:** a spec using 0.14 pieces without `minVersion` is a hard validator error. The builder should
  add `minVersion` itself before validating (from `FEATURES_0_14`), so no repair call is spent on it.
- Stage 2 (renderer, tokens, CSS, nested addressing, tags in forms, My Base and import) started on a Sonnet subagent.

### After run, 2026-12-11 (Sonnet, 0.17.0 builder; Shaz OK'd ~55¢)

- **Same setup as the baseline:** the 10 north-star prompts, Sonnet through the free server, fresh eval device ids,
  scored with `tests/eval/score.mjs`. Cost about 52¢ (device cap raised to 2 for the run, back to 0.30 after).
- **Results:** 9/10 valid (baseline 10/10), 7 lint-clean (baseline 8). The scorer counts 9 distinct home layouts,
  and it counts the same 9 with the order-free signature, which ignores block order. By eye it is 9 of 9; the baseline
  was 1 shape (band, pill button, stat pairs, list, tabs). 25 block types used.
- **Sheet:** `docs/toolkit-v2/after-sheet.png` (compare `baseline-sheet.png`); specs in `docs/toolkit-v2/after-specs/`;
  report `docs/toolkit-v2/after-score.md`.
- **Ideal match (lead, by eye; Fable to score blind):**

  | App | Baseline | After | Notes |
  |---|---|---|---|
  | my-day | 1 | 2 | Sleep, spending, workouts tiles with trends, sparklines and heatmap; no habits |
  | habit-squares | 0 | 3 | Week matrix plus a 12-week heatmap and streak per habit |
  | meal-week | 0 | 2 | Week × meal matrix, shopping tab; no merged ingredients |
  | job-hunt | 1 | 3 | Counts, "follow up" list (applied a week ago), board by stage |
  | budget-left | 1 | 3 | Hero "left this month", rings per category |
  | plants-photos | 1 | 2 | "N days overdue" cards, sorted; no photos (not built yet) |
  | weight-goal | 1 | 3 | Hero number, goal line and projection ("heading for 83 by Jun 30") |
  | coffee-sleep | 2 | 3 | Insight card ("not enough yet"), tiles, log forms |
  | timetable | 1 | 3 | Time × weekday matrix plus homework due |
  | routines | 1 | 0 | Failed validation |
  | **Average** | **0.9** | **2.4** | |

- **Problems found:**
  1. *routines failed:* the model wrote `subtitle: "$row.reps reps"` (a token inside a sentence). The validator
     takes only whole tokens there, and the one repair did not fix it. Fix: accept tokens inside text (as `text`
     elements already do), or teach the exact form in the prompt. Small follow-up.
  2. *budget-left:* three-across money values wrap ("$24.0 / 0") in a 3-column grid; the design pass's truncation
     fix does not cover wrapping in toolkit grids.
  3. Odd sample numbers (sleep 19 h, weight 4 kg) come from the scorer's random sample rows, not the build.
- **Tooling fix:** `tests/eval/shots.mjs` waited for the old band title only; it now accepts the compact, hero and
  header-less homes.

## Next PR: 0.18.0 build requirements and model tiers (planned 2026-12-11)

Why: the after run (0.17.0) gave 9 different layouts but apps that felt worse than the old ones and, with realistic
data, several were broken (`docs/toolkit-v2/after-review.md`). Shaz's direction: no fixed frame; instead a short list of
requirements every app meets (what the person gets, not how it looks), based on mobile UX practice, plus a toolkit
tiered by model. Rules, tiers, abilities and prompt-writing practice: `docs/build-instructions.md` (mirrored in Notion).

Compare against: the baseline (`baseline-specs/`, old builder: 10/10 valid, 1 layout) and the after run
(`after-specs/` + `after-review.md`: 9/10 valid, broken screens with real data).

### Scope
1. **Requirements in the builder.** The 12 requirements replace the lines that drop headers, tabs and the main action
   ("compact for tools", "none for a dashboard", "one screen is often right"). No rule picks the look.
2. **Lint for the requirements** it can check, run for every app shape (today the main-action check only runs for two
   shapes): main action reachable from home (2); add, edit and delete for every slot the app writes (3); every screen
   reachable, back always present, navigation visible with 2+ destinations (4); empty-state text on lists and
   collections (6); date columns filled by default on quick entry (7); units and periods on figures (9); the same
   figure twice or two add paths for one slot (11); home too short or too long (12).
3. **Model tiers.** Haiku: blocks + prebuilt components. Sonnet: + simple base pieces. Opus: everything. Per-tier
   instructions and examples; the validator refuses out-of-tier pieces and sends them back for repair.
4. **Examples rewritten** so every one meets all 12 requirements, varied in look, picked per request (2 per build).
5. **Bug fixes from the review:** today's date in the request (not in the cached instructions); row/tile CSS at 390 px;
   "overdue" phrases at caption size and a "days since" value; validator rejects unknown keys where they are silently
   ignored today; quick entry fills a missing date; tokens inside text ("$row.reps reps"); a second repair pass for hard
   errors; readable matrix cells; ring centre shows the same figure as its label; "1 day" singular.
6. **Eval upgrades:** realistic seeded rows per prompt, every screen shot, the core task clicked, a pass/fail per
   requirement (lint-checkable ones automatic, the rest judged), runs per model, 2 runs per prompt.
7. **Prompt hygiene** per `docs/build-instructions.md` section 4: no contradictions, no stacked MUST/NEVER, stable
   text first for caching, a size budget per tier.

Not in this PR: the new abilities (section 3 of build-instructions), apart from "days since". They follow as small PRs.

### Stages (subagents; lead reviews each)
| Stage | Work | Model |
|---|---|---|
| 1 | Bug fixes (5) with tests and realistic-data e2e | Sonnet |
| 2 | Requirement lint (2) and validator tier gate (3) | Opus (core logic) |
| 3 | Per-tier instructions and examples (1, 3, 4, 7); prompt hashes recorded | Opus (prompt quality) |
| 4 | Eval upgrades (6) | Sonnet |
| 5 | Lead: allow-list hashes, PR, CI, merge on Shaz's OK, then the comparison run (cost OK needed) | Lead |

### Comparison run (needs Shaz's cost OK)
10 north-star prompts × Haiku, Sonnet, Opus × 2 runs, through the free server with fresh eval devices. Rough cost at
current prices (Opus $4/$20, Sonnet $2/$10, Haiku $0.10/$0.50 per million tokens; the Sonnet run cost 52¢): Haiku ~5¢,
Sonnet ~$1.05, Opus ~$2.10, so about $3.20. Opus is not priced in `ops_config.model_prices` today, so the server refuses
it; add its price for the run window and decide afterwards whether it stays (free users only reach it by crafted
requests; per-device and monthly caps still apply).

### Success (against both earlier runs)
- Valid: Sonnet and Opus 10/10, Haiku 9/10 or better.
- Requirements: at least 90% pass on Sonnet; no app fails 2, 3, 4 or 9.
- No broken screens at 390 px with realistic data (cut-off key text, letter-stacked rows, sideways scroll).
- Distinct home layouts stay at 7+ of 10 (baseline 1).
- Shaz judges the realistic-data sheets better than both the baseline and the after run.

## Review 1 (Fable, 2026-12-11): plan and spec, before any build

Checked: the spec, the plan, the baseline and two claims against the code (slots do bind to any existing table with a
column map, `js/app.js` ~1443/3390, so cross-app read needs no new mechanism; lists sort with SQL `ORDER BY` on a
column, `js/render.js` ~660). Verdict: **sound; PR A can start with items 1-2 folded in.** The rest are for the PR named.

| # | Finding | Fix | Where |
| --- | --- | --- | --- |
| 1 | `tags` are JSON text in a column, but My Base (table view, search, edit, Export CSV) and import treat cells as plain text | Show tags as chips and export/import them as "a, b"; search matches a tag | PR A |
| 2 | New kinds must bind to existing tables: a `longtext` slot column has to accept an existing text column (and tags a text column) in the install matching | State the compatibility in the validator/binding and test it | PR A |
| 3 | The spec says collections can sort by `next_due` / `days_left`, but `sort` is still `{col, dir}` | Add `sort: {"by": VALUE, "dir"}` (SQL expression where possible, else sort in JS before `limit`) | PR B |
| 4 | A `matrix` by weekday over a date column only shows the current week; meal planning needs next week | `"nav": true` (previous / next week or month) on `matrix` and `calendar` | PR B |
| 5 | `trend` is described as "value plus change" but a VALUE is one figure | `trend` yields the change (percent) only; `number.value` carries the figure | PR A (spec wording) |
| 6 | Component expansion happens before validation, so the model's one repair call could get errors about nodes it never wrote | Validate each component's own parameters with its own messages; expansion output is valid by construction (tested); store the unexpanded spec so edits keep components | PR D |
| 7 | Prompt size: SYSTEM already carries every block; about 35 new pieces could double it, and free edits (Haiku) read the same prompt | Core pieces always; details of data-shaped pieces and components added by the recipe pick; set a size budget and report cost per build in the four-arm test | PR D |
| 8 | Free edits run on Haiku and will see the bigger toolkit; only builds are in the four-arm test | Rerun the existing edit eval (`tests/eval/edit-eval.mjs`) in step 5 | Step 5 |
| 9 | The lead who builds also gives the 0-3 ideal scores; the signature count is order-sensitive (9 "layouts" where the eye sees 1) | After run scored by a different agent (Fable), blind to which run is which where possible; add an order-free signature; rerun my-day's baseline with its schema before PR D | Step 5 / PR D |
| 10 | `open: {app: slot}` is ambiguous when several apps write that table | Open the app that owns the table (created it); if unclear, a short chooser | PR C |
| 11 | PR A is large (tokens, 5 containers, 7 elements, value grammar, header, 2 kinds, lint) | Keep one release, but land it as the three sequential subagent commits in the handoff prompt, each reviewed before the next starts | PR A |

## Handoff prompt: PR A (paste into a new agent session)

```
You are building OneBase Toolkit v2, PR A (0.14.0, "foundations"). Work from branch claude/eager-mendel-xc3ns6.
Read in order: CLAUDE.md; docs/toolkit-v2-implementation.md (plan, engineering approach, log); docs/toolkit-v2-spec.md
(the approved contract: build exactly the PR A pieces); then only the code a step needs (js/spec.js validator,
js/render.js renderer, js/lint.js, styles.css, js/look.js; grep, don't read the big files whole).
In Notion read the Handoff page (427416da20ab81c88db4d08334fffd48) top section and story S3 (433416da20ab81d0a37dda27045db940).
Follow CLAUDE.md's hard rules. Merging needs Shaz's explicit OK.

PR A scope (and nothing else):
- Design tokens in styles.css: --sp-xs..--sp-xl, --t-display/--t-title/--t-body/--t-caption/--t-number, tones mapped
  to the existing look palette, scaled by density; about today's values. New pieces use only tokens (no new raw px).
  Do not restyle existing blocks (that is the later design pass, step 3d).
- Shared attributes: gap, pad, surface, tone, align, width (row child), span (grid child), when, open.
- Containers: stack, row, grid, section, scroller. collection gains layout (stack|row|grid|scroller) + columns, and
  its template may be any node.
- Elements: text, number, badge, icon, ring, divider, spacer.
- VALUE grammar: literals and $row tokens, today's calc unchanged (child rollups gain range), table aggregates
  {agg, of, col, where, range, scope}, and calc "trend".
- Screen header: band | compact | hero (+ hero node) | none.
- Column kinds: tags (JSON array text; chips in forms; filter chips; where op "has"; badge per tag) and longtext
  (multi-line field; paragraphs in text; one-line preview in list subtitle).
- From Review 1: tags work in My Base (chips in the table view, search, edit, CSV export as "a, b") and in import;
  a longtext or tags slot column can bind to an existing text column; `trend` yields the change only.
- minVersion 0.14.0 for every new piece; lint adds it when missing. Lint basics: grid of one, row with more than 3
  text elements, ring without goal, more than one hero, header none on home without title text.
- Version 0.14.0 everywhere (/onebase-release lists the places), new JS files in sw.js.
- NOT in PR A: builder prompt changes (the model learns the pieces in PR D), sparkline, heatmap, matrix, board,
  calendar, backlinks, photos, pager.

How:
- You are the lead. Use /onebase-delegate: Opus subagents (model "opus"), each in its own git worktree and e2e port,
  with a Definition of Done; suggested split: (1) validator + VALUE grammar + kinds with unit tests, (2) renderer +
  tokens + CSS with e2e, after (1) lands; (3) lint + showcase specs + docs. Review every diff yourself, rerun the tests,
  look at the screenshots.
- Pure core, thin DOM: value resolution, layout normalisation and tag parsing are pure functions with unit tests.
- Regression: a unit test proves every existing gallery and seed spec renders identical HTML to before.
- Showcase: 2-3 hand-written specs using the new pieces (a my-day dashboard grid of numbers and rings, a journal with
  tags and long text, a budget with hero number), drawn in e2e at Pixel 7, light and dark; check no horizontal scroll
  (scrollWidth) and 44 px tap targets. Save screenshots for Shaz.
- Tests: npm run test:unit green; e2e green except floating-nav ~344/~376 (local-only). Playwright here may need
  CHROME_PATH=/opt/pw-browsers/chromium.
- Then: open the PR to main with /onebase-release (no server step needed), watch CI, stop for Shaz's merge OK.
- Record everything in docs/toolkit-v2-implementation.md (log entry, pieces marked built, any deviation from the spec
  with the reason) so Fable can review. Update PROJECT.md Status and Notion (/onebase-handoff, story S3).
```

## PR A stage 2 log (drawing the new pieces)
- Built: `js/render-toolkit.js` (all containers and elements), nested addressing (`blockAt`, `screenNodes`), tags chip input
  (`js/tag-input.js`), long text textarea and one-line list clamp, My Base and import tags, header variants, tokens in `styles.css`.
- Tests: `tests/unit/render-toolkit.test.mjs`, `tests/unit/toolkit-nested.test.mjs`, `tests/e2e/toolkit-a.spec.mjs`
  (showcases in `tests/fixtures/toolkit-showcase.mjs`). Screenshots: `node tests/_shots/shots.mjs <port> <dir>` (not in the test run).
- Deviations: trend tone is by direction only (up good, down bad); a tag typed but not committed is added on submit, not on blur
  (blur commit moved the Save button between press and release); `header: none` affects root screens only (pushed screens keep
  the back arrow); hero without a look uses a sunk band; the e2e 44px check covers the new pieces, not the existing form chrome
  (date/title inputs and Save are 30-40px today).

## PR A stage 3 log (better, lint, docs)
- Built: `number.better` (`"up"` default, `"down"`): validator (`js/toolkit.js`), `trendView(raw, better)` in `js/render-toolkit.js`
  (with `down`, a fall is good and a rise is bad; flat stays muted). The My day "Spent" tile and the Budget hero use `better: "down"`.
  This replaces the stage 2 deviation "trend tone is by direction only".
- Lint (`js/lint.js`, `lintToolkit`): grid with one child; row with more than 3 children that show text (text, number, badge,
  ring); ring without goal; more than one number or ring in a hero; header `none` on the home screen with no text of role
  display or title; section with no children. Each message says the fix. "More than one hero node" is read as: the one `hero`
  node holds more than one number or ring (the spec allows one `hero` per screen).
- `addMinVersion(spec)` (pure, `js/lint.js`): sets `minVersion` "0.14.0" when `FEATURES_0_14` are used and it is missing or lower;
  returns the same object when nothing changes. The validator does not call it; PR D will, before validating.
- Not in lint yet (their pieces are not built): heatmap, matrix, board, first-node section, duplicate-structure hint.
- Tests: new `tests/unit/lint-toolkit.test.mjs` (13), plus `better` cases in `render-toolkit.test.mjs` and `toolkit-spec.test.mjs`.
  Unit total 1657 (stage 2: 1642), all green.
- Fix found in the screenshots: `.tk-hero .tk-trend { color: inherit }` hid the trend tone in a plain hero band (the Budget
  hero's rising spend showed black). It now applies only to a coloured look band (`.tk-hero-head.look-head`).
- E2E: 190 passed, 8 skipped, 2 failed (the known local-only floating-nav ~344 and ~376). Screenshots re-taken; My day "Spent"
  (falling) is green, the Budget hero (rising) is red.

### 2026-12-11: PR A reviewed by the lead and merged into the dev branch
Stages 2 and 3 reviewed: unit 1657 pass, e2e green except the two known local-only floating-nav failures, screenshots checked (spending −35% now shows the good tone via `better: "down"`). Merged `claude/toolkit-pr-a` into `claude/eager-mendel-xc3ns6`; PR to main next (standing approval: merge on green CI). Next: PR B.

## PR B stage 1 log (0.15.0: data-shaped pieces)
- Built: column kinds `time` (TEXT "HH:MM") and `weekday` (INTEGER 1-7, Monday first) in the validator, storage, forms
  (`<input type="time">` / a weekday select), My Base display and edit, CSV export (weekday written by name) and import
  (`convertCell`: `9am`, `9.30`, `Fri` read in; unreadable cells are bad cells). My Base and import find them through app
  bindings like tags, not the SQL type. Containers `matrix`, `board`, `calendar`; elements `heatmap`, `sparkline`.
  Matrix and calendar have `nav` (previous/next; view state `nav:<addr>`, selected day `sel:<addr>`).
- New files: `js/times.js`, `js/data-shapes.js` (pure date/axis/grid/series maths), `js/render-data.js` (drawing). All in `sw.js` FILES.
  Version 0.15.0; `FEATURES_0_15` makes `addMinVersion` and the validator require minVersion 0.15.0.
- Lint: writable matrix without `add`, date-axis matrix without `nav`, writable board without `move`, board/calendar with no way
  to add rows. Wrong column kinds (heatmap on a non-date, board on a non-choice, matrix axis kind) are validator errors.
- Deviations: `matrix.add` also accepts `"toggle"` (one tap adds or removes a row, with Undo); calendar `nav` is on by default
  and it has `add: true` (opens the add sheet for the picked day); board shows an "Other" column for unknown values and moves
  with prev/next buttons through `moveBoardCard` (an internal UPDATE; the spec `update` action is stage 2); heatmap/sparkline
  `scope` also takes `"parent"`; matrix limits 7 columns x 12 rows, scrolls sideways inside its own box (min cell 60px) with a
  sticky row header, so a 7-day matrix scrolls a little at 390px; heatmap uses divs, ink-toned.
- Tests: `times` (5), `data-shapes` (17), `toolkit-data` validator/lint (33), `render-data` against sql.js (9), plus the
  showcase fixtures (habits, job hunt, timetable, plans, trends) validated and lint-clean in `lint-toolkit.test.mjs`.
  e2e `tests/e2e/toolkit-b.spec.mjs` (10: five showcases, light and dark). Unit total 1722, all green; golden regression green.
- Fix found in the screenshots: matrix row headers wrapped letter by letter and cells broke words ("Math/s"); row headers are now
  nowrap and cells have a 3.75rem minimum.
- Not in this stage (stage 2): `update` action, backlinks, sheets, chart goal/projection, derived values, sort-by-value.

## PR B stage 2 log (0.15.0: behaviour pieces)
- Built: `update` action (`target: "row"`, validated against the table, no ref/flow columns, write access; undo toast "Updated"
  through `restoreRowValues`); `backlinks` element (in a template, newest first, `limit` 1-20 default 5, "+N more", `empty` text,
  default template of the first text column); screens with `present: "sheet"` (stack entries, close by button, backdrop and
  Escape, focus on open, a form `then` closes the sheet first); line-chart `goal` and `projection` (goal line, dashed projection,
  plain-words sentence under the chart); derived values `ratio`, `left`, `next_due`, `days_left`, `projection` (pure maths in
  new `js/derived.js`, in `sw.js` FILES; UTC dates; no value instead of NaN or Infinity); sort by value `sort: {by, dir}`
  (empty values last, ties keep row order).
- Design fixes: matrix grid is `minmax(0,1fr)` columns so 7 columns fit 390px with no sideways scroll; heatmap and calendar use
  the app accent at 4 stepped opacities over a faint neutral empty cell (dark mode: stronger is brighter); apps with no look use
  OneBase amber through `--tk-heat-dflt`.
- Lint: sheet with more than 8 blocks, backlinks limit above 10, projection chart limit below 5 (my own additions). All in
  `FEATURES_0_15`, so `addMinVersion` covers them.
- Deviations: `update` only on the enclosing row (no matching-rows target); `backlinks` only inside a template; `goal` and
  `projection` only on ungrouped line charts (donut/area/scatter and bar `stack` not built); matrix cell tap width relaxed to
  36px (height 44) so 7 columns fit, with the e2e check relaxed for `.tk-mx-cell` only; derived values work in toolkit nodes,
  card text and `sort.by`, not in stats items; the sheet has no focus trap beyond focusing the dialog.
- Tests: `derived` (18), `toolkit-stage2` (40; validator, update + undo, backlinks, sheet, derived, sort, goal chart, lint);
  slice4 and toolkit-spec updated for the new file and message. Unit total 1780, all green. e2e `toolkit-b.spec.mjs` 17.
  Screenshots in the session scratchpad `pr-b/`.
- Fixes found in screenshots: timetable cell words broke letter by letter (now nowrap ellipsis, 11px); matrix sticky headers
  showed tinted blocks in looked apps (removed); garden card subtitle showed raw `$row.every` (fixture uses a text child).
- Not done: builder prompt (PR D).

### 2026-12-11: PR B reviewed by the lead
Stages 1 and 2 reviewed: unit 1780 pass, e2e green except the known local-only floating-nav failure, screenshots checked at 390 px in light and dark (matrix fits, heatmap uses the accent, sheet, backlinks and the projection chart draw well). Accepted: matrix cells are 36 px wide (above the 24 px WCAG minimum; 44 px tall), with the width check relaxed only in this PR's own new e2e test.
For the design pass (3d): `days_left` shows "-6" for overdue; show "6 days overdue" instead.
Process note: after a squash merge, base the next PR's worktree on the new `main`, or carry commits over with a cherry-pick (a plain merge conflicts on every file because the squash leaves no shared history).

## PR C log (0.16.0: pager, start+copy, insight, open another app)
- Built: `pager` container (pages addressed by a flat child index through `kidsOf`; page kept in view `filters["page:<addr>"]`;
  scroll-snap, dots with 44px targets, Arrow/Home/End keys); `start` with `copy {from, to, set}` (top-level flow target only;
  one write batch; second Start while open writes nothing and toasts "Already started"; undo deletes only the created rows and
  refuses if anything was added since; capped at 50 rows); `insight` element (`js/render-insight.js`, reuses `runCompare`, needs
  7 paired buckets, day or week buckets, same-interface slots, "Correlation is not cause."); `open: {app}` (`js/open-app.js`,
  owner rule: one writer opens, several use the `created: true` binding, else a chooser sheet, none shows a calm message).
  New files in `sw.js` FILES; `FEATURES_0_16` so `addMinVersion` covers them; lint for pager in pager, pager page over 6 nodes,
  short-range day insight, open of a slot this app writes, start+copy with no source.
- Deviations: bindings of tables created at install carry `created: true` (seeded or older tables lack it, so several writers
  give a chooser); `insight` is a base element (no component); `open {app}` has no spec-id form; e2e `checks()` skips pre-existing
  form inputs and `.nav-back` (under 44px).
- Tests: `toolkit-c` unit (56), unit total 1836 green; e2e `toolkit-c.spec.mjs` 8 (4 showcases, light and dark); full e2e 215 pass,
  only the known floating-nav 344/376 fail. Screenshots in the session scratchpad `pr-c/`.
- Not done: swipe-between-screens nav (later PR), builder prompt (PR D).

### 2026-12-11: PR C reviewed by the lead
Unit 1836 pass, e2e green except the two known local-only floating-nav failures, screenshots checked at 390 px (pager, insight with "correlation is not cause", routine start with Undo, open-app hub). For the design pass (3d): the "no other app fills it" toast covers the hub tiles while it shows. Next: design pass 3d, then PR D.

## PR D log (0.17.0: the builder learns the toolkit)
- Built: `js/components.js`, 12 prebuilt components that expand into toolkit nodes: `stat_tiles`, `hero_number` (only as a
  screen `hero`), `quick_add`, `habit_grid`, `ring_set`, `week_planner`, `month_calendar`, `kanban`, `goal_chart`,
  `detail_header`, `timeline`, `top_bars`. Each has its own validation with plain messages; the stored spec keeps the short
  form and `screensOf` expands it (cached per stored screens array; nodes it does not replace are shared), so the renderer,
  lint, refs and walkers all see the expansion (Review 1 item 6). A problem left in an expansion is reported at the component
  (`Screen "home", block 1 (stat_tiles): item 1: ... Check the stat_tiles parameters.`). Components need `minVersion` 0.17.0
  (`FEATURES_0_17`). The builder applies `addMinVersion` to every model spec before validating (also in repairs and the free
  Haiku edit path), so a missing `minVersion` never costs a repair; `addMinVersion` now also covers 0.5.0, 0.5.1 and 0.7.0.
- Prompt: SYSTEM rewritten as a compact reference (old blocks kept and valid, toolkit, data containers, components) plus design
  principles (shapes now include `dashboard`; answer first; the structure fits the data; header and sheet variety). Worked
  examples moved out of SYSTEM into the new-build request context (`js/examples.js`: habits, gig board, envelope budget, kids
  week, journal with people, morning dashboard, plus the 0.17 Training Log "session" for workout requests); 2 are picked per
  request by keyword with varied defaults, and added only while SYSTEM + context fits the budget. Recipes and the checklist
  point at toolkit pieces.
- Size: SYSTEM 21,492 -> 22,512 chars (budget 26,865 = +25%). Largest new-build prompt (SYSTEM + checklist + recipes, now +
  examples) 25,220 -> 31,010 chars (workout-fresh; budget 31,525 = +25%); the north-star prompts run 27.3K-29.9K.
  `PROMPT_BUDGET` in `js/agent.js`, enforced by `tests/unit/prompt.test.mjs` for every eval prompt.
- Hashes: builder SYSTEM `e39eb98126dfacc889281c53b4719273229feaf3941a755bde1f7c8ce9b71b32` ->
  `44220ca46035f783e7dbe1483c9be5d8b56a46a7c9e18b5b565c9179de04d9a3` (must be added to `ops_config.allowed_prompt_hashes`
  before the app ships; keep the old one). Chat, map and photo prompt hashes unchanged.
- Lint: structure rules (a screen opening with a section of only buttons; two non-sheet screens with the same structure, as a
  hint; on a fresh build only, a home that is the stock stats + button + list). Hints start with "Hint: ", ride along with a
  repair but never cause one (nor the free Haiku -> Sonnet fallback). The log rules (primary button, history, chart) are also
  met by a form or an adding matrix/calendar; a calendar, matrix, board, heatmap or long collection; a sparkline, heatmap or
  heat calendar.
- Eval (not run; needs Shaz's cost OK): `schema` for my-day in `tests/eval/prompts.mjs` (passed on by `run.mjs`);
  `typeSetSignature` (order-free home layout: tabs, header and the set of node types) and `typeSetLayouts` in the scorer.
- Deviations: `habit_grid` takes one ticks table with a choice column (`slot, habit, col, weeks`) instead of habits + log
  tables, with a streak per habit via `where`; `quick_add` is 1-3 fields in a stacked form (date fields allowed) and adds
  `scope`/`then`; `ring_set` adds `name`, `date`, `period`, `columns`, `rowOpen`; `week_planner` adds `show`; `top_bars` has no
  `n` (the chart shows its top 12); `detail_header` is a `scope: "row"` collection; `timeline` has no rule line; `hero_number`
  only in a screen's `hero`; `photo_gallery` waits for photos; `insight` stays a base element; 7 examples (the 6 varied ones
  plus the session Training Log, which workout requests and an existing test rely on); examples live in the request, not SYSTEM.
- Tests: new `components.test.mjs` (32), `prompt.test.mjs` (22), `lint-structure.test.mjs` (12), 5 more in
  `eval-score.test.mjs`; unit total 1907 green. e2e 215 pass, 8 skipped (existing), only the known floating-nav 344/376 fail.
- Existing tests changed: version tests (slice4, slice4c) for 0.17.0 and the two new files in `sw.js`; `agent.test.mjs`: the
  SYSTEM size cap (21,500) is now `PROMPT_BUDGET.system`; "its worked example is a valid spec" now checks the examples in a
  new-build request (SYSTEM has none); "the card-style Training Log lints clean" now checks the 0.17 session example
  (answer-first home, same needs and active screen, `minVersion` 0.17.0, lints clean as a build).
- Not done: real-model eval (pending Shaz's cost OK); allow-listing the new hash, deploy and merge (lead/Shaz).

### 2026-12-11: PR D reviewed by the lead; hash allow-listed
Unit 1907 pass, e2e green except the known local-only floating-nav failures. Reviewed the three changed `agent.test.mjs` tests (they follow the examples moving from SYSTEM into the request; none weakened) and the seven examples (habit grid, board, hero budget, week calendar, journal with backlinks, pager dashboard, workout session: all different shapes). New builder hash `44220ca4…d9a3` added to `ops_config.allowed_prompt_hashes` before merge (old hashes kept; 10 entries). Design pass 3d is on its own branch, held for Shaz's look approval. Step 5 (after-run eval, four-arm test, gallery rebuild) waits for Shaz's cost OK.
## Design pass 3d log (no version bump; the lead bumps when it ships)

Branch `claude/toolkit-3d`, based on 0.16.0. Screenshots (390 px, light and dark, 2x) are in the session scratchpad
`.../scratchpad/3d/`: `before/` and `after/` (same names: every toolkit showcase `tk-*`, the hub, and every gallery and
sample app `app-*`, 40 each), a before | after (light) | before | after (dark) sheet per app in `sheets/<name>.png`, and
`sheets/overview.png` (before light | after light | after dark for all 40). The gallery script is `gallery-shots.mjs`
(installs every catalog and gallery spec with four sample rows per table); `tests/_shots/shots.mjs` gained `SHOT_H`.

- **Spacing onto tokens.** Rows, cards, `.block`, block titles, stats, the home grid, `.empty`, `.item-open`, `.form-foot`
  and buttons now use `--sp-*`: block gap 18 to `--sp-xl` (24), row padding 11/14 to `--sp-md`/`--sp-lg` (12/16, min height
  46 to 48), card pad 14 to `--sp-lg` (16), stat pad 12/12/10 to `--sp-md`, grid gap 10 to `--sp-md`, stats gap 8 to
  `--sp-sm`, card radius 14 to `--r-lg` (same). The scale values themselves did not change (4/8/12/16/24).
- **Type scale.** New `--fs-micro` 11, `--fs-caption` 13, `--fs-small` 14, `--fs-body` 16, `--fs-lead` 18, `--fs-title` 20,
  `--fs-number` 28, `--fs-display` 32; the `--t-*` roles now use them (values unchanged). 223 `font-size` declarations moved
  onto them (10 to 11.5 to micro; 12 to 13.5 to caption; 14 and 14.5 to small; 15 to 16.5 to body; 17 to 19 to lead; 20 to
  title). Stat values 26 to `--fs-number` (28, weight 400 to 500), 18 when three or more sit across so "$161.00" fits.
  Left as is: display figures 30 to 36, icon glyphs, SVG chart labels. Weight 700 is gone from the CSS (600).
- **Form fields.** Inputs and selects were about 30 to 40 px tall; now `--tk-tap` (44) and the row is the input
  (`.field` has no vertical padding); the form footer button is 44.
- **Fixes.** `days_left` reads "6 days overdue" (red, `--fs-lead`), "1 day overdue" and "due today" (the number element
  drops its `unit` for these; `raw` stays signed so sorting and tones work). The plain toast moved from the top (it covered
  the hub tiles) to the bottom, 72 px above the nav clearance so it also clears the resume and active bars. Horizontal bands
  directly under a block (scroller, board columns) bleed to the screen edge instead of being cut inside the 20 px gutter.
  In dark mode a card lifts `--sunk` a step (chips and backlinks were black holes). No horizontal page scroll in any shot
  (the script flags `scrollWidth` above 390; none flagged).
- **Golden render test.** Unchanged: no markup or class changes for old blocks (only CSS). New markup only for the days_left
  phrase (`tk-phrase`, `tk-phrase-late` on a number whose value is a phrase).
- **Tests.** Unit 1837 pass (+1: days_left words). e2e: toolkit-b garden test now reads "N days overdue" (signed helper), one
  new toolkit-b test (old form block inputs 44 px, light and dark), toolkit-c `checks()` no longer skips form inputs; full run
  217+ pass, only the known local-only floating-nav 344 and 376 fail.
- **Not done.** `.btn.small` (34 px) and the look chips (36 px) keep their size; tap-size for them is a later call. Timetable
  cell words still truncate at 390 px (mobile limit). Old mono block titles (`RECENT`) and toolkit section titles are two
  heading voices by design; Shaz to say if they should merge.

### 0.18.0 stage 1 log

Stage 1 of PR 0.18.0: the renderer, validator and builder-plumbing bugs the 0.17 review found (`docs/toolkit-v2/after-review.md`
"Ranked fixes" 1, 4, 5, 6, 7, 8, 9). Fixes 2, 3, 10, 11 and 12 are other stages. No version bump. Branch `claude/v18-fixes`.

- **Fix 1 (date in the request).** `todayLine(now)` in `js/agent.js` ("Today is Fri 11 Dec 2026 (2026-12-11). Use it for any
  date: ...") leads the context of every new-build and edit request, in the user message after nothing else, never in SYSTEM,
  so the cached system prompt is unchanged by it. `askModel` takes an optional `now` for tests.
- **Fix 4 (layout).** `styles.css`: `.tk-row` aligns items to the centre (no stretched button); `.tk-row > .tk-w-fit` is
  `flex: 0 1 auto; max-width: 45%` (it may shrink); a text stack in a row (`.tk-cell-stack`, or a stack that is a direct child)
  keeps at least 96 px; the 3-column grid drops to 2 under 300 px (was 359 px), so three stat tiles share a row on a 390 px
  phone. A number tile in a grid scales a long figure ("$3,200.00", 5 or more characters) to its width with a container query
  (`--tk-chars`), because three currency tiles do not fit at 28 px. Number units are singular for exactly one
  (`unitFor`: "1 day", "1 rep", ...).
- **Fix 5 (words beside the number).** `days_left` overdue and today are drawn as a number plus a caption-size phrase:
  "12" + "days overdue" (red), or just "due today"; `text` stays the whole phrase for plain-text uses (badge, subtitle). New
  row value `{"calc":"days_since","from":VALUE}` (short name `"ago"`): "12 days ago", "1 day ago", "today", a future date reads
  "N days to go". The older stats calc `{"calc":"days_since","of","col"}` (days since the newest row) is unchanged: it has no
  `from`. Validated in `js/toolkit.js` (`from` must be a date or date column). **The reference line for `days_since` is in the
  builder SYSTEM prompt (`js/agent.js`, VALUE list), so the SYSTEM hash changes** (see below).
- **Fix 6 (validator).** `js/spec.js`: a stats item takes only `label, agg, col` (or the day-calc keys); card, line, toggle,
  stepper, action, timer, progress and collection nodes take only their own keys plus the shared attributes, and the error
  names the key and lists the allowed ones ("a stats item has no "where" (where, range and scope go on the stats block...)").
  Components already rejected unknown keys, items included. `quick_add` leaves out the slot's only date or datetime column:
  the expansion adds `stamp: [col]` to the form, and `submitForm` writes now (`YYYY-MM-DD` for a date, the minute stamp for a
  datetime). `stamp` is a new form key, validated (date or datetime column, not already a field).
- **Fix 7 (text with a token; repairs).** A text with a token inside ("$row.reps reps", "Day $row.day") validates (each token
  is checked on its own) and draws with the value filled in (nothing when every token is empty). The repair loop in
  `askModel` is bounded by `MAX_REPAIRS = 2`: the first repair runs for hard errors or quality problems, the second only while
  a hard error remains. Free edits keep Haiku, then Sonnet with the same two repairs (4 requests at most).
- **Fix 8 (matrix).** Cell text wraps to 2 lines at 10 px before it is cut (`-webkit-line-clamp: 2`); an empty `add: true`
  cell draws "+" only in today's column or row (elsewhere it is still a tap target, drawn quiet; with no today column, every
  "+" stays, quiet); a seven-day axis drops Saturday and Sunday when no row sits there (not on a `toggle` grid, so past habit
  days can still be ticked); an hour axis shrinks to the hours that hold rows, plus one spare hour when cells can be added
  (`visiblePositions` in `js/data-shapes.js`). With five or fewer columns the row header gets 4.5 rem ("Breakfast" in full).
- **Fix 9 (rings).** `ring` takes `center`, a figure drawn in the middle instead of its value. `ring_set` expands to a ring
  with `center` = the `left` calc and `unit: "left"`, and no second "Left" line under it (said once); the arc still fills with
  what is spent. The collection sorts by `left` ascending, least left first.
- **Spec bug fixed in the gallery.** `gen-wedding-guests` had a `where` inside a stats item (the "Coming" figure counted
  everyone). It is now its own stats block with the `where`. The golden render fixture changed for that one screen only
  (`gen-wedding-guests/home`).
- **Review specs (docs/toolkit-v2/after-specs, baseline-specs) and `js/examples.js`.** All validate except
  `after-specs/meal-week.json` (its stats item `where`; that is the bug itself). The failed `routines.json` build now passes.
- **Builder prompt hash.** SYSTEM changed by one reference line (`days_since`), so the hash is now
  `5f5496924ae263b535790c0c58dc1052097b9bb1d806d42d6b6684260a1a0310` (was `44220ca4...`). It must be added to
  `ops_config.allowed_prompt_hashes` before 0.18.0 ships; keep the old hash.
- **Tests.** `tests/unit/v18-stage1.test.mjs` (30 tests: today line, repair bound, token text, days_since and phrases, unknown
  keys over every review spec and example, quick_add stamp, matrix visibility and "+", ring centre and order);
  `tests/e2e/v18-stage1.spec.mjs` (390 px, light and dark: Job Hunt follow-up row text and 3 tiles on one row, days ago caption,
  budget rings, meal matrix). Unit 1938 pass (was 1908, +30); e2e 225 pass, only the known local-only floating-nav 344 and 376 fail. Updated for the new behaviour: the toolkit-b garden e2e (reads the number and its caption together), two repair-count tests in `tests/unit/agent.test.mjs`, the ring_set
  expansion test in `tests/unit/components.test.mjs`, the golden render fixture.
- **Not done here.** The "add sections closed by default" part of fix 9 (budget example, fix 3's area). Fixes 2, 3, 10 to 12.

### 0.18.0 stage 2 log

Stage 2 of PR 0.18.0: lint for the "every app must" requirements and the validator's toolkit tier by model (scope 2 and
3 above). No version bump; no change to the builder SYSTEM prompt or `js/examples.js` (stage 3). Branch `claude/v18-fixes`.

- **Requirement checks.** `lintRequirements(spec)` in `js/lint.js`: 2, 3, 4, 6, 7, 9, 11 and 12, for every app shape, with an
  id, a severity and a repair hint each (table and limits: `docs/build-instructions.md` "Requirement checks").
  `requirementErrors(spec)` gives the error messages; `requirementReport(spec)` the per-requirement pass/fail/na list for the
  eval (shape documented there). `lintSpec` itself is unchanged, so its callers and tests see what they saw before.
- **Severities, tuned on the saved specs** so no good app gets an error: over baseline-specs (10), js/examples.js (7), the
  gallery, scripted sessions and the Training Log (43 more) there are 0 errors. The after-specs (9 with a spec) get 2, the
  two the review found: Budget's income is never listed (`req3_seen`) and Weight shows the current weight twice
  (`req11_same_figure`). Warnings over baseline / after / examples: `req3_delete` 2 / 11 / 8, `req3_edit` 1 / 4 / 4,
  `req9_period` 3 / 3 / 0, `req9_unit` 0 / 0 / 1 (dashboard's water ring), `req6_empty` 0 / 1 / 1 (Gigs board),
  `req7_no_date` 1 / 0 / 0 (old budget's expense form), `req12_long` 0 / 1 / 0 (habit squares, ~3.1 screens),
  `req11_add_paths_grid` 0 / 1 / 0 (timetable).
- **Why `req3_delete` and `req3_edit` are warnings for now:** every example but the session uses `"access": "write"`, which
  can't delete, and the budget, week and journal examples have tables with no edit path. Stage 3 rewrites the examples;
  then `req3_delete` and `req3_edit` can become errors. The hint names the fix and the access levels (read shows, write adds
  and edits, delete also deletes).
- **Repair loop.** `askModel` adds the requirement errors to the lint problems (the first repair, `MAX_REPAIRS` unchanged);
  an edit is only held to errors it adds. The free Haiku edit guard (`js/edit-guard.js guardEdit`) also falls back to Sonnet
  on a new requirement error or a new out-of-tier piece.
- **Tiers.** `validateSpec(spec, { tier, keep })`; `tierOfModel` in `js/agent.js` maps the model that builds (the free
  model, the pinned Sonnet fallback or the own-key pick). Haiku: original blocks, search, calculator, the card pieces and
  prebuilt components; Sonnet: + simple base pieces; Opus: everything. Without a tier nothing changes.
- **Known effect until stage 3:** the SYSTEM prompt and examples still teach every piece to every model, and free new
  builds run on Sonnet. A Sonnet build that uses matrix, board, calendar, heatmap, sparkline, pager, insight or backlinks
  now gets a validation error and a repair. Stage 3's per-tier instructions remove the cause; ship stages 2 and 3 together.
- **Tests.** `tests/unit/v18-stage2.test.mjs` (53: pass and fail cases per check, the report shape, no errors over the saved
  good apps, the tier gate per tier, keep, the builder repairs for a tier error and a requirement error, warnings never
  repaired, the edit guard). Fixtures in `tests/unit/agent.test.mjs` and `v18-stage1.test.mjs` that were "clean" specs got a
  list with edit (Mileage) and a figure on home (the multi-screen Mileage), so they still meet every requirement; no
  assertion was loosened. Unit 1991 pass (was 1938).
- **SYSTEM hash** unchanged: `5f5496924ae263b535790c0c58dc1052097b9bb1d806d42d6b6684260a1a0310`.

### 0.18.0 stage 3 log

Stage 3 of PR 0.18.0: the builder's instructions and examples rewritten so every model builds apps that meet the 12
requirements, with a prompt per toolkit tier. The look stays the builder's choice (no fixed frame). No version bump.
Branch `claude/v18-fixes`.

- **Instructions** (`js/agent.js` `builderSystem(tier)`, `SYSTEMS`, `systemFor`; `SYSTEM` = the Opus one). The 12
  requirements open every tier's prompt as plain rules ("what the person gets, not how it looks"). Removed: "Vary the rest:
  header compact for tools, hero for one figure, none for a dashboard", "one screen is often right", "Home's one primary
  button sits in the coloured header" (the contradiction), "with 3 or more destinations use tabs ... link buttons on home"
  (now requirement 4: two or more places besides home get tabs), "one screen is fine", "nothing else needed", "no tabs",
  and lines the validator or lint enforce and the model doesn't need first time (`minVersion`, which `addMinVersion` adds;
  one primary per screen; every list sorted; 2 filters per screen; 2 big calculator outputs). Headers are described as
  choices (band with the date, title and primary button; hero; compact; none for Sonnet and Opus). Added: grids only when
  rows sit on days, times or options and never the whole home; `"delete"` access with an edit list for tables the person
  manages (requirement 3); `days_since` for "N days ago" in the VALUE line; form `stamp`; kanban `empty`.
- **Per tier, one source.** Base piece lines (`PIECE_DOCS`) and the "structure the data has" hints (`STRUCTURES`) are left
  out of a tier's prompt exactly when `js/spec.js` `tierRefuses(tier)` refuses the piece. Haiku: original blocks, card
  pieces, components; no header `none`; a line to keep an edited app's pieces. Sonnet: + simple pieces. Opus: everything.
  `post()` picks the prompt from the model that runs (`tierOfModel`): own-key pick, free new build (Sonnet), free edit
  (Haiku) and the Sonnet fallback. `buildContext(text, tier)` and `formatRecipes(recipes, tier)` follow the same tier; the
  stock-home lint hint names only the tier's pieces (`lintSpec(spec, { tier })`).
- **Sizes and hashes** (chars, ~tokens = chars/4; old single SYSTEM 22,641):

  | Tier | Chars | ~Tokens | Hash |
  |---|---|---|---|
  | Haiku | 19,968 | 4,992 | `ca2f40f47d7ac3f1750b67b7ae3b707c306a0bd532c1292e3d35138b196c90a2` |
  | Sonnet | 21,373 | 5,343 | `84e5eabf01f9f551abc90106bc5a06424b2154b89a80cd67e1e91feb1b5602e7` |
  | Opus | 22,888 | 5,722 | `6887ed3e6f21801baac26849ca33ebe41269099baa12c9c78335e2e2047c0839` |

  Builder kinds `new` and `edit` use the same prompt per tier. All three hashes must be added to
  `ops_config.allowed_prompt_hashes` before the app ships (keep the old ones). Chat, map and photo prompts unchanged
  (`3ee63000…`, `0c56ba3d…`, `c447da37…`). `tests/eval/prompt-hash.mjs` prints all three (`--tier <t>` for one).
- **Examples** (`js/examples.js`): habits, board, budget, weight (new), calculator (new), week, journal, dashboard,
  session; week, journal, dashboard and session have lite versions (week_planner instead of matrix, a people list instead
  of backlinks, a grid of tiles instead of a pager, recent workouts instead of a heatmap). Each meets every requirement
  (`requirementReport` has no finding), uses `"delete"` or `"read"`, validates in every tier it is shown to (`tier` = the
  lowest that accepts it; `examplesFor(tier)` gives each tier the most capable version), and is labelled an illustration.
  Looks: band x5 (one with New job in it, one with Write), hero x2, compact x1 (calculator), none x1 (Opus dashboard); tabs
  on 7; single screens for the calculator and dashboard; main actions in the header, an inline quick_add, a grid tap, a ring
  tap and Start. Two per request as before; if the best example only fits the budget beside one domain note, the second
  note is dropped, and a picked example that doesn't fit is replaced by the next best (Opus workout requests now get the
  session example; before, only one example fitted there too).
- **Severity.** `req3_edit` is now an error. `req3_delete` stays a warning: as an error it would flag 10 of 16 gallery apps
  and 3 of 10 baseline specs (`"access": "write"`). With `req3_edit` as an error the saved apps show one real miss
  (baseline habit-squares: habits can't be fixed) and 4 more after-spec errors (budget income and categories, meal-week
  meals, timetable classes). The scripted Mileage demo's All trips list got `edit: true`.
- **Tests.** New `tests/unit/v18-stage3.test.mjs` (35: one prompt per tier, sizes, hashes, the 12 requirements in order
  near the top, no forbidden phrases, no MUST/NEVER, each tier names only its pieces, no date in any prompt, examples meet
  every requirement and pass their tiers' gates, varied looks, recipes per tier, stock-home hint per tier, severities,
  kanban `empty`, the request path per model). Updated to the new intent: `prompt.test.mjs` (budgets and examples per tier,
  the 13 example ids, labelled illustrations), `agent.test.mjs` (tabs per requirement 4; `minVersion` no longer taught),
  `v18-stage2.test.mjs` (req3_edit errors on habit-squares and the after-specs; the budget example has tabs now),
  `components.test.mjs` (kanban takes `empty`). Unit 2028 pass (was 1993 at the start of this stage); e2e 225 pass, only the
  known local-only floating-nav 344 and 376 fail.
- **Not done.** Real-model eval of the new prompts (needs Shaz's cost OK); allow-listing the three hashes; the Notion
  handoff (the lead). Haiku's prompt is 13% shorter than Opus's; it keeps the full card-piece reference because Haiku
  makes the free edits of apps that use them.

### 0.18.0 stage 4 log (eval: realistic data, scored per requirement)

Tooling only: no app code under `js/` changed, no version bump, no model called. Branch `claude/v18-eval`.

- **Realistic seeds** (`tests/eval/seeds.mjs`). Ported from the review's `seeds.mjs`: rows for each of the ten north-star
  prompts, with dates relative to a fixed "today" (default 2026-12-11; `--today` changes it) so a re-run gives the same
  shots. Each seed is written against logical tables (a sleep log has a night, hours and a quality) and mapped onto the
  columns the build actually has: first by name (`night`, `slept_on`, `day`), then by label, then by part of the name,
  then, for dates, numbers and yes/no values, by kind. A column the seed does not know stays empty (unticked boxes 0); a
  seed field with no column is dropped; a table the seed does not know gets the old generic sample rows (`source:
  generic`). Refs resolve by label (a spend in "Groceries") or by row. Budget spends stay inside the month of "today".
  The page clock is fixed with `page.clock.setFixedTime`, so "this week" and "days left" read the same on every run.
- **Every screen** (`tests/eval/shots.mjs`). Per app, at 390 x 844: home, the screens one tap from home, every tab and
  the screens one tap from each tab (pushed screens and the sheets the main action opens), the first row's detail, the
  first empty matrix cell, the first row's edit sheet; then home again with no rows. Each frame is also measured in the
  page (sideways scroll, cut-off, squeezed and spilling text, controls under 44 px, where the main action sits, how tall
  home is, the empty texts, the tab bar). One contact sheet per app (JPG) and one overview (first open | with rows for
  every app) are composed in a Playwright page, so no Python or image library is added. The server is checked before each
  app and restarted once if it died (a run lost seven shots to a dead server before this).
- **Per-requirement scoring** (`tests/eval/reqs-lib.mjs`, pure and unit-tested; `score.mjs` writes `reqs-<label>.md`
  and `.json`). Each valid app gets pass, fail, judge, n/a or skip for requirements 1 to 12; the run gets a pass rate per
  requirement and per app. Automatic: 2, 3, 4, 6, 7, 8, 9, 11, 12. Judge (the report lists the shot and, for 10, the
  builder's gaps): 1, 5, 10. How each is checked, and which checks are weak, is in `docs/toolkit-v2.md` "Scoring a run".
- **Compare** (`tests/eval/compare.mjs`). Two or more runs side by side: pass rate per requirement, valid counts and the
  change for two groups. Runs can be named (`name=folder`), repeated (`a,b` or folders ending `run1`, `run2`) or grouped
  by the model saved with `--model`; repeats show the mean and (min-max), and a change inside the spread is marked `~`.
- **Saved specs scored** (`docs/toolkit-v2/baseline-reqs.md`, `after-reqs.md`, with `.json`). Sheets and frames are in the
  session scratchpad `v18/stage4/{baseline,after}/shots/`, not the repo. Pass rates (pass / (pass + fail), 10 baseline
  apps, 9 valid after apps, one run each, so no spread is known):

  | # | Requirement | Baseline | After |
  | --- | --- | --- | --- |
  | 2 | Main action, one tap | 100% | 89% |
  | 3 | Full loop | 70% | 13% |
  | 4 | Never lost | 100% | 89% |
  | 6 | Useful first open | 30% | 17% |
  | 7 | Fast entry | 90% | 86% |
  | 8 | Readable on a phone | 10% | 44% |
  | 9 | Numbers you can trust | 90% | 100% |
  | 11 | No duplicates | 100% | 78% |
  | 12 | Home length | 100% | 100% |
  | | All automatic checks | 77% | 71% |

  What the numbers say: the new builds lost the full loop (7 of the 8 apps that write fail it: most ask for `write`
  access, which cannot delete, and several have no edit list; the baseline's history lists gave edit and delete), the first open (empty texts do not
  say what to do), and two of them the tab bar and the main action's place (weight-goal, budget-left). They gained on
  phone legibility (fewer cut-off and tiny controls) and on figure units. The "same figure twice" and "two ways to add"
  checks catch weight-goal (Now and Current weight) and timetable (matrix and an Add button).
- **Weak or noisy checks.** 8: strict 44 px fails every 7-column grid (39 px wide cells) and one grid dominates the
  count; filter chips (34 px high) fail in the baseline. 6: "says what to do" is a verb list, so "No plants yet" fails
  and "Add your first one" passes; read-only apps cannot offer an action. 9 and 11 read the spec, not the data, and "a
  noun label counts as a unit" is generous. 2: position uses the first control found, not necessarily the main one. 4:
  "destination" is a heuristic (not a sheet, not a row detail, not an entry-only page). 7: only the row's own date.
- **Not done / needs app support.** Requirement 5 (confirm and undo) is judged, not measured: the renderer toasts and
  offers undo, but a script would have to perform a write and a delete on each app. Requirement 9's "matches the data"
  and 1's "answers the question" stay with the judge. "Reachable from home in one tap" for the main action is checked
  structurally (a primary control into an entry screen), not by tapping it. A stable `data-main-action` marker on the
  main control would make 2 and 6 exact; that is app code, so it is left for the lead.
- **Tests.** `tests/unit/eval-reqs.test.mjs` adds 38 (1946 unit tests in all, from 1908): each spec check on small
  specs and on the saved ones, each screen check on synthetic measurements, seeds (reproducible, date-relative,
  alias and kind mapping, graceful skips, refs, month bounds), the summary and report, the comparison and its spread, the
  CLI options. None needs a browser or network.

### 0.18.0 polish log

Renderer and validator fixes from the Haiku/Sonnet/Opus comparison run (`docs/toolkit-v2/v18-run.md`). Builder system prompts are unchanged
(hashes haiku ca2f40f4, sonnet 84e5eabf, opus 6887ed3e). Re-scored with the saved specs, no model call: sonnet-run1 requirement 8 20% to 100%, all
automatic checks 80% to 90%; haiku-run1 requirement 8 20% to 100%, all checks 75% to 86%.

- **Rows (`.tline`).** Title over subtitle, one line each with an ellipsis; the days or value figure in its own centred column; the controls
  after it, dropping to a second line when the text would get under 72 px (haiku-run1 job-hunt). `.item-value` and `.tcard-value` use the app font, not mono.
- **Figures.** Every number tile outside a row (card stack, grid cell, section, hero) fits its figure to its width and never wraps
  (`.tk-number[style*="--tk-chars"]`, container query, per-size maximum). Currency text is `$136.00` everywhere; a negative is `-$8.00` (was `$-8.00`).
- **Table names.** No "Writes to" or "Saves to" beside a form button, none in the add and edit sheet headers (toasts keep "Saved to").
- **Validator.** A number or stat_tiles unit may be 1 to 16 characters (`UNIT_MAX`), cut with an ellipsis. `insight` and `sparkline` take an optional `empty`
  (an insight keeps its own "Not enough yet" sentence otherwise); a sparkline `range` may be a bare period word (`"last30"`). The saved opus-run1
  coffee-sleep spec now validates with no errors. haiku-run2 meal-week no longer fails on units but would still fail on two other hard errors:
  a boolean column `default: false` and a collection `limit` over 50.
- **Board.** The next column peeks in and the scrolling edge fades (scroll-driven mask, left once scrolled, none at the end; browsers without it keep the peek).
- **Plain words.** "Ranking rule / Edit ranking rule / Nothing matches this rule" are now "Showing ... up to N", "Change" and "Nothing here yet."; the banned-word
  lint and the empty-text fallback are described in `docs/build-instructions.md`.
- **Tap targets.** Filter chips, segmented controls, switches and compact rows reach 44 px (padding; chips and switches draw their pill in `::before`).
  The req-8 grid exemption is in `docs/build-instructions.md`.
- **Tests.** `tests/unit/v18-polish.test.mjs` (validator, fit CSS and markup, money, plain words, banned words, req-8 exemption),
  `tests/e2e/v18-polish.spec.mjs` (390 px, light and dark: row layout, money tile fit, no table name, board fade), golden render fixture regenerated
  (only the removed hints and the new ranking-bar words changed). Unit 2088.
- **Not done.** Matrix cells narrower than 44 px stay (exempt in the eval only); "larger tap path" is not machine-checked.


### 0.18.1 marketplace and starters

Shaz's call: half the point of the Marketplace is to keep the apps we used to validate, so the Marketplace now shows the 0.18 Sonnet
apps, and the three apps a fresh install starts with are rebuilt by the same builder.

- **Marketplace = the ten 0.18 Sonnet apps.** `js/gallery.js` (still generated, not hand-edited) is rebuilt with
  `node --import ./tests/setup.mjs tests/eval/publish.mjs --from docs/toolkit-v2/v18-specs/sonnet-run1,docs/toolkit-v2/v18-specs/sonnet-run2 --version 0.18.0 --date 2026-12-11`.
  For each app the run with fewer failing requirement checks (then fewer lint notes) wins; a tie goes to run 1. Chosen: run 2 for
  coffee-sleep (run 1 failed requirement 9) and routines (one lint note against two); run 1 for the other eight. Each entry carries the
  prompt and reply that made it and `run: { date: '2026-12-11', version: '0.18.0', model: 'claude-sonnet-5-5' }`.
- **Old versions gone from the list.** The 0.5.1-era gallery entries and the hand-written `training` and `workout-cards` are no longer in
  `CATALOG`. The old specs are kept only as frozen test fixtures (`tests/fixtures/old-gallery.mjs`, `tests/fixtures/legacy-specs.mjs`, and the
  `trainingLog`, `workoutCards`, `bowlingScorer`, `sportsStats`, `expenseLog` exports of `js/seed.js`) so the "old specs render and validate
  exactly as before" tests keep their meaning; the render golden file only gained screens (the 72 old ones are byte-identical).
- **Installed apps stay.** Nothing is migrated or removed on a device. An app installed from a key that is no longer listed is treated as the
  person's own app (the origin lookup falls back to `built`); the Marketplace simply no longer shows that key.
- **New starters.** `bowling` (Bowling Log), `stats` (Sports Stats) and `expenses` (Spend Log) were built with the real in-app agent on
  Sonnet through the free server (3 builds plus 1 retry, about 14 cents), each given only its own existing table (`games` or
  `expenses`) as schema, the way the app sends it. They are saved in `docs/toolkit-v2/v18-specs/starters/` and turned into `js/starters.js`
  (generated) by `tests/eval/publish-starters.mjs`, which refuses a spec whose slot or columns do not match the table `seed()` creates.
  No hand mapping was needed. The first Sports Stats build was a second Bowling Log that writes games, so it was rebuilt once with the
  prompt "...My games are already logged in another app, so this one only shows them. Call it Sports Stats." (read-only, `access: "read"`).
  Only fresh installs get them; `seed()` runs once and there is no migration.
- **Two fixes in our code that the new starters showed.** The offline "example edit" chips pushed a chart into a drawn copy of an app built
  from components, so the edit said it worked and changed nothing; the chart edit now writes into the saved blocks, an edit is only offered when
  it really changes the spec, and "Add a notes field" is not offered for a form a component draws. The Marketplace line for an app with
  several tables says how many tables instead of listing every column kind, and "Reads & writes" is shown for delete access too.
- **Tests.** Unit 2128 (new `tests/unit/v18-gallery.test.mjs`); e2e updated for the new starter names (Bowling Log, Spend Log) and for
  apps drawn from `screens`; the tests that installed the old Marketplace Training Log now install the Sonnet one (`gen-routines`).
  `publish.mjs --from` and `publish-starters.mjs` are the two ways `js/gallery.js` and `js/starters.js` are made.
