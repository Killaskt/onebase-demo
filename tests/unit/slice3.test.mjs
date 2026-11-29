// Slice 3: tab bar, where/range/filter blocks, edit and delete (with cascade).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec, tabsOf, WHERE_OPS, PERIODS, FILTER_PERIODS, BLOCK_TYPES } from '../../js/spec.js';
import { renderScreen, periodBounds, setNow, editFields, updateRow, deleteImpact, deleteRow } from '../../js/render.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const fd = (o) => ({ get: (k) => (k in o ? o[k] : null) });

// ---- a v2 spec with everything ----
const spec = () => ({
  name: 'Gym',
  needs: [
    { slot: 'sessions', access: 'write', columns: [{ key: 'at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
    { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'area', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'day', kind: 'date' }, { key: 'at', kind: 'datetime' }] },
    { slot: 'ro', access: 'read', columns: [{ key: 'x', kind: 'text' }] },
  ],
  screens: [
    { id: 'home', title: 'Home', blocks: [{ type: 'note', text: 'hi' }] },
    { id: 'history', title: 'History', blocks: [{ type: 'filter', slot: 'sets', col: 'area' }, { type: 'list', slot: 'sets', cols: { title: 'area' }, edit: true }] },
    { id: 'progress', title: 'Progress', blocks: [{ type: 'note', text: 'p' }] },
  ],
  tabs: [{ screen: 'home', label: 'Today', icon: '🏠' }, { screen: 'history', label: 'History' }, { screen: 'progress', label: 'Progress', icon: '📈' }],
});
const errs = (mut) => { const s = spec(); mut(s); return validateSpec(s); };
const blockErrs = (b, screenIdx = 1) => errs((s) => { s.screens[screenIdx].blocks = [b]; });

describe('constants and tabsOf', () => {
  test('exports', () => {
    assert.deepEqual(WHERE_OPS, ['eq', 'ne', 'gt', 'gte', 'lt', 'lte']);
    assert.deepEqual(PERIODS, ['today', 'week', 'month', 'year', 'last7', 'last30', 'last90']);
    assert.deepEqual(FILTER_PERIODS, [...PERIODS, 'all']);
    assert.ok(BLOCK_TYPES.includes('filter'));
  });
  test('tabsOf returns [] without tabs, for v1 specs and bad input', () => {
    assert.deepEqual(tabsOf(null), []);
    assert.deepEqual(tabsOf({ name: 'x', blocks: [] }), []);
    assert.deepEqual(tabsOf({ screens: [{ id: 'a' }] }), []);
    assert.deepEqual(tabsOf({ blocks: [], tabs: [{ screen: 'a', label: 'A' }] }), []);
    assert.equal(tabsOf(spec()).length, 3);
    assert.equal(tabsOf(spec())[1].label, 'History');
  });
});

describe('validator: tabs', () => {
  test('the full spec is valid', () => assert.deepEqual(validateSpec(spec()), []));
  test('tabs are optional and unreachable screens stay an error without them', () => {
    assert.deepEqual(errs((s) => { delete s.tabs; }).filter((e) => /can't be reached/.test(e)).length, 2);
  });
  test('tab screens count as reachable', () => assert.deepEqual(errs(() => {}), []));
  test('v1 specs cannot have tabs', () => {
    const s = { name: 'x', needs: spec().needs, blocks: [{ type: 'note', text: 'a' }], tabs: [{ screen: 'home', label: 'A' }, { screen: 'b', label: 'B' }] };
    assert.match(validateSpec(s).join('|'), /tabs need screens/);
  });
  test('2 to 5 tabs', () => {
    assert.match(errs((s) => { s.tabs = [s.tabs[0]]; }).join('|'), /2 to 5 tabs/);
    assert.match(errs((s) => { s.tabs = []; }).join('|'), /2 to 5 tabs/);
    assert.match(errs((s) => { s.tabs = 'x'; }).join('|'), /2 to 5 tabs/);
    const six = errs((s) => { for (let i = 0; i < 4; i++) s.screens.push({ id: `s${i}`, title: 'S', blocks: [{ type: 'note', text: 'n' }] }); s.tabs = s.screens.slice(0, 6).map((x) => ({ screen: x.id, label: x.id })); });
    assert.match(six.join('|'), /2 to 5 tabs/);
    assert.deepEqual(errs((s) => { for (let i = 0; i < 2; i++) s.screens.push({ id: `s${i}`, title: 'S', blocks: [{ type: 'note', text: 'n' }] }); s.tabs = s.screens.slice(0, 5).map((x) => ({ screen: x.id, label: x.id })); }), []);
  });
  test('first tab must be the home screen', () => {
    assert.match(errs((s) => { s.tabs = [s.tabs[1], s.tabs[0]]; }).join('|'), /first tab must be the home screen "home"/);
  });
  test('unknown and duplicate screens', () => {
    assert.match(errs((s) => { s.tabs[1].screen = 'nope'; }).join('|'), /Tab 2 goes to unknown screen "nope"/);
    assert.match(errs((s) => { s.tabs[2].screen = 'history'; }).join('|'), /already a tab/);
  });
  test('label is required, icon is optional but short', () => {
    assert.match(errs((s) => { s.tabs[1].label = ' '; }).join('|'), /Tab 2 needs a label/);
    assert.match(errs((s) => { delete s.tabs[1].label; }).join('|'), /Tab 2 needs a label/);
    assert.match(errs((s) => { s.tabs[1].icon = 5; }).join('|'), /icon must be a short/);
    assert.match(errs((s) => { s.tabs[1].icon = 'this is far too long'; }).join('|'), /icon must be a short/);
    assert.match(errs((s) => { s.tabs[1] = null; }).join('|'), /Tab 2 must be an object/);
  });
});

describe('validator: where and range', () => {
  const list = (extra) => ({ type: 'list', slot: 'sets', cols: { title: 'area' }, ...extra });
  test('valid where and range on stats, chart and list', () => {
    const w = [{ col: 'area', op: 'eq', value: 'Legs' }, { col: 'reps', op: 'gte', value: 5 }, { col: 'day', op: 'lt', value: '2026-12-01' }];
    assert.deepEqual(blockErrs(list({ where: w, range: { col: 'at', period: 'week' } })), []);
    assert.deepEqual(blockErrs({ type: 'stats', slot: 'sets', items: [{ agg: 'count' }], where: w.slice(0, 1), range: { col: 'day', period: 'last30' } }), []);
    assert.deepEqual(blockErrs({ type: 'chart', slot: 'sets', kind: 'line', x: 'day', y: 'reps', where: [{ col: 'area', op: 'ne', value: 'Arms' }], range: { col: 'at', period: 'year' } }), []);
  });
  test('where: at most 3, must be a list of well-formed conditions', () => {
    const c = { col: 'area', op: 'eq', value: 'x' };
    assert.match(blockErrs(list({ where: [c, c, c, c] })).join('|'), /up to 3 conditions/);
    assert.match(blockErrs(list({ where: 'x' })).join('|'), /up to 3 conditions/);
    assert.match(blockErrs(list({ where: [null] })).join('|'), /needs col, op and value/);
    assert.match(blockErrs(list({ where: [{ col: 'nope', op: 'eq', value: 1 }] })).join('|'), /"nope" is not a column/);
    assert.match(blockErrs(list({ where: [{ col: 'area', op: 'like', value: 'x' }] })).join('|'), /op must be one of eq, ne, gt, gte, lt, lte/);
    assert.match(blockErrs(list({ where: [{ col: 'area', op: 'eq', value: true }] })).join('|'), /string or a number/);
    assert.match(blockErrs(list({ where: [{ col: 'area', op: 'eq', value: { a: 1 } }] })).join('|'), /string or a number/);
    assert.match(blockErrs(list({ where: [{ col: 'session', op: 'eq', value: 1 }] })).join('|'), /ref column/);
  });
  test('where: gt/gte/lt/lte need a number, date or datetime column; values must fit the column', () => {
    assert.match(blockErrs(list({ where: [{ col: 'area', op: 'gt', value: 'a' }] })).join('|'), /needs a number, date or datetime/);
    assert.match(blockErrs(list({ where: [{ col: 'reps', op: 'gt', value: 'many' }] })).join('|'), /must be a number/);
    assert.match(blockErrs(list({ where: [{ col: 'day', op: 'gte', value: 'yesterday' }] })).join('|'), /must look like 2026-11-28/);
    assert.match(blockErrs(list({ where: [{ col: 'day', op: 'gte', value: 5 }] })).join('|'), /must look like 2026-11-28/);
    assert.deepEqual(blockErrs(list({ where: [{ col: 'at', op: 'gte', value: '2026-11-01T08:00' }] })), []);
  });
  test('range: date or datetime column, known period', () => {
    assert.match(blockErrs(list({ range: { col: 'area', period: 'week' } })).join('|'), /range column "area" must be date or datetime/);
    assert.match(blockErrs(list({ range: { col: 'at', period: 'all' } })).join('|'), /range period must be one of/);
    assert.match(blockErrs(list({ range: { col: 'at', period: 'fortnight' } })).join('|'), /range period must be one of/);
    assert.match(blockErrs(list({ range: 'week' })).join('|'), /range needs col and period/);
    assert.match(blockErrs(list({ range: { col: 'nope', period: 'week' } })).join('|'), /"nope" is not a column/);
  });
  test('where and range only on stats, chart and list', () => {
    assert.match(blockErrs({ type: 'note', text: 'x', where: [] }).join('|'), /only apply to stats, chart or list/);
    assert.match(blockErrs({ type: 'form', slot: 'sets', fields: [{ col: 'reps' }], range: { col: 'at', period: 'week' } }).join('|'), /only apply to stats, chart or list/);
  });
});

describe('validator: filter block', () => {
  test('text and date filters are valid', () => {
    assert.deepEqual(blockErrs({ type: 'filter', slot: 'sets', col: 'area' }), []);
    assert.deepEqual(blockErrs({ type: 'filter', slot: 'sets', col: 'day' }), []);
    assert.deepEqual(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: ['week', 'month', 'year', 'all'] }), []);
    assert.deepEqual(blockErrs({ type: 'filter', slot: 'ro', col: 'x' }), []); // read-only slots can be filtered
  });
  test('slot and col must exist; col must be text or date/datetime', () => {
    assert.match(blockErrs({ type: 'filter', slot: 'zzz', col: 'area' }).join('|'), /unknown slot "zzz"/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'nope' }).join('|'), /"nope" is not a column/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'reps' }).join('|'), /filter column "reps" must be text or date or datetime/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'session' }).join('|'), /must be text or date or datetime/);
  });
  test('periods: only date columns, 2 to 5, known, unique', () => {
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'area', periods: ['week', 'month'] }).join('|'), /periods only apply to a date or datetime/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: ['week'] }).join('|'), /2 to 5 periods/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: ['today', 'week', 'month', 'year', 'last7', 'all'] }).join('|'), /2 to 5 periods/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: 'week' }).join('|'), /2 to 5 periods/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: ['week', 'decade'] }).join('|'), /periods must be from/);
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'at', periods: ['week', 'week'] }).join('|'), /must not repeat/);
  });
  test('at most 2 filter blocks per screen', () => {
    const f = (col) => ({ type: 'filter', slot: 'sets', col });
    assert.deepEqual(blockErrs(f('area')), []);
    assert.deepEqual(errs((s) => { s.screens[1].blocks = [f('area'), f('day')]; }), []);
    assert.match(errs((s) => { s.screens[1].blocks = [f('area'), f('day'), f('at')]; }).join('|'), /at most 2 filter blocks per screen/);
  });
  test('scope does not apply to a filter block', () => {
    assert.match(blockErrs({ type: 'filter', slot: 'sets', col: 'area', scope: 'open' }).join('|'), /scope only applies/);
  });
});

describe('validator: edit', () => {
  const list = (extra, slot = 'sets', title = 'area') => ({ type: 'list', slot, cols: { title }, ...extra });
  test('edit: true on a writable slot is valid, also with open', () => {
    assert.deepEqual(blockErrs(list({ edit: true })), []);
    assert.deepEqual(blockErrs(list({ edit: true, open: 'progress' })), []);
  });
  test('edit needs write access, must be true, and only applies to lists', () => {
    assert.match(blockErrs(list({ edit: true }, 'ro', 'x')).join('|'), /editable list needs write access on slot "ro"/);
    assert.match(blockErrs(list({ edit: 'yes' })).join('|'), /edit must be true/);
    assert.match(blockErrs({ type: 'note', text: 'n', edit: true }).join('|'), /edit only applies to a list/);
  });
});

// ---- SQL: where / range / filter ----
const wspec = {
  name: 'Gym',
  needs: [
    { slot: 'sessions', access: 'write', columns: [{ key: 'at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
    { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'area', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'day', kind: 'date' }, { key: 'at', kind: 'datetime' }] },
    { slot: 'logs', access: 'read', columns: [{ key: 'log', kind: 'ref', to: 'sessions' }, { key: 'n', kind: 'text' }] },
  ],
  screens: [{ id: 'home', title: 'Home', blocks: [] }],
};
const mk = (blocks, binds = {}) => ({
  spec: { ...wspec, screens: [{ id: 'home', title: 'Home', blocks }] },
  bindings: {
    sessions: { table: 'sessions', access: 'write', columns: { at: 'at', notes: 'notes' } },
    sets: { table: 'sets', access: 'write', columns: { session: 'session', area: 'area', reps: 'reps', day: 'day', at: 'at' } },
    logs: { table: 'logs', access: 'read', columns: { log: 'log', n: 'n' } },
    ...binds,
  },
});
const statVals = (html) => [...html.matchAll(/stat-value">([^<]*)</g)].map((m) => m[1]);
const titles = (html) => [...html.matchAll(/item-title">([^<]*)</g)].map((m) => m[1]);
// "Now" is Wednesday 2026-11-25 14:30 local time.
const NOW = new Date(2026, 10, 25, 14, 30);

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  for (const t of ['sessions', 'sets', 'logs']) db.run(`DROP TABLE IF EXISTS ${t}`);
  db.run('CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, at DATETIME, notes TEXT)');
  db.run('CREATE TABLE sets (id INTEGER PRIMARY KEY AUTOINCREMENT, session INTEGER, area TEXT, reps REAL, day DATE, at DATETIME)');
  db.run('CREATE TABLE logs (id INTEGER PRIMARY KEY AUTOINCREMENT, log INTEGER, n TEXT)');
  setNow(NOW);
});

describe('period boundaries', () => {
  const b = (p, now = NOW) => periodBounds(p, now);
  test('today, month, year, last N days', () => {
    assert.deepEqual(b('today'), { from: '2026-11-25', to: '2026-11-25' });
    assert.deepEqual(b('month'), { from: '2026-11-01', to: '2026-11-30' });
    assert.deepEqual(b('year'), { from: '2026-01-01', to: '2026-12-31' });
    assert.deepEqual(b('last7'), { from: '2026-11-19', to: '2026-11-25' });
    assert.deepEqual(b('last30'), { from: '2026-10-27', to: '2026-11-25' });
    assert.deepEqual(b('last90'), { from: '2026-08-28', to: '2026-11-25' });
    assert.equal(b('all'), null);
  });
  test('weeks start on Monday (Sunday belongs to the week before)', () => {
    assert.deepEqual(b('week'), { from: '2026-11-23', to: '2026-11-29' }); // Wednesday
    assert.deepEqual(b('week', new Date(2026, 10, 23, 0, 5)), { from: '2026-11-23', to: '2026-11-29' }); // Monday
    assert.deepEqual(b('week', new Date(2026, 10, 29, 23, 59)), { from: '2026-11-23', to: '2026-11-29' }); // Sunday
    assert.deepEqual(b('week', new Date(2026, 10, 30)), { from: '2026-11-30', to: '2026-12-06' }); // next Monday
  });
  test('month and week cross month and year ends in local time', () => {
    assert.deepEqual(b('week', new Date(2026, 0, 1)), { from: '2025-12-29', to: '2026-01-04' });
    assert.deepEqual(b('month', new Date(2024, 1, 10)), { from: '2024-02-01', to: '2024-02-29' });
    assert.deepEqual(b('last7', new Date(2026, 0, 3)), { from: '2025-12-28', to: '2026-01-03' });
  });
});

describe('where, range and filter blocks (SQL)', () => {
  beforeEach(() => {
    // dates around "now" (Wed 2026-11-25), a mix of date and datetime columns, one row with NULLs
    const rows = [
      ['Legs', 5, '2026-11-25', '2026-11-25T09:00'],   // today
      ['Arms', 8, '2026-11-23', '2026-11-23T00:00'],   // Monday this week
      ['Legs', 10, '2026-11-29', '2026-11-29T23:59'],  // Sunday this week
      ['Back', 12, '2026-11-22', '2026-11-22T23:59'],  // last Sunday: not this week
      ['Legs', 3, '2026-11-02', '2026-11-02T07:30'],   // this month
      ['Arms', 6, '2026-10-30', '2026-10-30T18:00'],   // last month, within last30
      ['Legs', 7, '2026-01-15', '2026-01-15T12:00'],   // this year
      ['Back', 9, '2025-12-31', '2025-12-31T23:59'],   // last year
      [null, null, null, null],
    ];
    for (const r of rows) db.run('INSERT INTO sets (area, reps, day, at) VALUES (?, ?, ?, ?)', r);
  });
  const list = (extra) => ({ type: 'list', slot: 'sets', cols: { title: 'area', value: 'reps' }, limit: 50, ...extra });
  const count = (extra, opts) => statVals(renderScreen(mk([{ type: 'stats', slot: 'sets', items: [{ agg: 'count' }], ...extra }]), 'home', opts))[0];

  test('where eq/ne: values are bound; ne keeps NULL rows', () => {
    assert.equal(count({ where: [{ col: 'area', op: 'eq', value: 'Legs' }] }), '4');
    assert.equal(count({ where: [{ col: 'area', op: 'ne', value: 'Legs' }] }), '5'); // Arms 2, Back 2, NULL
    assert.equal(count({ where: [{ col: 'area', op: 'eq', value: "x' OR 1=1 --" }] }), '0');
  });
  test('where gt/gte/lt/lte on numbers, combined with AND', () => {
    assert.equal(count({ where: [{ col: 'reps', op: 'gt', value: 8 }] }), '3');
    assert.equal(count({ where: [{ col: 'reps', op: 'gte', value: 8 }] }), '4');
    assert.equal(count({ where: [{ col: 'reps', op: 'lt', value: 6 }] }), '2');
    assert.equal(count({ where: [{ col: 'reps', op: 'lte', value: 6 }] }), '3');
    assert.equal(count({ where: [{ col: 'area', op: 'eq', value: 'Legs' }, { col: 'reps', op: 'gte', value: 7 }] }), '2');
  });
  test('where on dates compares days, for both date and datetime columns', () => {
    assert.equal(count({ where: [{ col: 'day', op: 'gte', value: '2026-11-23' }] }), '3');
    assert.equal(count({ where: [{ col: 'at', op: 'gte', value: '2026-11-23' }] }), '3');
    // lte a day includes datetimes later that day (11-22T23:59 is "on or before 11-22")
    assert.equal(count({ where: [{ col: 'at', op: 'lte', value: '2026-11-22' }] }), '5');
    assert.equal(count({ where: [{ col: 'at', op: 'eq', value: '2026-11-22' }] }), '1');
    assert.equal(count({ where: [{ col: 'at', op: 'gt', value: '2026-11-22T23:59' }] }), '3'); // a full datetime compares as stored
  });
  test('range periods against date and datetime columns', () => {
    for (const col of ['day', 'at']) {
      assert.equal(count({ range: { col, period: 'today' } }), '1', `today ${col}`);
      assert.equal(count({ range: { col, period: 'week' } }), '3', `week ${col}`); // 11-23, 11-25, 11-29
      assert.equal(count({ range: { col, period: 'month' } }), '5', `month ${col}`); // + 11-22 + 11-02
      assert.equal(count({ range: { col, period: 'year' } }), '7', `year ${col}`);
      assert.equal(count({ range: { col, period: 'last7' } }), '3', `last7 ${col}`); // 11-19..11-25: 11-25, 11-23, 11-22
      assert.equal(count({ range: { col, period: 'last30' } }), '5', `last30 ${col}`); // 10-27 .. 11-25
      assert.equal(count({ range: { col, period: 'last90' } }), '5', `last90 ${col}`); // 08-28 .. 11-25
    }
  });
  test('range works on lists and charts, NULL dates never match', () => {
    const t = titles(renderScreen(mk([list({ range: { col: 'at', period: 'week' }, sort: { col: 'day', dir: 'asc' } })]), 'home'));
    assert.deepEqual(t, ['Arms', 'Legs', 'Legs']);
    const chart = renderScreen(mk([{ type: 'chart', slot: 'sets', kind: 'bar', x: 'area', y: 'reps', groupBy: 'value', agg: 'sum', range: { col: 'day', period: 'week' } }]), 'home');
    assert.match(chart, /Legs/);
    assert.match(chart, /Arms/);
    assert.ok(!chart.includes('Back'));
    const line = renderScreen(mk([{ type: 'chart', slot: 'sets', kind: 'line', x: 'day', y: 'reps', range: { col: 'day', period: 'today' } }]), 'home');
    assert.match(line, /<svg/); // one point
  });
  test('where and range combine with the list rule filter', () => {
    const t = titles(renderScreen(mk([list({ filter: { col: 'area', value: 'Legs' }, where: [{ col: 'reps', op: 'gte', value: 7 }], range: { col: 'day', period: 'year' } })]), 'home'));
    assert.deepEqual(t.sort(), ['Legs', 'Legs']); // reps 10 (11-29) and 7 (01-15)
  });
  test('filter block, text: All, then one value; applies to stats, lists and charts of the same slot only', () => {
    const blocks = [
      { type: 'filter', slot: 'sets', col: 'area' },
      { type: 'stats', slot: 'sets', items: [{ agg: 'count' }, { agg: 'sum', col: 'reps' }] },
      list({}),
      { type: 'stats', slot: 'sessions', items: [{ agg: 'count' }] },
    ];
    const all = renderScreen(mk(blocks), 'home', { filters: {} });
    assert.deepEqual(statVals(all), ['9', '60', '0']);
    assert.match(all, /data-act="filter-set" data-block="home\.0" data-value=""/);
    assert.match(all, /fchip on" data-act="filter-set" data-block="home\.0" data-value=""/);
    for (const v of ['Arms', 'Back', 'Legs']) assert.match(all, new RegExp(`data-value="${v}"`));
    const legs = renderScreen(mk(blocks), 'home', { filters: { 'home.0': 'Legs' } });
    assert.deepEqual(statVals(legs), ['4', '25', '0']);
    assert.deepEqual(titles(legs).filter((x) => x !== '—'), ['Legs', 'Legs', 'Legs', 'Legs']);
    assert.match(legs, /fchip on" data-act="filter-set" data-block="home\.0" data-value="Legs"/);
    // a value that no longer exists is still shown and selected, and matches nothing
    const gone = renderScreen(mk(blocks), 'home', { filters: { 'home.0': "Zz'; DROP TABLE sets;--" } });
    assert.deepEqual(statVals(gone).slice(0, 1), ['0']);
    assert.equal(db.rowCount('sets'), 9);
  });
  test('filter block, date: first period is selected, "all" applies nothing, combined with where and a text filter', () => {
    const blocks = [
      { type: 'filter', slot: 'sets', col: 'area' },
      { type: 'filter', slot: 'sets', col: 'at', periods: ['week', 'month', 'year', 'all'] },
      { type: 'stats', slot: 'sets', items: [{ agg: 'count' }], where: [{ col: 'reps', op: 'gte', value: 6 }] },
    ];
    const def = renderScreen(mk(blocks), 'home');
    assert.deepEqual(statVals(def), ['2']); // week: reps 8 and 10
    assert.match(def, /seg-btn on" data-act="filter-set" data-block="home\.1" data-value="week"/);
    assert.equal((def.match(/class="seg-btn/g) || []).length, 4);
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { filters: { 'home.1': 'month' } })), ['3']); // + Back 12
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { filters: { 'home.1': 'year' } })), ['5']); // + Arms 6, Legs 7
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { filters: { 'home.1': 'all' } })), ['6']); // + Back 9
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { filters: { 'home.1': 'all', 'home.0': 'Legs' } })), ['2']); // Legs 10, 7
    // a period the block does not offer falls back to the first one
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { filters: { 'home.1': 'today' } })), ['2']);
  });
  test('scoped blocks keep their scope and add the filter', () => {
    const s = mk([
      { type: 'filter', slot: 'sets', col: 'area' },
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ agg: 'count' }] },
    ]);
    s.spec.screens = [
      { id: 'home', title: 'Home', blocks: [{ type: 'list', slot: 'sessions', cols: { title: 'notes' }, open: 'detail' }] },
      { id: 'detail', title: 'D', blocks: s.spec.screens[0].blocks },
    ];
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-25T08:00', 'a')");
    db.run("UPDATE sets SET session = 1 WHERE area = 'Legs'");
    assert.deepEqual(statVals(renderScreen(s, 'detail', { row: 1, filters: {} })), ['4']);
    assert.deepEqual(statVals(renderScreen(s, 'detail', { row: 1, filters: { 'detail.0': 'Arms' } })), ['0']);
    assert.deepEqual(statVals(renderScreen(s, 'detail', { row: 1, filters: { 'detail.0': 'Legs' } })), ['4']);
  });
  test('no filters in the spec: output is unchanged by the new options', () => {
    const a = renderScreen(mk([list({})]), 'home');
    const b = renderScreen(mk([list({})]), 'home', { filters: { 'home.5': 'x' }, now: new Date(2000, 0, 1) });
    assert.equal(a, b);
  });
  test('opts.now overrides the pinned clock', () => {
    const blocks = [{ type: 'stats', slot: 'sets', items: [{ agg: 'count' }], range: { col: 'day', period: 'today' } }];
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home')), ['1']);
    assert.deepEqual(statVals(renderScreen(mk(blocks), 'home', { now: new Date(2026, 10, 2, 9) })), ['1']); // the 11-02 row
  });
});

// ---- edit and delete ----
describe('edit rows', () => {
  const blocks = [{ type: 'list', slot: 'sets', cols: { title: 'area', value: 'reps' }, edit: true }];
  beforeEach(() => {
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-25T08:00', 'one')");
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-26T08:00', 'two')");
    db.run("INSERT INTO sets (session, area, reps, day, at) VALUES (1, 'Legs', 5, '2026-11-25', '2026-11-25T09:00')");
    db.run("INSERT INTO sets (session, area, reps, day, at) VALUES (1, 'Arms', 8, NULL, NULL)");
    db.run("INSERT INTO sets (session, area, reps, day, at) VALUES (2, 'Back', 3, '2026-11-26', '2026-11-26T09:30:15')");
  });

  test('an editable list renders tappable rows that open the edit sheet; with open, a pencil button does', () => {
    const html = renderScreen(mk(blocks), 'home');
    assert.match(html, /<button class="row item tap" data-act="edit-row" data-block="home\.0" data-row="3">/);
    assert.ok(!html.includes('open-row'));
    const both = renderScreen(mk([{ ...blocks[0], open: 'home' }]), 'home');
    assert.match(both, /data-act="open-row" data-to="home" data-row="3"/);
    assert.match(both, /<button class="item-edit" data-act="edit-row" data-block="home\.0" data-row="3" aria-label="Edit row">/);
    assert.equal((renderScreen(mk([{ ...blocks[0], edit: undefined }]), 'home').match(/edit-row/g) || []).length, 0);
  });

  test('editFields: non-ref columns, pre-filled, datetimes normalised for the input', () => {
    const m = editFields(mk(blocks), 'sets', 3);
    assert.deepEqual(m.fields.map((f) => f.key), ['area', 'reps', 'day', 'at']);
    assert.deepEqual(m.fields.map((f) => f.value), ['Back', '3', '2026-11-26', '2026-11-26T09:30']);
    assert.equal(editFields(mk(blocks), 'sets', 2).fields[2].value, ''); // NULLs are empty
    assert.equal(editFields(mk(blocks), 'sets', 99), null);
    assert.equal(editFields(mk(blocks), 'sets', 'x'), null);
  });

  test('updateRow: parameterised UPDATE by id, empty means NULL, only that row changes, ref untouched', () => {
    const before = db.query('SELECT * FROM sets ORDER BY id');
    updateRow(mk(blocks), 'sets', 2, fd({ area: "O'Brien'; DROP TABLE sets;--", reps: '9.5', day: '', at: '2026-11-27T10:15', session: '2' }));
    const after = db.query('SELECT * FROM sets ORDER BY id');
    assert.deepEqual(after[0], before[0]);
    assert.deepEqual(after[2], before[2]);
    assert.deepEqual(after[1], { id: 2, session: 1, area: "O'Brien'; DROP TABLE sets;--", reps: 9.5, day: null, at: '2026-11-27T10:15' });
    updateRow(mk(blocks), 'sets', 1, fd({ area: '', reps: '', day: '', at: '' }));
    assert.deepEqual(db.query('SELECT area, reps, day, at FROM sets WHERE id = 1')[0], { area: null, reps: null, day: null, at: null });
    assert.equal(db.rowCount('sets'), 3);
    assert.equal(db.rowCount('sessions'), 2);
  });
  test('updateRow rejects a non-number, a missing row, and read-only bindings; nothing changes', () => {
    const before = db.query('SELECT * FROM sets ORDER BY id');
    assert.throws(() => updateRow(mk(blocks), 'sets', 1, fd({ area: 'x', reps: 'lots', day: '', at: '' })), /must be a number/);
    assert.throws(() => updateRow(mk(blocks), 'sets', 99, fd({ area: 'x', reps: '1' })), /no longer exists/);
    const ro = mk(blocks, { sets: { table: 'sets', access: 'read', columns: { session: 'session', area: 'area', reps: 'reps', day: 'day', at: 'at' } } });
    assert.throws(() => updateRow(ro, 'sets', 1, fd({ area: 'x', reps: '1' })), /read access/);
    assert.deepEqual(db.query('SELECT * FROM sets ORDER BY id'), before);
  });
});

describe('delete rows', () => {
  const ifc = () => mk([{ type: 'list', slot: 'sessions', cols: { title: 'notes' }, edit: true }]);
  beforeEach(() => {
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-25T08:00', 'one')");
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-26T08:00', 'two')");
    db.run("INSERT INTO sessions (at, notes) VALUES ('2026-11-27T08:00', 'three')");
    db.run("INSERT INTO sets (session, area, reps) VALUES (1, 'a', 1), (1, 'b', 2), (1, 'c', 3), (2, 'd', 4)");
    db.run("INSERT INTO logs (log, n) VALUES (3, 'readonly-link')");
  });

  test('deleteImpact counts the rows pointing at this one, per slot', () => {
    const im = deleteImpact(ifc(), 'sessions', 1);
    assert.deepEqual(im.linked.map((l) => [l.slot, l.table, l.count, l.writable]), [['sets', 'sets', 3, true], ['logs', 'logs', 0, false]]);
    assert.equal(im.total, 3);
    assert.equal(im.blocked, false);
    assert.equal(deleteImpact(ifc(), 'sessions', 3).blocked, true); // a read-only slot has a row linked to it
    assert.deepEqual(deleteImpact(ifc(), 'sets', 1), { linked: [], total: 0, blocked: false });
  });
  test('deleteRow needs the explicit confirm', () => {
    assert.throws(() => deleteRow(ifc(), 'sessions', 1), /confirmation/);
    assert.throws(() => deleteRow(ifc(), 'sessions', 1, { confirm: 'yes' }), /confirmation/);
    assert.equal(db.rowCount('sessions'), 3);
    assert.equal(db.rowCount('sets'), 4);
  });
  test('cascade: deletes the row and exactly its linked rows; everything else stays', () => {
    const r = deleteRow(ifc(), 'sessions', 1, { confirm: true });
    assert.equal(r.table, 'sessions');
    assert.deepEqual(r.linked.map((l) => [l.table, l.count]), [['sets', 3]]);
    assert.deepEqual(db.query('SELECT id, notes FROM sessions ORDER BY id'), [{ id: 2, notes: 'two' }, { id: 3, notes: 'three' }]);
    assert.deepEqual(db.query('SELECT session, area FROM sets'), [{ session: 2, area: 'd' }]);
    assert.deepEqual(db.query('SELECT n FROM logs'), [{ n: 'readonly-link' }]);
  });
  test('a row with no children deletes alone', () => {
    deleteRow(ifc(), 'sessions', 2, { confirm: true });
    assert.deepEqual(db.query('SELECT id FROM sessions ORDER BY id'), [{ id: 1 }, { id: 3 }]);
    assert.equal(db.rowCount('sets'), 3); // session 2 had one set; it went with it
    assert.deepEqual(db.query('SELECT DISTINCT session FROM sets'), [{ session: 1 }]);
  });
  test('deleting a child row (no slot points at it) removes only that row', () => {
    const i = mk([{ type: 'list', slot: 'sets', cols: { title: 'area' }, edit: true }]);
    deleteRow(i, 'sets', 2, { confirm: true });
    assert.deepEqual(db.query('SELECT id FROM sets ORDER BY id'), [{ id: 1 }, { id: 3 }, { id: 4 }]);
    assert.equal(db.rowCount('sessions'), 3);
  });
  test('refuses (and deletes nothing) when a linked slot is read-only, when the row is gone, or the slot is read-only', () => {
    assert.throws(() => deleteRow(ifc(), 'sessions', 3, { confirm: true }), /only read/);
    assert.throws(() => deleteRow(ifc(), 'sessions', 99, { confirm: true }), /no longer exists/);
    const ro = mk([], { sessions: { table: 'sessions', access: 'read', columns: { at: 'at', notes: 'notes' } } });
    assert.throws(() => deleteRow(ro, 'sessions', 1, { confirm: true }), /read access/);
    assert.equal(db.rowCount('sessions'), 3);
    assert.equal(db.rowCount('sets'), 4);
    assert.equal(db.rowCount('logs'), 1);
  });
  test('delete is atomic: a failure part-way rolls the whole batch back', () => {
    // The linked sets are deleted first; a trigger then makes the session delete fail.
    db.run("CREATE TRIGGER no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'nope'); END");
    assert.throws(() => deleteRow(ifc(), 'sessions', 1, { confirm: true }), /nope/);
    assert.equal(db.rowCount('sessions'), 3);
    assert.equal(db.rowCount('sets'), 4);
  });
});

// Optional form fields: left empty they save NULL; required ones still block.
import { validateSpec as vs2 } from '../../js/spec.js';
test('form field "optional" must be a boolean', () => {
  const spec = { name: 'T', needs: [{ slot: 't', access: 'write', columns: [{ key: 'a', kind: 'text' }, { key: 'n', kind: 'number' }] }],
    blocks: [{ type: 'form', slot: 't', fields: [{ col: 'a' }, { col: 'n', optional: true }] }] };
  assert.deepEqual(vs2(spec), []);
  spec.blocks[0].fields[1].optional = 'yes';
  assert.ok(vs2(spec).some((e) => /optional/.test(e)));
});
