# Toolkit v2 after-review: why the new apps feel worse

Date: 2026-12-11. Version reviewed: 0.17.1 (main). Inputs: `baseline-specs/` (old builder) and `after-specs/` (new
builder), same 10 prompts, same model. No model or server was called for this review.

How it was checked: every screen of the 9 valid after-apps and their old versions was installed with realistic rows
(not "Sample 1"), shot at 390x844, light, and the core task of each prompt was tried by clicking (tick a habit, add a
job, log a weigh-in, mark homework done...). Sheets: `review/<app>.jpg` (before row on top, after row below) and
`review/overview.jpg` (all homes). The scripts are in the session scratchpad (`review/seeds.mjs`, `shoot.mjs`,
`sheets.py`), not in the repo.

## Verdict

Shaz is right, and for two separate reasons.

1. **The new apps lost the app frame.** All 10 old apps had the same frame: a date line, a big title, one filled main
   button, then content, with a bottom tab bar. In the new set, 6 of 9 homes have a small "compact" title row (or none),
   6 of 9 have no tabs, and in 5 the main action is a small pill inside a section or at the bottom. That is why they
   look like pieces of a page, not like apps. The builder prompt and the worked examples told it to do this.
2. **Several apps are broken or wrong once real rows are in them.** Job Hunt's follow-up rows collapse into letters
   stacked one per line. Weight Goal says "Heading for 98.2" for someone who is losing weight, because the goal date it
   picked (June 2026) is already in the past. Its quick add saves weigh-ins with no date, so the current weight and the
   chart never change. Meal Week's "Left to buy" count is wrong. Dish and subject names in the grids are cut to 4
   letters.

The new pieces work: rings, the habit grid, the sheet forms, the insight card, the board. Budget is clearly better
than before, and Habits is closer to what the user asked for. The fault is in how the builder puts the pieces together
and in a handful of layout bugs, not in the toolkit idea. Most of it is cheap to fix (see "Ranked fixes").

## Per app

Ideal match is my 0-3 score against `tests/eval/prompts.mjs` `ideal`. Cause letters: (a) builder prompt or principles,
(b) examples, (c) renderer or CSS, (d) validator or lint, (e) missing capability, (f) eval artifact.

| App | Before | After | Better | What is wrong in the after version | Causes |
| --- | --- | --- | --- | --- | --- |
| my-day | 1 | 2 | after for the prompt, before for looks | Right idea: one screen, read-only cards that open the source app. But there is no frame or date line, cards are full width and tall so only 2.5 fit on a screen (the ideal was a tile grid), the workouts heatmap is a narrow vertical strip in the corner, and "habits for today" lists only what is ticked, not what is left. | a, b (dashboard example: `header:"none"`, stacked cards), c |
| habit-squares | 1 | 2 | after | Ticking today works in one tap, and the streak updates (6 to 7). But habit names are cut ("Medita...", "Drink ..."), Saturday and Sunday ahead can be "ticked", five 16-week heatmaps make the page 3 screens long, there is no overall streak, and there is no way to add a habit in the app (habits are a fixed choice list, so a new habit needs a chat edit). No frame. | a, b (habits example is a one-block, compact home), c, e |
| meal-week | 1 | 1 | before (readable) | The week grid fills the top third and the rest of home is empty. Every dish is cut to 4 letters ("Porri...", "Chic..."), so you cannot read the plan. "Left to buy" says 10 when 2 of 10 are ticked (the model put `where` inside a stats item; the validator accepts it and the renderer ignores it). The shopping list is not made from the plan in either version (the old one at least tied ingredients to a meal). | c, d, e |
| job-hunt | 1 | 0-1 | before | The "Follow up" rows are broken: company and role are squeezed into a 1-letter-wide column, the number reads "12 days overdue" in big type (the model meant "applied 12 days ago"), and the "Followed up" button is stretched into a tall white box. A 1-day-old application is listed under "a week or more ago". The board is three scrolls down and shows only 2 columns. | c (row layout, overdue wording), a (no "days since" for a row, wrong filter), e (reminders) |
| budget-left | 1 | 2-3 | after | Best of the set: "Left this month" big, a ring per category with what is left. Problems: the 3 stat tiles wrap 2 + 1 on a 390 px phone; the ring centre shows the amount spent ($117) while the label under it says "Left $133", two numbers that read as one; both "Add pay" and "New category" forms sit open on home; adding a spend needs a tap into a category first. | c, a |
| plants-photos | 1 | 1-2 | after (slightly) | Same frame and list as the old one, with "due today" / "1 days" until water, which is better than a raw date. "1 days" is a plural bug. No photos in either (gap). "All plants" shows the watering interval as a bare number. | e (photos), c |
| weight-goal | 1 | 0 | before | Says "On this path 98.16 kg" and "Heading for 98.2 by Jun 30, 13.2 from the goal of 85" while the weight is falling: the builder set `"by":"2026-06-30"`, which is in the past, because it does not know today's date. The one-field quick add (`"fields":["kg"]`) saves the weigh-in without `weighed_at`, so the hero and chart stay at the old weight (only "Lowest so far" moved). "Current weight 88.1" is repeated as "Now 88.1" right under it. The old version did not answer "on track" either, but it did not give a wrong answer. | a (no date in context), d (quick_add without the date column), c |
| coffee-sleep | 2 | 1-2 | before | The insight card works on real rows, but it compares *all* cups with sleep, not coffee after 2pm (the `late` column is never used; `insight` has no `where`), and its text is statistics ("In the top half of days for Coffee after 2pm..."). Home has two different add paths (an inline sleep form and a "Log coffee" button). The old home answered the question at a glance: "with late coffee 6.6 h, without 7.6 h". | e (insight cannot filter), a |
| timetable | 1-2 | 1-2 | tie | The week grid is the right idea, but 63 cells are mostly "+" signs, subjects are cut ("Biolo..", "Engli.."), the empty weekend columns take space, and the homework rows are cramped ("Cell diagram" wraps under "Biology", "1 day overdue" in big type). The old version was plainer but easier to read. | c, a |
| routines | 1 | failed | before | No app: `subtitle "$row.reps reps" isn't a known token`. One repair attempt was not enough. | d, a |

## Root causes

1. **The prompt tells the builder to drop the frame (a).** `js/agent.js` SYSTEM: "Vary the rest: header compact for
   tools, hero for one figure, none for a dashboard"; "Use only the screens the intents need: one screen is often
   right"; and in `js/recipes.js` GENERAL_CHECKLIST: "Only the screens the intents need; one screen is fine." The same
   prompt also says "Home's one primary button sits in the coloured header", which compact and none headers do not
   have. The model followed the more specific rule. Lint backs this up: the "home has no primary button" check
   (`js/lint.js` line 69) only runs for the log and session shapes, so planners and dashboards never get it.
2. **The examples show no frame (b).** Of the 7 worked examples in `js/examples.js`, none uses the `band` header
   (habits, board, week and journal are `compact`, dashboard is `none`, budget and session are `hero`). 5 of 7 have no
   tabs. The primary button is inside a section `action` (board) or last on the screen (journal). Two examples go into
   every new build, and their look is copied even though their structure is not. The habits example is one block and
   nothing else, and its brief says "no list, no tabs: ticking is the whole job", which the model copied word for word.
3. **The builder does not know today's date (a).** `askModel` sends the schema and the examples, but no date. Anything
   with a deadline ("by June") is guessed. Here the guess was in the past, so the projection runs backwards.
4. **Toolkit layout bugs at phone width (c).**
   - `styles.css` 1254: `.tk-row > .tk-w-fit { flex: 0 0 auto; }`. A fit child never shrinks, so a long number plus a
     fit button leave the text column 0 px wide, and the text breaks one letter per line (Job Hunt). Row children also
     stretch to the row's height, which is where the tall white button comes from.
   - `js/values.js` 143: a negative `days_left` is drawn as the phrase "N days overdue" at full number size. That
     breaks every "days ago" use and crowds rows.
   - `styles.css` 1268: `@container (max-width: 359px)` drops 3-column grids to 2. A 390 px phone has a 350 px
     content box, so every 3-item `stat_tiles` wraps 2 + 1 on the most common phone width.
   - The matrix cuts cell text to about 4 characters and draws a "+" in every empty cell (meal-week, timetable,
     habits).
   - "1 days" (no singular) on number units.
   - The `compact` header is a 15 px title with no date line. It reads as a sub-screen, not as an app's home.
5. **The validator accepts specs that draw wrong numbers (d).** A `where` inside a `stats` item passes validation and
   is ignored when drawn (`js/render.js` statsBlock reads only `b.where`). A `quick_add` that leaves out the slot's
   only date or datetime column passes, and the rows it saves are missing from every chart, `latest` and range
   (weight-goal). Meanwhile a harmless `"$row.reps reps"` (a token inside text) fails the whole build (routines), and
   one repair attempt is not enough to recover.
6. **Missing abilities that show as weak apps (e).** Photos, reminders, a shopping list made from planned meals, an
   insight filtered to "after 2pm", "days since" for a row, and habits that can be added in the app.
7. **The eval made everything look worse (f).** `after-sheet.png` and `baseline-sheet.png` use `sampleValue` rows
   ("Sample 3", "-$9.00", "461:08:27 waiting", a 19 h night). With realistic rows, Budget and Habits look much better
   than in the after sheet. The judgement above uses realistic rows.

## Ranked fixes (smallest change, biggest effect first)

| # | Fix | Effect | Effort |
| --- | --- | --- | --- |
| 1 | Put today's date and weekday in the new-build and edit context ("Today is Fri 11 Dec 2026"). Needs a new prompt hash and allow-list entry before shipping. | Fixes wrong goal dates and backwards projections in every app with a deadline. | XS |
| 2 | One frame rule in SYSTEM, replacing the "compact for tools / none for a dashboard / one screen is often right" lines: "Every home keeps the app frame: a band header (or hero when one figure matters) with the app title, one primary action in the header, and tabs when there are 2 or more destinations. Compact is for screens opened from home; sheets for short forms." Make the "no primary button on home" lint run for every shape that writes. | Brings back the "looks like a full app" quality on all builds. | S |
| 3 | Rebalance `js/examples.js`: band headers on habits, board, week and journal, the primary action in the header (not in a section action), tabs on at least 4 of 7 (for example habits: Today and Stats; board: Board and Due), and take "no tabs" and "nothing else needed" out of the habits brief and recipe. Keep the hero for budget and session. | Removes the strongest pull towards bare one-block homes. | S |
| 4 | CSS: `.tk-row > .tk-w-fit { flex: 0 1 auto; max-width: 45%; }`, `.tk-row { align-items: center; }`, a minimum width (about 96 px) for a text stack in a row; lower the 3-column grid breakpoint from 359 px to about 300 px; singular "1 day". Add an e2e test: Job Hunt follow-up row and 3 stat tiles at 390 px with realistic rows. | Fixes the worst visual breakage (Job Hunt, tile wrapping on every app). | S |
| 5 | Draw `days_left` phrases ("overdue", "due today") at caption size next to the number, not as the value. Add a row `days_since` (or `ago`) value and mention it in SYSTEM for "applied N days ago". | Correct and readable follow-up and homework rows. | S |
| 6 | Validator: reject unknown keys in stats items, collection templates and component items, the way tool calls are already checked (`js/spec.js` 1610). When a `quick_add` leaves out a slot's date or datetime column, fill it with now in the expansion (or make it a hard error). | No silently wrong numbers; weigh-ins show up. | S |
| 7 | Accept text with a token in it ("$row.reps reps") as interpolation, or rewrite it to value + unit before validating. Allow a second repair pass for hard errors only. | Routines (and similar session apps) build instead of failing. | S |
| 8 | Matrix readability: wrap cell text to 2 lines with a smaller font before cutting it, show "+" only on the today column or on press (or very faint), hide weekend columns that have no rows, and fit hours to the rows that exist. | Meal plan and timetable become readable at a glance. | M |
| 9 | Ring set: show "left" in the ring centre (the same number as the label), or drop the centre number. Make the add sections in `budget` closed by default. Sort rings by the least left first. | Budget goes from good to clear. | XS-S |
| 10 | Matrix only when rows really sit on days, times or options (meal plan, timetable, habit ticks). Do not make it the home for anything else, and always keep it below the frame, never as the whole home. A grid of "+" signs is not an answer. | Stops grids from replacing a readable home. | XS (prompt line) |
| 11 | Eval: seed screenshots with realistic rows per prompt (port `review/seeds.mjs` into `tests/eval/shots.mjs`), shoot every screen and the core task, not only home. | Judging runs on what a person sees. | S |
| 12 | Capabilities, in order of how often the prompts hit them: `where` on `insight` sides (late coffee), habits as rows (add a habit in the app), a list made from another table (shopping from meals), reminders, photos. | Closes the remaining gaps. | M-L each |

Fixes 1 to 4 are about a day of work together and should be done before the next eval run. After them, run the same
10 prompts with realistic screenshots and compare against these sheets.

## What the old version did better

- **The frame, on every app:** date line, big title, one obvious filled button for the main job, and tabs. You always
  knew what the app was and what to tap.
- **The main job was one tap away and labelled in the user's words:** "Log weigh-in", "Add application", "Log last
  night", "Plan a meal". In the new set it is often a small pill halfway down ("New application" inside "Follow up"),
  a cell you have to guess you can tap (meal grid), or a form placed in the middle of home (weight, coffee).
- **Readable text:** full dish names, subjects and companies. Nothing was cut to 4 letters or broken one letter per line.
- **Plain, correct answers:** coffee-sleep showed "with late coffee 6.6 h, without 7.6 h" side by side, which answers
  the question better than the new statistics paragraph. Weight did not claim a wrong trend.
- **A place to find and fix entries** (a History tab with search and filters) in most apps. The new set mostly drops
  it, which follows from "one screen is fine".

The old version was worse at: matching the shape of the data (no rings, grids, boards or heatmaps), showing what is
left or due, and one-tap ticks. Keep those gains and put the frame back.
