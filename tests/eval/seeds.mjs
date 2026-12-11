// Realistic sample rows for the north-star prompts (tests/eval/prompts.mjs), so the screenshots and the per-requirement
// checks judge what a person would see with a few weeks of real use, not "Sample 3" and a 19 hour night.
//
// Pure: no browser, no fs, no clock. Dates are relative to a fixed "today" passed in (default TODAY), so a re-run gives
// the same shots. Rows are written against LOGICAL tables (a sleep log has a night, hours and a quality), then mapped onto
// the columns the built spec actually has, whatever the builder named them (night / slept_on / day), so one seed serves
// every build of a prompt. A column the seed knows nothing about stays empty; a seed field with no column is dropped; a
// table the seed does not recognise falls back to the generic sample rows (source: 'generic').
//   seedPlanFor(slug, spec, { today }) -> [{ slot, columns, rows, source, unmapped }], parents before children.
import { sampleRows, seedOrder } from './score-lib.mjs';

export const TODAY = '2026-12-11';

const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

// today as a local noon Date (no time-zone drift when stepping days).
export function parseToday(today = TODAY) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today));
  if (!m) throw new Error(`today must look like 2026-12-11 (got ${today})`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (now, n) => { const d = new Date(now.getTime()); d.setDate(d.getDate() - n); return d; };

// A logical time: n days before today (negative = ahead), at h:m.
const at = (ago, h = 8, m = 0) => ({ ago, h, m });
const isAt = (v) => !!v && typeof v === 'object' && Number.isFinite(v.ago);
const wd = (dow) => ({ dow }); // weekday, 0 = Monday
const isWd = (v) => !!v && typeof v === 'object' && Number.isInteger(v.dow);

// A small deterministic random source (so ticks and sleep nights are the same on every run).
const rng = (seed) => () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

// Field: { aliases, unit? }. Table: { names, label?, fields, rows(ctx) }.
const f = (aliases, extra = {}) => ({ aliases, ...extra });

// ---- logical tables per prompt ----

const SLEEP_HOURS = [7.2, 6.5, 8.1, 7.6, 5.9, 7.0, 7.8, 6.9, 7.4, 6.2, 8.0, 7.1, 6.8, 7.5];
const DATE_ALIASES = ['date', 'day', 'on', 'when', 'at'];

const habitTicks = (names, days, odds) => {
  const r = rng(7);
  const out = [];
  for (let d = 1; d < days; d++) names.forEach((h, i) => { if (r() < odds[i % odds.length]) out.push({ habit: h, day: at(d) }); });
  return out;
};

const TABLES = {
  'my-day': () => [
    { names: ['sleep'], label: null, fields: { night: f(['night', 'slept_on', 'date', 'day', 'on']), hours: f(['hours', 'slept', 'duration', 'length']), quality: f(['quality', 'rating', 'score']) },
      rows: () => SLEEP_HOURS.map((h, i) => ({ night: at(i), hours: h, quality: 3 + (i % 3) })) },
    { names: ['spending', 'spend', 'expenses'], fields: { date: f(['date', 'spent_on', 'day', 'on']), amount: f(['amount', 'cost', 'price', 'spent']), category: f(['category', 'cat', 'type']), note: f(['note', 'notes', 'what', 'description']) },
      rows: () => [[0, 12.4, 'Food', 'Lunch'], [1, 38.9, 'Food', 'Groceries'], [2, 6.5, 'Transport', 'Bus pass top-up'], [3, 24.0, 'Fun', 'Cinema'], [4, 54.2, 'Food', 'Groceries'], [5, 9.8, 'Food', 'Coffee + snack'], [8, 45.0, 'Home', 'Lamp'], [9, 18.0, 'Transport', 'Taxi'], [11, 61.3, 'Food', 'Groceries']]
        .map(([d, amount, category, note]) => ({ date: at(d), amount, category, note })) },
    { names: ['workouts', 'workout', 'exercise'], fields: { started: f(['started_at', 'done_on', 'date', 'day', 'on', 'at']), kind: f(['kind', 'activity', 'type', 'name']), minutes: f(['minutes', 'length', 'duration', 'mins'], { unit: 'min' }) },
      rows: () => [[0, 'Run', 32], [2, 'Gym', 55], [3, 'Yoga', 40], [7, 'Run', 28], [9, 'Gym', 60], [11, 'Swim', 35], [14, 'Run', 30]].map(([d, kind, minutes]) => ({ started: at(d, 7, 30), kind, minutes })) },
    { names: ['habit_ticks', 'checkins', 'habits', 'ticks'], fields: { habit: f(['habit', 'name']), day: f(['day', 'date', 'on']) },
      rows: () => [...habitTicks(['Exercise', 'Read', 'Meditate', 'Drink water'], 10, [0.62, 0.8, 0.45, 0.9]), { habit: 'Read', day: at(0) }, { habit: 'Drink water', day: at(0) }] },
  ],

  'habit-squares': () => [
    { names: ['habits'], label: 'name', fields: { name: f(['name', 'habit', 'title']) }, rows: () => ['Exercise', 'Read', 'Meditate', 'Drink water', 'Sleep early'].map((name) => ({ name })) },
    { names: ['habit_ticks', 'checkins', 'ticks', 'ticked', 'log'], fields: { habit: f(['habit', 'name', 'which']), day: f(['day', 'date', 'on', 'when']) },
      rows: () => habitTicks(['Exercise', 'Read', 'Meditate', 'Drink water', 'Sleep early'], 90, [0.62, 0.8, 0.45, 0.9, 0.5]) },
  ],

  'meal-week': ({ dow }) => {
    const dishes = { Breakfast: ['Porridge', 'Eggs on toast', 'Yoghurt & granola', 'Porridge', 'Smoothie'], Lunch: ['Chicken wrap', 'Lentil soup', 'Leftover curry', 'Tuna salad', 'Falafel bowl'], Dinner: ['Chicken curry', 'Salmon & rice', 'Veg lasagne', 'Tacos', 'Stir fry', 'Pizza night'] };
    const meals = [];
    for (let i = 0; i < 6; i++) ['Breakfast', 'Lunch', 'Dinner'].forEach((m, j) => { if (i * 3 + j < 14) meals.push({ day: at(dow - i), meal: m, dish: dishes[m][i % dishes[m].length] }); });
    return [
      { names: ['meals', 'plan', 'mealplan'], label: 'dish', fields: { day: f(['day', 'date', 'on', 'when']), meal: f(['meal', 'slot', 'type', 'mealtime']), dish: f(['dish', 'name', 'food', 'title', 'what']) }, rows: () => meals },
      { names: ['shopping', 'ingredients', 'groceries', 'shoppinglist'], fields: { meal: f(['meal'], { ref: true }), name: f(['name', 'item', 'ingredient']), category: f(['category', 'aisle', 'section']), qty: f(['qty', 'quantity', 'amount']), bought: f(['bought', 'done', 'got', 'ticked', 'checked']) },
        rows: () => [['Chicken thighs', 'Meat & fish', 1, 0, 13], ['Salmon fillets', 'Meat & fish', 2, 0, 16], ['Spinach', 'Produce', 1, 1, 13], ['Onions', 'Produce', 3, 0, 13], ['Peppers', 'Produce', 3, 0, 16], ['Greek yoghurt', 'Dairy', 1, 0, 1], ['Milk', 'Dairy', 2, 1, 1], ['Lasagne sheets', 'Pantry', 1, 0, 10], ['Tortillas', 'Bakery', 1, 0, 11], ['Rice', 'Pantry', 1, 1, 16]]
          .map(([name, category, qty, bought, meal]) => ({ name, category, qty, bought: !!bought, meal: meal % 14 })) },
    ];
  },

  'job-hunt': () => [
    { names: ['applications', 'jobs', 'application'], fields: { company: f(['company', 'employer']), role: f(['role', 'job', 'title', 'position']), stage: f(['stage', 'status']), applied: f(['applied_on', 'applied_at', 'applied', 'date', 'on']), followed: f(['followed_up', 'followed_up_at', 'followedup', 'followed', 'followup']), notes: f(['notes', 'note']) },
      rows: () => [['Spotify', 'Product Designer', 'Applied', 9, 0, 'Referral from Maya'], ['Monzo', 'UX Designer', 'Applied', 12, 0, ''], ['Figma', 'Product Designer', 'Interview', 15, 1, '2nd round on Tue'], ['Deliveroo', 'Senior Designer', 'Applied', 3, 0, ''], ['Canva', 'Design Lead', 'Offer', 25, 1, 'Offer call Fri'], ['Wise', 'Product Designer', 'Rejected', 20, 1, ''], ['Ocado', 'UX Researcher', 'Interview', 10, 1, ''], ['BBC', 'Interaction Designer', 'Applied', 1, 0, '']]
        .map(([company, role, stage, d, fu, notes]) => ({ company, role, stage, applied: at(d, 9), followed: fu ? at(Math.max(d - 7, 0), 10) : null, notes })) },
  ],

  'budget-left': ({ dom }) => {
    const cats = [['Rent', 1100], ['Groceries', 400], ['Transport', 150], ['Eating out', 200], ['Bills', 250], ['Fun', 150]];
    // Spends stay inside this month, whatever "today" is.
    const spends = [['Rent', 1100, 10, 'December rent'], ['Groceries', 62.4, 1, 'Tesco'], ['Groceries', 48.1, 4, 'Lidl'], ['Groceries', 71.3, 8, 'Tesco'], ['Transport', 32, 9, 'Oyster top-up'], ['Transport', 18.5, 2, 'Uber'], ['Eating out', 46, 3, 'Dinner with Sam'], ['Eating out', 14.5, 6, 'Pizza'], ['Bills', 85, 7, 'Electric'], ['Bills', 32, 5, 'Phone'], ['Fun', 24, 5, 'Cinema'], ['Fun', 59, 0, 'Gig tickets']];
    return [
      { names: ['income', 'pay', 'salary'], fields: { amount: f(['amount', 'pay', 'salary']), day: f(['day', 'date', 'on', 'paid_on']) }, rows: () => [{ amount: 3200, day: at(dom - 1) }] },
      { names: ['categories', 'budgets', 'category', 'budget'], label: 'name', fields: { name: f(['name', 'category', 'title']), limit: f(['limit', 'amount', 'budget', 'monthly', 'planned']) }, rows: () => cats.map(([name, limit]) => ({ name, limit })) },
      { names: ['spends', 'expenses', 'spending', 'spend'], fields: { category: f(['category', 'budget', 'cat'], { ref: true }), amount: f(['amount', 'cost', 'spent']), day: f(['day', 'date', 'at', 'on', 'when']), note: f(['note', 'notes', 'what']) },
        rows: () => spends.map(([category, amount, d, note]) => ({ category, amount, day: at(Math.min(d, dom - 1), 18), note })) },
    ];
  },

  'plants-photos': () => [
    { names: ['plants', 'plant', 'houseplants'], fields: { name: f(['name', 'plant']), spot: f(['spot', 'location', 'room', 'place']), last: f(['last_watered', 'watered', 'last']), every: f(['every_days', 'every', 'interval', 'days']), next: f(['next_water', 'next', 'due', 'water_next']), notes: f(['notes', 'note']) },
      rows: () => [['Monstera', 'Living room', 6, 7], ['Fiddle leaf fig', 'Bedroom', 9, 10], ['Pothos', 'Kitchen', 2, 5], ['Snake plant', 'Hallway', 10, 14], ['Calathea', 'Bathroom', 4, 4], ['Peace lily', 'Office', 1, 5]]
        .map(([name, spot, ago, every]) => ({ name, spot, last: at(ago, 9), every, next: at(ago - every, 9), notes: '' })) },
  ],

  'weight-goal': () => [
    { names: ['weigh_ins', 'weighins', 'weights', 'weight', 'log'], fields: { at: f(['weighed_at', 'at', 'date', 'day', 'on', 'when']), kg: f(['kg', 'weight', 'weight_kg', 'weightkg']) },
      rows: () => Array.from({ length: 14 }, (_, i) => ({ at: at(65 - i * 5, 7, 15), kg: +(92 - i * 0.33 + (i % 3 === 1 ? 0.4 : 0) - (i % 4 === 2 ? 0.2 : 0)).toFixed(1) })) },
    { names: ['goals', 'goal'], fields: { start: f(['start_kg', 'start', 'from_kg']), target: f(['target_kg', 'target', 'goal_kg', 'to_kg']), by: f(['target_date', 'by', 'date', 'deadline']) },
      rows: () => [{ start: 92, target: 85, by: at(-201) }] },
  ],

  'coffee-sleep': () => {
    const r = rng(3);
    const nights = [];
    for (let i = 1; i <= 21; i++) {
      const late = r() < 0.45;
      nights.push({ i, late, hours: +(late ? 6.1 + r() * 1.0 : 7.0 + r() * 1.2).toFixed(1), quality: late ? 2 + Math.round(r()) : 3 + Math.round(r() * 2), cups: late ? 3 : 1 + Math.round(r()) });
    }
    return [
      { names: ['sleep'], fields: { night: f(['night', 'day', 'date', 'on', 'slept_on']), hours: f(['hours', 'slept', 'duration']), quality: f(['quality', 'rating', 'score']), coffee: f(['coffee']), note: f(['note', 'notes']) },
        rows: () => nights.map((s) => ({ night: at(s.i), hours: s.hours, quality: s.quality, coffee: s.late ? 'Late coffee' : 'No late coffee', note: '' })) },
      { names: ['coffee', 'coffees', 'caffeine'], fields: { day: f(['day', 'date', 'on', 'when']), cups: f(['cups', 'count', 'amount', 'number']), late: f(['late', 'after2pm', 'afternoon', 'after2']) },
        rows: () => nights.map((s) => ({ day: at(s.i + 1), cups: s.cups, late: s.late })) },
    ];
  },

  timetable: () => {
    const classes = [[0, 9, 'Maths', 'B12'], [0, 11, 'English', 'A3'], [0, 14, 'Biology', 'Lab 2'], [1, 9, 'History', 'C1'], [1, 13, 'Maths', 'B12'], [2, 10, 'Chemistry', 'Lab 1'], [2, 14, 'English', 'A3'], [3, 9, 'Maths', 'B12'], [3, 11, 'French', 'C4'], [4, 10, 'Biology', 'Lab 2'], [4, 13, 'PE', 'Gym']];
    const hw = [['Maths', 'Algebra worksheet 4', -2, 0], ['English', 'Essay draft: Macbeth', -5, 0], ['Biology', 'Cell diagram', 1, 0], ['History', 'Read ch. 7', -1, 1], ['French', 'Vocab list 12', -3, 0], ['Chemistry', 'Lab write-up', -8, 0]];
    return [
      { names: ['classes', 'class', 'lessons', 'timetable'], fields: { subject: f(['subject', 'class', 'name']), dow: f(['dow', 'weekday', 'day', 'dayofweek']), starts: f(['at', 'starts', 'start', 'time']), room: f(['room', 'where']) },
        rows: () => classes.map(([d, h, subject, room]) => ({ subject, dow: wd(d), starts: `${pad(h)}:00`, room })) },
      { names: ['homework', 'assignments', 'hw', 'tasks'], fields: { subject: f(['subject', 'class']), task: f(['task', 'title', 'homework', 'name']), due: f(['due', 'due_on', 'date', 'deadline']), done: f(['done', 'complete', 'completed']) },
        rows: () => hw.map(([subject, task, d, done]) => ({ subject, task, due: at(d), done: !!done })) },
    ];
  },

  routines: () => {
    const routines = ['Push', 'Pull', 'Legs'];
    const lifts = { Push: ['Bench press', 'Overhead press', 'Triceps pushdown'], Pull: ['Barbell row', 'Pull-up', 'Biceps curl'], Legs: ['Squat', 'Romanian deadlift', 'Calf raise'] };
    const items = routines.flatMap((name, ri) => lifts[name].map((exercise) => ({ routine: ri, name: exercise })));
    const sessions = [[2, 0], [4, 1], [7, 2], [9, 0]]; // [days ago, routine]
    const workouts = sessions.map(([d]) => ({ started: at(d, 18, 0), ended: at(d, 18, 52), notes: '' }));
    const exercises = [];
    const sets = [];
    sessions.forEach(([d, ri], wi) => lifts[routines[ri]].forEach((name, ei) => {
      exercises.push({ workout: wi, name, started: at(d, 18, ei * 15), done: at(d, 18, ei * 15 + 12), rest: at(d, 18, ei * 15 + 12) });
      for (let s = 0; s < 3; s++) sets.push({ workout: wi, exercise: exercises.length - 1, weight: 40 + ei * 10 + s * 2.5 + ri * 5, reps: 10 - s, done: true, at: at(d, 18, ei * 15 + s * 4) });
    }));
    return [
      { names: ['routines', 'routine', 'templates'], label: 'name', fields: { name: f(['name', 'title']) }, rows: () => routines.map((name) => ({ name })) },
      { names: ['routineexercises', 'routineitems', 'templateexercises'], fields: { routine: f(['routine', 'template'], { ref: true }), name: f(['name', 'exercise', 'title']) }, rows: () => items },
      { names: ['workouts', 'workout', 'sessions'], fields: { started: f(['started_at', 'started', 'at', 'date', 'day']), ended: f(['ended_at', 'ended', 'finished']), notes: f(['notes', 'note']) }, rows: () => workouts },
      { names: ['exercises', 'exercise', 'lifts'], label: 'name', fields: { workout: f(['workout', 'session'], { ref: true }), name: f(['name', 'exercise', 'title']), started: f(['started_at', 'started']), done: f(['done_at', 'finished']), rest: f(['rest_at', 'rest']) }, rows: () => exercises },
      { names: ['sets', 'set'], fields: { workout: f(['workout', 'session'], { ref: true }), exercise: f(['exercise', 'lift'], { ref: true }), weight: f(['weight', 'kg', 'load']), reps: f(['reps', 'repetitions']), done: f(['done', 'complete']), at: f(['at', 'logged_at', 'when']) }, rows: () => sets },
    ];
  },
};

// ---- mapping logical rows onto the spec's columns ----

const TEMPORAL = ['date', 'datetime', 'time'];
const classOf = (kind) => (TEMPORAL.includes(kind) ? 't' : kind === 'number' || kind === 'duration' ? 'n' : kind === 'boolean' ? 'b' : kind === 'ref' ? 'r' : 's');
const classOfValue = (v) => (isAt(v) ? 't' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : typeof v === 'string' ? 's' : null);

// Which column carries which logical field: [{ col, field }]. Aliases first (exact on the key, then the label, then
// containing), then, for dates, numbers and yes/no values only, the next unused field of the same kind.
export function mapColumns(table, need) {
  const cols = (need.columns || []).filter((c) => c && typeof c.key === 'string');
  const fields = Object.entries(table.fields).map(([name, d]) => ({ name, aliases: d.aliases.map(norm), ...d }));
  const used = new Set();
  const out = new Map();
  const take = (c, fld) => { out.set(c.key, fld); used.add(fld.name); };
  for (const pass of ['key', 'label', 'part']) {
    for (const c of cols) {
      if (out.has(c.key)) continue;
      const k = norm(pass === 'label' ? c.label : c.key);
      if (!k) continue;
      const hit = fields.find((fld) => !used.has(fld.name) && (pass === 'part' ? (k.length >= 4 && fld.aliases.some((a) => a.length >= 4 && (a.includes(k) || k.includes(a)))) : fld.aliases.includes(k)));
      if (hit) take(c, hit);
    }
  }
  // By kind: only when the logical field's values are of the column's class (a date for a date column).
  const sample = table.sample || [];
  for (const c of cols) {
    if (out.has(c.key) || !['t', 'n', 'b'].includes(classOf(c.kind))) continue;
    const hit = fields.find((fld) => !used.has(fld.name) && !fld.ref && sample.some((r) => classOfValue(r[fld.name]) === classOf(c.kind)));
    if (hit) take(c, hit);
  }
  return cols.map((c) => ({ col: c, field: out.get(c.key) || null }));
}

const matchScore = (table, need) => {
  const slot = norm(need.slot);
  const label = norm(need.label);
  let s = 0;
  if (table.names.some((n) => norm(n) === slot)) s += 5;
  else if (table.names.some((n) => label && norm(n) === label)) s += 4;
  else if (table.names.some((n) => slot.includes(norm(n)) || (label && label.includes(norm(n))))) s += 3;
  const hits = mapColumns(table, need).filter((m) => m.field).length;
  return { score: s + hits, hits, named: s > 0 };
};

// Needs matched to logical tables, best pairs first, one need per table: Map slot -> table.
export function matchTables(tables, needs) {
  const pairs = [];
  for (const n of needs) for (const t of tables) { const m = matchScore(t, n); if (m.named || m.hits >= 3) pairs.push({ n, t, ...m }); }
  pairs.sort((a, b) => b.score - a.score);
  const bySlot = new Map();
  const usedT = new Set();
  for (const p of pairs) {
    if (bySlot.has(p.n.slot) || usedT.has(p.t)) continue;
    bySlot.set(p.n.slot, p.t);
    usedT.add(p.t);
  }
  return bySlot;
}

const hhmm = (v) => `${pad(v.h)}:${pad(v.m)}`;

// One logical value as the value of column `col` (null when it does not fit).
export function toColumnValue(value, col, ctx) {
  if (value === null || value === undefined) return null;
  const kind = col.kind;
  if (isAt(value)) {
    const d = daysAgo(ctx.now, value.ago);
    if (kind === 'date') return ymdOf(d);
    if (kind === 'datetime') return `${ymdOf(d)}T${hhmm(value)}`;
    if (kind === 'time') return hhmm(value);
    if (kind === 'boolean') return 1;
    if (kind === 'text' || kind === 'longtext') return ymdOf(d);
    return null;
  }
  if (isWd(value)) {
    if (kind === 'weekday' || kind === 'number') return value.dow + 1;
    if (kind === 'choice' || kind === 'text') {
      const opts = Array.isArray(col.options) ? col.options : [];
      return opts.find((o) => norm(o).startsWith(norm(WEEKDAYS[value.dow]))) || (kind === 'text' ? WEEKDAYS[value.dow] : null);
    }
    return null;
  }
  if (typeof value === 'boolean') return kind === 'boolean' || kind === 'number' ? (value ? 1 : 0) : null;
  if (typeof value === 'number') {
    if (kind === 'number') return value;
    if (kind === 'duration') return Math.round(value * (ctx.unit === 'min' ? 60 : 1));
    if (kind === 'boolean') return value ? 1 : 0;
    if (kind === 'text' || kind === 'longtext') return String(value);
    return null;
  }
  if (typeof value === 'string') {
    if (kind === 'choice') {
      const opts = Array.isArray(col.options) ? col.options : [];
      if (!opts.length) return null;
      const exact = opts.find((o) => norm(o) === norm(value));
      if (exact) return exact;
      const part = opts.filter((o) => Math.min(norm(o).length, norm(value).length) >= 3 && (norm(o).includes(norm(value)) || norm(value).includes(norm(o))));
      if (part.length === 1) return part[0];
      // A stable guess: the first new value takes the first option, and so on, so one habit stays one habit.
      const map = (ctx.choiceMap[col.key] ||= new Map());
      if (!map.has(value)) map.set(value, opts[map.size % opts.length]);
      return map.get(value);
    }
    if (kind === 'text' || kind === 'longtext' || kind === 'tags') return value;
    if (kind === 'time') return /^\d{2}:\d{2}$/.test(value) ? value : null;
    if (kind === 'number') { const n = Number(value); return Number.isFinite(n) && value !== '' ? n : null; }
    return null;
  }
  return null;
}

// The rows of one need from its matched logical table. refIds: slot -> the ids its rows got (1-based); labels: slot ->
// the label of each of its rows (a ref given as text finds its row by label).
function rowsFor(table, need, { now, refIds, labels }) {
  const logical = table.rows();
  const mapping = mapColumns({ ...table, sample: logical }, need);
  const ctx = { now, choiceMap: {} };
  const rows = logical.map((lr, i) => {
    const row = {};
    for (const { col, field } of mapping) {
      let v = null;
      const lv = field ? lr[field.name] : undefined;
      if (col.kind === 'ref') {
        const ids = refIds[col.to] || [];
        if (typeof lv === 'number' && ids.length) v = ids[((lv % ids.length) + ids.length) % ids.length];
        else if (typeof lv === 'string' && ids.length) { const j = (labels[col.to] || []).findIndex((l) => norm(l) === norm(lv)); v = j >= 0 ? ids[j] : ids[i % ids.length]; }
        else if (ids.length) v = ids[i % ids.length];
      } else if (field) v = toColumnValue(lv, col, { ...ctx, unit: field.unit });
      if (v === null && col.kind === 'boolean') v = 0; // an unticked box is 0, never empty
      row[col.key] = v;
    }
    return row;
  });
  const labelField = table.label && table.fields[table.label] ? table.label : null;
  return { rows, labels: labelField ? logical.map((r) => String(r[labelField] ?? '')) : [], unmapped: mapping.filter((m) => !m.field && m.col.kind !== 'ref').map((m) => m.col.key) };
}

export const seededPrompts = () => Object.keys(TABLES);

// The seed tables for a spec: [{ slot, columns, rows, source, unmapped }], parents before children, ids 1..n as SQLite
// assigns them. A need the seed does not know gets the generic sample rows (source 'generic').
export function seedPlanFor(slug, spec, { today = TODAY, generic = 6 } = {}) {
  const now = parseToday(today);
  const dow = (now.getDay() + 6) % 7;
  const logical = TABLES[slug] ? TABLES[slug]({ now, dow, dom: now.getDate() }) : [];
  const needs = spec && Array.isArray(spec.needs) ? spec.needs : [];
  const matched = matchTables(logical, needs);
  const refIds = {};
  const labels = {};
  return seedOrder(needs).map((need) => {
    const columns = need.columns.map((c) => ({ key: c.key, kind: c.kind }));
    const table = matched.get(need.slot);
    let rows;
    let source;
    let unmapped = [];
    if (table) {
      const r = rowsFor(table, need, { now, refIds, labels });
      rows = r.rows; unmapped = r.unmapped; labels[need.slot] = r.labels; source = 'realistic';
    } else {
      rows = sampleRows(need, generic, { now, refIds });
      source = 'generic';
    }
    refIds[need.slot] = rows.map((_, i) => i + 1);
    return { slot: need.slot, columns, rows, source, unmapped };
  });
}
