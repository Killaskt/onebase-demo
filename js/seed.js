import { GALLERY } from './gallery.js';
// First-run data and the marketplace catalog. Every interface here is a plain spec.
import { batch, query } from './db.js';
import { GAPS_SQL } from './gaps.js';
import { FEEDBACK_SQL } from './feedback.js';
import { DRAFTS_SQL } from './drafts.js';
import { AGENT_LOG_SQL, AGENT_TOOLS_SQL } from './tools.js';
import { IMPORT_SQL } from './import-store.js';

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const today = () => daysAgo(0);

const GAMES = [
  [80, 142, 'Sunset Lanes'], [73, 156, 'Sunset Lanes'], [66, 131, 'Pin Palace'], [59, 168, 'Sunset Lanes'],
  [52, 174, 'Downtown Bowl'], [45, 149, 'Pin Palace'], [38, 187, 'Sunset Lanes'], [31, 162, 'Downtown Bowl'],
  [24, 195, 'Pin Palace'], [17, 171, 'Sunset Lanes'], [10, 203, 'Downtown Bowl'], [3, 184, 'Sunset Lanes'],
];
const EXPENSES = [
  [21, 54.2, 'Groceries'], [19, 12.5, 'Coffee'], [17, 38.0, 'Transport'], [14, 86.4, 'Groceries'], [12, 24.0, 'Bowling'],
  [10, 9.75, 'Coffee'], [8, 61.3, 'Dining'], [6, 45.0, 'Transport'], [3, 72.15, 'Groceries'], [1, 18.0, 'Bowling'],
];

const bowlingScorer = {
  name: 'Bowling Scorer',
  icon: '🎳',
  color: '#e8590c',
  description: 'Log each game with its date, score and location.',
  needs: [{
    slot: 'games', label: 'Bowling games', access: 'write',
    columns: [
      { key: 'date', kind: 'date', label: 'Date' },
      { key: 'score', kind: 'number', label: 'Score' },
      { key: 'location', kind: 'text', label: 'Location' },
    ],
  }],
  blocks: [
    {
      type: 'form', slot: 'games', title: 'Add a game', submit: 'Save game',
      fields: [
        { col: 'date', label: 'Date' },
        { col: 'score', label: 'Score', min: 0, max: 300, placeholder: '0 to 300' },
        { col: 'location', label: 'Location', placeholder: 'Where did you bowl?', suggest: true },
      ],
    },
    { type: 'list', slot: 'games', title: 'Recent games', cols: { title: 'location', subtitle: 'date', value: 'score' }, sort: { col: 'date', dir: 'desc' }, limit: 5 },
  ],
};

const sportsStats = {
  name: 'Sports Stats',
  icon: '📈',
  color: '#2f6fed',
  description: 'Average, best game and trend. Reads your games; never writes.',
  needs: [{
    slot: 'games', label: 'Games to analyse', access: 'read',
    columns: [
      { key: 'date', kind: 'date', label: 'Date' },
      { key: 'score', kind: 'number', label: 'Score' },
      { key: 'location', kind: 'text', label: 'Location' },
    ],
  }],
  blocks: [
    { type: 'stats', slot: 'games', items: [
      { label: 'Average', agg: 'avg', col: 'score' },
      { label: 'Best game', agg: 'max', col: 'score' },
      { label: 'Games', agg: 'count' },
    ] },
    { type: 'chart', slot: 'games', title: 'Score trend', kind: 'line', x: 'date', y: 'score' },
    { type: 'list', slot: 'games', title: 'Best games', rule: true, cols: { title: 'location', subtitle: 'date', value: 'score' }, sort: { col: 'score', dir: 'desc' }, filter: null, limit: 5 },
  ],
};

const expenseLog = {
  name: 'Expense Log',
  icon: '🧾',
  color: '#2b8a3e',
  description: 'Record what you spend, by category.',
  needs: [{
    slot: 'expenses', label: 'Expenses', access: 'write',
    columns: [
      { key: 'date', kind: 'date', label: 'Date' },
      { key: 'amount', kind: 'number', label: 'Amount', format: 'currency' },
      { key: 'category', kind: 'text', label: 'Category' },
    ],
  }],
  blocks: [
    {
      type: 'form', slot: 'expenses', title: 'Add an expense', submit: 'Save expense',
      fields: [
        { col: 'date', label: 'Date' },
        { col: 'amount', label: 'Amount', min: 0, step: 0.01, placeholder: '0.00' },
        { col: 'category', label: 'Category', options: ['Groceries', 'Dining', 'Coffee', 'Transport', 'Bowling', 'Other'] },
      ],
    },
    { type: 'stats', slot: 'expenses', items: [
      { label: 'Total spent', agg: 'sum', col: 'amount' },
      { label: 'Entries', agg: 'count' },
    ] },
    { type: 'list', slot: 'expenses', title: 'Recent expenses', cols: { title: 'category', subtitle: 'date', value: 'amount' }, sort: { col: 'date', dir: 'desc' }, limit: 6 },
  ],
};

// The worked example (also the one in the agent prompt, the no-key scripted workout and the Marketplace
// Training Log). Phase 1b card style: a workout is a flow, each exercise is a child flow shown as a card on the
// active screen, its sets are compact lines (steppers and a done toggle), "+ Set" copies the last set ($last),
// Done is hidden once an exercise is finished (when). Needs OneBase 0.4.1.
export const trainingLog = {
  name: 'Training Log',
  icon: '🏋️',
  color: '#2b8a3e',
  look: { hue: 20, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' },
  description: 'Log workouts as exercise cards with sets, rest timers and volume.',
  minVersion: '0.5.0',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete',
      flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [
        { key: 'started_at', kind: 'datetime' },
        { key: 'ended_at', kind: 'datetime' },
        { key: 'notes', kind: 'text' },
      ] },
    { slot: 'exercises', label: 'Exercises', access: 'delete',
      flow: { start: 'started_at', end: 'done_at', screen: null },
      columns: [
        { key: 'workout', kind: 'ref', to: 'workouts' },
        { key: 'name', kind: 'text' },
        { key: 'started_at', kind: 'datetime' },
        { key: 'done_at', kind: 'datetime' },
        { key: 'rest_at', kind: 'datetime' },
      ] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [
        { key: 'workout', kind: 'ref', to: 'workouts' },
        { key: 'exercise', kind: 'ref', to: 'exercises' },
        { key: 'weight', kind: 'number', default: 20 },
        { key: 'reps', kind: 'number', whole: true, default: 8 },
        { key: 'done', kind: 'boolean' },
        { key: 'at', kind: 'datetime' },
      ] },
  ],
  tabs: [
    { screen: 'home', label: 'Training', icon: '🏋️' },
    { screen: 'history', label: 'History', icon: '🕘' },
    { screen: 'progress', label: 'Progress', icon: '📈' },
  ],
  screens: [
    { id: 'home', title: 'Training', blocks: [
      { type: 'stats', slot: 'sets', range: { col: 'at', period: 'week' }, items: [{ label: 'Sets this week', agg: 'count' }, { label: 'Best weight', agg: 'max', col: 'weight' }] },
      { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
      { type: 'list', slot: 'workouts', title: 'Recent workouts', cols: { title: 'started_at', subtitle: 'notes' }, sort: { col: 'started_at', dir: 'desc' }, limit: 3, open: 'workout_detail' },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'timer', from: 'started_at', label: 'Workout' },
      { type: 'stats', slot: 'sets', scope: 'open', items: [{ label: 'Sets', agg: 'count' }, { label: 'Top weight', agg: 'max', col: 'weight' }] },
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', sort: { col: 'started_at', dir: 'asc' },
        template: { type: 'card', title: '$row.name', badge: '$row.done_at',
          subtitle: { calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }], label: 'sets done' },
          value: { calc: 'volume', of: 'sets', a: 'weight', b: 'reps', label: 'volume' }, children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', children: [
              { type: 'stepper', col: 'weight', label: 'weight', step: 2.5, min: 0, max: 999 },
              { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', style: 'secondary',
            set: { workout: '$open', exercise: '$parent', weight: '$last.weight', reps: '$last.reps', done: 0, at: '$now' }, when: { col: 'done_at', op: 'empty' } },
          { type: 'action', label: 'Rest', op: 'stamp', target: 'row', cols: ['rest_at'], style: 'secondary', when: { col: 'done_at', op: 'empty' } },
          { type: 'timer', from: 'rest_at', seconds: 90, label: 'Rest', when: { col: 'done_at', op: 'empty' } },
          { type: 'action', label: 'Done', op: 'finish', target: 'row', style: 'secondary', when: { col: 'done_at', op: 'empty' } },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
      { type: 'form', slot: 'exercises', title: 'Add an exercise', submit: 'Add exercise', scope: 'open', fields: [
        { col: 'name', label: 'Exercise', placeholder: 'Squat', suggest: true },
      ] },
      { type: 'button', label: 'Finish workout', action: 'finish', slot: 'workouts', style: 'primary' },
    ] },
    { id: 'history', title: 'History', blocks: [
      { type: 'filter', slot: 'workouts', col: 'started_at', periods: ['week', 'month', 'year', 'all'] },
      { type: 'list', slot: 'workouts', title: 'All workouts', rule: true, edit: true, cols: { title: 'started_at', subtitle: 'notes' }, sort: { col: 'started_at', dir: 'desc' }, limit: 50, open: 'workout_detail' },
    ] },
    { id: 'progress', title: 'Progress', blocks: [
      { type: 'filter', slot: 'sets', col: 'at', periods: ['month', 'year', 'all'] },
      { type: 'chart', slot: 'sets', title: 'Weight over time', kind: 'line', x: 'at', y: 'weight' },
      { type: 'chart', slot: 'exercises', title: 'Exercises done', kind: 'bar', x: 'name', groupBy: 'value', agg: 'count' },
    ] },
    { id: 'workout_detail', title: 'Workout', blocks: [
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ label: 'Sets', agg: 'count' }, { label: 'Top weight', agg: 'max', col: 'weight' }] },
      { type: 'collection', slot: 'exercises', scope: 'row', title: 'Exercises', sort: { col: 'started_at', dir: 'asc' },
        template: { type: 'card', title: '$row.name', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, template: { type: 'line', title: '$row.weight', value: '$row.reps' } },
        ] } },
    ] },
  ],
};

// Marketplace listing. `spec` present means it really installs; otherwise it is a placeholder.
// 0.4.0 preview: exercise cards built only from the new base blocks (collection, card, line,
// stepper, toggle, action). Marketplace only, so the cards can be tried before the agent learns
// them in Phase 1b.
export const workoutCards = {
  name: 'Workout Cards', icon: '🏋️', color: '#2b8a3e', minVersion: '0.4.0',
  description: 'Preview of 0.4.0: one card per exercise, sets with steppers and a done check.',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime', label: 'Started' }, { key: 'ended_at', kind: 'datetime', label: 'Ended' }] },
    { slot: 'exercises', label: 'Exercises', access: 'delete',
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text', label: 'Exercise' }, { key: 'done_at', kind: 'datetime', label: 'Done' }] },
    { slot: 'sets', label: 'Sets', access: 'delete',
      columns: [{ key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'reps', kind: 'number', label: 'Reps' }, { key: 'weight', kind: 'number', label: 'Weight' }, { key: 'done', kind: 'boolean', label: 'Done' }, { key: 'at', kind: 'datetime', label: 'Time' }] },
  ],
  screens: [
    { id: 'home', title: 'Workouts', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
      { type: 'list', slot: 'workouts', title: 'Past workouts', edit: true, cols: { title: 'started_at', value: 'ended_at' }, sort: { col: 'started_at', dir: 'desc' }, limit: 20 },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'card', title: 'Workout', subtitle: 'In progress', layout: 'row', children: [
        { type: 'action', label: 'Finish workout', op: 'finish', target: 'workouts', style: 'primary' },
      ] },
      { type: 'form', slot: 'exercises', scope: 'open', title: 'Add an exercise', submit: 'Add exercise', fields: [
        { col: 'name', label: 'Exercise', placeholder: 'Bench press', suggest: true },
      ] },
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', empty: 'No exercises yet. Add one above.',
        template: { type: 'card', title: '$row.name', badge: '$row.done_at', layout: 'column', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', children: [
              { type: 'stepper', col: 'weight', label: 'kg', step: 2.5, min: 0, max: 999 },
              { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', set: { exercise: '$parent', reps: 8, weight: 20, done: 0, at: '$now' }, style: 'secondary' },
          { type: 'action', label: 'Done', op: 'stamp', target: 'row', cols: ['done_at'], style: 'secondary' },
          { type: 'action', label: 'Remove', op: 'delete', target: 'row', style: 'link' },
        ] } },
    ] },
  ],
};

export const CATALOG = [
  {
    key: 'bowling', spec: bowlingScorer,
    chat: [
      { role: 'user', text: 'I want to log my bowling games: date, score and where I played.' },
      { role: 'agent', text: 'Built Bowling Scorer. It has a form that adds a row to your games table and a list of your five most recent games. It needs write access to one table with a date, a number and a text column.' },
    ],
  },
  {
    key: 'stats', spec: sportsStats,
    chat: [
      { role: 'user', text: 'Show me how my bowling is going: average, best game, and a trend over time.' },
      { role: 'agent', text: 'Built Sports Stats. It reads your games table and shows your average, best game and game count, a score trend chart, and a "Best games" list. The ranking rule for that list is yours to edit. It only asks for read access, so it can never change your data.' },
    ],
  },
  {
    key: 'expenses', spec: expenseLog,
    chat: [
      { role: 'user', text: 'A simple expense log. Date, amount, category.' },
      { role: 'agent', text: 'Built Expense Log. It adds rows to your expenses table and shows the total and your recent entries. It lives in the same database as your bowling games but only touches the expenses table.' },
    ],
  },
  {
    key: 'training', spec: trainingLog, preinstall: false, // marketplace only: a fresh install keeps just the first three
    chat: [
      { role: 'user', text: 'Build me a workout tracker: log sets with exercise, reps and weight, and show my progress.' },
      { role: 'agent', text: 'Built Training Log. I assumed you train in sessions of several exercises: Start workout opens a live workout screen, each exercise is a card with its sets (weight and reps steppers, a done tick, and + Set that copies your last set), Done finishes an exercise and Finish workout saves the session. You also get history, a page per workout and progress charts. Say if you would rather log single sets.' },
    ],
  },
  {
    key: 'workout-cards', spec: workoutCards, preinstall: false,
    chat: [
      { role: 'user', text: 'Show each exercise in my workout as a card: add sets, change reps and weight, tick sets done, and remove an exercise as a unit.' },
      { role: 'agent', text: 'Built Workout Cards (a 0.4.0 preview, written by hand while the agent learns the new pieces). Start a workout, add exercises, and each one gets a card with its sets.' },
    ],
  },
  ...GALLERY,
];

// App bookkeeping tables. Created with seed data on first run, or on their own
// for a database that doesn't have them yet (for example a restored file).
const META = [
  'CREATE TABLE IF NOT EXISTS _ob_interfaces (id TEXT PRIMARY KEY, spec TEXT, bindings TEXT, chat TEXT, position INTEGER, source TEXT)',
  'CREATE TABLE IF NOT EXISTS _ob_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, iface TEXT, spec TEXT, note TEXT, at TEXT)',
  GAPS_SQL,
  FEEDBACK_SQL,
  DRAFTS_SQL,
  AGENT_LOG_SQL, // 0.7.0: the agent chat's action log (local only)
  AGENT_TOOLS_SQL, // 0.7.0: per-interface agent tools switch
  ...IMPORT_SQL, // 0.8.0: import mappings, history and the rows each import added
];
export const META_SQL = META;

export function ensureMeta() {
  batch((exec) => META.forEach((sql) => exec(sql)));
}

export function seed(installInterface) {
  batch((exec) => {
    exec('CREATE TABLE games (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, score INTEGER, location TEXT)');
    exec('CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, amount REAL, category TEXT)');
    for (const [d, s, l] of GAMES) exec('INSERT INTO games (date, score, location) VALUES (?, ?, ?)', [daysAgo(d), s, l]);
    for (const [d, a, c] of EXPENSES) exec('INSERT INTO expenses (date, amount, category) VALUES (?, ?, ?)', [daysAgo(d), a, c]);
    META.forEach((sql) => exec(sql));
  });
  for (const item of CATALOG.filter((c) => c.spec && c.preinstall !== false)) {
    const slot = item.spec.needs[0];
    const cols = {};
    for (const c of slot.columns) cols[c.key] = c.key;
    installInterface(item.spec, { [slot.slot]: { table: slot.slot, columns: cols, access: slot.access } }, item.chat, item.key);
  }
}

export function isSeeded() {
  return query("SELECT name FROM sqlite_master WHERE name = '_ob_interfaces'").length > 0;
}
