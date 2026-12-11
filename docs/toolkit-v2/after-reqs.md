# Requirements: after

Date: 2026-12-11. Shots taken as of 2026-12-11. Run folder: `docs/toolkit-v2/after-specs`. Rules: `docs/build-instructions.md` section 1.

9 of 10 apps are valid and scored. Overall automatic pass rate 71% (pass / (pass + fail), judge and n/a left out).

## Pass rate per requirement

| # | Requirement | Checked | Pass | Fail | Judge | n/a | Skipped | Pass rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Answer first | judge | 0 | 0 | 9 | 0 | 0 | n/a |
| 2 | Main action, one tap | spec + screen | 8 | 1 | 0 | 0 | 0 | 89% |
| 3 | Full loop | spec | 1 | 7 | 0 | 1 | 0 | 13% |
| 4 | Never lost | spec + screen | 8 | 1 | 0 | 0 | 0 | 89% |
| 5 | Confirm and undo | judge | 0 | 0 | 9 | 0 | 0 | n/a |
| 6 | Useful first open | screen | 1 | 5 | 3 | 0 | 0 | 17% |
| 7 | Fast entry | spec | 6 | 1 | 0 | 2 | 0 | 86% |
| 8 | Readable on a phone | screen | 4 | 5 | 0 | 0 | 0 | 44% |
| 9 | Numbers you can trust | spec | 9 | 0 | 0 | 0 | 0 | 100% |
| 10 | Honest about limits | judge | 0 | 0 | 9 | 0 | 0 | n/a |
| 11 | No duplicates | spec | 7 | 2 | 0 | 0 | 0 | 78% |
| 12 | Home length | screen | 9 | 0 | 0 | 0 | 0 | 100% |

## Per app

| App | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | Pass rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| my-day | judge | pass | n/a | pass | judge | FAIL | n/a | pass | pass | judge | pass | pass | 86% (6/7) |
| habit-squares | judge | pass | FAIL | pass | judge | judge | n/a | FAIL | pass | judge | pass | pass | 71% (5/7) |
| meal-week | judge | pass | FAIL | pass | judge | judge | pass | FAIL | pass | judge | pass | pass | 75% (6/8) |
| job-hunt | judge | pass | FAIL | pass | judge | FAIL | pass | FAIL | pass | judge | pass | pass | 67% (6/9) |
| budget-left | judge | FAIL | FAIL | pass | judge | FAIL | pass | pass | pass | judge | pass | pass | 67% (6/9) |
| plants-photos | judge | pass | FAIL | pass | judge | pass | pass | pass | pass | judge | pass | pass | 89% (8/9) |
| weight-goal | judge | pass | pass | FAIL | judge | FAIL | FAIL | pass | pass | judge | FAIL | pass | 56% (5/9) |
| coffee-sleep | judge | pass | FAIL | pass | judge | judge | pass | FAIL | pass | judge | pass | pass | 75% (6/8) |
| timetable | judge | pass | FAIL | pass | judge | FAIL | pass | FAIL | pass | judge | FAIL | pass | 56% (5/9) |
| routines | - | - | - | - | - | - | - | - | - | - | - | - | no app (build failed) |

Legend: pass, FAIL, judge (a person or model judge reads the screenshot), n/a (does not apply), skip (needs --shots).

## What failed

### my-day

- 6 Useful first open: empty text says nothing to do: "Nothing ticked yet today"
- rows: realistic

### habit-squares

- 3 Full loop: habit_ticks: delete is offered but access is "write"
- 8 Readable on a phone: 2 cut-off texts (e.g. "Drink water" 70% shown); 70 controls under 44px ("✓" 38.6x44 x13, "✓" 38.5x44 x5)
- rows: realistic

### meal-week

- 3 Full loop: meals: no way to edit; meals: no way to delete; shopping: no way to delete
- 8 Readable on a phone: 11 cut-off texts (e.g. "Eggs on toast" 50% shown); 28 controls under 44px ("+" 39.2x44 x28)
- rows: realistic

### job-hunt

- 3 Full loop: applications: no way to delete
- 6 Useful first open: empty text says nothing to do: "No follow-ups waiting"
- 8 Readable on a phone: 2 cut-off texts (e.g. "Spotify" spills out); 5 texts squeezed to 10.7px ("Spotify")
- rows: realistic

### budget-left

- 2 Main action, one tap: home has the entry itself (form "Add pay"); but it sits at 1270px, below the first screen (844px)
- 3 Full loop: income: no way to edit; income: no way to delete; categories: no way to edit; categories: no way to delete; spends: delete is offered but access is "write"
- 6 Useful first open: empty text says nothing to do: "No categories yet"
- rows: realistic

### plants-photos

- 3 Full loop: plants: delete is offered but access is "write"
- rows: realistic

### weight-goal

- 4 Never lost: 2 destinations (home, history) but no tab bar
- 6 Useful first open: empty text says nothing to do: "No data yet."
- 7 Fast entry: weigh_ins.weighed_at is not in the "Log weigh-in" form, so rows are saved with no datetime
- 11 No duplicates: the same figure is shown twice as "Current weight" and "Now"
- rows: realistic

### coffee-sleep

- 3 Full loop: sleep: delete is offered but access is "write"; coffee: delete is offered but access is "write"
- 8 Readable on a phone: 9 controls under 44px ("30 days" 82.5x34 x2, "Week" 82.5x34 x2)
- rows: realistic

### timetable

- 3 Full loop: classes: no way to edit; classes: no way to delete; homework: no way to delete
- 6 Useful first open: empty text says nothing to do: "No homework due"
- 8 Readable on a phone: 1 cut-off text (e.g. "Chemistry" 70% shown); 117 controls under 44px ("+" 39.2x44 x115, "Add a class" 342x42 x2)
- 11 No duplicates: two ways to add to classes on home (matrix add "matrix" and button "Add a class")
- rows: realistic

## Left to a judge

Requirements 1, 5 and 10 are judged by reading the shot (and, for 6, the first-open shot when the grid draws its own empty state).

| App | Requirement | Look at |
| --- | --- | --- |
| my-day | 1 Answer first | does home answer the prompt? shots/my-day/00-home.png |
| my-day | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| my-day | 10 Honest about limits | builder reported 1 gap: Ticking habits or logging sleep and spending from this screen (it only reads your tables) |
| habit-squares | 1 Answer first | does home answer the prompt? shots/habit-squares/00-home.png |
| habit-squares | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| habit-squares | 6 Useful first open | matrix, heatmap draw their own empty state; look at the first-open shot |
| habit-squares | 10 Honest about limits | builder reported 1 gap: A reminder to tick off habits each evening |
| meal-week | 1 Answer first | does home answer the prompt? shots/meal-week/00-home.png |
| meal-week | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| meal-week | 6 Useful first open | matrix draw their own empty state; look at the first-open shot |
| meal-week | 10 Honest about limits | builder reported 1 gap: Generating the shopping list automatically from the planned meals (dishes have no ingredient data to read) |
| job-hunt | 1 Answer first | does home answer the prompt? shots/job-hunt/00-home.png |
| job-hunt | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| job-hunt | 10 Honest about limits | builder reported 1 gap: A push reminder a week after applying (the app can only show a follow-up list, not notify you) |
| budget-left | 1 Answer first | does home answer the prompt? shots/budget-left/00-home.png |
| budget-left | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| budget-left | 10 Honest about limits | builder reported 2 gaps: Income of 3200 cannot be a figure the app subtracts from automatically; limits are set per category instead / Rent added automatically every month (no recurring entries yet) |
| plants-photos | 1 Answer first | does home answer the prompt? shots/plants-photos/00-home.png |
| plants-photos | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| plants-photos | 10 Honest about limits | builder reported 1 gap: A photo for each plant (no image column or picture piece exists yet) |
| weight-goal | 1 Answer first | does home answer the prompt? shots/weight-goal/00-home.png |
| weight-goal | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| weight-goal | 10 Honest about limits | builder reported 1 gap: A reminder to weigh in each morning |
| coffee-sleep | 1 Answer first | does home answer the prompt? shots/coffee-sleep/00-home.png |
| coffee-sleep | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| coffee-sleep | 6 Useful first open | insight, sparkline draw their own empty state; look at the first-open shot |
| coffee-sleep | 10 Honest about limits | builder reported 1 gap: Telling the time of each cup (only an after-2pm yes/no is stored) |
| timetable | 1 Answer first | does home answer the prompt? shots/timetable/00-home.png |
| timetable | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| timetable | 10 Honest about limits | builder reported 1 gap: A reminder before homework is due |

