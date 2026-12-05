// Phase 2a (0.5.0) section B: calc values, timers and progress bars (validator, SQL results, timer maths, markup).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec } from '../../js/spec.js';
import { renderScreen, runNodeAction, setNow, collectionStats } from '../../js/render.js';
import { timerView, parseStamp, elapsedSeconds } from '../../js/timers.js';
import { lintSpec } from '../../js/lint.js';
import { CATALOG, trainingLog, workoutCards } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const rowsOf = (sql, p) => db.query(sql, p);

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
const NOW = new Date(2026, 11, 5, 9, 0, 0); // Sat 5 Dec 2026, 09:00
beforeEach(async () => { await freshDb(); setNow(NOW); });

const WORKOUT_COLS = [
  { key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' },
  { key: 'odo_s', kind: 'number' }, { key: 'odo_e', kind: 'number' }, { key: 'rest_at', kind: 'datetime' }, { key: 'name', kind: 'text' },
];
const SET_COLS = [
  { key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' },
  { key: 'done', kind: 'boolean' }, { key: 'dur', kind: 'duration' }, { key: 'at', kind: 'datetime' }, { key: 'note', kind: 'text' },
];
const baseSpec = (cardFields = { title: '$row.name' }, extraBlocks = []) => ({
  name: 'Calc', minVersion: '0.5.0',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' }, columns: clone(WORKOUT_COLS) },
    { slot: 'sets', label: 'Sets', access: 'write', columns: clone(SET_COLS) },
  ],
  screens: [
    { id: 'home', title: 'Home', blocks: [
      { type: 'collection', slot: 'workouts', title: 'W', template: { type: 'card', ...cardFields } },
      ...extraBlocks,
    ] },
    { id: 'active', title: 'Active', blocks: [{ type: 'note', text: 'live' }] },
  ],
});
const bind = (spec) => ({ spec, bindings: Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }])) });
function seed() {
  db.createTable('workouts', WORKOUT_COLS);
  db.createTable('sets', SET_COLS);
  const w = (...v) => db.run('INSERT INTO workouts (started_at, ended_at, odo_s, odo_e, name) VALUES (?, ?, ?, ?, ?)', v);
  w('2026-12-05T08:00', '2026-12-05T09:30', 100, 120, 'W1');
  w('2026-12-04T09:00', null, 10, 14, 'W2');
  w('2026-12-02T09:00', '2026-12-02T10:00', null, null, 'W3');
  const s = (...v) => db.run('INSERT INTO sets (workout, weight, reps, done, dur, at) VALUES (?, ?, ?, ?, ?, ?)', v);
  s(1, 60, 5, 1, 30, '2026-12-05T08:10');
  s(1, 62.5, 5, 1, 45, '2026-12-05T08:20');
  s(1, 70, 3, 0, 60, '2026-12-05T08:30');
  s(2, 100, 1, 1, 90, '2026-12-04T09:10');
}
const subs = (html) => [...html.matchAll(/<p class="tcard-sub">(.*?)<\/p>/g)].map((m) => m[1]);
// The text of one calc on each workout card (W1, W2, W3).
function calcOn(calc) {
  const ctx = bind(baseSpec({ title: '$row.name', subtitle: calc }));
  assert.deepEqual(validateSpec(ctx.spec), [], JSON.stringify(calc));
  const html = renderScreen(ctx, 'home');
  return [...html.matchAll(/<article class="tcard[^"]*">(.*?)<\/article>/gs)].map((m) => { const s = /<p class="tcard-sub">(.*?)<\/p>/.exec(m[1]); return s ? s[1] : ''; });
}

describe('B1 calc: validator', () => {
  const errs = (card, extra) => validateSpec(baseSpec(card, extra));
  const has = (e, re) => assert.match(e.join(' | '), re);
  test('every calc form validates', () => {
    const calcs = [
      { calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }] }, { calc: 'sum', of: 'sets', col: 'weight' }, { calc: 'avg', of: 'sets', col: 'dur' },
      { calc: 'min', of: 'sets', col: 'weight' }, { calc: 'max', of: 'sets', col: 'weight' }, { calc: 'latest', of: 'sets', col: 'reps' }, { calc: 'volume', of: 'sets', a: 'weight', b: 'reps' },
      { calc: 'product', a: 'odo_s', b: 'odo_e' }, { calc: 'diff', a: 'odo_e', b: 'odo_s' }, { calc: 'elapsed', from: 'started_at', to: 'ended_at' }, { calc: 'elapsed', from: 'started_at' },
      { calc: 'streak', of: 'workouts', col: 'started_at' }, { calc: 'days_since', of: 'workouts', col: 'started_at' },
    ];
    for (const c of calcs) for (const k of ['title', 'subtitle', 'value', 'badge']) assert.deepEqual(errs({ [k]: c }), [], `${c.calc} as ${k}`);
    assert.deepEqual(errs({ title: 'x', children: [{ type: 'line', title: { calc: 'count', of: 'sets' }, value: { calc: 'max', of: 'sets', col: 'weight' } }] }), []);
  });
  test('of must be a slot with exactly one ref to the enclosing slot', () => {
    has(errs({ title: { calc: 'count', of: 'nope' } }), /"of" must name a slot/);
    has(errs({ title: { calc: 'count' } }), /"of" must name a slot/);
    has(errs({ title: { calc: 'count', of: 'workouts' } }), /exactly one ref column pointing at the enclosing row's slot "workouts" \(it has 0\)/);
    const two = baseSpec({ title: { calc: 'count', of: 'sets' } });
    two.needs[1].columns.push({ key: 'workout2', kind: 'ref', to: 'workouts' });
    has(validateSpec(two), /\(it has 2\)/);
  });
  test('columns must exist and have the right kind', () => {
    has(errs({ title: { calc: 'sum', of: 'sets', col: 'nope' } }), /"nope" is not a column of slot "sets"/);
    has(errs({ title: { calc: 'sum', of: 'sets', col: 'note' } }), /must be number/);
    has(errs({ title: { calc: 'sum', of: 'sets' } }), /is not a column/);
    has(errs({ title: { calc: 'volume', of: 'sets', a: 'weight', b: 'note' } }), /must be number/);
    has(errs({ title: { calc: 'latest', of: 'sets', col: 'workout' } }), /can't read ref column/);
    has(errs({ title: { calc: 'streak', of: 'workouts', col: 'odo_s' } }), /must be date or datetime/);
    has(errs({ title: { calc: 'days_since', of: 'workouts', col: 'name' } }), /must be date or datetime/);
    has(errs({ title: { calc: 'diff', a: 'started_at', b: 'odo_s' } }), /must be number/);
    has(errs({ title: { calc: 'elapsed', from: 'odo_s' } }), /must be date or datetime/);
    has(errs({ title: { calc: 'elapsed', from: 'started_at', to: 'name' } }), /must be date or datetime/);
    has(errs({ title: { calc: 'count', of: 'sets', where: [{ col: 'zzz', op: 'eq', value: 1 }] } }), /where column "zzz"/);
  });
  test('nested and unknown calcs are rejected', () => {
    has(errs({ title: { calc: 'sum', of: 'sets', col: { calc: 'count', of: 'sets' } } }), /can't be nested/);
    has(errs({ title: { calc: 'volume', of: 'sets', a: { calc: 'count' }, b: 'reps' } }), /can't be nested/);
    has(errs({ title: { calc: 'median', of: 'sets', col: 'weight' } }), /must be one of count, sum/);
  });
  test('row calcs need an enclosing row; a rollup outside a row counts the whole slot', () => {
    const top = baseSpec();
    top.screens[0].blocks = [{ type: 'card', title: 'x', subtitle: { calc: 'diff', a: 'odo_e', b: 'odo_s' } }];
    has(validateSpec(top), /needs an enclosing row/);
    top.screens[0].blocks = [{ type: 'card', title: 'x', subtitle: { calc: 'count', of: 'sets' }, value: { calc: 'streak', of: 'workouts', col: 'started_at' } }];
    assert.deepEqual(validateSpec(top), []);
  });
  test('stats items take streak and days_since only', () => {
    const ok = [{ type: 'stats', slot: 'workouts', items: [{ label: 'Streak', calc: 'streak', of: 'workouts', col: 'started_at' }, { label: 'Since', calc: 'days_since', of: 'workouts', col: 'started_at' }, { label: 'n', agg: 'count' }] }];
    assert.deepEqual(errs({ title: 'x' }, ok), []);
    has(errs({ title: 'x' }, [{ type: 'stats', slot: 'workouts', items: [{ label: 'n', calc: 'count', of: 'sets' }] }]), /stats item calc must be streak or days_since/);
    has(errs({ title: 'x' }, [{ type: 'stats', slot: 'workouts', items: [{ label: 'n', agg: 'count', calc: 'streak', of: 'workouts', col: 'started_at' }] }]), /either agg or calc/);
  });
  test('label (<= 16) and unit (<= 8) are optional text', () => {
    assert.deepEqual(errs({ value: { calc: 'volume', of: 'sets', a: 'weight', b: 'reps', label: 'volume', unit: 'kg' } }), []);
    has(errs({ value: { calc: 'count', of: 'sets', label: 'x'.repeat(17) } }), /label must be text of 1 to 16/);
    has(errs({ value: { calc: 'count', of: 'sets', label: 5 } }), /label must be text of 1 to 16/);
    has(errs({ value: { calc: 'count', of: 'sets', unit: 'x'.repeat(9) } }), /unit must be text of 1 to 8/);
    has(errs({ value: { calc: 'count', of: 'sets', unit: '' } }), /unit must be text of 1 to 8/);
  });
  test('label and unit render: caption and unit on value, number only on a badge (with aria-label and title)', () => {
    seed();
    const html = renderScreen(bind(baseSpec({ title: '$row.name', value: { calc: 'volume', of: 'sets', a: 'weight', b: 'reps', label: 'volume', unit: 'kg' }, badge: { calc: 'count', of: 'sets', label: 'sets', unit: 'x' } })), 'home');
    assert.match(html, /<span class="calc-num">822\.5 <span class="calc-unit">kg<\/span><\/span><small class="calc-cap">volume<\/small>/);
    assert.match(html, /<span class="tbadge calc" role="img" aria-label="sets: 3" title="sets: 3">3<\/span>/);
    const plain = renderScreen(bind(baseSpec({ title: '$row.name', subtitle: { calc: 'count', of: 'sets', unit: 'sets' } })), 'home');
    assert.match(plain, /<p class="tcard-sub">3 <span class="calc-unit">sets<\/span><\/p>/);
  });
  test('a calc where a plain text is fine still rejects non-text, non-calc objects', () => {
    has(errs({ title: { col: 'name' } }), /must be text or a token/);
  });
});

describe('B1 calc: results on data', () => {
  beforeEach(seed);
  test('count, with and without where', () => {
    assert.deepEqual(calcOn({ calc: 'count', of: 'sets' }), ['3', '1', '0']);
    assert.deepEqual(calcOn({ calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }] }), ['2', '1', '0']);
    assert.deepEqual(calcOn({ calc: 'count', of: 'sets', where: [{ col: 'weight', op: 'gt', value: 65 }] }), ['1', '1', '0']);
  });
  test('sum, avg, min, max', () => {
    assert.deepEqual(calcOn({ calc: 'sum', of: 'sets', col: 'weight' }), ['192.5', '100', '0']);
    assert.deepEqual(calcOn({ calc: 'avg', of: 'sets', col: 'weight' }), ['64.17', '100', '']);
    assert.deepEqual(calcOn({ calc: 'min', of: 'sets', col: 'weight' }), ['60', '100', '']);
    assert.deepEqual(calcOn({ calc: 'max', of: 'sets', col: 'weight' }), ['70', '100', '']);
  });
  test('duration columns roll up in seconds and show as durations', () => {
    assert.deepEqual(calcOn({ calc: 'sum', of: 'sets', col: 'dur' }), ['2:15', '1:30', '0:00']);
    assert.deepEqual(calcOn({ calc: 'max', of: 'sets', col: 'dur' }), ['1:00', '1:30', '']);
  });
  test('latest is the newest child by its first datetime column', () => {
    db.run("INSERT INTO sets (workout, weight, reps, done, at) VALUES (1, 5, 99, 0, '2026-12-05T07:00')"); // older by `at`, newer by rowid
    assert.deepEqual(calcOn({ calc: 'latest', of: 'sets', col: 'reps' }), ['3', '1', '']);
    assert.deepEqual(calcOn({ calc: 'latest', of: 'sets', col: 'weight' }), ['70', '100', '']);
  });
  test('volume is the sum of a x b', () => {
    assert.deepEqual(calcOn({ calc: 'volume', of: 'sets', a: 'weight', b: 'reps' }), ['822.5', '100', '0']);
    assert.deepEqual(calcOn({ calc: 'volume', of: 'sets', a: 'weight', b: 'reps', where: [{ col: 'done', op: 'eq', value: 1 }] }), ['612.5', '100', '0']);
  });
  test('product and diff read the enclosing row; empty when a column is empty', () => {
    assert.deepEqual(calcOn({ calc: 'product', a: 'odo_s', b: 'odo_e' }), ['12,000', '140', '']);
    assert.deepEqual(calcOn({ calc: 'diff', a: 'odo_e', b: 'odo_s' }), ['20', '4', '']);
  });
  test('elapsed: from to to, and up to now (a live timer) with no end', () => {
    // with an end column: plain text, except the row whose end is still empty (W2), which counts up to the pinned now
    const html = renderScreen(bind(baseSpec({ title: '$row.name', subtitle: { calc: 'elapsed', from: 'started_at', to: 'ended_at' } })), 'home');
    assert.match(html, /<p class="tcard-sub">1:30:00<\/p>/);
    assert.match(html, /<p class="tcard-sub">1:00:00<\/p>/);
    assert.match(html, /<p class="tcard-sub"><span class="ttimer-live"[^>]*data-timer="up" data-from="2026-12-04T09:00">24:00:00<\/span><\/p>/);
    // no `to` at all: every row is live
    const live = renderScreen(bind(baseSpec({ title: '$row.name', subtitle: { calc: 'elapsed', from: 'started_at' } })), 'home');
    assert.match(live, /data-from="2026-12-05T08:00">1:00:00<\/span>/);
    assert.equal((live.match(/data-timer="up"/g) || []).length, 3);
  });
  test('elapsed honours a different now', () => {
    setNow(new Date(2026, 11, 5, 9, 30, 15));
    const html = renderScreen(bind(baseSpec({ title: '$row.name', subtitle: { calc: 'elapsed', from: 'started_at' } })), 'home');
    assert.match(html, />1:30:15<\/span>/);
  });
  const stats = (spec) => { const html = renderScreen(bind(spec), 'home'); return [...html.matchAll(/<div class="stat-value">(.*?)<\/div><div class="stat-label">(.*?)<\/div>/g)].map((m) => [m[2], m[1]]); };
  const statSpec = () => baseSpec({ title: '$row.name' }, [{ type: 'stats', slot: 'workouts', items: [
    { label: 'Streak', calc: 'streak', of: 'workouts', col: 'started_at' }, { label: 'Since', calc: 'days_since', of: 'workouts', col: 'started_at' }] }]);
  test('streak: consecutive days ending today; a gap breaks it', () => {
    // days: 5, 4, (3 missing) 2  -> today 5th: 5 and 4 = 2
    assert.deepEqual(stats(statSpec()), [['Streak', '2'], ['Since', '0']]);
    db.run("INSERT INTO workouts (started_at) VALUES ('2026-12-03T09:00')"); // fills the gap
    assert.deepEqual(stats(statSpec())[0], ['Streak', '4']);
  });
  test('streak ending yesterday still counts; ending two days ago is 0', () => {
    setNow(new Date(2026, 11, 6, 9, 0));
    assert.deepEqual(stats(statSpec()), [['Streak', '2'], ['Since', '1']]);
    setNow(new Date(2026, 11, 7, 9, 0));
    assert.deepEqual(stats(statSpec()), [['Streak', '0'], ['Since', '2']]);
    setNow(new Date(2026, 11, 20, 9, 0));
    assert.deepEqual(stats(statSpec()), [['Streak', '0'], ['Since', '15']]);
  });
  test('days_since is empty (a dash) with no rows; streak is 0', () => {
    db.run('DELETE FROM workouts');
    assert.deepEqual(stats(statSpec()), [['Streak', '0'], ['Since', '—']]);
    const html = renderScreen(bind(baseSpec({ title: 'x', subtitle: { calc: 'days_since', of: 'workouts', col: 'started_at' } })), 'home');
    assert.deepEqual(subs(html), []);
  });
  test('streak works across a month and year boundary', () => {
    db.run('DELETE FROM workouts');
    for (const d of ['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29']) db.run('INSERT INTO workouts (started_at) VALUES (?)', [`${d}T07:00`]);
    assert.deepEqual(stats(statSpec())[0], ['Streak', '7']);
    setNow(new Date(2027, 0, 1, 9, 0));
    db.run('DELETE FROM workouts');
    for (const d of ['2026-12-31', '2026-12-30', '2026-12-29']) db.run('INSERT INTO workouts (started_at) VALUES (?)', [`${d}T07:00`]);
    assert.deepEqual(stats(statSpec())[0], ['Streak', '3']);
  });
  test('one query per calc for all rows of a level, never one per row', () => {
    const spec = baseSpec({ title: '$row.name', badge: { calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }] }, value: { calc: 'volume', of: 'sets', a: 'weight', b: 'reps' }, subtitle: { calc: 'max', of: 'sets', col: 'weight' } });
    const ctx = bind(spec);
    collectionStats.log = [];
    collectionStats.queries = 0;
    renderScreen(ctx, 'home');
    assert.equal(collectionStats.queries, 4); // 1 collection + 3 calcs, for 3 workout rows
    const grouped = collectionStats.log.filter((q) => /GROUP BY/.test(q.sql));
    assert.equal(grouped.length, 3);
    for (const q of grouped) assert.match(q.sql, /IN \(\?, \?, \?\)/); // parent ids are bound parameters
    db.run("INSERT INTO workouts (started_at, name) VALUES ('2026-12-01T09:00', 'W4')");
    collectionStats.queries = 0;
    renderScreen(ctx, 'home');
    assert.equal(collectionStats.queries, 4);
    collectionStats.log = null;
  });
  test('a calc badge is a plain count, not the settled check mark', () => {
    const html = renderScreen(bind(baseSpec({ title: '$row.name', badge: { calc: 'count', of: 'sets' } })), 'home');
    assert.match(html, /<span class="tbadge calc">3<\/span>/);
    assert.doesNotMatch(html, /has-badge/);
  });
});

describe('B2 timer', () => {
  const timerSpec = (node, where = 'card') => {
    const s = baseSpec(where === 'card' ? { title: '$row.name', children: [node] } : { title: 'x' }, where === 'screen' ? [node] : []);
    return s;
  };
  const errs = (node, where) => validateSpec(timerSpec(node, where));
  const has = (e, re) => assert.match(e.join(' | '), re);
  test('validator', () => {
    assert.deepEqual(errs({ type: 'timer', from: 'started_at' }), []);
    assert.deepEqual(errs({ type: 'timer', from: 'rest_at', seconds: 90, label: 'Rest' }), []);
    assert.deepEqual(errs({ type: 'timer', from: 'rest_at', seconds: 86400 }), []);
    has(errs({ type: 'timer' }), /needs "from"/);
    has(errs({ type: 'timer', from: 'nope' }), /not a column/);
    has(errs({ type: 'timer', from: 'odo_s' }), /must be a datetime column/);
    for (const bad of [0, -5, 86401, 1.5, '90']) has(errs({ type: 'timer', from: 'rest_at', seconds: bad }), /seconds must be a whole number from 1 to 86400/);
    has(errs({ type: 'timer', from: 'rest_at', label: 'x'.repeat(41) }), /label must be short text/);
  });
  test('allowed in a line and as a screen block (needs a flow screen); not on a screen without one', () => {
    const line = baseSpec({ title: 'x', children: [{ type: 'line', title: 'l', children: [{ type: 'timer', from: 'started_at' }] }] });
    assert.deepEqual(validateSpec(line), []);
    const screen = baseSpec();
    screen.screens[1].blocks.push({ type: 'timer', from: 'started_at' });
    assert.deepEqual(validateSpec(screen), []);
    screen.screens[0].blocks.push({ type: 'timer', from: 'started_at' }); // home has no flow
    has(validateSpec(screen), /needs the open flow row/);
    const named = baseSpec();
    named.screens[0].blocks.push({ type: 'timer', from: 'started_at', slot: 'workouts' });
    assert.deepEqual(validateSpec(named), []);
    named.screens[0].blocks[1].slot = 'sets';
    has(validateSpec(named), /has no flow/);
  });
  test('timerView: count up, countdown, idle and done', () => {
    const at = (h, m, s) => new Date(2026, 11, 5, h, m, s).getTime();
    assert.deepEqual(timerView({ from: '2026-12-05T09:00', nowMs: at(9, 1, 5) }), { text: '1:05', state: 'run', seconds: 65 });
    assert.equal(timerView({ from: '2026-12-05T08:00', nowMs: at(9, 0, 0) }).text, '1:00:00');
    assert.equal(timerView({ from: '', nowMs: at(9, 0, 0) }).state, 'idle');
    assert.equal(timerView({ from: null, nowMs: at(9, 0, 0) }).text, '0:00');
    assert.deepEqual(timerView({ from: '2026-12-05T09:00:30', seconds: 90, nowMs: at(9, 1, 0) }), { text: '1:00', state: 'run', seconds: 60 });
    assert.deepEqual(timerView({ from: '2026-12-05T09:00:30', seconds: 90, nowMs: at(9, 2, 0) }), { text: '0:00', state: 'done', seconds: 0 });
    assert.deepEqual(timerView({ from: '2026-12-05T09:00:30', seconds: 90, nowMs: at(9, 5, 0) }).state, 'done');
    assert.deepEqual(timerView({ from: '', seconds: 90, nowMs: at(9, 0, 0) }), { text: '1:30', state: 'idle', seconds: 90 });
    assert.equal(timerView({ from: '2026-12-05T09:00', seconds: 90, nowMs: at(8, 0, 0) }).text, '1:30'); // a start in the future never shows more than the full time
    assert.equal(parseStamp('nope'), null);
    assert.equal(elapsedSeconds('2026-12-05T09:00', '2026-12-05T09:01', 0), 60);
    assert.equal(elapsedSeconds('2026-12-05T09:00', null, at(9, 0, 10)), 10);
  });
  test('markup: role=timer, aria-label with the label, data attributes for the ticker', () => {
    db.createTable('workouts', WORKOUT_COLS);
    db.createTable('sets', SET_COLS);
    db.run("INSERT INTO workouts (name, started_at, rest_at) VALUES ('W1', '2026-12-05T08:00', '2026-12-05T08:59:00')");
    db.run("INSERT INTO workouts (name, started_at) VALUES ('W2', '2026-12-05T08:30')");
    const spec = baseSpec({ title: '$row.name', children: [{ type: 'timer', from: 'started_at' }, { type: 'timer', from: 'rest_at', seconds: 90, label: 'Rest' }] });
    const html = renderScreen(bind(spec), 'home');
    assert.match(html, /<div class="ttimer up run" role="timer" aria-live="off" aria-label="Timer timer" data-timer="up" data-from="2026-12-05T08:00"[^>]*><span class="ttimer-val mono">1:00:00<\/span>/);
    assert.match(html, /aria-label="Rest timer" data-timer="down" data-from="2026-12-05T08:59:00" data-seconds="90"[^>]*><span class="ttimer-label">Rest<\/span><span class="ttimer-val mono">0:30<\/span>/);
    // empty start: a count up shows 0:00 idle, a countdown the full time idle
    assert.match(html, /ttimer up run"[^>]*data-from="2026-12-05T08:30"/);
    assert.match(html, /ttimer down idle"[^>]*data-from=""[^>]*data-seconds="90"[^>]*><span class="ttimer-label">Rest<\/span><span class="ttimer-val mono">1:30<\/span>/);
    // done at the end
    setNow(new Date(2026, 11, 5, 9, 5));
    assert.match(renderScreen(bind(spec), 'home'), /ttimer down done"[^>]*data-done="1"[^>]*><span class="ttimer-label">Rest<\/span><span class="ttimer-val mono">0:00<\/span>/);
  });
  test('a timer block on a flow screen reads the open flow row', () => {
    db.createTable('workouts', WORKOUT_COLS);
    db.createTable('sets', SET_COLS);
    const spec = baseSpec();
    spec.screens[1].blocks = [{ type: 'timer', from: 'started_at', label: 'Workout' }];
    assert.equal(renderScreen(bind(spec), 'active').includes('data-timer'), false); // nothing open
    db.run("INSERT INTO workouts (started_at) VALUES ('2026-12-05T08:50')");
    assert.match(renderScreen(bind(spec), 'active'), /data-timer="up" data-from="2026-12-05T08:50"[^>]*><span class="ttimer-label">Workout<\/span><span class="ttimer-val mono">10:00<\/span>/);
  });
  test('a stamp on a countdown column keeps seconds; other stamps stay minute precision', () => {
    db.createTable('workouts', WORKOUT_COLS);
    db.createTable('sets', SET_COLS);
    db.run("INSERT INTO workouts (name, started_at) VALUES ('W1', '2026-12-05T08:00')");
    const spec = baseSpec({ title: '$row.name', children: [{ type: 'timer', from: 'rest_at', seconds: 90 }, { type: 'action', label: 'Rest', op: 'stamp', target: 'row', cols: ['rest_at'] }, { type: 'action', label: 'End', op: 'stamp', target: 'row', cols: ['ended_at'] }] });
    assert.deepEqual(validateSpec(spec), []);
    setNow(new Date(2026, 11, 5, 9, 0, 41));
    runNodeAction(bind(spec), 'home.0/t/1', '1');
    runNodeAction(bind(spec), 'home.0/t/2', '1');
    const r = rowsOf('SELECT rest_at, ended_at FROM workouts')[0];
    assert.equal(r.rest_at, '2026-12-05T09:00:41');
    assert.equal(r.ended_at, '2026-12-05T09:00');
  });
});

describe('B3 progress', () => {
  const progSpec = (node, extra = {}) => baseSpec({ title: '$row.name', children: [node] }, extra.blocks || []);
  const errs = (node) => validateSpec(progSpec(node));
  const has = (e, re) => assert.match(e.join(' | '), re);
  test('validator', () => {
    assert.deepEqual(errs({ type: 'progress', label: 'Goal', value: { calc: 'count', of: 'sets' }, goal: 3 }), []);
    assert.deepEqual(errs({ type: 'progress', value: 'odo_s', goal: 'odo_e' }), []);
    assert.deepEqual(errs({ type: 'progress', value: '$row.odo_s', goal: 10 }), []);
    has(errs({ type: 'progress', goal: 3 }), /needs a value/);
    has(errs({ type: 'progress', value: 'odo_s' }), /needs a goal/);
    has(errs({ type: 'progress', value: 'odo_s', goal: 0 }), /goal must be a number above 0/);
    has(errs({ type: 'progress', value: 'name', goal: 3 }), /must be a number column/);
    has(errs({ type: 'progress', value: 'odo_s', goal: 'nope' }), /not a column/);
    has(errs({ type: 'progress', value: 5, goal: 3 }), /value must be a column or a calc/);
    has(errs({ type: 'progress', value: { calc: 'sum', of: 'sets', col: { calc: 'count' } }, goal: 3 }), /can't be nested/);
  });
  test('not allowed in a line; as a screen block the value must be a calc', () => {
    const line = baseSpec({ title: 'x', children: [{ type: 'line', children: [{ type: 'progress', value: { calc: 'count', of: 'sets' }, goal: 3 }] }] });
    has(validateSpec(line), /a line can hold toggle, stepper, action, not "progress"/);
    const s = baseSpec();
    s.screens[0].blocks.push({ type: 'progress', label: 'Weekly goal', value: { calc: 'streak', of: 'workouts', col: 'started_at' }, goal: 5 });
    assert.deepEqual(validateSpec(s), []);
    s.screens[0].blocks[1].value = 'odo_s';
    has(validateSpec(s), /needs an enclosing row/);
  });
  test('markup: role=progressbar with aria values and "value / goal", capped at 100%', () => {
    seed();
    const spec = progSpec({ type: 'progress', label: 'Done sets', value: { calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }] }, goal: 3 });
    const html = renderScreen(bind(spec), 'home');
    assert.match(html, /<div class="tprog" role="progressbar" aria-label="Done sets" aria-valuemin="0" aria-valuemax="3" aria-valuenow="2" aria-valuetext="2 \/ 3">/);
    assert.match(html, /<span class="tprog-text mono">2 \/ 3<\/span>/);
    assert.match(html, /style="width:66\.7%"/);
    assert.match(html, /aria-valuenow="1"[^>]*>.*?1 \/ 3/s); // W2
    assert.match(html, /aria-valuenow="0"[^>]*>.*?0 \/ 3/s); // W3
    const over = renderScreen(bind(progSpec({ type: 'progress', value: { calc: 'count', of: 'sets' }, goal: 2 })), 'home');
    assert.match(over, /tprog met" role="progressbar"[^>]*aria-valuenow="2"[^>]*>.*?3 \/ 2.*?width:100\.0%/s);
  });
  test('column value and column goal; a screen-level progress over a streak', () => {
    seed();
    const col = renderScreen(bind(progSpec({ type: 'progress', label: 'Odo', value: 'odo_s', goal: 'odo_e' })), 'home');
    assert.match(col, /aria-valuenow="100"[^>]*>.*?100 \/ 120/s);
    const spec = baseSpec({ title: 'x' }, [{ type: 'progress', label: 'Streak goal', value: { calc: 'streak', of: 'workouts', col: 'started_at' }, goal: 4 }]);
    assert.match(renderScreen(bind(spec), 'home'), /aria-valuenow="2"[^>]*aria-valuetext="2 \/ 4"/);
  });
  test('a duration column shows as durations', () => {
    seed();
    const spec = baseSpec({ title: '$row.name' }, [{ type: 'progress', label: 'Time', value: { calc: 'sum', of: 'sets', col: 'dur' }, goal: 600 }]);
    spec.screens[0].blocks[0] = { type: 'collection', slot: 'workouts', template: { type: 'card', title: '$row.name', children: [{ type: 'progress', label: 'Time', value: { calc: 'sum', of: 'sets', col: 'dur' }, goal: 600 }] } };
    assert.match(renderScreen(bind(spec), 'home'), /aria-valuenow="135"[^>]*>/);
  });
});

describe('lint and compatibility', () => {
  test('lint notes the missing minVersion for calc, timers and progress', () => {
    const spec = baseSpec({ title: '$row.name', badge: { calc: 'count', of: 'sets' }, children: [{ type: 'timer', from: 'started_at' }, { type: 'progress', value: { calc: 'count', of: 'sets' }, goal: 3 }] });
    delete spec.minVersion;
    const notes = lintSpec(spec).join(' | ');
    assert.match(notes, /calc values/);
    assert.match(notes, /timers/);
    assert.match(notes, /progress bars/);
    spec.minVersion = '0.5.0';
    assert.doesNotMatch(lintSpec(spec).join(' | '), /need OneBase 0\.5\.0/);
    const stats = baseSpec({ title: 'x' }, [{ type: 'stats', slot: 'workouts', items: [{ label: 'S', calc: 'streak', of: 'workouts', col: 'started_at' }] }]);
    delete stats.minVersion;
    assert.match(lintSpec(stats).join(' | '), /calc values/);
  });
  test('every seed, gallery spec and fixture still validates with zero errors', async () => {
    const all = [...CATALOG.map((c) => [`seed:${c.key}`, c.spec]), ...GALLERY.map((g) => [`gallery:${g.key}`, g.spec]), ['trainingLog', trainingLog], ['workoutCards', workoutCards]];
    const root = new URL('../fixtures/', import.meta.url);
    const walk = async (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) await walk(u);
        else if (e.name.endsWith('.mjs')) {
          const mod = await import(u.href);
          for (const [k, v] of Object.entries(mod)) if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.needs)) all.push([`${e.name}:${k}`, v]);
        }
      }
    };
    await walk(root);
    assert.ok(all.length > 20, `only ${all.length} specs found`);
    for (const [k, spec] of all) assert.deepEqual(validateSpec(spec), [], k);
  });
});
