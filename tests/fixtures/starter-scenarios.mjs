// Shared by the root render-model tests and the mobile adapter tests: put each starter app (js/starters.js) on a fresh
// database with a few deterministic rows, with the clock pinned to Wed 18 Jun 2025 10:30 local.
// `dbm` is a database module with the shared API (js/db.js on the web, mobile/src/db.js on the phone): only batch is used.
import { STARTERS } from '../../js/starters.js';
import { setNow } from '../../js/render.js';

export const STARTER_NOW = new Date(2025, 5, 18, 10, 30, 0);

// [date, score, location]: three games this month (one with no place), one last month, older ones, one outside 90 days.
export const GAME_ROWS = [
  ['2025-06-17', 180, 'Lucky Strike'],
  ['2025-06-10', 150, 'Lucky Strike'],
  ['2025-06-03', 210, null],
  ['2025-05-20', 120, 'Bowlero'],
  ['2025-05-05', 140, 'Bowlero'],
  ['2025-04-12', 160, 'Lucky Strike'],
  ['2025-01-10', 100, 'Home Lanes'],
];
// [date, amount, category]: this month and last month, so the trend has something to compare.
export const EXPENSE_ROWS = [
  ['2025-06-16', 12.5, 'Food'],
  ['2025-06-12', 40, 'Fuel'],
  ['2025-06-02', 7.25, 'Food'],
  ['2025-05-28', 60, 'Fuel'],
  ['2025-05-15', 20, 'Food'],
  ['2025-03-01', 99.99, 'Gifts'],
];
const SQL_TYPE = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT' };

// Creates the starter's table(s) (named after the slot, columns after the keys), fills them (rows: false leaves them
// empty) and returns the iface { spec, bindings } the renderer takes.
export function installStarter(dbm, key, { rows = true } = {}) {
  const spec = STARTERS[key].spec;
  const data = { games: GAME_ROWS, expenses: EXPENSE_ROWS };
  const bindings = {};
  dbm.batch((exec) => {
    for (const need of spec.needs) {
      const cols = need.columns.map((c) => c.key);
      exec(`DROP TABLE IF EXISTS "${need.slot}"`);
      exec(`CREATE TABLE "${need.slot}" (id INTEGER PRIMARY KEY AUTOINCREMENT, ${need.columns.map((c) => `"${c.key}" ${SQL_TYPE[c.kind] || 'TEXT'}`).join(', ')})`);
      if (rows) for (const r of data[need.slot]) exec(`INSERT INTO "${need.slot}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, r);
      bindings[need.slot] = { table: need.slot, columns: Object.fromEntries(cols.map((c) => [c, c])), access: need.access };
    }
  });
  return { id: key, spec, bindings };
}

// Runs fn with the clock pinned to STARTER_NOW: `new Date()` and Date.now() read it, and so does the renderer's own "now".
export function withStarterClock(fn) {
  const Real = globalThis.Date;
  const fixed = STARTER_NOW.getTime();
  class PinnedDate extends Real {
    constructor(...a) { if (a.length) super(...a); else super(fixed); }
    static now() { return fixed; }
  }
  globalThis.Date = PinnedDate;
  setNow(STARTER_NOW);
  try { return fn(); } finally { globalThis.Date = Real; setNow(null); }
}
