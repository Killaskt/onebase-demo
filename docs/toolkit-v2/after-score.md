# Eval score: after

Date: 2026-12-11. Run folder: `/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/after-run`.

9/10 valid, 7 lint-clean, 1 failed, 0 missing, 12 gaps reported.

| Prompt | Status | Valid | Errors | Lint | Screens | Blocks | Tabs | Gaps | Ideal (0-3) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| my-day | ok | yes | 0 | 0 | 1 | 2 | 0 | 1 |  |
| habit-squares | ok | yes | 0 | 0 | 1 | 1 | 0 | 1 |  |
| meal-week | ok | yes | 0 | 0 | 2 | 5 | 2 | 1 |  |
| job-hunt | ok | yes | 0 | 0 | 2 | 4 | 0 | 1 |  |
| budget-left | ok | yes | 0 | 0 | 2 | 7 | 0 | 2 |  |
| plants-photos | ok | yes | 0 | 1 | 3 | 4 | 2 | 1 |  |
| weight-goal | ok | yes | 0 | 1 | 2 | 5 | 0 | 1 |  |
| coffee-sleep | ok | yes | 0 | 0 | 3 | 10 | 2 | 1 |  |
| timetable | ok | yes | 0 | 0 | 3 | 5 | 0 | 1 |  |
| routines | failed | no | 1 | 0 | 0 | 0 | 0 | 2 |  |

## Distinctness

Distinctness: 9 home layouts across 9 apps (9 when repeated block types are merged, 9 by the order-free set of node types).
- no tab set is shared by two apps.
- block types used (25): action, badge, board, button, card, chart, collection, filter, form, grid, heatmap, insight, line, list, matrix, note, number, ring, row, section, sparkline, stack, stats, text, toggle

| Home signature | Apps |
| --- | --- |
| `tabs:0\|header:compact\|grid>(number,number,number),section>(collection>row>(stack>(text,text),number,action),button),board>stack>(text,text)` | job-hunt |
| `tabs:0\|header:compact\|matrix>stack>(text,text),section>(collection>row>(stack>(text,text),number,action),button),button` | timetable |
| `tabs:0\|header:compact\|stack>(matrix>text,stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap))` | habit-squares |
| `tabs:0\|header:hero\|grid>(number,number,number),collection>stack>(ring,text,number),section>form,section>form` | budget-left |
| `tabs:0\|header:hero\|stack>(grid>(number,number),chart),form,grid>(number,number),button` | weight-goal |
| `tabs:0\|header:none\|text,stack>(stack>(text,number,sparkline),stack>(text,number,sparkline),stack>(text,row>(number,number),heatmap),stack>(text,number,collection>line))` | my-day |
| `tabs:2\|header:band\|button,collection>card>(row>(stack>(text,text),number),action)` | plants-photos |
| `tabs:2\|header:compact\|insight,grid>(number,number),sparkline,form,button` | coffee-sleep |
| `tabs:2\|header:compact\|matrix>text,note` | meal-week |

## Per prompt

### my-day

> one screen for my day: how I slept, what I spent this week, my workouts this week and my habits for today

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:none\|text,stack>(stack>(text,number,sparkline),stack>(text,number,sparkline),stack>(text,row>(number,number),heatmap),stack>(text,number,collection>line))`
- Ideal: One dashboard of tiles in a grid, each fed by a different table the person already has; tapping a tile opens that app. No forms, no tabs.
- Needs: grid, cross-app data, big number, mini chart, open another app
- Gaps: Ticking habits or logging sleep and spending from this screen (it only reads your tables)
- Shots: shots/my-day-light.png, shots/my-day-dark.png

Ideal match (0-3):

### habit-squares

> habit tracker with those squares like github, tap to tick off today and show my streaks

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:compact\|stack>(matrix>text,stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap),stack>(row>(text,number),heatmap))`
- Ideal: Today is a row of habits ticked in one tap; each habit has a heatmap of the last weeks and a streak count. No history list, no line chart.
- Needs: heatmap, row layout, streak, one-tap toggle per day
- Gaps: A reminder to tick off habits each evening
- Shots: shots/habit-squares-light.png, shots/habit-squares-dark.png

Ideal match (0-3):

### meal-week

> plan my meals for the week, breakfast lunch and dinner each day, and make my shopping list from it

- Status: ok, valid, lint 0
- Home: `tabs:2\|header:compact\|matrix>text,note`
- Ideal: A week matrix (days by meals) filled by tapping a cell; a shopping list made from the planned meals with tick-off.
- Needs: matrix, cell tap to edit, list derived from another table, sheet
- Gaps: Generating the shopping list automatically from the planned meals (dishes have no ingredient data to read)
- Shots: shots/meal-week-light.png, shots/meal-week-dark.png

Ideal match (0-3):

### job-hunt

> track my job applications: applied, interview, offer, rejected. remind me to follow up after a week

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:compact\|grid>(number,number,number),section>(collection>row>(stack>(text,text),number,action),button),board>stack>(text,text)`
- Ideal: A board with a column per stage, cards moved between stages; follow-ups due shown first; a reminder a week after applying.
- Needs: board, move card between groups, days since, reminders
- Gaps: A push reminder a week after applying (the app can only show a follow-up list, not notify you)
- Shots: shots/job-hunt-light.png, shots/job-hunt-dark.png

Ideal match (0-3):

### budget-left

> monthly budget. I get paid 3200, rent is 1100, show me how much I have left in each category

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:hero\|grid>(number,number,number),collection>stack>(ring,text,number),section>form,section>form`
- Ideal: A big "left this month" number, then a ring or bar per category against its own limit; adding a spend takes one tap and two fields.
- Needs: big number, ring, per-row goal, sum compared with a limit, grid
- Gaps: Income of 3200 cannot be a figure the app subtracts from automatically; limits are set per category instead; Rent added automatically every month (no recurring entries yet)
- Shots: shots/budget-left-light.png, shots/budget-left-dark.png

Ideal match (0-3):

### plants-photos

> my houseplants with a photo of each and when each one needs water next

- Status: ok, valid, lint 1. Screen "all", block 1: the history list has no filter. Add a "filter" block for slot "plants" (a text column for chips, or a date column with periods).
- Home: `tabs:2\|header:band\|button,collection>card>(row>(stack>(text,text),number),action)`
- Ideal: A photo grid of plants, thirstiest first, each with "water in 2 days" or "overdue"; one tap to mark watered; a detail page per plant.
- Needs: photo, grid, repeat interval, next due, reminders
- Gaps: A photo for each plant (no image column or picture piece exists yet)
- Shots: shots/plants-photos-light.png, shots/plants-photos-dark.png

Ideal match (0-3):

### weight-goal

> I want to go from 92kg to 85kg by June. show me if I am on track

- Status: ok, valid, lint 1. Screen "history", block 1: the history list has no filter. Add a "filter" block for slot "weigh_ins" (a text column for chips, or a date column with periods).
- Home: `tabs:0\|header:hero\|stack>(grid>(number,number),chart),form,grid>(number,number),button`
- Ideal: One screen: current weight large, a chart with the goal line and the pace needed, "on track / behind by 0.8kg", a one-field quick add.
- Needs: big number, chart with goal line, projection, goal with a date
- Gaps: A reminder to weigh in each morning
- Shots: shots/weight-goal-light.png, shots/weight-goal-dark.png

Ideal match (0-3):

### coffee-sleep

> does coffee after 2pm mess with my sleep? help me figure it out

- Status: ok, valid, lint 0
- Home: `tabs:2\|header:compact\|insight,grid>(number,number),sparkline,form,button`
- Ideal: Two quick logs (coffee with a time, sleep quality) and an answer card that compares nights with and without late coffee once there is enough data.
- Needs: two tables compared, insight card, in-app AI or compare, enough-data state
- Gaps: Telling the time of each cup (only an after-2pm yes/no is stored)
- Shots: shots/coffee-sleep-light.png, shots/coffee-sleep-dark.png

Ideal match (0-3):

### timetable

> my class timetable for the week and what homework is due

- Status: ok, valid, lint 0
- Home: `tabs:0\|header:compact\|matrix>stack>(text,text),section>(collection>row>(stack>(text,text),number,action),button),button`
- Ideal: A week timetable grid (days by time), today highlighted, and a due list under it with days left; repeating classes entered once.
- Needs: calendar / week grid, repeating entries, days left, section
- Gaps: A reminder before homework is due
- Shots: shots/timetable-light.png, shots/timetable-dark.png

Ideal match (0-3):

### routines

> save my push, pull and legs routines and start a workout from one of them

- Status: failed. I couldn't produce a valid interface for that (Screen "workout_detail", block 2 › template › child 1 › template: subtitl
- Ideal: Routine cards on home; Start copies the routine into a live workout with its exercises and last weights pre-filled.
- Needs: templates (copy rows into a new record), $last per exercise, session
- Gaps: Creating a routine from a workout I already did; Preset sets and weights inside a routine

Ideal match (0-3):

