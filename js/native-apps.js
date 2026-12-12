// Ready-made apps for the phone's first run (docs/native-v1.md N5). Plain specs, validated by the same validateSpec as
// every other app; installing one makes no AI call and no network request.
//
// FITNESS is bound to the three tables the Apple Health connector writes (js/connector-health.js: workouts, steps_daily,
// body_weight), so once Health is connected its samples show up here, and until then the person types their own rows in.
// MONEY is the Spend Log starter (js/starters.js), unchanged: its one table, expenses, starts empty.
import { HEALTH } from './connector-health.js';
import { STARTERS } from './starters.js';

const col = (t, key) => HEALTH.tables.find((x) => x.name === t).columns.find((c) => c.key === key);
const need = (slot, label, keys) => ({ slot, label, access: 'delete', columns: keys.map((k) => ({ ...col(slot, k) })) });

export const FITNESS_SPEC = {
  name: 'Fitness',
  icon: '🏃',
  description: 'Workouts, steps and weight, in one place on this phone.',
  minVersion: '0.17.0',
  look: { hue: 150, mood: 'calm', surface: 'cards', shape: 'soft', density: 'roomy' },
  needs: [
    need('workouts', 'Workouts', ['day', 'activity', 'started', 'minutes', 'km', 'kcal']),
    need('steps_daily', 'Steps', ['day', 'steps']),
    need('body_weight', 'Weight', ['day', 'kg']),
  ],
  tabs: [
    { screen: 'home', label: 'Workouts', icon: '🏃' },
    { screen: 'steps', label: 'Steps', icon: '👟' },
    { screen: 'weight', label: 'Weight', icon: '⚖️' },
  ],
  screens: [
    {
      id: 'home', title: 'Workouts', header: 'hero',
      hero: {
        type: 'hero_number', label: 'Active minutes this week', unit: 'min', better: 'up',
        value: { agg: 'sum', of: 'workouts', col: 'minutes', range: { col: 'day', period: 'week' } },
        trend: { calc: 'trend', agg: 'sum', of: 'workouts', col: 'minutes', period: 'week' },
      },
      blocks: [
        { type: 'form', slot: 'workouts', title: 'Log a workout', submit: 'Save workout', stamp: ['day', 'started'],
          fields: [{ col: 'activity', placeholder: 'Run, ride, lift', suggest: true }, { col: 'minutes', min: 1, max: 1000 }, { col: 'km', optional: true }, { col: 'kcal', optional: true }] },
        { type: 'list', slot: 'workouts', title: 'Recent workouts', cols: { title: 'activity', subtitle: 'day', value: 'minutes' }, sort: { col: 'day', dir: 'desc' }, limit: 30, edit: true, empty: 'No workouts yet. Log your first one above.' },
      ],
    },
    {
      id: 'steps', title: 'Steps',
      blocks: [
        { type: 'stats', slot: 'steps_daily', items: [{ label: 'Best day', agg: 'max', col: 'steps' }, { label: 'Average', agg: 'avg', col: 'steps' }, { label: 'Days logged', agg: 'count' }] },
        { type: 'form', slot: 'steps_daily', title: 'Today’s steps', submit: 'Save steps', stamp: ['day'], fields: [{ col: 'steps', min: 0, max: 200000 }] },
        { type: 'list', slot: 'steps_daily', title: 'Every day', cols: { title: 'day', value: 'steps' }, sort: { col: 'day', dir: 'desc' }, limit: 60, edit: true, empty: 'No steps yet.' },
      ],
    },
    {
      id: 'weight', title: 'Weight',
      blocks: [
        { type: 'chart', slot: 'body_weight', title: 'Weight over time', kind: 'line', x: 'day', y: 'kg' },
        { type: 'form', slot: 'body_weight', title: 'Log your weight', submit: 'Save weight', stamp: ['day'], fields: [{ col: 'kg', min: 20, max: 400 }] },
        { type: 'list', slot: 'body_weight', title: 'Every weigh-in', cols: { title: 'day', value: 'kg' }, sort: { col: 'day', dir: 'desc' }, limit: 60, edit: true, empty: 'No weigh-ins yet.' },
      ],
    },
  ],
};
export const MONEY_SPEC = STARTERS.expenses.spec;

// goal -> { key (the install source), spec, table names its bindings point at, connector tables to create first }
export const NATIVE_APPS = {
  fitness: { key: 'native-fitness', spec: FITNESS_SPEC, tables: HEALTH.tables },
  money: { key: 'starter-expenses', spec: MONEY_SPEC, tables: [{ name: 'expenses', columns: MONEY_SPEC.needs[0].columns }] },
};

// Identity bindings: each slot is the table of the same name, each column the column of the same key.
export function bindingsFor(spec) {
  const out = {};
  for (const n of spec.needs) out[n.slot] = { table: n.slot, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])), access: n.access };
  return out;
}
