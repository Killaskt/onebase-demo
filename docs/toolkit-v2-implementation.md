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
| 2 | Final lists and exact spec shapes (`docs/toolkit-v2-spec.md`) | Shaz approves |
| 3a | PR A, 0.14.0, foundations: shared attributes, `stack` `row` `grid` `section` `scroller`, `collection.layout`, elements `text` `number` `badge` `icon` `ring` `divider` `spacer`, VALUE grammar (table aggregates + `trend`), screen `header`, minVersion gating, lint basics | Shaz merges |
| 3b | PR B, 0.15.0, data structures: `matrix` `board` `calendar` `heatmap` `sparkline`, `time` + `weekday` kinds, `update` action, sheet screens, chart `goal` / `projection` / new kinds, `left` `next_due` `days_left` `projection` `ratio` | Shaz merges |
| 3c | PR C, 0.16.0: photos (if kept), `pager`, `copy` on start, `insight`, `open` app | Shaz merges |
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

## Deviations from the spec

None yet.

## Eval results

| Run | Date | Model | Valid | Lint-clean | Distinct home layouts | Shared tab sets | Ideal match (avg 0-3) | Cost | Report |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| legacy gallery (no model) | — | — | — | — | (pending) | (pending) | — | 0 | (pending) |
| baseline | 2026-12-11 | Sonnet | (pending) | | | | | | |
