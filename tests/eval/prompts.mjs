// Evaluation prompts: the "north star" set (2026-12-11, chosen with the owner). Each is something a person would
// really type, and together they show what OneBase should be able to do if it is "Obsidian for your life". They are a
// target, not a regression set: most cannot be built well with the current blocks. `ideal` is what a great result
// looks like; `needs` names the abilities it depends on (the Toolkit v2 list). A run is judged by reading the result
// against `ideal`, and by how different the ten results look from each other. An optional `schema` is the person's
// existing tables for that prompt (my-day reads what other apps fill).
export const PROMPTS = [
  { slug: 'my-day', prompt: 'one screen for my day: how I slept, what I spent this week, my workouts this week and my habits for today',
    ideal: 'One dashboard of tiles in a grid, each fed by a different table the person already has; tapping a tile opens that app. No forms, no tabs.',
    needs: ['grid', 'cross-app data', 'big number', 'mini chart', 'open another app'],
    // The person's existing tables (what js/db.js schemaSummary sends: names and kinds, never rows). run.mjs passes it on,
    // so the builder can bind read slots to them. The baseline ran without it (docs/toolkit-v2-spec.md "Cross-app data").
    schema: [
      { table: 'sleep', columns: [{ name: 'night', kind: 'date' }, { name: 'hours', kind: 'number' }, { name: 'quality', kind: 'number' }] },
      { table: 'spending', columns: [{ name: 'date', kind: 'date' }, { name: 'amount', kind: 'number' }, { name: 'category', kind: 'text' }, { name: 'note', kind: 'text' }] },
      { table: 'workouts', columns: [{ name: 'started_at', kind: 'datetime' }, { name: 'kind', kind: 'text' }, { name: 'minutes', kind: 'number' }] },
      { table: 'habit_ticks', columns: [{ name: 'day', kind: 'date' }, { name: 'habit', kind: 'text' }] },
    ] },
  { slug: 'habit-squares', prompt: 'habit tracker with those squares like github, tap to tick off today and show my streaks',
    ideal: 'Today is a row of habits ticked in one tap; each habit has a heatmap of the last weeks and a streak count. No history list, no line chart.',
    needs: ['heatmap', 'row layout', 'streak', 'one-tap toggle per day'] },
  { slug: 'meal-week', prompt: 'plan my meals for the week, breakfast lunch and dinner each day, and make my shopping list from it',
    ideal: 'A week matrix (days by meals) filled by tapping a cell; a shopping list made from the planned meals with tick-off.',
    needs: ['matrix', 'cell tap to edit', 'list derived from another table', 'sheet'] },
  { slug: 'job-hunt', prompt: 'track my job applications: applied, interview, offer, rejected. remind me to follow up after a week',
    ideal: 'A board with a column per stage, cards moved between stages; follow-ups due shown first; a reminder a week after applying.',
    needs: ['board', 'move card between groups', 'days since', 'reminders'] },
  { slug: 'budget-left', prompt: 'monthly budget. I get paid 3200, rent is 1100, show me how much I have left in each category',
    ideal: 'A big "left this month" number, then a ring or bar per category against its own limit; adding a spend takes one tap and two fields.',
    needs: ['big number', 'ring', 'per-row goal', 'sum compared with a limit', 'grid'] },
  { slug: 'plants-photos', prompt: 'my houseplants with a photo of each and when each one needs water next',
    ideal: 'A photo grid of plants, thirstiest first, each with "water in 2 days" or "overdue"; one tap to mark watered; a detail page per plant.',
    needs: ['photo', 'grid', 'repeat interval', 'next due', 'reminders'] },
  { slug: 'weight-goal', prompt: 'I want to go from 92kg to 85kg by June. show me if I am on track',
    ideal: 'One screen: current weight large, a chart with the goal line and the pace needed, "on track / behind by 0.8kg", a one-field quick add.',
    needs: ['big number', 'chart with goal line', 'projection', 'goal with a date'] },
  { slug: 'coffee-sleep', prompt: 'does coffee after 2pm mess with my sleep? help me figure it out',
    ideal: 'Two quick logs (coffee with a time, sleep quality) and an answer card that compares nights with and without late coffee once there is enough data.',
    needs: ['two tables compared', 'insight card', 'in-app AI or compare', 'enough-data state'] },
  { slug: 'timetable', prompt: 'my class timetable for the week and what homework is due',
    ideal: 'A week timetable grid (days by time), today highlighted, and a due list under it with days left; repeating classes entered once.',
    needs: ['calendar / week grid', 'repeating entries', 'days left', 'section'] },
  { slug: 'routines', prompt: 'save my push, pull and legs routines and start a workout from one of them',
    ideal: 'Routine cards on home; Start copies the routine into a live workout with its exercises and last weights pre-filled.',
    needs: ['templates (copy rows into a new record)', '$last per exercise', 'session'] },
];

// The earlier set (2026-11): the owner's first real prompt and eight everyday trackers. The Marketplace gallery was
// built from these. Kept for comparisons and for SUBSET below.
export const LEGACY = [
  { slug: 'workout', prompt: 'want a workout app, I do cardio, upper body, lower body, and legs usually. So I need a way to track my workouts and see progress in my workouts. I want to save workouts really specifically and effectively. Keep in mind normal app dev practices and lifecycles and pages.' },
  { slug: 'plants', prompt: 'plant care tracker, watering fertilizer and stuff for my houseplants' },
  { slug: 'money', prompt: 'where does my money go' },
  { slug: 'habits', prompt: 'habit tracker' },
  { slug: 'reading', prompt: 'something for the books I read' },
  { slug: 'car', prompt: 'keep track of my car, gas and repairs' },
  { slug: 'sleep-mood', prompt: 'sleep and mood journal' },
  { slug: 'study', prompt: 'I want to time my study sessions for my classes' },
  { slug: 'bjj', prompt: 'jiu jitsu training log, classes, rolls and techniques I learn' },
];

// The 4-prompt real-model check for Phase 1b (opt-in, never in CI): a fresh workout, the owner's verbatim v4 edit
// request (an EDIT of the workout built by the first prompt: `base` names it), a packing list and one old prompt.
export const V4_EDIT = "Make each workout technique or cardio during an a workout into an active workout card then you can add a new rep to with a button to show that rep is competed, if you can't do this be clear about why and what's stopping you, or what abilities or ui features you need. I can request the dev";
export const SUBSET = [
  { slug: 'workout-fresh', prompt: 'Build me a workout tracker' },
  { slug: 'workout-v4-edit', prompt: V4_EDIT, edit: true, base: 'workout-fresh' },
  { slug: 'packing', prompt: 'packing list for my trip' },
  LEGACY.find((p) => p.slug === 'reading'),
  // Shape variety (0.5.1): none of these is a log, so tabs + history + chart would be the wrong answer.
  { slug: 'stock-whatif', prompt: 'an app to simply calculate stock what ifs' },
  { slug: 'bill-split', prompt: 'split a dinner bill with friends, with tip' },
  { slug: 'wedding-guests', prompt: 'plan my wedding guest list' },
  { slug: 'bills-due', prompt: 'which of my bills are due soon' },
];
