// What an experienced app developer already knows about common tracking domains.
// Matching recipes are added to the context of a NEW-interface request so a vague
// prompt ("workout tracker") comes back as a real app. Plain data, no logic beyond matching.

export const GENERAL_CHECKLIST = [
  'Checklist for any app:',
  '- Home answers "how am I doing?" (1-2 stats blocks) and offers the ONE main action as the primary button.',
  '- Design for the 2-3 intents the user returns for; logging must take few taps (sensible defaults, suggest on text, datetime defaults to now).',
  '- 3+ destinations: use tabs (home first), not link buttons. A history screen (list, rule:true, edit:true, limit 50) with a filter block (category chips or period) so entries can be found and fixed; a progress screen with a period filter when there is a date plus a number. Home stats usually use range (e.g. this week).',
  '- Parent/child data (a session with many sets, a book with many readings) uses ref + scope, not one flat table. A session of items = a card per item, not a flat list.',
  '- Anything with a start and an end (workout, sleep, fast) is a flow with Start/Finish buttons so it survives a reload.',
  '- Do not bake in personal targets. Say your assumptions to the user and invite correction.',
].join('\n');

export const RECIPES = [
  {
    id: 'workouts', match: /workout|gym|lift|strength|training|exercise|\bsets?\b|\breps?\b|bodybuild|powerlift/i,
    title: 'Workouts and strength training',
    assumptions: ['A workout is a session of 2-5 exercises, each shown as a card with its sets (weight, reps, done).', 'Weight units are the user\'s own; do not label kg or lb.', 'Sessions are timed: Start workout, add exercise cards, log sets, Finish workout.'],
    intents: ['Start a workout and add exercises', 'Log a set in one tap (+ Set copies the last one)', 'See what I did last time', 'Check I am getting stronger'],
    screens: ['tabs Training, History, Progress; home: this-week stats (sets count, best weight), primary Start workout, recent workouts (open detail)', 'active: count-up timer of the workout, stats (scope open), collection of exercise cards, form to add an exercise, primary Finish workout', 'workout_detail: stats scope row, the same cards read-only', 'history: period filter, workouts list (rule, edit)', 'progress: period filter, weight over time, exercises by name'],
    stats: ['sets count', 'best (max) weight'],
    cards: 'workouts (flow, screen active) > exercises (child flow started_at/done_at, screen null; workout ref, name, rest_at) > sets (workout and exercise refs, weight default 20, reps whole default 8, done boolean, at); access delete. Active: collection exercises scope open; card title $row.name, badge $row.done_at, subtitle calc count of sets where done eq 1 (label sets done); value calc volume a weight b reps; children: collection sets scope parent sorted by at, line of stepper weight, stepper reps, toggle done; insert "+ Set" {workout:$open, exercise:$parent, weight:$last.weight, reps:$last.reps, done:0, at:$now}; stamp "Rest" cols [rest_at] and timer from rest_at seconds 90; finish row "Done"; all three when done_at empty; delete row "Remove" link. Add-exercise form: name (suggest). Mixed kinds: a choice column, one line per kind (when kind eq ...).',
    niceToHave: ['personal best per exercise (calc max of weight)', 'routines/templates (future)'],
  },
  {
    id: 'cardio', match: /\bruns?\b|running|jog|cycl|\bbik(e|ing)\b|\brides?\b|cardio|swim|\bwalks?\b|hik(e|ing)|\bpace\b|marathon/i,
    title: 'Running, cycling and cardio',
    assumptions: ['One row per activity: when, kind (choice), distance, duration (kind duration), notes.', 'Pace is derived from distance and duration; log both, do not ask for pace.', 'Distance unit is the user\'s own.'],
    intents: ['Log an activity right after finishing', 'See this week\'s total distance', 'See whether I am getting faster or going further'],
    screens: ['tabs Home, History, Progress; home: this-week stats (activities, total distance, longest), primary Log activity, last 3', 'log: form (when, kind with options, distance, duration, notes)', 'history: kind chips filter, list rule:true edit:true', 'progress: period filter, distance by month (bar), duration or distance over time (line)'],
    stats: ['activities count', 'distance sum', 'longest (max distance)'],
    niceToHave: ['weekly distance chart', 'pace per activity and best pace (future)', 'live Start/Stop as a flow with a count-up timer block', 'Share button on the history list (share line with date ddd D MMM)'],
  },
  {
    id: 'habits', match: /habit|streak|routine|daily check|every day|check[- ]?in/i,
    title: 'Habits and streaks',
    assumptions: ['A check-in is one row: day, habit name, done count or 1.', 'Show the streak with a stats item {calc:streak, of:checkins, col:day} and days since with days_since.', 'The habit list is free text with suggest so it learns the user\'s habits.'],
    intents: ['Check in today in one tap', 'See how consistent I have been', 'Add or review a habit'],
    screens: ['tabs Today, History, Progress; home: stats (check-ins this week and this month via range), primary Check in, last 5', 'checkin: form (date, habit suggest, note) then back', 'history: habit chips filter, list rule:true edit:true', 'progress: period filter, check-ins by month (bar), by habit (bar)'],
    stats: ['check-ins count', 'count per habit via a bar chart'],
    niceToHave: ['progress toward a weekly target (progress with a number goal)', 'reminders (out of scope)'],
  },
  {
    id: 'spending', match: /spend|spent|money|expense|budget|cost|purchase|where does my/i,
    title: 'Spending and budget',
    assumptions: ['One row per expense: date, amount (currency), category, note.', 'Categories are suggested from earlier entries, with a few starter options.', 'Budgets are future; show totals and the biggest expenses.'],
    intents: ['Add an expense in seconds', 'See where the money goes this month', 'Find a past expense'],
    screens: ['tabs Home, History, Insights; home: this-month stats (total, largest, entries via range), primary Add expense, last 5', 'add: form (amount, category options+suggest, date, note) then back', 'history: category chips filter, list rule:true edit:true sorted by date', 'insights: period filter, by category (bar sum), by month (bar sum)'],
    stats: ['total sum', 'largest max', 'entries count'],
    niceToHave: ['monthly budget per category (future)', 'recurring expenses (future)', 'split by person (out of scope)'],
  },
  {
    id: 'reading', match: /\bbooks?\b|reading|\bread\b|novel|library|to-?read/i,
    title: 'Reading list',
    assumptions: ['One row per book: title, author, status (choice: Want to read, Reading, Finished), rating (number, control rating, format stars), finished date, notes, position (number, for the to-read queue order).', 'The want-to-read list uses reorder by position so the user drags their queue; the library has a search block over title and author.', 'Reading sessions or page counts are future.'],
    intents: ['Add a book I want to read', 'Mark what I am reading or finished', 'See what I read this year and what I rated highest'],
    screens: ['tabs Reading, Library, Stats; home: stats (books, average rating), primary Add a book, currently reading list (filter status Reading)', 'add: form (title, author, status options, rating, finished date, notes) then back', 'library: search (title, author), status chips filter, list rule:true edit:true limit 100', 'stats: period filter, finished by month (bar), rating by status'],
    stats: ['books count', 'average rating', 'best rating'],
    cards: 'For books being read: collection books (where status eq Reading) of cards (title $row.title, subtitle $row.author) with a stepper on pages_read, a toggle finished, a stamp action finished_at, delete link; needs a number column pages_read and a boolean finished.',
    niceToHave: ['reading goal (future)', 'pages per day (future)', 'quotes (future)'],
  },
  {
    id: 'meals', match: /meal|\beat\b|\bate\b|eating|food|calorie|nutrition|diet|protein|macro|breakfast|dinner/i,
    title: 'Meals and nutrition',
    assumptions: ['One row per meal or snack: when, meal type, what, calories (optional), notes.', 'Calories and macros are optional; plain "what I ate" must be quick.', 'No targets baked in; the user sets their own.'],
    intents: ['Log what I just ate', 'See today and this week at a glance', 'Spot patterns in what I eat'],
    screens: ['tabs Today, History, Trends; home: this-week stats (meals, calories sum via range), primary Log a meal, last 5', 'log: form (when, meal options, what suggest, calories, notes) then back', 'history: meal type chips filter, list rule:true edit:true', 'trends: period filter, calories by day or month (bar), meals by type (bar count)'],
    stats: ['meals count', 'calories sum', 'average calories'],
    niceToHave: ['protein/carbs/fat columns (future)', 'daily calorie goal (future)', 'favourite meals shortcut'],
  },
  {
    id: 'sleep', match: /sleep|mood|journal|energy|feeling|diary|stress|gratitude/i,
    title: 'Sleep and mood journal',
    assumptions: ['One row per day: date, hours slept, mood 1-5 and energy 1-5 (control slider or rating), note.', 'Sleep can be a flow (Going to bed / Woke up) if the user wants timing; default to simple daily entries.', 'No medical claims; only show the user\'s own numbers.'],
    intents: ['Log today in under 10 seconds', 'See my last week', 'Notice what goes with good days'],
    screens: ['tabs Today, History, Trends; home: this-week stats (average sleep, average mood via range), primary Log today, last 3', 'log: form (date, hours, mood, energy, note) then back', 'history: period filter, list rule:true edit:true', 'trends: period filter, sleep over time (line), mood over time (line), mood by month (bar avg)'],
    stats: ['average hours', 'average mood', 'entries count'],
    niceToHave: ['correlation of sleep and mood (future)', 'tags like caffeine or exercise (future)'],
  },
  {
    id: 'packing', match: /\bpack(ing)?\b|checklist|check list|to-?do|shopping list|grocery list|chores|errands/i,
    title: 'Packing lists and checklists',
    assumptions: ['One row per item: name, category (choice or text), quantity (number whole, optional), packed (boolean).', 'A trip or list is optional; keep one list unless the user names several.', 'Ticking is one tap on a toggle, no form.'],
    intents: ['Add an item fast', 'Tick things off as I pack', 'See what is still left'],
    screens: ['home: stats (items count, left to pack via where packed eq 0), collection of items grouped by category as lines (title $row.name, value $row.qty, toggle packed), form to add an item'],
    stats: ['items count', 'left to pack (where packed eq 0)'],
    cards: 'collection items sort category, groupBy category, groupTemplate card (title $group, action insert "+ Item" set {category:$group, packed:0}), template line (title $row.name, value $row.qty, toggle packed, action delete row if offered); access write, or delete when Remove exists; minVersion 0.5.0. A card with a progress of packed items (calc count where packed eq 1 against a number goal) is optional.',
    niceToHave: ['several named trips (future: needs parent slot with ref)', 'templates for repeat trips (future)'],
  },
  {
    id: 'generic', fallback: true, match: /./,
    title: 'Generic "track X"',
    assumptions: ['One main record per thing tracked, with a date or datetime, a number if anything is measurable, and a note.', 'If one thing contains many (a trip with stops, a project with tasks) use two slots with a ref.', 'Pick sensible column names yourself; the user binds them to a table.'],
    intents: ['Add an entry quickly', 'See recent entries and a total or count', 'Look back over time'],
    screens: ['tabs Home, History (+ Progress when there is a number); home: stats scoped with range, primary Add button, last 3', 'add: form then back', 'history: filter (text chips or period), list rule:true edit:true limit 50', 'progress: period filter, line or bar chart when there is a date and a number'],
    stats: ['entries count', 'sum or average of the main number'],
    niceToHave: ['notes field', 'category with options'],
  },
];

// Matching recipes, best first (most keyword hits). The generic one only when nothing else matches.
export function pickRecipes(text, max = 2) {
  const t = String(text || '');
  const hits = RECIPES.filter((r) => !r.fallback).map((r) => {
    const re = new RegExp(r.match.source, r.match.flags.includes('g') ? r.match.flags : `${r.match.flags}g`);
    return { r, n: (t.match(re) || []).length };
  }).filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
  if (!hits.length) return RECIPES.filter((r) => r.fallback).slice(0, max);
  return hits.slice(0, max).map((h) => h.r);
}

export function formatRecipes(recipes) {
  return (recipes || []).map((r) => [
    `Domain notes: ${r.title}`,
    `Assumptions: ${r.assumptions.join(' ')}`,
    `Intents: ${r.intents.join('; ')}.`,
    `Screens: ${r.screens.join(' | ')}`,
    `Stats: ${r.stats.join(', ')}.`,
    ...(r.cards ? [`Cards: ${r.cards}`] : []),
    `Nice to have: ${r.niceToHave.join('; ')}.`,
  ].join('\n')).join('\n\n');
}
