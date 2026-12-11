// What an experienced app developer already knows about common tracking domains.
// Matching recipes are added to the context of a NEW-interface request so a vague
// prompt ("workout tracker") comes back as a real app. Plain data, no logic beyond matching.

export const GENERAL_CHECKLIST = [
  'Checklist for any app (the 12 requirements, applied):',
  '- Name the shape (calculator, checklist, collection, planner, queue, log, session, dashboard) from the user\'s words; build that, not a generic tracker.',
  '- Home answers first in the structure the data has, then the main action one tap away. Not stats + button + list by habit.',
  '- Every table the app writes: added, seen, fixed and deleted in the app ("delete" access with an edit list, or row controls). Places besides home: tabs when there are two or more.',
  '- Use the domain\'s own words and the user\'s own numbers as defaults; every figure with its unit and period.',
  '- The user\'s existing tables (schema) can be read: a dashboard binds read slots to them.',
  '- Parent/child data (a session with many sets, a trip with stops) uses ref + scope; anything with a start and an end is a flow with Start/Finish.',
  '- No baked-in personal targets; say your assumptions and invite correction.',
].join('\n');

// A recipe line may differ per toolkit tier: a string is for every tier; {haiku?, sonnet?, opus?} gives each tier its own
// wording (a tier without one uses the next lower tier's; none at all: left out), so a domain note never points a model at
// pieces its tier can't use (js/spec.js tiers; 0.18.0 stage 3).
const ORDER = ['haiku', 'sonnet', 'opus'];
export function forTier(v, tier) {
  if (typeof v === 'string') return v;
  if (!v || typeof v !== 'object') return null;
  const at = ORDER.includes(tier) ? ORDER.indexOf(tier) : ORDER.length - 1;
  for (let i = at; i >= 0; i -= 1) if (typeof v[ORDER[i]] === 'string') return v[ORDER[i]];
  return null;
}

export const RECIPES = [
  {
    id: 'workouts', match: /workout|gym|lift|strength|training|exercise|\bsets?\b|\breps?\b|bodybuild|powerlift/i,
    title: 'Workouts and strength training',
    assumptions: ['A workout is a session of 2-5 exercises, each shown as a card with its sets (weight, reps, done).', 'Weight units are the user\'s own; do not label kg or lb.', 'Sessions are timed: Start workout, add exercise cards, log sets, Finish workout.'],
    intents: ['Start a workout and add exercises', 'Log a set in one tap (+ Set copies the last one)', 'See what I did last time', 'Check I am getting stronger'],
    screens: [{ haiku: 'tabs Training, History, Progress; home: sets this week as the hero, primary Start workout, recent workouts (open detail)', opus: 'tabs Training, History, Progress; home: sets this week as the hero, primary Start workout, a heatmap of training days, recent workouts (open detail)' }, 'active: count-up timer of the workout, stats (scope open), collection of exercise cards, form to add an exercise, primary Finish workout', 'workout_detail: stats scope row, the same cards read-only', 'history: period filter, workouts list (rule, edit)', 'progress: weight over time, sets per exercise'],
    stats: ['sets count', 'best (max) weight'],
    cards: 'workouts (flow, screen active) > exercises (child flow started_at/done_at, screen null; workout ref, name, rest_at) > sets (workout and exercise refs, weight default 20, reps whole default 8, done boolean, at); access delete. Active: collection exercises scope open; card title $row.name, badge $row.done_at, subtitle calc count of sets where done eq 1 (label sets done); value calc volume a weight b reps; children: collection sets scope parent sorted by at, line of stepper weight, stepper reps, toggle done; insert "+ Set" {workout:$open, exercise:$parent, weight:$last.weight, reps:$last.reps, done:0, at:$now}; stamp "Rest" cols [rest_at] and timer from rest_at seconds 90; finish row "Done"; all three when done_at empty; delete row "Remove" link. Add-exercise form: name (suggest). Mixed kinds: a choice column, one line per kind (when kind eq ...).',
    niceToHave: ['personal best per exercise (calc max of weight)', 'routines (start with copy)'],
  },
  {
    id: 'cardio', match: /\bruns?\b|running|jog|cycl|\bbik(e|ing)\b|\brides?\b|cardio|swim|\bwalks?\b|hik(e|ing)|\bpace\b|marathon/i,
    title: 'Running, cycling and cardio',
    assumptions: ['One row per activity: when, kind (choice), distance, duration (kind duration), notes.', 'Pace is derived from distance and duration; log both, do not ask for pace.', 'Distance unit is the user\'s own.'],
    intents: ['Log an activity right after finishing', 'See this week\'s total distance', 'See whether I am getting faster or going further'],
    screens: [{ haiku: 'home: distance this week as a hero number with trend, stat_tiles (activities, longest this month), primary Log activity', opus: 'home: distance this week as a hero number with trend, a sparkline of distance per day, a heatmap of active days, primary Log activity' }, 'log: a sheet form (when, kind with options, distance, duration, notes)', 'history tab: kind chips filter, list rule:true edit:true', 'progress (if asked): distance by month (bar), a goal_chart for a race target'],
    stats: ['activities count', 'distance sum', 'longest (max distance)'],
    niceToHave: ['pace per activity and best pace (future)', 'live Start/Stop as a flow with a count-up timer block', 'Share button on the history list (share line with date ddd D MMM)'],
  },
  {
    id: 'habits', match: /habit|streak|routine|daily check|every day|check[- ]?in/i,
    title: 'Habits and streaks',
    assumptions: ['A tick is one row: day and habit (a choice column; the habits are its options).', 'Ticking today is one tap that a second tap undoes (the habit_grid does this), not a form.', 'A streak per habit is calc streak with where habit eq that habit.'],
    intents: ['Tick today in one tap', 'See how consistent I have been', 'Keep each streak going'],
    screens: ['home: a figure or two for the week (stat_tiles: ticks this week), then the habit_grid (one-tap ticks, a streak per habit)', 'a history tab: every tick in a list with edit:true, to fix or delete one', 'more habits: the user edits the options (say so)'],
    stats: ['streak per habit', 'ticks this week'],
    niceToHave: ['a ring per habit toward a weekly target', 'reminders (out of scope)'],
  },
  {
    id: 'spending', match: /spend|spent|money|expense|budget|cost|purchase|where does my/i,
    title: 'Spending and budget',
    assumptions: ['One row per expense: date, amount (currency), category, note.', 'Categories are a choice column with starter options, or a categories slot with a monthly limit when the user talks about budgets.', 'With limits: what is left matters most (calc left), per category and in total.'],
    intents: ['Add an expense in seconds', 'See where the money goes this month', 'Find a past expense'],
    screens: ['home: spent this month as a hero number (better down, trend), top_bars by category this month, a quick_add (amount, category)', 'with limits: a hero of what is left, ring_set per category (rowOpen to a category screen with its spends and a quick_add scope row)', 'history tab: category chips filter, list rule:true edit:true sorted by date'],
    stats: ['total sum', 'left (limit minus used)', 'largest max'],
    niceToHave: ['recurring expenses (future)', 'split by person (out of scope)'],
  },
  {
    id: 'reading', match: /\bbooks?\b|reading|\bread\b|novel|library|to-?read/i,
    title: 'Reading list',
    assumptions: ['One row per book: title, author, status (choice: Want to read, Reading, Finished), rating (number, control rating, format stars), finished date, notes, position (number, for the to-read queue order).', 'The want-to-read list uses reorder by position so the user drags their queue; the library has a search block over title and author.', 'Reading sessions or page counts are future.'],
    intents: ['Add a book I want to read', 'Mark what I am reading or finished', 'See what I read this year and what I rated highest'],
    screens: ['home: what I am reading now as cards, the want-to-read queue (reorder), primary Add a book (a sheet)', 'library: search (title, author), status chips filter, list rule:true edit:true limit 100', 'stats (if asked): books finished as stat_tiles, finished by month (bar)'],
    stats: ['books count', 'average rating', 'best rating'],
    cards: 'For books being read: collection books (where status eq Reading) of cards (title $row.title, subtitle $row.author) with a stepper on pages_read, a toggle finished, a stamp action finished_at, delete link; needs a number column pages_read and a boolean finished.',
    niceToHave: ['reading goal (future)', 'pages per day (future)', 'quotes (future)'],
  },
  {
    id: 'meals', match: /meal|\beat\b|\bate\b|eating|food|calorie|nutrition|diet|protein|macro|breakfast|dinner/i,
    title: 'Meals and nutrition',
    assumptions: ['One row per meal or snack: when, meal type, what, calories (optional), notes.', 'Calories and macros are optional; plain "what I ate" must be quick.', 'No targets baked in; the user sets their own.'],
    intents: ['Log what I just ate', 'See today and this week at a glance', 'Spot patterns in what I eat'],
    screens: ['planning meals: week_planner (days by meal, tap a cell to fill it, nav to next week) with what is planned today beside it, and a list of meals with edit:true on another tab', 'logging what was eaten: today as a timeline, calories this week as stat_tiles, a quick_add', 'trends (if asked): calories by day (bar)'],
    stats: ['meals count', 'calories sum', 'average calories'],
    niceToHave: ['protein/carbs/fat columns (future)', 'daily calorie goal (future)', 'favourite meals shortcut'],
  },
  {
    id: 'sleep', match: /sleep|mood|journal|energy|feeling|diary|stress|gratitude/i,
    title: 'Sleep and mood journal',
    assumptions: ['One row per day: date, hours slept, mood 1-5 and energy 1-5 (control slider or rating), note.', 'Sleep can be a flow (Going to bed / Woke up) if the user wants timing; default to simple daily entries.', 'No medical claims; only show the user\'s own numbers.'],
    intents: ['Log today in under 10 seconds', 'See my last week', 'Notice what goes with good days'],
    screens: [{ haiku: 'home: last night as a hero number, stat_tiles of average sleep and mood this week, a quick_add (hours, mood)', opus: 'home: last night as a hero number, sparklines of sleep and mood, a quick_add (hours, mood)' }, { haiku: 'a question ("does X affect my sleep"): two stat_tiles side by side, the figure with X and without it (where on each)', opus: 'a question ("does X affect my sleep"): two quick logs and an insight comparing them (lag 1 for the next night), or the figure with and without X side by side' }, 'history tab: period filter, list rule:true edit:true'],
    stats: ['average hours', 'average mood'],
    niceToHave: ['tags on entries (caffeine, exercise)', 'good nights marked on a month_calendar'],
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
    id: 'calculator', match: /calculat|what[- ]?ifs?\b|\bsplit\b|\btips?\b|\bloan|mortgage|interest|compound|convert|conversion|percent|\broi\b|profit|\bgains?\b|\bstocks?\b|invest|how much|estimat|\bratio\b|break[- ]?even/i,
    title: 'Calculators and what-ifs',
    assumptions: ['The user wants answers from numbers they type, instantly; nothing must be saved to get an answer.', 'Use the numbers in their message as defaults (for "bought at 288, up 800%" the defaults are 288 and 800).', 'Percent inputs are typed as whole percents (800 means 800%).'],
    intents: ['Type or nudge the numbers and see the answer immediately', 'Try another what-if by changing one number', 'Optionally save a scenario to compare later'],
    screens: ['home: calculator block (inputs with kinds currency/percent/whole, outputs with formats, 1-2 big headline answers, a note per output when the maths is not obvious)', 'optional: saved scenarios list on home under the calculator or on a second screen (calculator save into a scenarios slot)'],
    stats: ['none unless scenarios are saved (then count, best result)'],
    niceToHave: ['save scenario', 'a slider for the what-if number', 'notes field on scenarios'],
  },
  {
    id: 'generic', fallback: true, match: /./,
    title: 'Anything else: pick the shape first',
    assumptions: ['Read what the user wants to DO: work something out (calculator), get things done (checklist), keep and browse things (collection), plan dates ahead (planner), work through items (queue), look back over time (log), or run a live activity (session).', 'Pick domain column names yourself; the user binds them to a table.'],
    intents: ['The one job the user named, done on home in as few taps as possible', 'At most 2 follow-up intents the shape implies'],
    screens: ['calculator: one screen, calculator block', 'checklist: grouped items with toggles, progress, add form', 'collection: a list with search and edit, a detail screen (detail_header), an add sheet', { haiku: 'planner: week_planner or month_calendar when items sit on days; due items sorted by days_left', opus: 'planner: a matrix or calendar when items sit on days or times; due items sorted by days_left' }, { haiku: 'log: the answer first (hero, stat_tiles, goal_chart), quick_add; a history tab to fix entries', opus: 'log: the answer first (hero, stat_tiles, sparkline, heatmap), quick_add; a history tab to fix entries' }, { haiku: 'dashboard over existing tables: stat_tiles and lists of each table', sonnet: 'dashboard over existing tables: a grid of tiles with open {app}', opus: 'dashboard over existing tables: a grid or pager of tiles with open {app}' }],
    stats: ['only stats that answer the user\'s question'],
    niceToHave: ['notes field', 'category as a choice column'],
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

// tier: the building model's toolkit tier (null: every piece).
export function formatRecipes(recipes, tier = null) {
  return (recipes || []).map((r) => [
    `Domain notes: ${r.title}`,
    `Assumptions: ${r.assumptions.join(' ')}`,
    `Intents: ${r.intents.join('; ')}.`,
    `Screens: ${r.screens.map((x) => forTier(x, tier)).filter(Boolean).join(' | ')}`,
    `Stats: ${r.stats.join(', ')}.`,
    ...(r.cards ? [`Cards: ${r.cards}`] : []),
    `Nice to have: ${r.niceToHave.join('; ')}.`,
  ].join('\n')).join('\n\n');
}
