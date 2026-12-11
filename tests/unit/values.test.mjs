// Toolkit v2 (0.14.0): resolving a VALUE (js/values.js) against a real sql.js database: literals, $row tokens, today's
// calcs (child rollups with range), table aggregates (where, range, scope, screen filters; one cached query each) and
// trend (this period against the last, in percent).
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { helpers, renderScreen, setNow, collectionStats, periodBounds } from '../../js/render.js';
import { resolveValue, aggValue, trendValue, previousPeriodBounds, percentChangeText, calcMeta, checkValue } from '../../js/values.js';
import { validateSpec } from '../../js/spec.js';

const NOW = new Date(2026, 5, 17, 10, 0, 0); // Wed 17 Jun 2026, 10:00; this week is Mon 15 - Sun 21 June
const spec = {
  name: 'Money', minVersion: '0.14.0',
  needs: [
    { slot: 'cats', access: 'write', columns: [{ key: 'name', kind: 'text' }, { key: 'cap', kind: 'number', format: 'currency' }] },
    { slot: 'sessions', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' }, columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }] },
    { slot: 'spend', access: 'write', columns: [
      { key: 'day', kind: 'date' }, { key: 'at', kind: 'datetime' }, { key: 'amount', kind: 'number' }, { key: 'mins', kind: 'duration' },
      { key: 'cat', kind: 'ref', to: 'cats' }, { key: 'session', kind: 'ref', to: 'sessions' }, { key: 'tags', kind: 'tags' }, { key: 'note', kind: 'text' },
    ] },
  ],
  screens: [
    { id: 'home', title: 'Money', blocks: [
      { type: 'filter', slot: 'spend', col: 'note' },
      { type: 'list', slot: 'cats', cols: { title: 'name' }, open: 'cat' },
      { type: 'button', label: 'Go', action: 'start', slot: 'sessions' },
    ] },
    { id: 'cat', title: 'Category', blocks: [{ type: 'list', slot: 'spend', scope: 'row', cols: { title: 'note' } }] },
    { id: 'active', title: 'Session', blocks: [{ type: 'button', label: 'Done', action: 'finish', slot: 'sessions' }] },
  ],
};
const bindings = {
  cats: { table: 'cats', access: 'write', columns: { name: 'name', cap: 'cap' } },
  sessions: { table: 'sessions', access: 'write', columns: { started_at: 'started_at', ended_at: 'ended_at' } },
  spend: { table: 'spend', access: 'write', columns: { day: 'day', at: 'at', amount: 'amount', mins: 'mins', cat: 'cat', session: 'session', tags: 'tags', note: 'note' } },
};
const iface = { spec, bindings };
const h = helpers(iface);
const ctx = (o = {}) => ({ iface, screenId: 'home', row: null, filters: {}, now: NOW, ...o });
const SPEND = [ // day, at, amount, mins, cat, session, tags, note
  ['2026-06-16', '2026-06-16T09:00', 10, 600, 1, 1, '["food"]', 'a'],
  ['2026-06-17', '2026-06-17T08:00', 30, 1200, 1, 1, '["food","work"]', 'b'],
  ['2026-06-10', '2026-06-10T12:00', 20, 300, 2, null, '["work"]', 'a'],
  ['2026-05-20', '2026-05-20T10:00', 40, null, 2, null, null, 'a'],
  ['2026-06-01', '2026-06-01T07:00', 5, 60, 1, null, '["food"]', 'b'],
];

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  db.batch((exec) => {
    exec('CREATE TABLE cats (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, cap REAL)');
    exec('CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at DATETIME, ended_at DATETIME)');
    exec('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, at DATETIME, amount REAL, mins INTEGER, cat INTEGER, session INTEGER, tags TEXT, note TEXT)');
    exec('INSERT INTO cats (name, cap) VALUES (?, ?), (?, ?)', ['Food', 100, 'Fun', 50]);
    exec('INSERT INTO sessions (started_at, ended_at) VALUES (?, NULL)', ['2026-06-17T09:00']);
    for (const r of SPEND) exec('INSERT INTO spend (day, at, amount, mins, cat, session, tags, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', r);
  });
  setNow(NOW);
});
afterEach(() => setNow(null));

const val = (v, o = {}, rc = []) => resolveValue(v, h, rc, ctx(o), new Map());
const agg = (extra) => ({ of: 'spend', ...extra });

describe('the spec used here is valid', () => {
  test('validateSpec', () => assert.deepEqual(validateSpec(spec), []));
});

describe('literals and tokens', () => {
  test('numbers and text', () => {
    assert.deepEqual(val(1234.5), { raw: 1234.5, text: '1,234.5', meta: { kind: 'number' } });
    assert.deepEqual(val('Hello'), { raw: 'Hello', text: 'Hello', meta: { kind: 'text' } });
    assert.deepEqual(val(''), { raw: null, text: '', meta: null });
    assert.deepEqual(val(null), { raw: null, text: '', meta: null });
    assert.deepEqual(val(Infinity), { raw: null, text: '', meta: null });
  });
  test('$row.col reads the enclosing row and formats it by its column', () => {
    const rc = [{ slot: 'spend', id: 2, values: { amount: 30, mins: 1200, tags: '["food","work"]', day: '2026-06-17', note: null } }];
    assert.deepEqual(val('$row.amount', {}, rc), { raw: 30, text: '30', meta: spec.needs[2].columns[2] });
    assert.equal(val('$row.mins', {}, rc).text, '20:00');
    assert.equal(val('$row.tags', {}, rc).text, 'food, work');
    assert.match(val('$row.day', {}, rc).text, /^Jun 17(, 2026)?$/); // the year shows only when it is not this year
    assert.deepEqual(val('$row.note', {}, rc), { raw: null, text: '', meta: spec.needs[2].columns[7] });
    assert.deepEqual(val('$row.amount'), { raw: null, text: '', meta: null }); // no row
  });
  test('$now is the pinned clock', () => {
    const r = val('$now');
    assert.deepEqual([r.raw, r.meta], ['2026-06-17T10:00', { kind: 'datetime' }]);
    assert.match(r.text, /^Jun 17(, 2026)?, 10:00 AM$/);
  });
});

describe("today's calcs are unchanged, and child rollups take a range", () => {
  test('a rollup over the whole slot', () => {
    assert.deepEqual(val({ calc: 'sum', of: 'spend', col: 'amount' }), { raw: 105, text: '105', meta: spec.needs[2].columns[2] });
    assert.equal(val({ calc: 'count', of: 'spend' }).text, '5');
  });
  test('a child rollup inside a category row, with and without range', () => {
    const fun = [{ slot: 'cats', id: 2, values: { name: 'Fun', cap: 50 } }];
    assert.equal(val({ calc: 'sum', of: 'spend', col: 'amount' }, {}, fun).raw, 60);
    assert.equal(val({ calc: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } }, {}, fun).raw, 20);
    assert.equal(val({ calc: 'count', of: 'spend', range: { col: 'day', period: 'week' } }, {}, [{ slot: 'cats', id: 1, values: {} }]).raw, 2);
  });
  test('the validator accepts range on a child rollup (as it did before 0.14.0)', () => {
    const s = structuredClone(spec);
    s.screens[0].blocks[1] = { type: 'collection', slot: 'cats', template: { type: 'card', title: '$row.name', value: { calc: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'month' } } } };
    s.screens[0].blocks.push({ type: 'list', slot: 'cats', cols: { title: 'name' }, open: 'cat' });
    delete s.minVersion;
    s.needs[2].columns[6].kind = 'text'; // no 0.14.0 kinds either
    assert.deepEqual(validateSpec(s), []);
  });
  test('calcMeta', () => {
    assert.deepEqual(calcMeta({ calc: 'elapsed' }, h), { kind: 'duration' });
    assert.deepEqual(calcMeta({ calc: 'count', of: 'spend' }, h), { kind: 'number' });
    assert.equal(calcMeta({ calc: 'max', of: 'spend', col: 'mins' }, h).kind, 'duration');
  });
});

describe('table aggregates', () => {
  test('count, sum, avg, min, max, latest', () => {
    assert.deepEqual(val(agg({ agg: 'count' })), { raw: 5, text: '5', meta: { kind: 'number' } });
    assert.equal(val(agg({ agg: 'sum', col: 'amount' })).raw, 105);
    assert.equal(val(agg({ agg: 'avg', col: 'amount' })).raw, 21);
    assert.equal(val(agg({ agg: 'min', col: 'amount' })).raw, 5);
    assert.equal(val(agg({ agg: 'max', col: 'amount' })).raw, 40);
    assert.equal(val(agg({ agg: 'latest', col: 'amount' })).raw, 30); // newest by the first datetime column ("at")
    assert.match(val(agg({ agg: 'max', col: 'day' })).text, /^Jun 17(, 2026)?$/);
    assert.equal(val(agg({ agg: 'sum', col: 'mins' })).text, '36:00');
  });
  test('count with a col counts the rows where it is set', () => assert.equal(val(agg({ agg: 'count', col: 'tags' })).raw, 4));
  test('where, including has on a tags column', () => {
    assert.equal(val(agg({ agg: 'sum', col: 'amount', where: [{ col: 'tags', op: 'has', value: 'work' }] })).raw, 50);
    assert.equal(val(agg({ agg: 'count', where: [{ col: 'amount', op: 'gte', value: 20 }, { col: 'note', op: 'eq', value: 'a' }] })).raw, 2);
  });
  test('range', () => {
    assert.equal(val(agg({ agg: 'sum', col: 'amount', range: { col: 'day', period: 'month' } })).raw, 65);
    assert.equal(val(agg({ agg: 'sum', col: 'amount', range: { col: 'at', period: 'week' } })).raw, 40);
  });
  test('scope "row": the rows of the row this screen was opened for', () => {
    assert.equal(val(agg({ agg: 'sum', col: 'amount', scope: 'row' }), { screenId: 'cat', row: 1 }).raw, 45);
    assert.equal(val(agg({ agg: 'sum', col: 'amount', scope: 'row' }), { screenId: 'cat', row: 2 }).raw, 60);
    assert.equal(val(agg({ agg: 'count', scope: 'row' }), { screenId: 'cat', row: null }).raw, 0);
  });
  test('scope "open": the rows of the open flow', () => {
    assert.equal(val(agg({ agg: 'sum', col: 'amount', scope: 'open' }), { screenId: 'active' }).raw, 40);
    db.run('UPDATE sessions SET ended_at = ?', ['2026-06-17T09:30']);
    assert.equal(val(agg({ agg: 'count', scope: 'open' }), { screenId: 'active' }).raw, 0);
  });
  test('a filter block on the same slot applies, as it does to a stats block', () => {
    assert.equal(val(agg({ agg: 'count' }), { filters: { 'home.0': 'a' } }).raw, 3);
    assert.equal(val(agg({ agg: 'count' }), { filters: { 'home.0': 'b' }, screenId: 'cat' }).raw, 5); // another screen's filter does not
  });
  test('nothing to aggregate: count is 0, the others are empty', () => {
    const none = [{ col: 'amount', op: 'gt', value: 1000 }];
    assert.deepEqual(val(agg({ agg: 'count', where: none })), { raw: 0, text: '0', meta: { kind: 'number' } });
    assert.deepEqual(val(agg({ agg: 'sum', col: 'amount', where: none })), { raw: null, text: '', meta: spec.needs[2].columns[2] });
    assert.deepEqual(val(agg({ agg: 'latest', col: 'amount', where: none })).raw, null);
  });
  test('one query per aggregate, cached for the render (equal objects share it)', () => {
    const cache = new Map();
    const before = collectionStats.queries;
    const a = agg({ agg: 'sum', col: 'amount' });
    for (let i = 0; i < 3; i++) resolveValue(a, h, [], ctx(), cache);
    resolveValue({ ...a }, h, [], ctx(), cache);
    resolveValue(agg({ agg: 'count' }), h, [], ctx(), cache);
    assert.equal(collectionStats.queries - before, 2);
    assert.equal(aggValue(a, h, ctx(), cache).raw, 105);
    assert.equal(collectionStats.queries - before, 2);
  });
  test('values are bound, never spliced into the SQL', () => {
    collectionStats.log = [];
    val(agg({ agg: 'count', where: [{ col: 'note', op: 'eq', value: "a'; DROP TABLE spend; --" }] }));
    const q = collectionStats.log.pop();
    collectionStats.log = null;
    assert.ok(!q.sql.includes('DROP'));
    assert.ok(q.params.includes("a'; DROP TABLE spend; --"));
    assert.equal(db.query('SELECT COUNT(*) AS n FROM spend')[0].n, 5);
  });
});

describe('trend: the change in percent of this period against the previous one', () => {
  const trend = (extra) => ({ calc: 'trend', of: 'spend', ...extra });
  test('week: this week 40 against last week 20 is +100%', () => {
    assert.deepEqual(val(trend({ agg: 'sum', col: 'amount', period: 'week' })), { raw: 100, text: '+100%', meta: { kind: 'number', format: 'percent' } });
  });
  test('month: June 65 against May 40', () => {
    const r = trendValue(trend({ agg: 'sum', col: 'amount', period: 'month' }), h, ctx(), new Map());
    assert.deepEqual(r, { raw: 62.5, text: '+63%', current: 65, previous: 40 });
  });
  test('avg and count; a fall is negative', () => {
    assert.equal(val(trend({ agg: 'avg', col: 'amount', period: 'month' })).raw, -59.375);
    assert.equal(val(trend({ agg: 'avg', col: 'amount', period: 'month' })).text, '-59%');
    assert.equal(val(trend({ agg: 'count', period: 'week' })).raw, 100);
  });
  test('no change is 0%', () => assert.deepEqual(val(trend({ agg: 'count', period: 'week', where: [{ col: 'tags', op: 'has', value: 'work' }] })).text, '0%'));
  test('null when the previous period is 0 or has no rows', () => {
    assert.equal(val(trend({ agg: 'count', period: 'week', where: [{ col: 'tags', op: 'has', value: 'food' }] })).raw, null); // last week: none
    assert.equal(val(trend({ agg: 'avg', col: 'amount', period: 'week', where: [{ col: 'cat', op: 'eq', value: 1 }] })).raw, null);
    assert.equal(val(trend({ agg: 'sum', col: 'amount', period: 'week', where: [{ col: 'amount', op: 'gt', value: 1000 }] })).text, '');
  });
  test('an empty current period against a non-empty previous one is -100% for count and sum, null for avg', () => {
    const w = [{ col: 'amount', op: 'eq', value: 20 }];
    assert.equal(val(trend({ agg: 'count', period: 'week', where: w })).raw, -100);
    assert.equal(val(trend({ agg: 'sum', col: 'amount', period: 'week', where: w })).text, '-100%');
    assert.equal(val(trend({ agg: 'max', col: 'amount', period: 'week', where: w })).raw, null);
  });
  test('periods are counted on the first date column unless "date" names one', () => {
    db.run("UPDATE spend SET at = '2026-06-09T10:00' WHERE id = 1"); // moves row 1 to last week by "at" only
    assert.equal(val(trend({ agg: 'sum', col: 'amount', period: 'week' })).raw, 100);
    assert.equal(val(trend({ agg: 'sum', col: 'amount', period: 'week', date: 'at' })).raw, 0); // 30 against 10 + 20
  });
  test('trend as a calc works where calcs work (a card value, with its label)', () => {
    const s = structuredClone(spec);
    s.screens[0].blocks.push({ type: 'card', title: 'This week', value: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', period: 'week', label: 'vs last week' } });
    assert.deepEqual(validateSpec(s), []);
    const html = renderScreen({ spec: s, bindings }, 'home', { now: NOW });
    assert.match(html, /<span class="calc-num">\+100%<\/span><small class="calc-cap">vs last week<\/small>/);
  });
  test('one query per trend, cached', () => {
    const cache = new Map();
    const before = collectionStats.queries;
    const t = trend({ agg: 'sum', col: 'amount', period: 'month' });
    resolveValue(t, h, [], ctx(), cache); resolveValue(t, h, [], ctx(), cache);
    assert.equal(collectionStats.queries - before, 1);
  });
  test('previousPeriodBounds crosses years', () => {
    assert.deepEqual(previousPeriodBounds('month', new Date(2026, 0, 15)), { from: '2025-12-01', to: '2025-12-31' });
    assert.deepEqual(periodBounds('week', new Date(2026, 0, 1)), { from: '2025-12-29', to: '2026-01-04' });
    assert.deepEqual(previousPeriodBounds('week', new Date(2026, 0, 1)), { from: '2025-12-22', to: '2025-12-28' });
    assert.deepEqual(previousPeriodBounds('month', new Date(2026, 2, 31)), { from: '2026-02-01', to: '2026-02-28' });
    assert.equal(previousPeriodBounds('year', NOW), null);
  });
  test('percentChangeText', () => {
    assert.equal(percentChangeText(12.4), '+12%');
    assert.equal(percentChangeText(-0.4), '0%');
    assert.equal(percentChangeText(-5.5), '-5%');
    assert.equal(percentChangeText(null), '');
  });
});

describe('table aggregates in the text of old nodes render through resolveValue', () => {
  test('a card title and a template card value', () => {
    const s = structuredClone(spec);
    s.screens[0].blocks.push({ type: 'card', title: { agg: 'sum', of: 'spend', col: 'amount', where: [{ col: 'tags', op: 'has', value: 'work' }] }, subtitle: 'work spend' });
    s.screens[0].blocks.push({ type: 'collection', slot: 'cats', template: { type: 'card', title: '$row.name', value: { agg: 'count', of: 'spend' } } });
    assert.deepEqual(validateSpec(s), []);
    const html = renderScreen({ spec: s, bindings }, 'home', { now: NOW });
    assert.match(html, /<h4 class="tcard-title">50<\/h4><p class="tcard-sub">work spend<\/p>/);
    assert.equal((html.match(/<span class="tcard-value mono">5<\/span>/g) || []).length, 2); // a table aggregate ignores the row
  });
  test('without minVersion 0.14.0 the same spec is refused, naming the version', () => {
    const s = structuredClone(spec);
    delete s.minVersion;
    s.needs[2].columns[6].kind = 'text';
    s.screens[0].blocks.push({ type: 'card', title: { agg: 'count', of: 'spend' } });
    assert.deepEqual(validateSpec(s), ['This interface uses table aggregates, which need OneBase 0.14.0. Add "minVersion": "0.14.0" to the spec.']);
  });
});

describe('checkValue is exported for the renderer and lint', () => {
  test('it is the toolkit validator', () => assert.equal(typeof checkValue, 'function'));
});
