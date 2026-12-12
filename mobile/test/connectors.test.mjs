// RN-4 / RN-5 (pure part): the connector contract (js/connectors.js) and the Apple Health normalizer
// (js/connector-health.js), run on the mobile adapter with Node's built-in SQLite. No network, no phone.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from './sqlite-node.mjs';
import * as db from '../src/db.js';
import { connectorProblems, ensureConnector, applyPull, markPullFailed, connectorState, describeConnector } from '../../js/connectors.js';
import { HEALTH, activityName, localDay, healthRows, applyHealthPull } from '../../js/connector-health.js';

beforeEach(() => { db.useDatabase(openTestDatabase()); db.setWritable(true); });

const DEF = { id: 'demo', label: 'Demo', tables: [{ name: 'things', columns: [{ key: 'name', kind: 'text' }, { key: 'qty', kind: 'number' }] }] };
const NOW = new Date('2026-12-12T10:00:00Z');
const rows = (t) => db.query(`SELECT * FROM ${t} ORDER BY id`);
const snapshot = () => ({ things: db.rowCount('things'), src: db.rowCount('_ob_source_rows'), conn: db.query('SELECT * FROM _ob_connectors') });

describe('connectorProblems', () => {
  const bad = (patch) => connectorProblems({ ...DEF, ...patch });
  test('a good definition has no problems', () => assert.deepEqual(connectorProblems(DEF), []));
  test('rejects non-objects', () => { assert.equal(connectorProblems(null).length, 1); assert.equal(connectorProblems('x').length, 1); });
  test('rejects bad ids', () => {
    for (const id of ['', 'Bad', '1abc', 'has space', 'under_score', undefined]) assert.ok(bad({ id }).some((m) => /id must be/.test(m)), String(id));
  });
  test('needs a label and at least one table', () => {
    assert.ok(bad({ label: '' }).some((m) => /label/.test(m)));
    assert.ok(bad({ tables: [] }).some((m) => /at least one table/.test(m)));
    assert.ok(bad({ tables: undefined }).some((m) => /at least one table/.test(m)));
  });
  test('rejects bad, reserved (_ob_, sqlite_) and duplicate table names', () => {
    const c = [{ key: 'a', kind: 'text' }];
    for (const name of ['bad name', '1x', '', '_ob_secret', 'sqlite_master', 'x"y']) assert.ok(bad({ tables: [{ name, columns: c }] }).some((m) => /Bad table name/.test(m)), name);
    assert.ok(bad({ tables: [{ name: 'a', columns: c }, { name: 'A', columns: c }] }).some((m) => /declared twice/.test(m)));
  });
  test('rejects missing columns, bad column names, id (any case), duplicates and unknown kinds', () => {
    const t = (columns) => bad({ tables: [{ name: 'a', columns }] });
    assert.ok(t([]).some((m) => /needs columns/.test(m)));
    assert.ok(t([{ key: 'bad key', kind: 'text' }]).some((m) => /Bad column/.test(m)));
    assert.ok(t([{ key: 'id', kind: 'text' }]).some((m) => /Bad column/.test(m)));
    assert.ok(t([{ key: 'ID', kind: 'text' }]).some((m) => /Bad column/.test(m)));
    assert.ok(t([{ key: 'x', kind: 'text' }, { key: 'X', kind: 'text' }]).some((m) => /declared twice/.test(m)));
    assert.ok(t([{ key: 'x', kind: 'blob' }]).some((m) => /Unknown kind/.test(m)));
  });
  test('ensureConnector refuses a bad definition and creates nothing', () => {
    assert.throws(() => ensureConnector({ ...DEF, id: 'Bad' }), /id must be/);
    assert.deepEqual(db.userTables(), []);
  });
});

describe('describeConnector', () => {
  test('lists tables and column labels in plain words', () => {
    const d = describeConnector(HEALTH);
    assert.deepEqual(d.map((t) => t.table), ['workouts', 'steps_daily', 'body_weight']);
    assert.ok(d[0].columns.includes('Distance (km)'));
  });
});

describe('ensureConnector', () => {
  test('creates the tables, the bookkeeping tables and a ready state; hides _ob_ tables', () => {
    ensureConnector(DEF);
    assert.deepEqual(db.userTables(), ['things']);
    assert.deepEqual(db.columns('things').map((c) => [c.name, c.kind]), [['name', 'text'], ['qty', 'number']]);
    assert.equal(connectorState('demo').status, 'ready');
    assert.equal(connectorState('nope'), null);
  });
  test('is idempotent', () => { ensureConnector(DEF); ensureConnector(DEF); assert.equal(db.query('SELECT * FROM _ob_connectors').length, 1); });
  test('adds a missing declared column to an existing table without touching its rows', () => {
    db.run('CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
    db.run('INSERT INTO things (name) VALUES (?)', ['keep me']);
    ensureConnector(DEF);
    assert.deepEqual(db.columns('things').map((c) => c.name), ['name', 'qty']);
    assert.deepEqual(rows('things'), [{ id: 1, name: 'keep me', qty: null }]);
  });
  test('matches existing columns case-insensitively (no duplicate-column error)', () => {
    db.run('CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT, QTY REAL)');
    ensureConnector(DEF);
    assert.equal(db.columns('things').length, 2);
  });
  test('an existing table with a different name case is reused, not recreated', () => {
    db.run('CREATE TABLE Things (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
    ensureConnector(DEF);
    assert.deepEqual(db.userTables(), ['Things']);
  });
});

describe('applyPull', () => {
  const pull = (rowsIn, opts, o) => applyPull(DEF, { rows: rowsIn, ...opts }, { now: NOW, ...o });
  const r = (sourceId, name, qty, extra = {}) => ({ table: 'things', sourceId, values: { name, qty }, ...extra });
  beforeEach(() => ensureConnector(DEF));

  test('first pull adds; a repeat pull skips (no duplicates)', async () => {
    const batch1 = [r('a', 'A', 1), r('b', 'B', 2)];
    const first = pull(batch1);
    assert.deepEqual({ a: first.added, u: first.updated, s: first.skipped }, { a: 2, u: 0, s: 0 });
    assert.equal(await first.saved, true);
    const second = pull(batch1);
    assert.deepEqual({ a: second.added, u: second.updated, s: second.skipped }, { a: 0, u: 0, s: 2 });
    assert.equal(db.rowCount('things'), 2);
  });
  test('insert mode does not update a seen row, even when the values changed', () => {
    pull([r('a', 'A', 1)]);
    pull([r('a', 'A', 99)]);
    assert.equal(rows('things')[0].qty, 1);
  });
  test('the same sourceId twice in one pull counts once', () => {
    const res = pull([r('a', 'A', 1), r('a', 'A', 1)]);
    assert.deepEqual({ a: res.added, s: res.skipped }, { a: 1, s: 1 });
    assert.equal(db.rowCount('things'), 1);
  });
  test('upsert updates the same row instead of adding', () => {
    pull([r('d', 'D', 5, { mode: 'upsert' })]);
    const res = pull([r('d', 'D', 9, { mode: 'upsert' })]);
    assert.deepEqual({ a: res.added, u: res.updated }, { a: 0, u: 1 });
    assert.deepEqual(rows('things').map((x) => [x.id, x.qty]), [[1, 9]]);
  });
  test('upsert only touches the columns it carries', () => {
    pull([r('d', 'D', 5)]);
    pull([{ table: 'things', sourceId: 'd', mode: 'upsert', values: { qty: 6 } }]);
    assert.deepEqual(rows('things')[0], { id: 1, name: 'D', qty: 6 });
  });
  test('a row the person deleted is not brought back by an insert pull (or an upsert pull)', () => {
    pull([r('a', 'A', 1), r('d', 'D', 5, { mode: 'upsert' })]);
    db.run('DELETE FROM things');
    const res = pull([r('a', 'A', 1), r('d', 'D', 6, { mode: 'upsert' })]);
    assert.deepEqual({ a: res.added, u: res.updated, s: res.skipped }, { a: 0, u: 0, s: 2 });
    assert.equal(db.rowCount('things'), 0);
  });
  test('a new id after a delete still adds, and ids are never reused', () => {
    pull([r('a', 'A', 1)]);
    db.run('DELETE FROM things');
    pull([r('b', 'B', 2)]);
    assert.deepEqual(rows('things').map((x) => x.id), [2]);
  });
  test('a row with no values is still a row', () => {
    pull([{ table: 'things', sourceId: 'empty', values: {} }]);
    assert.equal(db.rowCount('things'), 1);
  });
  test('an undeclared table throws and writes nothing', () => {
    pull([r('a', 'A', 1)]);
    const before = snapshot();
    assert.throws(() => pull([r('b', 'B', 2), { table: 'secrets', sourceId: 'x', values: { a: 1 } }], { anchor: 'new' }), /table secrets was not declared/);
    assert.deepEqual(snapshot(), before);
  });
  test('an undeclared column throws and writes nothing (earlier valid rows included)', () => {
    const before = snapshot();
    assert.throws(() => pull([r('b', 'B', 2), { table: 'things', sourceId: 'x', values: { name: 'x', evil: 1 } }], { anchor: 'new' }), /things\.evil was not declared/);
    assert.deepEqual(snapshot(), before);
  });
  test('a row without a source id throws and writes nothing', () => {
    const before = snapshot();
    assert.throws(() => pull([r('b', 'B', 2), { table: 'things', values: { name: 'x' } }]), /source id/);
    assert.deepEqual(snapshot(), before);
  });
  test('a database error mid-pull rolls the whole pull back', () => {
    db.run('CREATE UNIQUE INDEX one_name ON things (name)');
    const before = snapshot();
    assert.throws(() => pull([r('b', 'B', 2), r('c', 'B', 3)], { anchor: 'x' }));
    assert.deepEqual(snapshot(), before);
  });
  test('stores the anchor, last_pull and last_added/last_updated; a null anchor keeps the old one', () => {
    pull([r('a', 'A', 1)], { anchor: 'tok1' });
    let s = connectorState('demo');
    assert.deepEqual({ anchor: s.anchor, last_pull: s.last_pull, added: s.last_added, updated: s.last_updated, status: s.status, error: s.error },
      { anchor: 'tok1', last_pull: NOW.toISOString(), added: 1, updated: 0, status: 'ok', error: null });
    pull([], { anchor: null }, { now: new Date('2026-12-13T00:00:00Z') });
    s = connectorState('demo');
    assert.equal(s.anchor, 'tok1');
    assert.equal(s.last_pull, '2026-12-13T00:00:00.000Z');
    assert.equal(s.last_added, 0);
    pull([], { anchor: 7 });
    assert.equal(connectorState('demo').anchor, '7');
  });
  test('markPullFailed records status error, then a good pull clears it', () => {
    markPullFailed(DEF, new Error('HealthKit said no'), { now: NOW });
    let s = connectorState('demo');
    assert.deepEqual({ status: s.status, error: s.error, last_pull: s.last_pull }, { status: 'error', error: 'HealthKit said no', last_pull: NOW.toISOString() });
    pull([r('a', 'A', 1)]);
    s = connectorState('demo');
    assert.deepEqual({ status: s.status, error: s.error }, { status: 'ok', error: null });
  });
  test('markPullFailed accepts a string, truncates long text, and works before ensureConnector', () => {
    db.useDatabase(openTestDatabase());
    markPullFailed(DEF, 'x'.repeat(1000), { now: NOW });
    const s = connectorState('demo');
    assert.equal(s.status, 'error');
    assert.equal(s.error.length, 300);
  });
});

describe('activityName', () => {
  test('readable names from strings; numbers and blanks are plain Workout', () => {
    assert.equal(activityName('running'), 'Running');
    assert.equal(activityName('HKWorkoutActivityTypeTraditionalStrengthTraining'), 'Traditional strength training');
    assert.equal(activityName('HKWorkoutActivityTypeRunning'), 'Running');
    assert.equal(activityName('traditionalStrengthTraining'), 'Traditional strength training');
    for (const v of [37, 0, '', null, undefined, '37', 'HKWorkoutActivityType']) assert.equal(activityName(v), 'Workout', String(v));
  });
});

describe('localDay', () => {
  test('is the local calendar day, not the UTC one', () => {
    assert.equal(localDay(new Date(2026, 11, 12, 23, 30)), '2026-12-12');
    assert.equal(localDay(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
    assert.equal(localDay(new Date(2026, 11, 12, 23, 30).toISOString()), '2026-12-12');
  });
  test('a bare date string is returned as is (no time-zone shift)', () => assert.equal(localDay('2026-03-01'), '2026-03-01'));
  test('bad input gives null', () => { assert.equal(localDay('nope'), null); assert.equal(localDay(undefined), null); });
});

describe('healthRows', () => {
  const start = new Date(2026, 11, 12, 7, 0).toISOString();
  const end = new Date(2026, 11, 12, 7, 45, 20).toISOString();
  test('drops samples without an id or a usable date, and invalid values', () => {
    const out = healthRows({
      workouts: [{ activity: 'running', start }, { uuid: 'x', activity: 'running', start: 'garbage' }, { uuid: 'ok', activity: 'running', start }],
      steps: [{ day: '12/12/2026', steps: 5 }, { day: '2026-12-12', steps: 'abc' }, { day: '2026-12-12', steps: null }, { day: '2026-12-12', steps: -4 }, { steps: 5 }],
      weights: [{ at: start, kg: 70 }, { uuid: 'w', at: 'x', kg: 70 }, { uuid: 'w', at: start, kg: 'heavy' }, { uuid: 'w', at: start, kg: null }, { uuid: 'w', at: start, kg: 0 }],
    });
    assert.deepEqual(out.map((o) => o.sourceId), ['w:ok']);
  });
  test('minutes come from start/end when missing; given minutes win; rounding', () => {
    const [a, b, c] = healthRows({ workouts: [
      { uuid: '1', activity: 'running', start, end, km: 5.4567, kcal: 301.6 },
      { uuid: '2', activity: 'running', start, end, minutes: 30.4 },
      { uuid: '3', activity: 'running', start },
    ] });
    assert.deepEqual(a.values, { day: '2026-12-12', activity: 'Running', started: start, minutes: 45, km: 5.46, kcal: 302 });
    assert.equal(b.values.minutes, 30);
    assert.deepEqual([c.values.minutes, c.values.km, c.values.kcal], [null, null, null]);
  });
  test('an end before the start gives no minutes, not a negative number', () => {
    const [a] = healthRows({ workouts: [{ uuid: '1', start: end, end: start }] });
    assert.equal(a.values.minutes, null);
  });
  test('Date objects work as well as ISO strings; zero minutes are kept', () => {
    const [a] = healthRows({ workouts: [{ uuid: '1', start: new Date(start), end: new Date(end), minutes: 0 }] });
    assert.equal(a.values.minutes, 0);
    assert.equal(a.values.started, start);
  });
  test('steps are upserts keyed by day; weights round to 0.1 kg and key on uuid', () => {
    const out = healthRows({ steps: [{ day: '2026-12-12', steps: 4321.6 }], weights: [{ uuid: 'u', at: start, kg: 71.26 }] });
    assert.deepEqual(out[0], { table: 'steps_daily', sourceId: 'steps:2026-12-12', mode: 'upsert', values: { day: '2026-12-12', steps: 4322 } });
    assert.deepEqual(out[1], { table: 'body_weight', sourceId: 'kg:u', values: { day: '2026-12-12', kg: 71.3 } });
  });
  test('no input is no rows', () => { assert.deepEqual(healthRows(), []); assert.deepEqual(healthRows({}), []); });
});

describe('applyHealthPull (end to end)', () => {
  const start = new Date(2026, 11, 12, 7, 0).toISOString();
  const input = (steps) => ({
    workouts: [{ uuid: 'W1', activity: 'HKWorkoutActivityTypeRunning', start, minutes: 30, km: 5 }],
    steps: [{ day: '2026-12-12', steps }],
    weights: [{ uuid: 'K1', at: start, kg: 70.04 }],
  });
  beforeEach(() => ensureConnector(HEALTH));

  test('first pull writes all three tables and the anchor', () => {
    const res = applyHealthPull(input(3000), { anchor: JSON.stringify({ workouts: 'a1' }), now: NOW });
    assert.deepEqual({ a: res.added, u: res.updated, s: res.skipped }, { a: 3, u: 0, s: 0 });
    assert.deepEqual(rows('workouts')[0], { id: 1, day: '2026-12-12', activity: 'Running', started: start, minutes: 30, km: 5, kcal: null });
    assert.deepEqual(rows('steps_daily').map((x) => x.steps), [3000]);
    assert.deepEqual(rows('body_weight').map((x) => x.kg), [70]);
    assert.equal(connectorState('apple-health').anchor, '{"workouts":"a1"}');
  });
  test('a second pull with a grown step count updates the day, adds nothing, and does not duplicate the rest', () => {
    applyHealthPull(input(3000), { now: NOW });
    const res = applyHealthPull(input(8000), { now: NOW });
    assert.deepEqual({ a: res.added, u: res.updated, s: res.skipped }, { a: 0, u: 1, s: 2 });
    assert.deepEqual(rows('steps_daily').map((x) => x.steps), [8000]);
    assert.equal(db.rowCount('workouts'), 1);
    assert.equal(db.rowCount('body_weight'), 1);
  });
  test('a new day adds a new steps row', () => {
    applyHealthPull(input(3000), { now: NOW });
    applyHealthPull({ steps: [{ day: '2026-12-13', steps: 100 }] }, { now: NOW });
    assert.deepEqual(rows('steps_daily').map((x) => x.day), ['2026-12-12', '2026-12-13']);
  });
  test('deleting a workout in the app keeps it deleted on the next pull', () => {
    applyHealthPull(input(3000), { now: NOW });
    db.run('DELETE FROM workouts');
    applyHealthPull(input(3000), { now: NOW });
    assert.equal(db.rowCount('workouts'), 0);
  });
  test('an empty pull is fine and records the pull time', () => {
    const res = applyHealthPull({}, { now: NOW });
    assert.equal(res.added, 0);
    assert.equal(connectorState('apple-health').last_pull, NOW.toISOString());
  });
});
