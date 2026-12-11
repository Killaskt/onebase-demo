// Toolkit v2 PR B (0.15.0): the data-shaped pieces drawn and written against a real sql.js database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreenParts, setNow, moveBoardCard, matrixTap, addRowFromSheet, typedValue } from '../../js/render.js';
import { validateSpec } from '../../js/spec.js';
import { convertCell } from '../../js/import.js';

const NOW = new Date(2026, 5, 17, 10); // Wed 17 Jun 2026
async function fresh() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  setNow(NOW);
}
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const mk = (needs, blocks, bindings) => ({ id: 't', spec: { name: 'T', minVersion: '0.15.0', needs, screens: [{ id: 'home', title: 'T', blocks }] }, bindings });
const bind = (slot, table, cols, access = 'write') => ({ [slot]: { table, access, columns: Object.fromEntries(cols.map((c) => [c, c])) } });
const draw = (iface, filters = {}) => renderScreenParts(iface, 'home', { now: NOW, filters }).main;

test('matrix places rows by weekday and options, and nav moves the week', async () => {
  await fresh();
  db.batch((e) => {
    e('CREATE TABLE meals (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, meal TEXT, name TEXT)');
    e('INSERT INTO meals (day, meal, name) VALUES (?,?,?)', ['2026-06-17', 'Lunch', 'Soup']);
    e('INSERT INTO meals (day, meal, name) VALUES (?,?,?)', ['2026-06-24', 'Dinner', 'Stew']);
  });
  const needs = [{ slot: 'meals', access: 'write', columns: [col('day', 'date'), col('meal', 'choice', { options: ['Breakfast', 'Lunch', 'Dinner'] }), col('name', 'text')] }];
  const iface = mk(needs, [{ type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'meal', by: 'options' }, cell: { type: 'text', text: '$row.name' }, add: true, today: true, nav: true }], { meals: bind('meals', 'meals', ['day', 'meal', 'name']).meals });
  assert.deepEqual(validateSpec(iface.spec), []);
  const a = draw(iface);
  assert.match(a, /Soup/); assert.doesNotMatch(a, /Stew/);
  assert.match(a, /data-act="tk-nav"/); assert.match(a, /data-act="matrix-add"/);
  const b = draw(iface, { 'nav:home.0': 1 });
  assert.match(b, /Stew/); assert.doesNotMatch(b, /Soup/);
});

test('toggle matrix: a tap adds a row, a second tap asks to remove it', async () => {
  await fresh();
  db.batch((e) => { e('CREATE TABLE ticks (id INTEGER PRIMARY KEY AUTOINCREMENT, habit TEXT, day DATE)'); });
  const needs = [{ slot: 'ticks', access: 'write', columns: [col('habit', 'choice', { options: ['Read', 'Walk'] }), col('day', 'date')] }];
  const iface = mk(needs, [{ type: 'matrix', slot: 'ticks', x: { col: 'day', by: 'weekday' }, y: { col: 'habit', by: 'options' }, add: 'toggle', cell: { type: 'text', text: '$row.habit' }, nav: true }], bind('ticks', 'ticks', ['habit', 'day']));
  assert.deepEqual(validateSpec(iface.spec), []);
  assert.match(draw(iface), /data-act="matrix-tap"/);
  const r = matrixTap(iface, 'home.0', 2, 1, { now: NOW });
  assert.equal(r.op, 'added');
  assert.deepEqual(db.query('SELECT habit, day FROM ticks'), [{ habit: 'Walk', day: '2026-06-17' }]);
  assert.match(draw(iface), /aria-pressed="true"/);
  const r2 = matrixTap(iface, 'home.0', 2, 1, { now: NOW });
  assert.equal(r2.op, 'remove'); assert.equal(r2.ids.length, 1);
});

test('timetable: weekday and time columns, hour axis', async () => {
  await fresh();
  db.batch((e) => {
    e('CREATE TABLE tt (id INTEGER PRIMARY KEY AUTOINCREMENT, dow INTEGER, at TEXT, what TEXT)');
    e('INSERT INTO tt (dow, at, what) VALUES (?,?,?)', [1, '09:00', 'Maths']);
    e('INSERT INTO tt (dow, at, what) VALUES (?,?,?)', [3, '10:30', 'Art']);
  });
  const needs = [{ slot: 'tt', access: 'write', columns: [col('dow', 'weekday'), col('at', 'time'), col('what', 'text')] }];
  const iface = mk(needs, [{ type: 'matrix', slot: 'tt', x: { col: 'dow', by: 'weekday' }, y: { col: 'at', by: 'hour', from: 8, to: 12 }, cell: { type: 'text', text: '$row.what' }, add: true }], bind('tt', 'tt', ['dow', 'at', 'what']));
  assert.deepEqual(validateSpec(iface.spec), []);
  const h = draw(iface);
  assert.match(h, /Maths/); assert.match(h, /Art/);
});

test('add sheet saves a row with the tapped cell fixed', async () => {
  await fresh();
  db.batch((e) => { e('CREATE TABLE tt (id INTEGER PRIMARY KEY AUTOINCREMENT, dow INTEGER, at TEXT, what TEXT)'); });
  const needs = [{ slot: 'tt', access: 'write', columns: [col('dow', 'weekday'), col('at', 'time'), col('what', 'text')] }];
  const iface = mk(needs, [], bind('tt', 'tt', ['dow', 'at', 'what']));
  const fd = new FormData(); fd.set('what', 'Music');
  addRowFromSheet(iface, 'tt', fd, { dow: 4, at: '14:00' });
  assert.deepEqual(db.query('SELECT dow, at, what FROM tt'), [{ dow: 4, at: '14:00', what: 'Music' }]);
  assert.throws(() => addRowFromSheet(iface, 'tt', Object.assign(new FormData(), {}), { dow: 9, at: '14:00' }));
});

test('time and weekday values: typedValue, convertCell', () => {
  const t = col('at', 'time'); const w = col('dow', 'weekday');
  assert.equal(typedValue('9:30 pm', t, null, 'At'), '21:30');
  assert.equal(typedValue('Thu', w, null, 'Day'), 4);
  assert.throws(() => typedValue('25:99', t, null, 'At'));
  assert.throws(() => typedValue('8', w, null, 'Day'));
});

test('board: columns by a choice, move writes one column, refuses others', async () => {
  await fresh();
  db.batch((e) => {
    e('CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, co TEXT, stage TEXT)');
    e('INSERT INTO jobs (co, stage) VALUES (?,?)', ['Acme', 'Applied']);
    e('INSERT INTO jobs (co, stage) VALUES (?,?)', ['Beta', 'Interview']);
  });
  const needs = [{ slot: 'jobs', access: 'write', columns: [col('co', 'text'), col('stage', 'choice', { options: ['Applied', 'Interview', 'Offer'] })] }];
  const iface = mk(needs, [{ type: 'board', slot: 'jobs', col: 'stage', move: true, template: { type: 'text', text: '$row.co' } }], bind('jobs', 'jobs', ['co', 'stage']));
  assert.deepEqual(validateSpec(iface.spec), []);
  const h = draw(iface);
  assert.match(h, /Acme/); assert.match(h, /data-act="board-move"/);
  const id = db.query("SELECT id FROM jobs WHERE co='Acme'")[0].id;
  assert.equal(moveBoardCard(iface, 'home.0', id, 'Offer').moved, true);
  assert.equal(db.query('SELECT stage FROM jobs WHERE id=?', [id])[0].stage, 'Offer');
  assert.throws(() => moveBoardCard(iface, 'home.0', id, 'Nope'));
  const ro = { ...iface, spec: { ...iface.spec, screens: [{ ...iface.spec.screens[0], blocks: [{ type: 'board', slot: 'jobs', col: 'stage' }] }] } };
  assert.throws(() => moveBoardCard(ro, 'home.0', id, 'Applied'));
});

test('calendar: month grid with marks, selected day panel and nav', async () => {
  await fresh();
  db.batch((e) => {
    e('CREATE TABLE ev (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, title TEXT, at TEXT)');
    e('INSERT INTO ev (day, title, at) VALUES (?,?,?)', ['2026-06-17', 'Dentist', '09:00']);
    e('INSERT INTO ev (day, title, at) VALUES (?,?,?)', ['2026-07-03', 'Trip', '12:00']);
  });
  const needs = [{ slot: 'ev', access: 'write', columns: [col('day', 'date'), col('title', 'text'), col('at', 'time')] }];
  const iface = mk(needs, [{ type: 'calendar', slot: 'ev', col: 'day', add: true }], bind('ev', 'ev', ['day', 'title', 'at']));
  assert.deepEqual(validateSpec(iface.spec), []);
  const h = draw(iface);
  assert.match(h, /June 2026/); assert.match(h, /Dentist/); assert.doesNotMatch(h, /Trip/);
  assert.match(h, /data-act="cal-pick"/);
  const n = draw(iface, { 'nav:home.0': 1 });
  assert.match(n, /July 2026/);
  const p = draw(iface, { 'nav:home.0': 1, 'sel:home.0': '2026-07-03' });
  assert.match(p, /Trip/);
});

test('heatmap and sparkline: counts per day, flat when empty', async () => {
  await fresh();
  db.batch((e) => {
    e('CREATE TABLE act (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, mins REAL)');
    for (const d of ['2026-06-10', '2026-06-11', '2026-06-17']) e('INSERT INTO act (day, mins) VALUES (?,?)', [d, 30]);
  });
  const needs = [{ slot: 'act', access: 'read', columns: [col('day', 'date'), col('mins', 'number')] }];
  const iface = mk(needs, [
    { type: 'heatmap', of: 'act', col: 'day', weeks: 8 },
    { type: 'sparkline', of: 'act', x: 'day', y: 'mins', agg: 'sum', bucket: 'day' },
  ], bind('act', 'act', ['day', 'mins'], 'read'));
  assert.deepEqual(validateSpec(iface.spec), []);
  const h = draw(iface);
  assert.match(h, /tk-heat-grid/); assert.match(h, /tk-heat-[1-4]/); assert.match(h, /tk-spark-line/);
  db.batch((e) => e('DELETE FROM act'));
  const e = draw(iface); assert.match(e, /no entries/); assert.match(e, /from 0 to 0/);
});

test('import: time and weekday cells', () => {
  assert.equal(convertCell('9am', 'text', null, 'time'), '09:00');
  assert.equal(convertCell('Friday', 'number', null, 'weekday'), 5);
  assert.equal(convertCell('soon', 'text', null, 'time'), undefined);
});
