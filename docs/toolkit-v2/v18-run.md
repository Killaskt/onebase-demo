# Toolkit v2: 0.18.0 comparison run (Haiku, Sonnet, Opus)

Date 2026-12-11 (scorer clock fixed to that day, light theme, 390 px Pixel 7 shots). No model was called to score;
this scores the saved specs only. Server: `tests/serve.mjs` on ports 8861 to 8866.

## Setup

- Builder 0.18.0, the ten north-star prompts (`tests/eval/prompts.mjs`), two runs per model: Haiku, Sonnet, Opus.
- Scorer per run: `score.mjs --dir <run> --prompts north --shots --seed realistic --today 2026-12-11 --model <m> --label <m>-runN`
  (realistic seeds, every-screen shots, per-requirement scoring), then `compare.mjs` over the groups.
- Specs: `docs/toolkit-v2/v18-specs/<model>-run<n>/`. Earlier runs for comparison: `baseline-specs/` (old builder, Sonnet) and
  `after-specs/` (0.17, Sonnet), scored the same way (`baseline-reqs.md`, `after-reqs.md`).
- Haiku routines were built in a separate pass; the saved `routines.json` of each Haiku run is that pass and its cost is
  included below.
- **Opus run 1 routines: not run** (rate-limited by our own eval limits; call 20 returned 429). It is counted as "not run", not as
  a failure, so opus-run1 has 8 valid apps of 10 (1 failed, 1 not run) and its rates cover those 8.
- Two genuine build failures: **haiku-run2 meal-week** ("stat_tiles item 1 unit must be text of 1 to 8 characters") and
  **opus-run1 coffee-sleep** (`insight has no "empty"`).

### Cost (from `*-usage.json`, free-tier server accounting)

| Model | Run 1 | Run 2 | Total | Calls (run1 / run2) |
| --- | --- | --- | --- | --- |
| Haiku | $0.074 (0.0606 + routines 0.0134) | $0.080 (0.0644 + routines 0.0159) | $0.154 | 19+2 / 21+3 |
| Sonnet | $0.774 | $0.750 | $1.524 | 17 / 16 |
| Opus | $2.263 (one 429, routines not built) | $2.370 | $4.633 | 20 / 20 |

About $0.07 (Haiku), $0.76 (Sonnet) and $2.3 (Opus) per run of ten apps.

## Headline

| Group | Valid of 10 | All automatic checks | Home layouts (score.mjs) | Lint findings | Apps with cut or squeezed text | Screens scrolling sideways |
| --- | --- | --- | --- | --- | --- | --- |
| baseline (old builder, Sonnet) | 10 | 77% | 9 of 10 | 8 | not measured | not measured |
| after (0.17, Sonnet) | 9 | 71% | 9 of 9 | 2 | not measured | not measured |
| haiku run1 / run2 | 10 / 9 | 75% / 76% | 10 of 10 / 9 of 9 | 7 / 7 | 1 / 0 | 0 / 0 |
| sonnet run1 / run2 | 10 / 10 | 80% / 78% | 10 of 10 / 10 of 10 | 4 / 3 | 0 / 0 | 0 / 0 |
| opus run1 / run2 | 8 / 10 | 84% / 75% | 8 of 8 / 10 of 10 | 3 / 7 | 1 / 0 | 0 / 0 |

Breakage at 390 px, counted over every shot (home, tabs, pushed screens, sheets, first open): no screen scrolled sideways in
any run. Cut-off or squeezed text: haiku-run1 job-hunt home (3 cut texts, 2 squeezed) and opus-run1 budget-left trend tab (1
cut text); none in the other four runs. Requirement 8 still fails mainly on controls under 44 px (matrix and heatmap cells,
small "Remove" and pencil controls): 127, 97, 114, 152, 79 and 87 small controls over the six runs (haiku 1, 2; sonnet 1, 2;
opus 1, 2), with 5 to 9 apps per run failing the rule. Distinct layouts are about as high as they can be (every valid app has its own),
tab sets are never shared; "history" is a tab label in 3 to 4 apps in five of the six runs.

## Per-requirement pass rates and per-app rates (compare.mjs)

Requirements 1, 5 and 10 are judge rules and are not scored here. The spread is min to max over the two runs.

# Run comparison

5 run groups: baseline, after, haiku (2 runs), sonnet (2 runs), opus (2 runs). Pass rate = pass / (pass + fail) over the valid apps; judge and n/a are left out. Repeated runs show the mean and (min-max).

| # | Requirement | baseline | after | haiku | sonnet | opus |
| --- | --- | --- | --- | --- | --- | --- |
| | Valid apps | 10 of 10 | 9 of 10 | 9.5 (9-10) of 10 | 10 (10-10) of 10 | 9 (8-10) of 10 |
| 1 | Answer first | judge | judge | judge | judge | judge |
| 2 | Main action, one tap | 100% | 89% | 83% (78%-89%) | 90% (90%-90%) | 79% (70%-88%) |
| 3 | Full loop | 70% | 13% | 89% (89%-89%) | 95% (90%-100%) | 100% (100%-100%) |
| 4 | Never lost | 100% | 89% | 100% (100%-100%) | 100% (100%-100%) | 100% (100%-100%) |
| 5 | Confirm and undo | judge | judge | judge | judge | judge |
| 6 | Useful first open | 30% | 17% | 47% (44%-50%) | 60% (44%-75%) | 67% (63%-71%) |
| 7 | Fast entry | 90% | 86% | 56% (50%-63%) | 69% (63%-75%) | 67% (50%-83%) |
| 8 | Readable on a phone | 10% | 44% | 27% (20%-33%) | 15% (10%-20%) | 29% (20%-38%) |
| 9 | Numbers you can trust | 90% | 100% | 76% (75%-78%) | 84% (78%-90%) | 84% (80%-88%) |
| 10 | Honest about limits | judge | judge | judge | judge | judge |
| 11 | No duplicates | 100% | 78% | 95% (90%-100%) | 95% (90%-100%) | 89% (88%-90%) |
| 12 | Home length | 100% | 100% | 100% (100%-100%) | 100% (100%-100%) | 100% (100%-100%) |
| | **All automatic checks** | 77% | 71% | 75% (75%-76%) | 79% (78%-80%) | 80% (75%-84%) |

## Per app (share of automatic checks passed)

| App | baseline | after | haiku | sonnet | opus |
| --- | --- | --- | --- | --- | --- |
| my-day | 89% | 86% | 69% (56%-83%) | 79% (71%-86%) | 100% (100%-100%) |
| habit-squares | 78% | 71% | 86% (86%-86%) | 86% (86%-86%) | 86% (86%-86%) |
| meal-week | 78% | 75% | 89% (89%-89%) | 83% (78%-89%) | 89% (89%-89%) |
| job-hunt | 89% | 67% | 83% (78%-89%) | 89% (89%-89%) | 89% (89%-89%) |
| budget-left | 67% | 67% | 61% (56%-67%) | 61% (56%-67%) | 50% (44%-56%) |
| plants-photos | 78% | 89% | 100% (100%-100%) | 100% (100%-100%) | 89% (78%-100%) |
| weight-goal | 78% | 56% | 67% (67%-67%) | 67% (67%-67%) | 61% (56%-67%) |
| coffee-sleep | 78% | 75% | 67% (67%-67%) | 67% (67%-67%) | 63% (63%-63%) |
| timetable | 78% | 56% | 94% (89%-100%) | 88% (88%-89%) | 94% (89%-100%) |
| routines | 56% | - | 50% (44%-56%) | 72% (67%-78%) | 56% (56%-56%) |

`~` marks a change no bigger than the run-to-run spread: treat it as no result.


## Reading the numbers

- Against baseline and after: 0.18.0 fixes the "full loop" collapse of 0.17 (req 3: 13% to 89 to 100%) and keeps never-lost (4) and
  home length (12) at 100%. First open (6) is up from 17 to 30% to 47 to 67%.
- Costs of the richer builds: fast entry (7) is down from 86 to 90% to 56 to 69% and duplicates (11) and numbers (9) are a little
  lower for Haiku. Readable on a phone (8) is 15 to 29%, not clearly better than baseline's 10%, and below 0.17's 44%.
- Model differences are mostly inside the spread; Opus is best on full loop (100%), first open and my-day, but costs 3x Sonnet and
  had the one structural failure (insight without `empty`). Haiku at about a tenth of Sonnet's cost is close on layouts and
  loop; it trails on fast entry (7) and numbers (9), and one of its ten builds failed on a unit longer than 8 characters.

## Biggest remaining problems (from the shots; all at 390 px)

1. **Small tap targets everywhere (req 8).** Matrix and heatmap cells (habit-squares week grid, meal-week plan, timetable) are
   about 30 to 39 px; "Remove" and pencil controls in meal-week shopping and every history list are under 44 px.
2. **Overlapping row text.** job-hunt home, "Follow up" list (all models, worst in haiku-run1): "12 days ago" is printed over the
   role line under the company name, so "Product Designer" is hidden. Same in plants-photos (Water next: "due today" over the
   room) and timetable (due soon: "1 day overdue" over the subject).
3. **Number wraps in a tile.** sonnet-run1 my-day home: "$136.00" breaks to "$136.0 / 0" in the "Spent this week" tile.
4. **Board cut off.** job-hunt (sonnet) board on home: the Interview column is clipped at the right edge, with only "Figma", "Ocado"
   half visible and no hint to scroll; opus-run1 shows the same.
5. **Empty home with an unexplained dash.** Sonnet my-day first open: four tiles with "-" and "Nothing matches this rule." under
   "Habits ticked today" (says nothing to do). budget-left first open: the "left this month" hero is a bare dash.
6. **Floating nav covers content.** The pill tab bar and agent button sit over the last row on most scrolled screens (habit-squares
   streak card, meal-week matrix, timetable list), so the lowest item is partly hidden.
7. **Raw jargon left on screen.** "RANKING RULE Most recent-top 100 / Edit ranking rule" over every history list (budget-left spends,
   weight-goal history), and "Writes to eval_weighins" under forms.
8. **Sleep and mood forms are a stack of empty fields.** coffee-sleep (sonnet) shows labels "Hours slept", "Mood (1-5)" as bare
   rows with no input affordance on first open.
9. **Big dark/red themes hurt contrast.** coffee-sleep and budget-left dark pages use very small grey labels on near-black (tile
   captions, "Tap a category to add a spend").

Run-level: Haiku and Sonnet apps are well differentiated by header and tab mix (hero, band, none), so look-alike is not the main
problem any more; legibility on a phone is.
