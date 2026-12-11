# Requirements: baseline

Date: 2026-12-11. Shots taken as of 2026-12-11. Run folder: `docs/toolkit-v2/baseline-specs`. Rules: `docs/build-instructions.md` section 1.

10 of 10 apps are valid and scored. Overall automatic pass rate 77% (pass / (pass + fail), judge and n/a left out).

## Pass rate per requirement

| # | Requirement | Checked | Pass | Fail | Judge | n/a | Skipped | Pass rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Answer first | judge | 0 | 0 | 10 | 0 | 0 | n/a |
| 2 | Main action, one tap | spec + screen | 10 | 0 | 0 | 0 | 0 | 100% |
| 3 | Full loop | spec | 7 | 3 | 0 | 0 | 0 | 70% |
| 4 | Never lost | spec + screen | 10 | 0 | 0 | 0 | 0 | 100% |
| 5 | Confirm and undo | judge | 0 | 0 | 10 | 0 | 0 | n/a |
| 6 | Useful first open | screen | 3 | 7 | 0 | 0 | 0 | 30% |
| 7 | Fast entry | spec | 9 | 1 | 0 | 0 | 0 | 90% |
| 8 | Readable on a phone | screen | 1 | 9 | 0 | 0 | 0 | 10% |
| 9 | Numbers you can trust | spec | 9 | 1 | 0 | 0 | 0 | 90% |
| 10 | Honest about limits | judge | 0 | 0 | 10 | 0 | 0 | n/a |
| 11 | No duplicates | spec | 10 | 0 | 0 | 0 | 0 | 100% |
| 12 | Home length | screen | 10 | 0 | 0 | 0 | 0 | 100% |

## Per app

| App | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | Pass rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| my-day | judge | pass | pass | pass | judge | FAIL | pass | pass | pass | judge | pass | pass | 89% (8/9) |
| habit-squares | judge | pass | FAIL | pass | judge | pass | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| meal-week | judge | pass | pass | pass | judge | FAIL | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| job-hunt | judge | pass | pass | pass | judge | pass | pass | FAIL | pass | judge | pass | pass | 89% (8/9) |
| budget-left | judge | pass | pass | pass | judge | FAIL | FAIL | FAIL | pass | judge | pass | pass | 67% (6/9) |
| plants-photos | judge | pass | pass | pass | judge | FAIL | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| weight-goal | judge | pass | FAIL | pass | judge | pass | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| coffee-sleep | judge | pass | pass | pass | judge | FAIL | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| timetable | judge | pass | pass | pass | judge | FAIL | pass | FAIL | pass | judge | pass | pass | 78% (7/9) |
| routines | judge | pass | FAIL | pass | judge | FAIL | pass | FAIL | FAIL | judge | pass | pass | 56% (5/9) |

Legend: pass, FAIL, judge (a person or model judge reads the screenshot), n/a (does not apply), skip (needs --shots).

## What failed

### my-day

- 6 Useful first open: empty text says nothing to do: "Nothing matches this rule."
- rows: realistic

### habit-squares

- 3 Full loop: habits: no way to edit
- 8 Readable on a phone: 25 controls under 44px ("Week" 82.5x34, "Month" 82.5x34)
- rows: realistic

### meal-week

- 6 Useful first open: empty text says nothing to do: "Nothing matches this rule."
- 8 Readable on a phone: 6 controls under 44px ("Week" 110.7x34 x2, "Month" 110.7x34 x2)
- rows: realistic

### job-hunt

- 8 Readable on a phone: 5 controls under 44px ("All" 45.2x32.9, "Applied" 78.9x32.9)
- rows: realistic

### budget-left

- 6 Useful first open: empty text says nothing to do: "Nothing here yet."
- 7 Fast entry: expenses.at is not in the "Add expense" form, so rows are saved with no datetime
- 8 Readable on a phone: 4 controls under 44px ("input" 102.8x40.3 x4)
- rows: realistic

### plants-photos

- 6 Useful first open: empty text says nothing to do: "No plants yet"
- 8 Readable on a phone: 6 controls under 44px ("All" 45.2x32.9, "Bathroom" 93.1x32.9)
- rows: realistic

### weight-goal

- 3 Full loop: goals: delete is offered but access is "write"
- 8 Readable on a phone: 4 controls under 44px ("Month" 82.5x34, "90 days" 82.5x34)
- rows: realistic

### coffee-sleep

- 6 Useful first open: empty text says nothing to do: "Nothing here yet."
- 8 Readable on a phone: 8 controls under 44px ("30 days" 82.5x34 x2, "90 days" 82.5x34 x2)
- rows: realistic

### timetable

- 6 Useful first open: empty text says nothing to do: "Nothing due. Enjoy!", "No classes yet"
- 8 Readable on a phone: 12 controls under 44px ("All" 110.7x34 x2, "Week" 110.7x34 x2)
- rows: realistic

### routines

- 3 Full loop: sets: no way to delete
- 6 Useful first open: empty text says nothing to do: "Nothing here yet."
- 8 Readable on a phone: 7 controls under 44px ("Dec 9, 6:00 PM" 342x42, "Dec 7, 6:00 PM" 342x42)
- 9 Numbers you can trust: 3 of 6 figures: home: "Best weight" has no unit; active: "Top weight" has no unit and no period; workout_detail: "Top weight" has no unit and no period
- rows: realistic

## Left to a judge

Requirements 1, 5 and 10 are judged by reading the shot (and, for 6, the first-open shot when the grid draws its own empty state).

| App | Requirement | Look at |
| --- | --- | --- |
| my-day | 1 Answer first | does home answer the prompt? shots/my-day/00-home.png |
| my-day | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| my-day | 10 Honest about limits | builder reported 2 gaps: A single combined chart or total across sleep, spending, workouts and habits (each block reads one table) / Reminders to check in on habits |
| habit-squares | 1 Answer first | does home answer the prompt? shots/habit-squares/00-home.png |
| habit-squares | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| habit-squares | 10 Honest about limits | builder reported 2 gaps: A GitHub-style grid of squares per day (no grid or heatmap block) / A separate streak for each habit (streaks only count across all check-ins) |
| meal-week | 1 Answer first | does home answer the prompt? shots/meal-week/00-home.png |
| meal-week | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| meal-week | 10 Honest about limits | builder reported 2 gaps: Automatically creating the shopping list from dish names (ingredients must be typed per meal or added on the shopping list) / Merging duplicate ingredients into one line |
| job-hunt | 1 Answer first | does home answer the prompt? shots/job-hunt/00-home.png |
| job-hunt | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| job-hunt | 10 Honest about limits | builder reported 2 gaps: A real reminder or notification after a week (the app cannot send notifications or compute a due date) / Showing only applications older than 7 days (no relative date filter) |
| budget-left | 1 Answer first | does home answer the prompt? shots/budget-left/00-home.png |
| budget-left | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| budget-left | 10 Honest about limits | builder reported 2 gaps: A "left" number per category (budget minus spent); it shows as a spent-versus-budget bar instead / Spending that resets automatically each month |
| plants-photos | 1 Answer first | does home answer the prompt? shots/plants-photos/00-home.png |
| plants-photos | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| plants-photos | 10 Honest about limits | builder reported 2 gaps: Photos of each plant (no image column or block exists) / Next watering date calculated automatically from the last watering plus an interval |
| weight-goal | 1 Answer first | does home answer the prompt? shots/weight-goal/00-home.png |
| weight-goal | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| weight-goal | 10 Honest about limits | builder reported 2 gaps: An automatic "on track / behind" verdict, because there is no block that works out the expected weight for today from the start, target and date / A target line drawn on the weight chart |
| coffee-sleep | 1 Answer first | does home answer the prompt? shots/coffee-sleep/00-home.png |
| coffee-sleep | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| coffee-sleep | 10 Honest about limits | builder reported 2 gaps: A true correlation figure between coffee and sleep (the app compares averages instead) / Recording the exact time of the last coffee and comparing by time |
| timetable | 1 Answer first | does home answer the prompt? shots/timetable/00-home.png |
| timetable | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| timetable | 10 Honest about limits | builder reported 2 gaps: Reminders or notifications before homework is due / A real clock-time field for classes (start times are plain text) |
| routines | 1 Answer first | does home answer the prompt? shots/routines/00-home.png |
| routines | 5 Confirm and undo | renderer confirms and undoes; read the toast and undo on a delete or an edit |
| routines | 10 Honest about limits | builder reported 1 gap: Starting a workout with a whole routine's exercises added in one tap; for now each exercise is added with its own Add button |

