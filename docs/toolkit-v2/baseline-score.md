# Eval score: baseline

Date: 2026-12-11. Run folder: `/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/eval-baseline`.

10/10 valid, 8 lint-clean, 0 failed, 0 missing, 19 gaps reported.

| Prompt | Status | Valid | Errors | Lint | Screens | Blocks | Tabs | Gaps | Ideal (0-3) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| my-day | ok | yes | 0 | 4 | 4 | 18 | 3 | 2 |  |
| habit-squares | ok | yes | 0 | 0 | 4 | 9 | 3 | 2 |  |
| meal-week | ok | yes | 0 | 0 | 4 | 10 | 2 | 2 |  |
| job-hunt | ok | yes | 0 | 0 | 3 | 7 | 2 | 2 |  |
| budget-left | ok | yes | 0 | 0 | 3 | 8 | 0 | 2 |  |
| plants-photos | ok | yes | 0 | 0 | 3 | 7 | 2 | 2 |  |
| weight-goal | ok | yes | 0 | 0 | 4 | 9 | 3 | 2 |  |
| coffee-sleep | ok | yes | 0 | 0 | 4 | 12 | 3 | 2 |  |
| timetable | ok | yes | 0 | 0 | 3 | 10 | 3 | 2 |  |
| routines | ok | yes | 0 | 4 | 6 | 17 | 3 | 1 |  |

## Distinctness

Distinctness: 9 home layouts across 10 apps (9 when repeated block types are merged).
- same layout (2): job-hunt, plants-photos  [tabs:2|header:band|stats,button,collection>card>action]
- same tabs (2): my-day, habit-squares  [history, progress, today]
- tab labels in 2+ apps: history (5), progress (2), today (2)
- block types used (17): action, button, calculator, card, chart, collection, filter, form, line, list, note, progress, search, stats, stepper, timer, toggle

| Home signature | Apps |
| --- | --- |
| `tabs:2\|header:band\|stats,button,collection>card>action` | job-hunt, plants-photos |
| `tabs:0\|header:band\|calculator,stats,list,button` | budget-left |
| `tabs:2\|header:band\|filter,stats,button,list` | meal-week |
| `tabs:3\|header:band\|collection>card>line,stats,chart,button` | weight-goal |
| `tabs:3\|header:band\|stats,button,collection>line>toggle,collection>line` | timetable |
| `tabs:3\|header:band\|stats,button,list` | routines |
| `tabs:3\|header:band\|stats,stats,button,list,note` | coffee-sleep |
| `tabs:3\|header:band\|stats,stats,collection>card>(action,action),button` | habit-squares |
| `tabs:3\|header:band\|stats,stats,stats,stats,list,button` | my-day |

## Per prompt

### my-day

> one screen for my day: how I slept, what I spent this week, my workouts this week and my habits for today

- Status: ok, valid, lint 4. Screen "history", block 1: the history list has no filter. Add a "filter" block for slot "sleep" (a text column for chips, or a date column with periods).
- Home: `tabs:3\|header:band\|stats,stats,stats,stats,list,button`
- Ideal: One dashboard of tiles in a grid, each fed by a different table the person already has; tapping a tile opens that app. No forms, no tabs.
- Needs: grid, cross-app data, big number, mini chart, open another app
- Gaps: A single combined chart or total across sleep, spending, workouts and habits (each block reads one table); Reminders to check in on habits
- Shots: shots/my-day-light.png, shots/my-day-dark.png

Ideal match (0-3):

### habit-squares

> habit tracker with those squares like github, tap to tick off today and show my streaks

- Status: ok, valid, lint 0
- Home: `tabs:3\|header:band\|stats,stats,collection>card>(action,action),button`
- Ideal: Today is a row of habits ticked in one tap; each habit has a heatmap of the last weeks and a streak count. No history list, no line chart.
- Needs: heatmap, row layout, streak, one-tap toggle per day
- Gaps: A GitHub-style grid of squares per day (no grid or heatmap block); A separate streak for each habit (streaks only count across all check-ins)
- Shots: shots/habit-squares-light.png, shots/habit-squares-dark.png

Ideal match (0-3):

### meal-week

> plan my meals for the week, breakfast lunch and dinner each day, and make my shopping list from it

- Status: ok, valid, lint 0
- Home: `tabs:2\|header:band\|filter,stats,button,list`
- Ideal: A week matrix (days by meals) filled by tapping a cell; a shopping list made from the planned meals with tick-off.
- Needs: matrix, cell tap to edit, list derived from another table, sheet
- Gaps: Automatically creating the shopping list from dish names (ingredients must be typed per meal or added on the shopping list); Merging duplicate ingredients into one line
- Shots: shots/meal-week-light.png, shots/meal-week-dark.png

Ideal match (0-3):

### job-hunt

> track my job applications: applied, interview, offer, rejected. remind me to follow up after a week

- Status: ok, valid, lint 0
- Home: `tabs:2\|header:band\|stats,button,collection>card>action`
- Ideal: A board with a column per stage, cards moved between stages; follow-ups due shown first; a reminder a week after applying.
- Needs: board, move card between groups, days since, reminders
- Gaps: A real reminder or notification after a week (the app cannot send notifications or compute a due date); Showing only applications older than 7 days (no relative date filter)
- Shots: shots/job-hunt-light.png, shots/job-hunt-dark.png

Ideal match (0-3):

### budget-left

> monthly budget. I get paid 3200, rent is 1100, show me how much I have left in each category

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:band\|calculator,stats,list,button`
- Ideal: A big "left this month" number, then a ring or bar per category against its own limit; adding a spend takes one tap and two fields.
- Needs: big number, ring, per-row goal, sum compared with a limit, grid
- Gaps: A "left" number per category (budget minus spent); it shows as a spent-versus-budget bar instead; Spending that resets automatically each month
- Shots: shots/budget-left-light.png, shots/budget-left-dark.png

Ideal match (0-3):

### plants-photos

> my houseplants with a photo of each and when each one needs water next

- Status: ok, valid, lint 0
- Home: `tabs:2\|header:band\|stats,button,collection>card>action`
- Ideal: A photo grid of plants, thirstiest first, each with "water in 2 days" or "overdue"; one tap to mark watered; a detail page per plant.
- Needs: photo, grid, repeat interval, next due, reminders
- Gaps: Photos of each plant (no image column or block exists); Next watering date calculated automatically from the last watering plus an interval
- Shots: shots/plants-photos-light.png, shots/plants-photos-dark.png

Ideal match (0-3):

### weight-goal

> I want to go from 92kg to 85kg by June. show me if I am on track

- Status: ok, valid, lint 0
- Home: `tabs:3\|header:band\|collection>card>line,stats,chart,button`
- Ideal: One screen: current weight large, a chart with the goal line and the pace needed, "on track / behind by 0.8kg", a one-field quick add.
- Needs: big number, chart with goal line, projection, goal with a date
- Gaps: An automatic "on track / behind" verdict, because there is no block that works out the expected weight for today from the start, target and date; A target line drawn on the weight chart
- Shots: shots/weight-goal-light.png, shots/weight-goal-dark.png

Ideal match (0-3):

### coffee-sleep

> does coffee after 2pm mess with my sleep? help me figure it out

- Status: ok, valid, lint 0
- Home: `tabs:3\|header:band\|stats,stats,button,list,note`
- Ideal: Two quick logs (coffee with a time, sleep quality) and an answer card that compares nights with and without late coffee once there is enough data.
- Needs: two tables compared, insight card, in-app AI or compare, enough-data state
- Gaps: A true correlation figure between coffee and sleep (the app compares averages instead); Recording the exact time of the last coffee and comparing by time
- Shots: shots/coffee-sleep-light.png, shots/coffee-sleep-dark.png

Ideal match (0-3):

### timetable

> my class timetable for the week and what homework is due

- Status: ok, valid, lint 0
- Home: `tabs:3\|header:band\|stats,button,collection>line>toggle,collection>line`
- Ideal: A week timetable grid (days by time), today highlighted, and a due list under it with days left; repeating classes entered once.
- Needs: calendar / week grid, repeating entries, days left, section
- Gaps: Reminders or notifications before homework is due; A real clock-time field for classes (start times are plain text)
- Shots: shots/timetable-light.png, shots/timetable-dark.png

Ideal match (0-3):

### routines

> save my push, pull and legs routines and start a workout from one of them

- Status: ok, valid, lint 4. There is a date and a number but no chart. Add a progress screen with a chart.
- Home: `tabs:3\|header:band\|stats,button,list`
- Ideal: Routine cards on home; Start copies the routine into a live workout with its exercises and last weights pre-filled.
- Needs: templates (copy rows into a new record), $last per exercise, session
- Gaps: Starting a workout with a whole routine's exercises added in one tap; for now each exercise is added with its own Add button
- Shots: shots/routines-light.png, shots/routines-dark.png

Ideal match (0-3):

