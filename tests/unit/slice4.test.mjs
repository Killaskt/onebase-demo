// Slice 4 (0.4.0), phase 1a engine: boolean kind, access level delete, safe delete with cascade and
// undo (js/rows.js), batched saves (js/db.js) and minVersion.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import {
  KINDS, ACCESS_LEVELS, validateSpec, kindsFit, matchTable, reconcile, accessLabel, accessLine, accessCovers, canWrite, canDelete,
  compareVersions, isVersion, versionOk, openProblem,
} from '../../js/spec.js';
import { renderScreen, submitForm, editFields, updateRow, setNow } from '../../js/render.js';
import { deleteImpact, deleteRows, restoreRows, deleteSummary, installedInterfaces, MAX_CASCADE_DEPTH } from '../../js/rows.js';
import { VERSION } from '../../js/version.js';

const fd = (o) => ({ get: (k) => (k in o ? o[k] : null) });
const clone = (o) => JSON.parse(JSON.stringify(o));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rowsOf = (sql, p) => db.query(sql, p);

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 10, 25, 14, 30)); });

// ---------- 1. boolean ----------
describe('boolean kind', () => {
  test('KINDS and kindOf', () => {
    assert.ok(KINDS.includes('boolean'));
    assert.equal(db.kindOf('BOOLEAN'), 'boolean');
    assert.equal(db.kindOf('boolean'), 'boolean');
    assert.equal(db.kindOf('INTEGER'), 'number');
    assert.equal(db.kindOf('REAL'), 'number');
  });
  test('createTable declares BOOLEAN and columns() reads it back as boolean', () => {
    db.createTable('todo0', [{ key: 'title', kind: 'text' }, { key: 'done', kind: 'boolean' }]);
    assert.deepEqual(rowsOf("SELECT type FROM pragma_table_info('todo0') WHERE name = 'done'"), [{ type: 'BOOLEAN' }]);
    assert.equal(db.columns('todo0').find((c) => c.name === 'done').kind, 'boolean');
  });
  test('kindsFit: boolean fits only boolean', () => {
    assert.equal(kindsFit('boolean', 'boolean'), true);
    for (const k of ['number', 'text', 'date', 'datetime', 'ref']) {
      assert.equal(kindsFit('boolean', k), false, `boolean need vs ${k} column`);
      assert.equal(kindsFit(k, 'boolean'), false, `${k} need vs boolean column`);
    }
  });
  test('matchTable: a boolean need needs a boolean column, never a number column', () => {
    db.run('CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, done INTEGER)');
    db.run('CREATE TABLE b (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, flag BOOLEAN)');
    const need = { slot: 'todo', access: 'write', columns: [{ key: 'title', kind: 'text' }, { key: 'done', kind: 'boolean' }] };
    assert.equal(matchTable(need, 'a').ok, false);
    const m = matchTable(need, 'b');
    assert.equal(m.ok, true);
    assert.deepEqual(m.columns, { title: 'title', done: 'flag' });
    // and a number need is not satisfied by a boolean column
    assert.equal(matchTable({ slot: 'x', columns: [{ key: 'n', kind: 'number' }] }, 'b').ok, false);
  });

  const spec = () => ({
    name: 'Todo', needs: [{ slot: 'todo', access: 'delete', columns: [{ key: 'title', kind: 'text' }, { key: 'done', kind: 'boolean' }] }],
    blocks: [
      { type: 'form', slot: 'todo', title: 'Add', fields: [{ col: 'title', label: 'Title' }, { col: 'done', label: 'Done' }] },
      { type: 'list', slot: 'todo', cols: { title: 'title', value: 'done' }, edit: true, where: [{ col: 'done', op: 'eq', value: 0 }] },
    ],
  });
  test('a spec with a boolean column validates; where on a boolean takes eq/ne with 0 or 1', () => {
    assert.deepEqual(validateSpec(spec()), []);
    const bad = spec(); bad.blocks[1].where = [{ col: 'done', op: 'gt', value: 0 }];
    assert.match(validateSpec(bad).join('|'), /doesn't apply to boolean/);
    const bad2 = spec(); bad2.blocks[1].where = [{ col: 'done', op: 'eq', value: 'yes' }];
    assert.match(validateSpec(bad2).join('|'), /must be 0 or 1/);
  });

  const iface = () => ({ spec: spec(), bindings: { todo: { table: 'todo', access: 'delete', columns: { title: 'title', done: 'done' } } } });
  beforeEach(() => db.createTable('todo', [{ key: 'title', kind: 'text' }, { key: 'done', kind: 'boolean' }]));
  test('form shows a switch; submit stores 1 or 0', () => {
    const html = renderScreen(iface(), 'home');
    assert.match(html, /<input type="hidden" name="done" value="0">/);
    assert.match(html, /class="switch " role="switch" aria-checked="false" aria-label="Done" data-act="bool-toggle"/);
    submitForm(iface(), 'home.0', fd({ title: 'a', done: '1' }));
    submitForm(iface(), 'home.0', fd({ title: 'b' }));
    assert.deepEqual(rowsOf('SELECT title, done FROM todo ORDER BY id'), [{ title: 'a', done: 1 }, { title: 'b', done: 0 }]);
  });
  test('list shows a check mark or nothing', () => {
    db.run("INSERT INTO todo (title, done) VALUES ('a', 1), ('b', 0), ('c', NULL)");
    const s = iface(); s.spec.blocks[1].where = [];
    const html = renderScreen(s, 'home');
    const values = [...html.matchAll(/item-value">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(values.sort(), ['', '', '✓']);
    const only = renderScreen(iface(), 'home'); // where done = 0
    assert.equal([...only.matchAll(/item-title">([^<]*)</g)].length, 1);
  });
  test('edit sheet: a switch prefilled from the row, saved as 1 or 0', () => {
    db.run("INSERT INTO todo (title, done) VALUES ('a', 1), ('b', NULL)");
    const m = editFields(iface(), 'todo', 1);
    assert.deepEqual(m.fields.map((f) => [f.key, f.kind, f.value]), [['title', 'text', 'a'], ['done', 'boolean', '1']]);
    assert.equal(editFields(iface(), 'todo', 2).fields[1].value, '0');
    updateRow(iface(), 'todo', 1, fd({ title: 'a', done: '0' }));
    updateRow(iface(), 'todo', 2, fd({ title: 'b', done: '1' }));
    assert.deepEqual(rowsOf('SELECT done FROM todo ORDER BY id'), [{ done: 0 }, { done: 1 }]);
  });
});

// ---------- 2. access level delete ----------
describe('access level delete', () => {
  const base = (access, extra = {}) => ({
    name: 'T', needs: [{ slot: 's', access, columns: [{ key: 'a', kind: 'text' }] }],
    blocks: [{ type: 'form', slot: 's', fields: [{ col: 'a' }] }, { type: 'list', slot: 's', cols: { title: 'a' }, edit: true }, { type: 'button', label: 'Go', action: 'start', slot: 's' }].slice(0, extra.n || 2),
  });
  test('levels and helpers', () => {
    assert.deepEqual(ACCESS_LEVELS, ['read', 'write', 'delete']);
    assert.equal(canWrite('delete'), true);
    assert.equal(canWrite('write'), true);
    assert.equal(canWrite('read'), false);
    assert.equal(canDelete('delete'), true);
    assert.equal(canDelete('write'), false);
    assert.equal(accessCovers('delete', 'write'), true);
    assert.equal(accessCovers('write', 'delete'), false);
    assert.equal(accessCovers('read', 'read'), true);
    assert.equal(accessCovers('write', 'bogus'), false);
  });
  test('validator: delete includes write (forms, editable lists), unknown levels fail', () => {
    assert.deepEqual(validateSpec(base('delete')), []);
    assert.deepEqual(validateSpec(base('write')), []); // edit: true still means editable
    assert.match(validateSpec(base('read')).join('|'), /form needs write access|editable list needs write access/);
    assert.match(validateSpec(base('admin')).join('|'), /access must be "read", "write" or "delete"/);
  });
  test('a flow button action accepts delete access', () => {
    const s = {
      name: 'F', needs: [{ slot: 'w', access: 'delete', flow: { start: 'a', end: 'b', screen: 'live' }, columns: [{ key: 'a', kind: 'datetime' }, { key: 'b', kind: 'datetime' }] }],
      screens: [{ id: 'home', title: 'H', blocks: [{ type: 'button', label: 'Go', action: 'start', slot: 'w' }] }, { id: 'live', title: 'L', blocks: [{ type: 'button', label: 'End', action: 'finish', slot: 'w' }] }],
    };
    assert.deepEqual(validateSpec(s), []);
  });
  test('reconcile: a write binding no longer covers a delete need; a delete binding covers write', () => {
    db.run('CREATE TABLE s (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT)');
    const binding = (access) => ({ s: { table: 's', access, columns: { a: 'a' } } });
    assert.deepEqual(reconcile(base('delete'), binding('write')).missing, ['s']);
    assert.deepEqual(reconcile(base('delete'), binding('delete')).missing, []);
    assert.deepEqual(reconcile(base('write'), binding('delete')).missing, []);
    assert.deepEqual(reconcile(base('read'), binding('read')).missing, []);
    assert.equal(reconcile(base('delete'), binding('delete')).bindings.s.access, 'delete');
  });
  test('labels', () => {
    assert.equal(accessLabel('delete'), 'Read, write & delete');
    assert.equal(accessLine('delete'), 'Can add, change and delete rows');
    assert.match(accessLine('write'), /cannot delete/);
  });
});

// ---------- 5. minVersion ----------
describe('minVersion', () => {
  const ok = () => ({ name: 'V', needs: [{ slot: 's', access: 'read', columns: [{ key: 'a', kind: 'text' }] }], blocks: [{ type: 'note', text: 'hi' }] });
  test('compareVersions and isVersion', () => {
    assert.equal(compareVersions('0.4.0', '0.4.0'), 0);
    assert.equal(compareVersions('0.3.9', '0.4.0'), -1);
    assert.equal(compareVersions('0.10.0', '0.4.0'), 1); // numeric, not text
    assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
    assert.equal(compareVersions('0.4', '0.4.0'), null);
    assert.equal(isVersion('0.4.0'), true);
    assert.equal(isVersion('0.4'), false);
    assert.equal(isVersion(4), false);
  });
  test('VERSION is 0.18.3 and the service worker cache matches', async () => {
    assert.equal(VERSION, '0.18.3');
    const { readFileSync } = await import('node:fs');
    assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), /const CACHE = 'onebase-0\.18\.3'/);
    assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), /'js\/rows\.js'/);
    for (const f of ['base', 'base-data', 'my-base', 'ai-usage', 'toolkit', 'values', 'tags', 'times', 'data-shapes', 'derived', 'render-data', 'render-insight', 'open-app', 'components', 'examples', 'starters']) assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), new RegExp(`'js/${f}\\.js'`));
  });
  test('the validator accepts minVersion up to VERSION and rejects higher or malformed', () => {
    for (const v of [undefined, '0.1.0', '0.3.9', VERSION]) { const s = ok(); if (v) s.minVersion = v; assert.deepEqual(validateSpec(s), [], String(v)); assert.equal(versionOk(v), true); }
    for (const v of ['0.18.4', '0.19.0', '1.0.0']) { const s = ok(); s.minVersion = v; assert.match(validateSpec(s).join('|'), /needs OneBase/); assert.equal(versionOk(v), false); }
    for (const v of ['4', 'latest', 5, '0.4']) { const s = ok(); s.minVersion = v; assert.match(validateSpec(s).join('|'), /minVersion must look like/); }
  });
  test('openProblem: null when fine, newer for a higher minVersion, invalid for a spec this build rejects', () => {
    assert.equal(openProblem(ok()), null);
    const n = ok(); n.minVersion = '0.19.0';
    assert.equal(openProblem(n).kind, 'newer');
    const i = ok(); i.blocks = [{ type: 'hologram' }];
    assert.equal(openProblem(i).kind, 'invalid');
    assert.equal(openProblem(null).kind, 'invalid');
  });
});

// ---------- 3. safe delete ----------
// Interface A ("Gym"): workouts <- exercises <- sets, access delete. Interface B ("PR Notes"): notes -> workouts.
const col = (key, kind, to) => ({ key, kind, ...(to ? { to } : {}) });
const bind = (table, access, cols) => ({ table, access, columns: cols || Object.fromEntries([['x', 'x']]) });
function gym(access = 'delete') {
  return {
    id: 'gym', spec: {
      name: 'Gym', needs: [
        { slot: 'workouts', label: 'Workouts', access, columns: [col('day', 'text')] },
        { slot: 'exercises', label: 'Exercises', access, columns: [col('workout', 'ref', 'workouts'), col('name', 'text')] },
        { slot: 'sets', label: 'Sets', access, columns: [col('exercise', 'ref', 'exercises'), col('reps', 'number')] },
      ],
    },
    bindings: {
      workouts: bind('workouts', access, { day: 'day' }),
      exercises: bind('exercises', access, { workout: 'workout', name: 'name' }),
      sets: bind('sets', access, { exercise: 'exercise', reps: 'reps' }),
    },
  };
}
function notes(access = 'delete') {
  return {
    id: 'notes', spec: { name: 'PR Notes', needs: [
      { slot: 'workouts', access: 'read', columns: [col('day', 'text')] },
      { slot: 'notes', access, columns: [col('workout', 'ref', 'workouts'), col('text', 'text')] },
    ] },
    bindings: { workouts: bind('workouts', 'read', { day: 'day' }), notes: bind('notes', access, { workout: 'workout', text: 'text' }) },
  };
}
function stats() { // reads sets only
  return {
    id: 'stats', spec: { name: 'Sports Stats', needs: [{ slot: 'sets', access: 'read', columns: [col('reps', 'number')] }] },
    bindings: { sets: bind('sets', 'read', { reps: 'reps' }) },
  };
}
function gymTables() {
  db.run('CREATE TABLE workouts (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT)');
  db.run('CREATE TABLE exercises (id INTEGER PRIMARY KEY AUTOINCREMENT, workout INTEGER, name TEXT)');
  db.run('CREATE TABLE sets (id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER, reps REAL)');
  db.run('CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, workout INTEGER, text TEXT)');
  db.run("INSERT INTO workouts (day) VALUES ('mon'), ('tue')");
  db.run("INSERT INTO exercises (workout, name) VALUES (1, 'squat'), (1, 'bench'), (2, 'row')");
  db.run('INSERT INTO sets (exercise, reps) VALUES (1, 5), (1, 5), (2, 8), (2, 6), (3, 10)');
  db.run("INSERT INTO notes (workout, text) VALUES (1, 'new PR'), (2, 'meh')");
}
const ctx = (iface, others = []) => ({ iface, interfaces: [iface, ...others] });
const snapshot = () => Object.fromEntries(['workouts', 'exercises', 'sets', 'notes'].map((t) => [t, rowsOf(`SELECT * FROM ${t} ORDER BY id`)]));

describe('safe delete: impact and cascade', () => {
  beforeEach(gymTables);

  test('walks refs recursively (3 levels), counts per table, captures every column including id', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym()));
    assert.equal(plan.blockedBy, null);
    assert.equal(plan.total, 6); // 2 exercises + 4 sets
    assert.deepEqual(plan.tables.map((t) => [t.table, t.count]), [['exercises', 2], ['sets', 4]]);
    assert.deepEqual(plan.tables[0].slots, ['exercises']);
    assert.equal(plan.rows.length, 7);
    assert.deepEqual(plan.rows[0], { table: 'workouts', id: 1, depth: 0, values: { id: 1, day: 'mon' } });
    assert.deepEqual(plan.rows.map((r) => r.depth), [0, 1, 1, 2, 2, 2, 2]);
    assert.deepEqual(plan.rows[1].values, { id: 1, workout: 1, name: 'squat' });
    assert.deepEqual(deleteSummary(plan), ['2 rows in exercises', '4 rows in sets']);
  });
  test('a row without children has total 0 and deletes alone', () => {
    const plan = deleteImpact('sets', 5, ctx(gym()));
    assert.equal(plan.total, 0);
    assert.deepEqual(plan.tables, []);
    deleteRows(plan); // no children: no confirm flag needed
    assert.equal(db.rowCount('sets'), 4);
  });
  test('deleteImpact reads only; a missing row or slot throws', () => {
    const before = snapshot();
    deleteImpact('workouts', 1, ctx(gym()));
    assert.deepEqual(snapshot(), before);
    assert.throws(() => deleteImpact('workouts', 99, ctx(gym())), /no longer exists/);
    assert.throws(() => deleteImpact('workouts', 'x', ctx(gym())), /no longer exists/);
    assert.throws(() => deleteImpact('nope', 1, ctx(gym())), /No table bound/);
  });
  test('forced confirm: rows with children never delete without confirm: true', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym()));
    const before = snapshot();
    assert.throws(() => deleteRows(plan), /needs confirmation/);
    assert.throws(() => deleteRows(plan, { confirm: 'yes' }), /needs confirmation/);
    assert.throws(() => deleteRows(plan, { confirm: false }), /needs confirmation/);
    assert.deepEqual(snapshot(), before);
  });
  test('deletes leaves first in one batch; unrelated rows stay', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym()));
    const r = deleteRows(plan, { confirm: true });
    assert.equal(r.count, 7);
    assert.equal(r.children, 6);
    const s = snapshot();
    assert.deepEqual(s.workouts, [{ id: 2, day: 'tue' }]);
    assert.deepEqual(s.exercises, [{ id: 3, workout: 2, name: 'row' }]);
    assert.deepEqual(s.sets, [{ id: 5, exercise: 3, reps: 10 }]);
    assert.equal(s.notes.length, 2); // notes are not in Gym's graph
  });
  test('atomic: a failure part-way rolls the whole batch back', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym()));
    db.run("CREATE TRIGGER nope BEFORE DELETE ON workouts BEGIN SELECT RAISE(ABORT, 'nope'); END");
    const before = snapshot();
    assert.throws(() => deleteRows(plan, { confirm: true }), /nope/);
    assert.deepEqual(snapshot(), before);
  });
  test('uses the refs of every installed interface (cross-interface): PR Notes notes go with the workout', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym(), [notes()]));
    assert.equal(plan.blockedBy, null);
    assert.deepEqual(plan.tables.map((t) => [t.table, t.count, t.ifaces]), [['exercises', 2, []], ['notes', 1, ['PR Notes']], ['sets', 4, []]]);
    assert.equal(deleteSummary(plan)[1], '1 row in notes · also used by PR Notes');
    deleteRows(plan, { confirm: true });
    assert.deepEqual(snapshot().notes, [{ id: 2, workout: 2, text: 'meh' }]);
  });
  test('without the other interface being installed, notes are not touched (not in any graph)', () => {
    deleteRows(deleteImpact('workouts', 1, ctx(gym())), { confirm: true });
    assert.equal(snapshot().notes.length, 2);
  });
  test('reads installed interfaces from _ob_interfaces when none are passed', () => {
    db.run('CREATE TABLE _ob_interfaces (id TEXT PRIMARY KEY, spec TEXT, bindings TEXT, chat TEXT, position INTEGER, source TEXT)');
    for (const [pos, i] of [[1, gym()], [2, notes()]]) db.run('INSERT INTO _ob_interfaces VALUES (?, ?, ?, ?, ?, ?)', [i.id, JSON.stringify(i.spec), JSON.stringify(i.bindings), '[]', pos, null]);
    db.run("INSERT INTO _ob_interfaces VALUES ('bad', 'not json', '{}', '[]', 3, NULL)");
    assert.deepEqual(installedInterfaces().map((i) => i.id), ['gym', 'notes']);
    const plan = deleteImpact('workouts', 1, { iface: gym() });
    assert.deepEqual(plan.tables.map((t) => t.table), ['exercises', 'notes', 'sets']);
  });
  test('blocked when another installed interface binds a touched table read-only, and it is named', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym(), [stats()]));
    assert.match(plan.blockedBy, /^Sports Stats only has read access to sets\./);
    assert.throws(() => deleteRows(plan, { confirm: true }), /Sports Stats only has read access to sets\. Nothing was deleted/);
    assert.equal(db.rowCount('workouts'), 2);
    assert.equal(db.rowCount('sets'), 5);
  });
  test('not blocked by a read-only interface of a table that loses no rows', () => {
    // Deleting a set (a leaf) touches only sets... which Stats reads: root rows are not checked against other interfaces.
    assert.equal(deleteImpact('sets', 1, ctx(gym(), [stats()])).blockedBy, null);
    // Deleting a workout with no exercises touches no child table.
    db.run("INSERT INTO workouts (day) VALUES ('wed')");
    assert.equal(deleteImpact('workouts', 3, ctx(gym(), [stats()])).blockedBy, null);
  });
  test('blocked when another interface only has write (not delete) access to a cascaded table', () => {
    const plan = deleteImpact('workouts', 1, ctx(gym(), [notes('write')]));
    assert.match(plan.blockedBy, /^PR Notes can't delete rows in notes/);
  });
  test('blocked when the acting interface lacks delete on the slot or on a cascaded table', () => {
    assert.match(deleteImpact('workouts', 1, ctx(gym('write'))).blockedBy, /^This interface can't delete rows in workouts/);
    assert.match(deleteImpact('sets', 1, ctx(gym('read'))).blockedBy, /^This interface only has read access to sets/);
    const g = gym(); g.bindings.sets.access = 'write';
    assert.match(deleteImpact('workouts', 1, ctx(g)).blockedBy, /^This interface can't delete rows in sets/);
    assert.equal(db.rowCount('workouts'), 2);
  });
  test('depth: three levels of children are walked; a fourth level blocks the delete', () => {
    assert.equal(MAX_CASCADE_DEPTH, 3);
    db.run('CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, ex_set INTEGER, label TEXT)');
    db.run("INSERT INTO tags (ex_set, label) VALUES (1, 'heavy')");
    const g = gym();
    g.spec.needs.push({ slot: 'tags', access: 'delete', columns: [col('ex_set', 'ref', 'sets'), col('label', 'text')] });
    g.bindings.tags = bind('tags', 'delete', { ex_set: 'ex_set', label: 'label' });
    // workouts -> exercises (1) -> sets (2) -> tags (3): fine from a workout
    const plan = deleteImpact('workouts', 1, ctx(g));
    assert.equal(plan.blockedBy, null);
    assert.deepEqual(plan.tables.map((t) => t.table), ['exercises', 'sets', 'tags']);
    assert.equal(plan.rows.at(-1).depth, 3);
    // one more level below tags is too deep
    db.run('CREATE TABLE marks (id INTEGER PRIMARY KEY AUTOINCREMENT, tag INTEGER)');
    db.run('INSERT INTO marks (tag) VALUES (1)');
    g.spec.needs.push({ slot: 'marks', access: 'delete', columns: [col('tag', 'ref', 'tags')] });
    g.bindings.marks = bind('marks', 'delete', { tag: 'tag' });
    const deep = deleteImpact('workouts', 1, ctx(g));
    assert.match(deep.blockedBy, /more than 3 levels/);
    assert.throws(() => deleteRows(deep, { confirm: true }), /Nothing was deleted/);
    // from the exercise (depth: sets 1, tags 2, marks 3) it is fine
    assert.equal(deleteImpact('exercises', 1, ctx(g)).blockedBy, null);
  });
  test('diamond: a row reachable by two paths is counted and deleted once', () => {
    db.run('CREATE TABLE top (id INTEGER PRIMARY KEY AUTOINCREMENT)');
    db.run('CREATE TABLE left_ (id INTEGER PRIMARY KEY AUTOINCREMENT, top INTEGER)');
    db.run('CREATE TABLE right_ (id INTEGER PRIMARY KEY AUTOINCREMENT, top INTEGER)');
    db.run('CREATE TABLE bottom (id INTEGER PRIMARY KEY AUTOINCREMENT, l INTEGER, r INTEGER)');
    db.run('INSERT INTO top DEFAULT VALUES');
    db.run('INSERT INTO left_ (top) VALUES (1)');
    db.run('INSERT INTO right_ (top) VALUES (1)');
    db.run('INSERT INTO bottom (l, r) VALUES (1, 1), (1, NULL)');
    const d = {
      id: 'd', spec: { name: 'Diamond', needs: [
        { slot: 'top', access: 'delete', columns: [col('x', 'text')] },
        { slot: 'l', access: 'delete', columns: [col('top', 'ref', 'top')] },
        { slot: 'r', access: 'delete', columns: [col('top', 'ref', 'top')] },
        { slot: 'bottom', access: 'delete', columns: [col('l', 'ref', 'l'), col('r', 'ref', 'r')] },
      ] },
      bindings: { top: bind('top', 'delete', { x: 'x' }), l: bind('left_', 'delete', { top: 'top' }), r: bind('right_', 'delete', { top: 'top' }), bottom: bind('bottom', 'delete', { l: 'l', r: 'r' }) },
    };
    const plan = deleteImpact('top', 1, ctx(d));
    assert.deepEqual(plan.tables.map((t) => [t.table, t.count]), [['left_', 1], ['right_', 1], ['bottom', 2]]); // bottom row 1 once, not twice
    assert.equal(plan.rows.length, 5);
    assert.equal(new Set(plan.rows.map((r) => `${r.table}:${r.id}`)).size, 5);
    deleteRows(plan, { confirm: true });
    for (const t of ['top', 'left_', 'right_', 'bottom']) assert.equal(db.rowCount(t), 0, t);
  });
  test('cycles terminate (stored data can hold a loop even though the validator forbids it)', () => {
    db.run('CREATE TABLE node (id INTEGER PRIMARY KEY AUTOINCREMENT, parent INTEGER)');
    db.run('INSERT INTO node (parent) VALUES (2), (1)'); // 1 -> 2 -> 1
    const n = {
      id: 'n', spec: { name: 'Tree', needs: [{ slot: 'node', access: 'delete', columns: [col('parent', 'ref', 'node')] }] },
      bindings: { node: bind('node', 'delete', { parent: 'parent' }) },
    };
    const plan = deleteImpact('node', 1, ctx(n));
    assert.equal(plan.blockedBy, null);
    assert.deepEqual(plan.rows.map((r) => r.id), [1, 2]);
  });
});

describe('safe delete: capture and undo', () => {
  beforeEach(gymTables);

  test('restoreRows re-inserts exactly the deleted rows with their original ids, parents first', () => {
    const before = snapshot();
    const plan = deleteImpact('workouts', 1, ctx(gym(), [notes()]));
    const { rows } = deleteRows(plan, { confirm: true });
    assert.notDeepEqual(snapshot(), before);
    const r = restoreRows(rows);
    assert.equal(r.count, 8);
    assert.deepEqual(snapshot(), before);
  });
  test('ids survive even when newer rows were added in between', () => {
    const plan = deleteImpact('workouts', 2, ctx(gym()));
    const { rows } = deleteRows(plan, { confirm: true });
    db.run("INSERT INTO workouts (day) VALUES ('wed')"); // takes id 3 (AUTOINCREMENT never reuses 2)
    restoreRows(rows);
    assert.deepEqual(rowsOf('SELECT id, day FROM workouts ORDER BY id'), [{ id: 1, day: 'mon' }, { id: 2, day: 'tue' }, { id: 3, day: 'wed' }]);
    assert.deepEqual(rowsOf('SELECT id, exercise FROM sets WHERE id = 5'), [{ id: 5, exercise: 3 }]);
  });
  test('NULLs and text with quotes survive the round trip', () => {
    db.run("INSERT INTO workouts (day) VALUES (NULL), ('O''Brien; DROP TABLE x')");
    const { rows } = deleteRows(deleteImpact('workouts', 4, ctx(gym())), { confirm: true });
    restoreRows(rows);
    assert.deepEqual(rowsOf('SELECT id, day FROM workouts WHERE id = 4'), [{ id: 4, day: "O'Brien; DROP TABLE x" }]);
    restoreRows(deleteRows(deleteImpact('workouts', 3, ctx(gym()))).rows);
    assert.deepEqual(rowsOf('SELECT id, day FROM workouts WHERE id = 3'), [{ id: 3, day: null }]);
  });
  test('works for a table without an id column (rowid)', () => {
    db.run('CREATE TABLE plain (a TEXT, b TEXT)');
    db.run("INSERT INTO plain VALUES ('x', 'y'), ('p', 'q')");
    const i = { id: 'p', spec: { name: 'Plain', needs: [{ slot: 'plain', access: 'delete', columns: [col('a', 'text'), col('b', 'text')] }] }, bindings: { plain: bind('plain', 'delete', { a: 'a', b: 'b' }) } };
    const plan = deleteImpact('plain', 2, ctx(i));
    assert.deepEqual(plan.rows[0].values, { a: 'p', b: 'q' });
    const { rows } = deleteRows(plan);
    restoreRows(rows);
    assert.deepEqual(rowsOf('SELECT rowid AS id, a, b FROM plain ORDER BY rowid'), [{ id: 1, a: 'x', b: 'y' }, { id: 2, a: 'p', b: 'q' }]);
  });
  test('restore into taken ids throws and inserts nothing', () => {
    const { rows } = deleteRows(deleteImpact('workouts', 1, ctx(gym())), { confirm: true });
    restoreRows(rows);
    const before = snapshot();
    assert.throws(() => restoreRows(rows));
    assert.deepEqual(snapshot(), before);
    assert.throws(() => restoreRows([]), /Nothing to restore/);
    assert.throws(() => restoreRows([{ table: 'bad name', id: 1, values: {} }]), /Nothing to restore/);
  });
});

// ---------- 4. batched saves ----------
describe('batched saves', () => {
  const stored = async () => { // what is in IndexedDB right now, reopened as a database
    const bytes = await new Promise((resolve, reject) => {
      const open = indexedDB.open('onebase', 1);
      open.onsuccess = () => {
        const get = open.result.transaction('files').objectStore('files').get('onebase.sqlite');
        get.onsuccess = () => { open.result.close(); resolve(get.result); };
        get.onerror = () => reject(get.error);
      };
      open.onerror = () => reject(open.error);
    });
    return bytes;
  };
  const storedRows = async (sql) => {
    const bytes = await stored();
    const SQL = await db.loadSql();
    const t = new SQL.Database(bytes);
    try { const r = t.exec(sql); return r[0] ? r[0].values : []; } finally { t.close(); }
  };

  test('20 rapid writes make at most one export now (and never more than 3)', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    const before = db.getSaveStats().exports;
    for (let i = 0; i < 20; i++) db.run('INSERT INTO c (n) VALUES (?)', [i]);
    assert.equal(db.getSaveStats().pending, true);
    await db.whenSaved();
    const used = db.getSaveStats().exports - before;
    assert.ok(used >= 1 && used <= 3, `exports: ${used}`);
    assert.deepEqual(await storedRows('SELECT COUNT(*) FROM c'), [[20]]);
  });
  test('writes spread over time still coalesce (debounced), and one export lands within the delay', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    const before = db.getSaveStats().exports;
    for (let i = 0; i < 6; i++) { db.run('INSERT INTO c (n) VALUES (?)', [i]); await sleep(30); }
    assert.equal(db.getSaveStats().exports, before); // nothing exported while the burst is going
    await sleep(db.SAVE_DELAY_MS + 150);
    assert.equal(db.getSaveStats().exports, before + 1);
    assert.deepEqual(await storedRows('SELECT COUNT(*) FROM c'), [[6]]);
  });
  test('whenSaved flushes a pending save at once and resolves when it is written', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    db.run('INSERT INTO c VALUES (7)');
    const t0 = Date.now();
    assert.equal(await db.whenSaved(), true);
    assert.ok(Date.now() - t0 < db.SAVE_DELAY_MS, 'did not wait out the delay');
    assert.deepEqual(await storedRows('SELECT n FROM c'), [[7]]);
    assert.equal(db.getSaveStats().pending, false);
    assert.equal(db.getSaveState().status, 'saved');
  });
  test('persist() resolves true once written; many callers share the one export', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    const before = db.getSaveStats().exports;
    const ps = [db.run('INSERT INTO c VALUES (1)'), db.run('INSERT INTO c VALUES (2)'), db.persist()];
    assert.deepEqual(await Promise.all(ps), [true, true, true]);
    assert.equal(db.getSaveStats().exports - before, 1);
  });
  test('pagehide and visibilitychange (hidden) flush; visible does not', async () => {
    const mk = () => { const h = {}; return { addEventListener: (n, fn) => { h[n] = fn; }, h }; };
    const win = mk(); const doc = mk(); doc.visibilityState = 'visible';
    db.installFlushHooks(win, doc);
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    db.run('INSERT INTO c VALUES (1)');
    doc.h.visibilitychange();
    assert.equal(db.getSaveStats().pending, true, 'visible: still waiting');
    doc.visibilityState = 'hidden';
    doc.h.visibilitychange();
    assert.equal(db.getSaveStats().pending, false, 'hidden: flushed');
    await db.whenSaved();
    assert.deepEqual(await storedRows('SELECT n FROM c'), [[1]]);
    db.run('INSERT INTO c VALUES (2)');
    win.h.pagehide();
    assert.equal(db.getSaveStats().pending, false, 'pagehide: flushed');
    await db.whenSaved();
    assert.deepEqual(await storedRows('SELECT COUNT(*) FROM c'), [[2]]);
  });
  test('closing page: the exit save also stashes the latest bytes; a completed save clears the stash', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    db.run('INSERT INTO c VALUES (42)');
    const win = { addEventListener: (n, fn) => { win.h = { ...(win.h || {}), [n]: fn }; } };
    db.installFlushHooks(win, null);
    win.h.pagehide();
    const st = JSON.parse(localStorage.getItem('onebase.pending'));
    assert.equal(st.tab, db.TAB_ID);
    assert.ok(st.b64.length > 100);
    await db.whenSaved();
    assert.equal(localStorage.getItem('onebase.pending'), null, 'a completed normal save clears the stash');
    assert.deepEqual(await storedRows('SELECT n FROM c'), [[42]]);
  });
  test('claimWriter applies the stash of the previous owner and drops one from anyone else', async () => {
    const SQL = await db.loadSql();
    const withRow = (n) => { const t = new SQL.Database(db.exportBytes()); t.run('CREATE TABLE IF NOT EXISTS c (n INTEGER)'); t.run('INSERT INTO c VALUES (?)', [n]); const b = t.export(); t.close(); return b; };
    const b64 = (u8) => Buffer.from(u8).toString('base64');
    await db.whenSaved();
    localStorage.setItem('onebase.pending', JSON.stringify({ tab: db.TAB_ID, b64: b64(withRow(1)) }));
    await db.claimWriter(); // the owner was this tab and the stash is from this tab: applied
    await db.openFromStore();
    assert.deepEqual(db.query('SELECT n FROM c'), [{ n: 1 }]);
    assert.equal(localStorage.getItem('onebase.pending'), null);
    localStorage.setItem('onebase.pending', JSON.stringify({ tab: 'someone-else', b64: b64(withRow(2)) }));
    await db.claimWriter();
    await db.openFromStore();
    assert.deepEqual(db.query('SELECT n FROM c'), [{ n: 1 }]);
    assert.equal(localStorage.getItem('onebase.pending'), null);
    localStorage.setItem('onebase.pending', 'not json');
    await db.claimWriter(); // garbage is ignored
    assert.equal(localStorage.getItem('onebase.pending'), null);
  });
  test('a failed batched write reports the error state, and the writer-lock check runs on the flush', async () => {
    db.run('CREATE TABLE c (n INTEGER)');
    await db.whenSaved();
    const states = [];
    const off = db.onSaveState((s) => states.push(s.status));
    // Another tab takes the writer claim.
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('onebase', 1);
      open.onsuccess = () => { const tx = open.result.transaction('files', 'readwrite'); tx.objectStore('files').put('someone-else', 'writer'); tx.oncomplete = () => { open.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
    });
    db.run('INSERT INTO c VALUES (1)');
    assert.equal(await db.whenSaved(), false);
    off();
    assert.ok(states.includes('saving'));
    assert.equal(db.getSaveState().status, 'error');
    assert.ok(db.getSaveState().error instanceof db.NotOwnerError);
    assert.equal(db.isWritable(), false);
    assert.deepEqual(await storedRows('SELECT COUNT(*) FROM c'), [[0]]); // nothing was written over the other tab's data
  });
  test('persist() while not writable fails at once with the read-only error', async () => {
    db.setWritable(false);
    assert.equal(await db.persist(), false);
    assert.ok(db.getSaveState().error instanceof db.ReadOnlyError);
  });
});
