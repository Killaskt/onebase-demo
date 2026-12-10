// "Ask your life" (spike): the compare engine in js/insight.js. Strict plan validation (unknown keys, interfaces,
// column kinds, injection-looking identifiers), bucketing by day, week and month, lag, correlation maths against
// hand-computed values, top and bottom half means, the little-data caveat, zero filling, and that the result holds
// aggregates only. Also that the tool is own-key only and the module is precached.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import {
  validatePlan, previewCompare, runCompare, seriesSql, fillSeries, pairUp, pearson, halves, statsOf, strengthOf,
  bucketStart, bucketKey, nextKey, addDays, MAX_PAIRS_OUT, NOT_CAUSE,
} from '../../js/insight.js';
import { builtinTools, CHAT_SYSTEM } from '../../js/chat.js';
import { freeBuiltinTools, FREE_OPS } from '../../js/free-chat.js';

const TODAY = '2026-11-20'; // a Friday
const SENTINEL = 'ZQX-SENTINEL-7731';
const near = (x, y, eps = 1e-9) => assert.ok(Math.abs(x - y) < eps, `${x} is not within ${eps} of ${y}`);

// Two interfaces over two tables, like Sleep and Gym.
const iface = (id, name, slot, table, cols) => ({
  id,
  spec: { name, needs: [{ slot, access: 'read', columns: cols.map(([key, kind]) => ({ key, kind })) }] },
  bindings: { [slot]: { table, access: 'read', columns: Object.fromEntries(cols.map(([key]) => [key, key])) } },
});
const SLEEP = () => iface('isleep', 'Sleep', 'nights', 'sleep_nights', [['day', 'date'], ['hours', 'number'], ['note', 'text']]);
const GYM = () => iface('igym', 'Gym', 'sessions', 'gym_sessions', [['at', 'datetime'], ['volume', 'number'], ['note', 'text']]);
const ifaces = () => [SLEEP(), GYM()];
const side = (o = {}) => ({ interface: 'isleep', slot: 'nights', date: 'day', value: 'hours', agg: 'avg', ...o });
const gymSide = (o = {}) => ({ interface: 'igym', slot: 'sessions', date: 'at', value: 'volume', agg: 'sum', ...o });
const plan = (o = {}) => ({ a: side(), b: gymSide(), bucket: 'day', ...o });
const ok = (p, f = ifaces()) => { const v = validatePlan(p, f); assert.equal(v.error, undefined, v.error); return v.plan; };
const bad = (p, re) => { const v = validatePlan(p, ifaces()); assert.match(v.error || 'NO ERROR', re); };

const addSleep = (day, hours, note = 'ok') => db.run('INSERT INTO sleep_nights (day, hours, note) VALUES (?, ?, ?)', [day, hours, note]);
const addGym = (at, volume, note = 'ok') => db.run('INSERT INTO gym_sessions (at, volume, note) VALUES (?, ?, ?)', [at, volume, note]);

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  db.run('CREATE TABLE sleep_nights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, hours REAL, note TEXT)');
  db.run('CREATE TABLE gym_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, at DATETIME, volume REAL, note TEXT)');
});

describe('plan validation', () => {
  test('a good plan resolves to real tables and columns; defaults are lag 0 and a range that fits the bucket', () => {
    const p = ok(plan());
    assert.equal(p.a.table, 'sleep_nights'); assert.equal(p.a.dateCol, 'day'); assert.equal(p.a.valueCol, 'hours');
    assert.equal(p.b.table, 'gym_sessions'); assert.equal(p.b.dateCol, 'at');
    assert.equal(p.lag, 0); assert.equal(p.range_days, 90); assert.equal(p.bucket, 'day');
    assert.equal(ok(plan({ bucket: 'week' })).range_days, 180);
    assert.equal(ok(plan({ bucket: 'month' })).range_days, 365); // 12 monthly buckets, enough for a correlation
  });
  test('count needs no value column; the other aggregates do', () => {
    ok(plan({ b: gymSide({ value: null, agg: 'count' }) }));
    ok(plan({ b: { interface: 'igym', slot: 'sessions', date: 'at', agg: 'count' } }));
    bad(plan({ b: gymSide({ value: null, agg: 'sum' }) }), /value is required/);
    bad(plan({ a: side({ value: undefined, agg: 'avg' }) }), /value is required/);
  });
  test('unknown keys are refused at the top and in each side', () => {
    bad({ ...plan(), sql: 'select 1' }, /Unknown key: sql/);
    bad(plan({ a: { ...side(), where: 'x=1' } }), /Unknown key in a: where/);
    bad(plan({ b: { ...gymSide(), table: 'gym_sessions' } }), /Unknown key in b: table/);
  });
  test('not an object, missing sides', () => {
    for (const x of [null, 'compare', 5, [], undefined]) bad(x, /must be an object/);
    bad({ bucket: 'day', b: gymSide() }, /a must be an object/);
  });
  test('bad interface, slot and column names', () => {
    bad(plan({ a: side({ interface: 'inope' }) }), /not an installed interface/);
    bad(plan({ a: side({ interface: '__proto__' }) }), /not an installed interface/);
    bad(plan({ a: side({ slot: 'nope' }) }), /not a bound slot/);
    bad(plan({ a: side({ date: 'nope' }) }), /"nope" is not a column/);
    bad(plan({ a: side({ value: 'secret' }) }), /"secret" is not a column/);
    bad(plan({ a: side({ date: 5 }) }), /a\.date is required/);
    bad(plan({ a: side({ value: 7 }) }), /column name or null/);
  });
  test('a tools-off interface is not in the list, so it is refused', () => {
    const v = validatePlan(plan(), [SLEEP()]);
    assert.match(v.error, /b\.interface is not an installed/);
  });
  test('the date column must be a date or datetime; the value column must be a number unless agg is count', () => {
    bad(plan({ a: side({ date: 'note' }) }), /"note" is a text column; it must be a date or datetime/);
    bad(plan({ a: side({ date: 'hours' }) }), /"hours" is a number column; it must be a date or datetime/);
    bad(plan({ a: side({ value: 'note', agg: 'avg' }) }), /"note" is a text column; avg needs a number column/);
    bad(plan({ a: side({ value: 'day', agg: 'sum' }) }), /"day" is a date column; sum needs a number column/);
    ok(plan({ a: side({ value: 'note', agg: 'count' }) })); // counting a text column is fine
  });
  test('bucket, lag and range_days', () => {
    for (const b of ['hour', 'year', '', null, undefined, 'DAY']) bad(plan({ bucket: b }), /bucket must be one of/);
    for (const l of [2, -1, '1', true, 0.5]) bad(plan({ lag: l }), /lag must be 0 or 1/);
    for (const d of [6, 366, 7.5, '30', null, -1]) bad(plan({ range_days: d }), /range_days must be a whole number from 7 to 365/);
    assert.equal(ok(plan({ range_days: 7 })).range_days, 7);
    assert.equal(ok(plan({ range_days: 365, lag: 1 })).lag, 1);
  });
  test('identifier-looking injection is refused, in every position, and nothing is touched', () => {
    const evil = ['hours"; DROP TABLE sleep_nights; --', 'day) FROM sleep_nights --', "hours' OR '1'='1", 'hours; select 1', '"hours"', 'sleep_nights', 'x" UNION SELECT note FROM gym_sessions --'];
    for (const e of evil) {
      bad(plan({ a: side({ value: e }) }), /is not a column/);
      bad(plan({ a: side({ date: e }) }), /is not a column/);
      bad(plan({ a: side({ slot: e }) }), /not a bound slot/);
      bad(plan({ b: gymSide({ interface: e }) }), /not an installed interface/);
      bad(plan({ b: gymSide({ agg: e }) }), /agg must be one of/);
      bad(plan({ bucket: e }), /bucket must be one of/);
    }
    assert.equal(db.rowCount('sleep_nights'), 0); // the tables are still there
  });
  test('a binding that names an unusable or missing column is refused, not run', () => {
    const f = ifaces(); f[0].bindings.nights.columns.hours = 'hours"; DROP TABLE x; --';
    assert.match(validatePlan(plan(), f).error, /not bound to a usable column/);
    const g = ifaces(); g[0].bindings.nights.columns.hours = 'no_such_column';
    assert.match(validatePlan(plan(), g).error, /missing from table sleep_nights/);
    const h = ifaces(); h[0].bindings.nights.table = 'no_such_table';
    assert.match(validatePlan(plan(), h).error, /missing from table no_such_table/);
  });
  test('tables fed by connectors can be excluded', () => {
    assert.match(validatePlan(plan(), ifaces(), { excluded: ['sleep_nights'] }).error, /can't be compared/);
  });
  test('the SQL holds only constants, quoted identifiers and ? marks', () => {
    for (const bucket of ['day', 'week', 'month']) {
      const p = ok(plan({ bucket }));
      for (const s of [p.a, p.b]) {
        const sql = seriesSql(s, bucket);
        assert.equal((sql.match(/\?/g) || []).length, 2);
        assert.ok(sql.includes(`"${s.table}"`) && sql.includes(`"${s.dateCol}"`));
        assert.ok(!/DROP|;|--/.test(sql), sql);
      }
    }
  });
});

describe('bucket helpers', () => {
  test('weeks start on Monday; months are YYYY-MM', () => {
    assert.equal(bucketStart('2026-11-20', 'week'), '2026-11-16'); // Friday
    assert.equal(bucketStart('2026-11-16', 'week'), '2026-11-16'); // Monday
    assert.equal(bucketStart('2026-11-22', 'week'), '2026-11-16'); // Sunday
    assert.equal(bucketStart('2026-11-20T09:30', 'day'), '2026-11-20');
    assert.equal(bucketStart('2026-11-20', 'month'), '2026-11-01');
    assert.equal(bucketKey('2026-11-20', 'month'), '2026-11');
  });
  test('next bucket across month and year ends', () => {
    assert.equal(nextKey('2026-11-30', 'day'), '2026-12-01');
    assert.equal(nextKey('2026-12-28', 'week'), '2027-01-04');
    assert.equal(nextKey('2026-12', 'month'), '2027-01');
    assert.equal(nextKey('2026-01', 'month', -1), '2025-12');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  });
});

describe('the maths', () => {
  test('pearson against hand-computed values', () => {
    // dx -1.5 -.5 .5 1.5; dy -3 -1 0 4; sxy 11, sxx 5, syy 26 -> 11 / sqrt(130)
    near(pearson([1, 2, 3, 4], [2, 4, 5, 9]), 11 / Math.sqrt(130));
    near(pearson([1, 2, 3, 4, 5], [10, 20, 30, 40, 50]), 1);
    near(pearson([1, 2, 3, 4, 5], [9, 7, 5, 3, 1]), -1);
    near(pearson([1, 2, 3, 4], [1, 3, 3, 1]), 0); // symmetric: sxy = 0
  });
  test('null with fewer than 4 pairs or with no variance', () => {
    assert.equal(pearson([1, 2, 3], [1, 2, 3]), null);
    assert.equal(pearson([], []), null);
    assert.equal(pearson([5, 5, 5, 5], [1, 2, 3, 4]), null);
    assert.equal(pearson([1, 2, 3, 4], [7, 7, 7, 7]), null);
  });
  test('strength words at 0.1, 0.3 and 0.5', () => {
    assert.equal(strengthOf(0.09), 'none'); assert.equal(strengthOf(-0.099), 'none');
    assert.equal(strengthOf(0.1), 'weak'); assert.equal(strengthOf(-0.29), 'weak');
    assert.equal(strengthOf(0.3), 'moderate'); assert.equal(strengthOf(-0.49), 'moderate');
    assert.equal(strengthOf(0.5), 'strong'); assert.equal(strengthOf(-0.9), 'strong');
    assert.equal(strengthOf(null), null);
  });
  test('top and bottom half means (the odd middle one is left out; ties break by bucket)', () => {
    const mk = (a, b) => a.map((x, i) => ({ bucket: `2026-11-0${i + 1}`, a: x, b: b[i] }));
    // sorted by a: (1,5) (2,7) | (3,100) | (4,9) (5,11): low {5,7} = 6, high {9,11} = 10
    assert.deepEqual(halves(mk([3, 1, 5, 2, 4], [100, 5, 11, 7, 9])), { high: 10, low: 6 });
    assert.deepEqual(halves(mk([1, 2, 3, 4], [1, 2, 3, 4])), { high: 3.5, low: 1.5 });
    assert.deepEqual(halves(mk([1, 2, 3], [1, 2, 3])), { high: null, low: null });
  });
  test('series: sleep hours vs lift volume over 8 days', () => {
    const sleep = [6, 7, 8, 5, 9, 6, 7, 8], vol = [10, 14, 18, 8, 20, 11, 13, 17];
    // means 7 and 13.875; sxy 38, sxx 12, syy 122.875
    const pairs = sleep.map((a, i) => ({ bucket: `2026-11-0${i + 1}`, a, b: vol[i] }));
    const s = statsOf(pairs, 'day');
    assert.equal(s.pairs, 8);
    near(s.r, Math.round((38 / Math.sqrt(12 * 122.875)) * 1000) / 1000, 1e-12);
    assert.equal(s.strength, 'strong'); assert.equal(s.direction, 'positive');
    // by sleep: low {5,6,6,7} -> volumes 8 10 11 14 = 10.75; high {7,8,8,9} -> 13 18 17 20 = 17
    assert.equal(s.b_mean_when_a_low, 10.75); assert.equal(s.b_mean_when_a_high, 17);
    assert.equal(s.caveats.length, 1); assert.equal(s.caveats[0], NOT_CAUSE); // 8 pairs is not "little data"
  });
  test('little-data caveat under 8 pairs, a too-few caveat under 4, and the cause note always', () => {
    const mk = (n) => Array.from({ length: n }, (_, i) => ({ bucket: `b${i}`, a: i, b: i * 2 + (i % 2) }));
    assert.match(statsOf(mk(7), 'week').caveats[0], /Little data: only 7 paired weeks/);
    assert.equal(statsOf(mk(8), 'week').caveats.some((c) => /Little data/.test(c)), false);
    const three = statsOf(mk(3), 'month');
    assert.equal(three.r, null); assert.equal(three.strength, null); assert.equal(three.b_mean_when_a_high, null);
    assert.match(three.caveats[0], /Only 3 paired months: too few/); assert.match(three.caveats[1], /Little data/);
    const flat = statsOf([1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ bucket: `b${i}`, a: 5, b: i })), 'day');
    assert.equal(flat.r, null); assert.match(flat.caveats[0], /never changes/);
    for (const s of [three, flat, statsOf(mk(20), 'day')]) assert.equal(s.caveats.at(-1), NOT_CAUSE);
  });
});

describe('series, lag and the database', () => {
  const run = (o, today = TODAY) => { const p = ok(plan(o)); return runCompare(p, { today }); };

  test('day buckets: avg of a, sum of b, paired on the same day; datetimes use their date', () => {
    addSleep('2026-11-10', 6); addSleep('2026-11-10', 8); addSleep('2026-11-11', 5); addSleep('2026-11-12', 9);
    addGym('2026-11-10T07:30', 10); addGym('2026-11-10T18:00', 5); addGym('2026-11-11T07:00', 3); addGym('2026-11-13T07:00', 99);
    const r = run({});
    assert.deepEqual(r.series, [{ bucket: '2026-11-10', a: 7, b: 15 }, { bucket: '2026-11-11', a: 5, b: 3 }, { bucket: '2026-11-12', a: 9, b: 0 }]);
    assert.equal(r.pairs, 3); assert.equal(r.r, null);
  });
  test('week buckets start on Monday (a Sunday belongs to the week before); the current week is left out', () => {
    for (const [d, v] of [['2026-11-02', 1], ['2026-11-04', 2], ['2026-11-08', 3], ['2026-11-09', 4], ['2026-11-15', 5], ['2026-11-16', 100], ['2026-11-19', 100]]) addGym(`${d}T08:00`, v);
    for (const d of ['2026-11-03', '2026-11-10', '2026-11-17']) addSleep(d, 7);
    const r = run({ bucket: 'week' });
    assert.deepEqual(r.series, [{ bucket: '2026-11-02', a: 7, b: 6 }, { bucket: '2026-11-09', a: 7, b: 9 }]);
    assert.equal(r.window.to_before, '2026-11-16');
  });
  test('month buckets, the current month is left out', () => {
    addSleep('2026-09-30', 6); addSleep('2026-10-01', 8); addSleep('2026-10-31', 4); addSleep('2026-11-02', 7);
    addGym('2026-09-15T08:00', 10); addGym('2026-10-20T08:00', 20); addGym('2026-10-21T08:00', 5); addGym('2026-11-05T08:00', 50);
    const r = run({ bucket: 'month', range_days: 120 });
    assert.deepEqual(r.series, [{ bucket: '2026-09', a: 6, b: 10 }, { bucket: '2026-10', a: 6, b: 25 }]);
  });
  test('lag 1 pairs a bucket with the next bucket of b', () => {
    for (let i = 1; i <= 6; i++) { addSleep(`2026-11-0${i}`, i + 4); addGym(`2026-11-0${i + 1}T08:00`, (i + 4) * 10); } // volume follows sleep by a day
    const lagged = run({ lag: 1 });
    assert.equal(lagged.pairs, 6); near(lagged.r, 1);
    assert.deepEqual(lagged.series[0], { bucket: '2026-11-01', a: 5, b: 50 });
    const same = run({ lag: 0 });
    assert.equal(same.pairs, 5); // volume starts a day later, so one day has no partner
    assert.equal(run({}).lag, 0); assert.equal(lagged.lag, 1);
    const week = pairUp(new Map([['2026-11-02', 1], ['2026-11-09', 2]]), new Map([['2026-11-09', 10], ['2026-11-16', 20]]), 'week', 1);
    assert.deepEqual(week, [{ bucket: '2026-11-02', a: 1, b: 10 }, { bucket: '2026-11-09', a: 2, b: 20 }]);
  });
  test('count and sum fill empty buckets with 0 between the first and last bucket with data; avg, max and min do not', () => {
    const rows = [{ k: '2026-11-02', v: 3 }, { k: '2026-11-16', v: 1 }];
    assert.deepEqual([...fillSeries(rows, 'count', 'week', '2026-11-16')], [['2026-11-02', 3], ['2026-11-16', 1], ['2026-11-09', 0]]);
    // Stopped logging after 2026-11-16: later weeks stay unknown, never zero.
    assert.deepEqual([...fillSeries(rows, 'sum', 'week', '2026-12-07').keys()].sort(), ['2026-11-02', '2026-11-09', '2026-11-16']);
    assert.deepEqual([...fillSeries(rows, 'sum', 'week', '2026-11-09').keys()].sort(), ['2026-11-02', '2026-11-09', '2026-11-16']);
    assert.equal(fillSeries(rows, 'avg', 'week', '2026-11-30').size, 2);
    assert.equal(fillSeries([], 'count', 'day', '2026-11-30').size, 0); // never invents a series with no data
    assert.equal(fillSeries([{ k: '2026-11-02', v: null }], 'max', 'day', '2026-11-30').size, 0);
  });
  test('rows outside the window, with bad dates or with no value are ignored', () => {
    addSleep('2026-01-01', 1); addSleep('2026-11-10', 6); addSleep('not a date', 9); addSleep('2026-02-30', 9); addSleep(null, 9);
    addGym('2026-11-10T08:00', 4); addGym('2027-01-01T08:00', 4);
    db.run('INSERT INTO sleep_nights (day, hours) VALUES (?, NULL)', ['2026-11-11']);
    const r = run({ b: gymSide({ agg: 'count', value: null }) });
    assert.deepEqual(r.series, [{ bucket: '2026-11-10', a: 6, b: 1 }]);
  });
  test('the window is range_days long, aligned to whole buckets', () => {
    const r = run({ range_days: 30, bucket: 'week' });
    assert.equal(r.window.from, '2026-10-19'); // Monday on or before 2026-10-22
    assert.equal(r.window.to_before, '2026-11-16');
  });
  test('the full result: a few statistics and at most 30 bucket pairs, in a small JSON', () => {
    for (let i = 0; i < 61; i++) { const d = addDays('2026-09-20', i); addSleep(d, 5 + (i % 5)); addGym(`${d}T08:00`, 10 + (i % 5) * 2); }
    const r = run({ range_days: 90 });
    assert.equal(r.pairs, 61); assert.equal(r.series.length, MAX_PAIRS_OUT);
    assert.equal(r.series.at(-1).bucket, '2026-11-19'); // the last finished day
    assert.deepEqual(Object.keys(r).sort(), ['a', 'b', 'b_mean_when_a_high', 'b_mean_when_a_low', 'bucket', 'caveats', 'direction', 'lag', 'ok', 'pairs', 'r', 'series', 'strength', 'window']);
    assert.ok(JSON.stringify(r).length < 4000);
  });
  test('no raw rows: row text and ids never reach the result', () => {
    addSleep('2026-11-10', 6, `${SENTINEL}-a`); addSleep('2026-11-11', 7, `${SENTINEL}-b`);
    addGym('2026-11-10T08:00', 4, `${SENTINEL}-c`); addGym('2026-11-11T08:00', 6, `${SENTINEL}-d`);
    const r = run({});
    const s = JSON.stringify(r);
    assert.ok(!s.includes(SENTINEL) && !s.includes('ZQX'));
    for (const p of r.series) assert.deepEqual(Object.keys(p), ['bucket', 'a', 'b']);
    assert.ok(!('rows' in r) && !('_rid' in r));
    // counting a text column returns a number, not its text
    const c = run({ a: side({ value: 'note', agg: 'count' }) });
    assert.ok(!JSON.stringify(c).includes(SENTINEL));
  });
});

describe('consent card and wiring', () => {
  test('the card is built from the validated plan, not from the model', () => {
    const pv = previewCompare(plan({ bucket: 'week', lag: 1, range_days: 60 }), ifaces());
    assert.equal(pv.kind, 'read');
    assert.equal(pv.title, 'Compare Sleep with Gym by week');
    assert.deepEqual(pv.params.map(([k]) => k), ['a', 'b', 'bucket', 'lag', 'range']);
    assert.match(pv.params[0][1], /avg of hours in Sleep \(sleep_nights\) by day/);
    assert.match(pv.params[4][1], /last 60 days/);
    assert.match(pv.lines[0], /no rows/);
    assert.match(previewCompare({ ...plan(), x: 1 }, ifaces()).error, /Unknown key/);
  });
  test('onebase__compare is offered by the own-key chat in full and by the free chat as a flattened copy the free server accepts', () => {
    const t = builtinTools(['isleep', 'igym']).find((x) => x.name === 'onebase__compare');
    assert.ok(t);
    assert.deepEqual(t.input_schema.properties.a.properties.interface.enum, ['isleep', 'igym']);
    assert.equal(t.input_schema.additionalProperties, false);
    assert.deepEqual(t.input_schema.properties.bucket.enum, ['day', 'week', 'month']);
    assert.ok(t.description.length < 500);
    const free = freeBuiltinTools(['isleep']).find((x) => x.name === 'onebase__compare');
    assert.ok(free);
    assert.equal(free.op, 'compare');
    assert.ok(free.description.length <= 240);
    assert.ok(!FREE_OPS.includes('compare')); // FREE_OPS is the list of interface tool ops; compare is a built-in
    assert.ok(!/compare/i.test(CHAT_SYSTEM));
  });
  test('sw.js precaches js/insight.js', () => {
    assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), /'js\/insight\.js'/);
  });
});
