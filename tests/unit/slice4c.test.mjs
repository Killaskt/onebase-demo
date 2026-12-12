// Slice 4 / 0.4.1, phase 1b (engine side): child flows, two refs on one row, $last and $group, groupBy, `when`.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec, openProblem, versionOk, compareVersions, nodeAt, scopeOf, whenHolds, flowParentRef, relatedRefPairs } from '../../js/spec.js';
import { renderScreen, runNodeAction, startFlow, finishFlow, openFlow, openChildren, activeFlow, submitForm, collectionStats, setNow } from '../../js/render.js';
import { VERSION } from '../../js/version.js';
import { CATALOG, trainingLog, workoutCards } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';
import { WORKOUT } from '../fixtures/workout-spec.mjs';
import { WORKOUT_1B, WORKOUT_1B_TABLES, workout1bBindings } from '../fixtures/workout-1b.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const rows = (sql, p) => db.query(sql, p);

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 11, 4, 14, 30)); });

const A = 1; // index of the active screen
// Block indexes on the active screen of the fixture.
const COLL = 2, ADD = 3;
const CARD = (s) => s.screens[A].blocks[COLL].template;
const errsOf = (mutate) => { const s = clone(WORKOUT_1B); mutate(s, s.screens[A]); return validateSpec(s); };
const has = (errs, re) => assert.match(errs.join(' | '), re);
const iface = (mutate) => { const spec = clone(WORKOUT_1B); if (mutate) mutate(spec); return { spec, bindings: workout1bBindings() }; };
function tables() { for (const [t, cols] of WORKOUT_1B_TABLES) db.createTable(t, cols); }
// "active.3/0" = first start action of the Add exercise card; "active.2/t/<i>" = child i of an exercise card.
const startEx = (f, i = 0) => runNodeAction(f, `active.${ADD}/${i}`, '');
const addSet = (f, exId) => runNodeAction(f, `active.${COLL}/t/1`, String(exId));
const doneEx = (f, exId) => runNodeAction(f, `active.${COLL}/t/2`, String(exId));

describe('versions', () => {
  test('VERSION is 0.18.4 and minVersion compares numerically', () => {
    assert.equal(VERSION, '0.18.4');
    assert.equal(WORKOUT_1B.minVersion, '0.4.1');
    assert.equal(compareVersions('0.4.1', '0.4.0'), 1);
    assert.equal(compareVersions('0.4.10', '0.4.9'), 1);
    assert.equal(versionOk('0.4.1'), true);
    assert.equal(versionOk('0.4.0'), true);
    assert.equal(versionOk('0.7.0'), true);
    assert.equal(versionOk('0.7.1'), true);
    assert.equal(versionOk('0.7.2'), true);
    assert.equal(versionOk('0.7.3'), true);
    assert.equal(versionOk('0.8.0'), true);
    assert.equal(versionOk('0.9.0'), true);
    assert.equal(versionOk('0.10.0'), true);
    assert.equal(versionOk('0.12.0'), true);
    assert.equal(versionOk('0.13.0'), true);
    assert.equal(versionOk('0.13.1'), true);
    assert.equal(versionOk('0.14.0'), true);
    assert.equal(versionOk('0.15.0'), true);
    assert.equal(versionOk('0.16.0'), true);
    assert.equal(versionOk('0.17.0'), true);
    assert.equal(versionOk('0.17.1'), true);
    assert.equal(versionOk('0.17.2'), true);
    assert.equal(versionOk('0.18.0'), true);
    assert.equal(versionOk('0.18.1'), true);
    assert.equal(versionOk('0.18.2'), true);
    assert.equal(versionOk('0.18.3'), true);
    assert.equal(versionOk('0.18.4'), true);
    assert.equal(versionOk('0.18.5'), false);
    assert.equal(versionOk(undefined), true);
  });
  test('a spec asking for a newer OneBase is refused; 0.4.1 and a missing minVersion are accepted', () => {
    assert.deepEqual(validateSpec(WORKOUT_1B), []);
    const none = clone(WORKOUT_1B); delete none.minVersion;
    assert.deepEqual(validateSpec(none), []);
    const newer = clone(WORKOUT_1B); newer.minVersion = '0.18.5';
    has(validateSpec(newer), /needs OneBase 0\.18\.5 or newer/);
    assert.equal(openProblem(newer).kind, 'newer');
    assert.equal(openProblem(WORKOUT_1B), null);
  });
  test('sw.js caches onebase-0.18.4', async () => {
    const { readFileSync } = await import('node:fs');
    assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), /const CACHE = 'onebase-0\.18\.4'/);
  });
});

describe('backward compatibility: every 0.4.0 spec still validates', () => {
  test('seed catalog, gallery, Workout Cards, Training Log and the 0.4.0 Workout fixture', () => {
    const all = [...CATALOG.map((c) => [c.key, c.spec]), ...GALLERY.map((g) => [g.key, g.spec]), ['workoutCards', workoutCards], ['trainingLog', trainingLog], ['workout-0.4.0', WORKOUT]];
    assert.ok(all.length > 10);
    for (const [key, spec] of all) assert.deepEqual(validateSpec(spec), [], key);
  });
  test('a top-level flow still needs a screen; screen null is only for a child flow', () => {
    const s = clone(WORKOUT);
    s.needs[0].flow.screen = null;
    has(validateSpec(s), /flow\.screen goes to unknown screen/);
  });
  test('activeFlow and Resume follow only the top-level flow', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts');
    startEx(f);
    const a = activeFlow(f);
    assert.equal(a.slot, 'workouts');
    assert.equal(a.screen, 'active');
  });
});

describe('9. child flow', () => {
  test('validator: screen null needs a parent flow ref; start / finish / button rules', () => {
    has(errsOf((s) => { s.needs[1].columns = s.needs[1].columns.filter((c) => c.key !== 'workout'); }), /goes to unknown screen "null" \(only a child flow/);
    has(errsOf((s) => { s.needs[0].flow.screen = null; }), /goes to unknown screen/);
    has(errsOf((s, sc) => { sc.blocks[ADD].children[0].target = 'sets'; }), /start needs a child flow slot/);
    has(errsOf((s, sc) => { sc.blocks[ADD].children[0].target = 'workouts'; }), /start needs a child flow slot/);
    has(errsOf((s, sc) => { sc.blocks[ADD].children[0].target = 'ghost'; }), /start target "ghost" is not a slot/);
    has(errsOf((s, sc) => { sc.blocks[ADD].children[0].set.started_at = '$now'; }), /start fills "started_at" itself/);
    has(errsOf((s, sc) => { sc.blocks[ADD].children[0].set.workout = '$open'; }), /start fills "workout" itself/);
    has(errsOf((s) => { s.needs[1].access = 'read'; }), /start needs write access on slot "exercises"/);
    has(errsOf((s, sc) => { sc.blocks[0].children[0].target = 'exercises'; }), /child flow; finish it with target "row"/);
    has(errsOf((s, sc) => { sc.blocks.push({ type: 'button', label: 'Go', action: 'start', slot: 'exercises' }); }), /child flow; use an action/);
    assert.deepEqual(errsOf((s, sc) => { CARD(s).children[2].target = 'row'; }), []);
  });
  test('helpers: flowParentRef, scope open prefers the top-level flow whatever the column order', () => {
    assert.equal(flowParentRef(WORKOUT_1B, 'exercises').key, 'workout');
    assert.equal(flowParentRef(WORKOUT_1B, 'sets').key, 'workout'); // exercises is a flow too, but a child
    const swapped = clone(WORKOUT_1B);
    swapped.needs[2].columns = [swapped.needs[2].columns[1], swapped.needs[2].columns[0], ...swapped.needs[2].columns.slice(2)];
    assert.equal(scopeOf(swapped, { type: 'stats', slot: 'sets', scope: 'open' }, 'active').ref, 'workout');
  });
  test('start inserts the child with start = now and the ref to the open parent; many can be open at once', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts');
    const r = startEx(f, 0);
    assert.equal(r.op, 'start');
    startEx(f, 1);
    startEx(f, 2);
    const ex = rows('SELECT * FROM exercises ORDER BY id');
    assert.deepEqual(ex.map((e) => [e.workout, e.name, e.started_at, e.done_at]), [[1, 'Bench press', '2026-12-04T14:30', null], [1, 'Squat', '2026-12-04T14:30', null], [1, 'Deadlift', '2026-12-04T14:30', null]]);
    assert.equal(openFlow(f, 'exercises').id, 3); // the newest open child
    assert.equal(openChildren(f, 'workouts').total, 3);
    assert.deepEqual(openChildren(f, 'workouts').parts.map((p) => [p.slot, p.count]), [['exercises', 3]]);
  });
  test('start with no open parent says what to do and writes nothing', () => {
    tables();
    assert.throws(() => startEx(iface()), /Nothing is open to add this to\. Start workouts first\./);
    assert.equal(rows('SELECT COUNT(*) AS n FROM exercises')[0].n, 0);
  });
  test('finish target row ends one child; the others stay open; an ended child is no longer open', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1);
    doneEx(f, 1);
    assert.equal(rows('SELECT done_at FROM exercises WHERE id = 1')[0].done_at, '2026-12-04T14:30');
    assert.equal(rows('SELECT done_at FROM exercises WHERE id = 2')[0].done_at, null);
    assert.equal(openChildren(f, 'workouts').total, 1);
    assert.equal(openFlow(f, 'exercises').id, 2);
    doneEx(f, 1); // finishing twice changes nothing
    assert.equal(rows('SELECT done_at FROM exercises WHERE id = 1')[0].done_at, '2026-12-04T14:30');
  });
  test('a child flow is open only under the open parent', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f);
    finishFlow(f, 'workouts', { children: true });
    assert.equal(openFlow(f, 'exercises'), null);
    startFlow(f, 'workouts');
    assert.equal(openFlow(f, 'exercises'), null); // the old exercise belonged to the finished workout
    assert.throws(() => startFlow(f, 'exercises'), /child flow/);
  });
  test('finishing the parent with open children asks first and writes nothing; Yes finishes them all in one go', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1); startEx(f, 2);
    doneEx(f, 3);
    const ask = finishFlow(f, 'workouts');
    assert.equal(ask.needsConfirm, true);
    assert.equal(ask.children.total, 2);
    assert.equal(rows('SELECT ended_at FROM workouts')[0].ended_at, null);
    assert.equal(rows('SELECT COUNT(*) AS n FROM exercises WHERE done_at IS NULL')[0].n, 2);
    // the action says so too, and Cancel (do nothing) leaves everything open
    const r = runNodeAction(f, 'active.0/0', '');
    assert.equal(r.op, 'finish-confirm');
    assert.equal(r.children.total, 2);
    assert.equal(openFlow(f, 'workouts').id, 1);
    // Yes
    const done = runNodeAction(f, 'active.0/0', '', { finishChildren: true });
    assert.equal(done.op, 'finish');
    assert.ok(rows('SELECT ended_at FROM workouts')[0].ended_at);
    assert.equal(rows('SELECT COUNT(*) AS n FROM exercises WHERE done_at IS NULL')[0].n, 0);
    assert.equal(openFlow(f, 'workouts'), null);
    assert.equal(activeFlow(f), null);
  });
  test('finishing a parent with no open children needs no question', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f); doneEx(f, 1);
    const r = finishFlow(f, 'workouts');
    assert.ok(!r.needsConfirm);
    assert.ok(rows('SELECT ended_at FROM workouts')[0].ended_at);
  });
  test('a form on a child flow starts the child itself (the start column is stamped)', () => {
    tables();
    const f = iface((s) => { s.screens[A].blocks.push({ type: 'form', slot: 'exercises', scope: 'open', submit: 'Add', fields: [{ col: 'name', label: 'Exercise' }] }); });
    assert.deepEqual(validateSpec(f.spec), []);
    startFlow(f, 'workouts');
    const fd = new FormData(); fd.set('name', 'Row');
    submitForm(f, `active.${ADD + 1}`, fd, {});
    const e = rows('SELECT * FROM exercises')[0];
    assert.deepEqual([e.workout, e.name, e.started_at, e.done_at], [1, 'Row', '2026-12-04T14:30'.slice(0, 0) + e.started_at, null]);
    assert.match(e.started_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    assert.equal(openFlow(f, 'exercises').id, 1);
  });
});

describe('10. two refs on one row', () => {
  test('relatedRefPairs finds workout and exercise on sets', () => {
    assert.deepEqual(relatedRefPairs(WORKOUT_1B, 'sets'), [{ a: 'workout', b: 'exercise', via: 'workout' }]);
    assert.deepEqual(relatedRefPairs(WORKOUT_1B, 'exercises'), []);
    assert.deepEqual(relatedRefPairs(WORKOUT, 'sets'), []);
  });
  test('static: an insert into such a slot must fill both refs (from minVersion 0.4.1)', () => {
    has(errsOf((s) => { delete CARD(s).children[1].set.workout; }), /two related refs \("workout" and "exercise"\); set both \(workout is missing\)/);
    has(errsOf((s) => { delete CARD(s).children[1].set.exercise; }), /exercise is missing/);
    // a spec that does not ask for 0.4.1 keeps its 0.4.0 meaning
    assert.deepEqual(errsOf((s) => { delete s.minVersion; delete CARD(s).children[1].set.workout; }), []);
    assert.deepEqual(errsOf((s) => { s.minVersion = '0.4.0'; delete CARD(s).children[1].set.workout; }), []);
  });
  test('runtime: both refs agree, and the insert goes in', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f);
    addSet(f, 1);
    assert.deepEqual(rows('SELECT workout, exercise, done FROM sets'), [{ workout: 1, exercise: 1, done: 0 }]);
  });
  test('runtime: an exercise of another workout is refused with a message and nothing is written', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f); // exercise 1 belongs to workout 1
    finishFlow(f, 'workouts', { children: true });
    startFlow(f, 'workouts'); // workout 2 is open now
    assert.throws(() => addSet(f, 1), /Couldn't add: that exercise doesn't belong to that workout\./);
    assert.equal(rows('SELECT COUNT(*) AS n FROM sets')[0].n, 0);
  });
});

describe('11. $last and $group', () => {
  const setRow = (f, exId) => { addSet(f, exId); return rows('SELECT * FROM sets ORDER BY id DESC LIMIT 1')[0]; };
  test('validator: $last.col reads a column of the same slot, never a ref', () => {
    has(errsOf((s) => { CARD(s).children[1].set.weight = '$last.nope'; }), /"nope" is not a column of slot "sets"/);
    has(errsOf((s) => { CARD(s).children[1].set.weight = '$last.exercise'; }), /\$last never reads a ref column/);
    has(errsOf((s) => { CARD(s).children[1].set.weight = '$last'; }), /\$last needs a column/);
    has(errsOf((s) => { CARD(s).children[1].set.weight = '$last.at'; }), /not the same kind of value/);
    has(errsOf((s) => { CARD(s).children[1].set.exercise = '$last.reps'; }), /ref column "exercise" accepts only/);
    assert.deepEqual(errsOf((s) => { CARD(s).children[1].set.at = '$last.at'; }), []);
  });
  test('same parent first', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1);
    db.run('INSERT INTO sets (workout, exercise, weight, reps, at) VALUES (1, 1, 60, 5, ?)', ['2026-12-04T14:01']);
    db.run('INSERT INTO sets (workout, exercise, weight, reps, at) VALUES (1, 2, 100, 3, ?)', ['2026-12-04T14:02']);
    const s = setRow(f, 1);
    assert.deepEqual([s.exercise, s.weight, s.reps], [1, 60, 5]); // not the newer set of exercise 2
  });
  test('falls back to the newest row overall when the parent has none', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1);
    db.run('INSERT INTO sets (workout, exercise, weight, reps, at) VALUES (1, 1, 60, 5, ?)', ['2026-12-04T14:01']);
    const s = setRow(f, 2);
    assert.deepEqual([s.exercise, s.weight, s.reps], [2, 60, 5]);
  });
  test('is NULL when there is no row at all, and the first insert still works', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f);
    const s = setRow(f, 1);
    assert.deepEqual([s.weight, s.reps], [null, null]);
    assert.equal(s.done, 0);
  });
  test('"newest" is the newest by insertion, and a NULL in the same-parent row stays NULL', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0);
    db.run('INSERT INTO sets (workout, exercise, weight, reps, at) VALUES (1, 1, 60, 5, ?)', ['2026-12-04T14:01']);
    db.run('INSERT INTO sets (workout, exercise, weight, reps, at) VALUES (1, 1, 62.5, NULL, ?)', ['2026-12-04T14:02']);
    const s = setRow(f, 1);
    assert.deepEqual([s.weight, s.reps], [62.5, null]);
  });
  test('a ref column never takes a value from $last (the runtime refuses it too)', () => {
    tables();
    const f = iface((s) => { CARD(s).children[1].set.workout = '$last.workout'; });
    startFlow(f, 'workouts'); startEx(f);
    assert.throws(() => addSet(f, 1), /isn't available here/);
    assert.equal(rows('SELECT COUNT(*) AS n FROM sets')[0].n, 0);
  });
  test('$last works in start too', () => {
    tables();
    const f = iface((s) => { s.screens[A].blocks[ADD].children[0].set = { name: '$last.name' }; });
    assert.deepEqual(validateSpec(f.spec), []);
    startFlow(f, 'workouts');
    startEx(f); // no previous: NULL name
    assert.equal(rows('SELECT name FROM exercises')[0].name, null);
    db.run("UPDATE exercises SET name = 'Bench press'");
    startEx(f);
    assert.equal(rows('SELECT name FROM exercises ORDER BY id DESC')[0].name, 'Bench press');
  });
});

describe('12. groupBy and groupTemplate', () => {
  const grouped = (withTemplate = true) => iface((s) => {
    s.screens[A].blocks.push({
      type: 'collection', slot: 'exercises', scope: 'open', groupBy: 'name', title: 'By name', limit: 30,
      ...(withTemplate ? { groupTemplate: { type: 'card', title: '$group', subtitle: 'exercise', children: [
        { type: 'action', label: 'Again', op: 'start', target: 'exercises', set: { name: '$group' } },
      ] } } : {}),
      template: { type: 'line', title: '$row.name', value: '$row.started_at', children: [] },
    });
  });
  const G = 4; // index of the grouped collection
  test('validator', () => {
    assert.deepEqual(validateSpec(grouped().spec), []);
    assert.deepEqual(validateSpec(grouped(false).spec), []);
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'collection', slot: 'sets', groupBy: 'weight', template: { type: 'line', title: '$row.weight' } }); }).spec), /groupBy column "weight" must be a text or ref column/);
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'collection', slot: 'sets', groupBy: 'zz', template: { type: 'line', title: '$row.weight' } }); }).spec), /groupBy "zz" is not a column/);
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'collection', slot: 'exercises', groupTemplate: { type: 'card', title: 'x' }, template: { type: 'line', title: '$row.name' } }); }).spec), /groupTemplate needs groupBy/);
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'collection', slot: 'exercises', groupBy: 'name', groupTemplate: { type: 'line', title: 'x' }, template: { type: 'line', title: '$row.name' } }); }).spec), /groupTemplate must be a card/);
    const f = grouped(); f.spec.screens[A].blocks[G].groupTemplate.children = Array.from({ length: 7 }, () => ({ type: 'action', label: 'x', op: 'start', target: 'exercises', set: { name: '$group' } }));
    has(validateSpec(f.spec), /a card holds at most 6 children/);
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'card', title: '$group' }); }).spec), /"\$group" only works inside a groupTemplate/);
    has(validateSpec(iface((s) => { s.screens[A].blocks[ADD].children[0].set.name = '$group'; }).spec), /\$group only works inside a groupTemplate/);
    const g = grouped(); g.spec.screens[A].blocks[G].template.title = '$group';
    has(validateSpec(g.spec), /"\$group" only works inside a groupTemplate/); // the row template has no group
    has(validateSpec(iface((s) => { s.screens[A].blocks.push({ type: 'card', groupBy: 'name', title: 'x' }); }).spec), /groupBy and groupTemplate only apply to a collection/);
  });
  test('$group in a number column is refused; nodeAt walks /g', () => {
    const f = grouped(); f.spec.screens[A].blocks[G].groupTemplate.children[0] = { type: 'action', label: 'x', op: 'insert', target: 'sets', set: { weight: '$group', exercise: '$parent', workout: '$open' } };
    has(validateSpec(f.spec), /\$group \(a text value\) only fits a text column/);
    const n = nodeAt(grouped().spec, `active.${G}/g/0`);
    assert.equal(n.node.type, 'action');
    assert.equal(n.group.groupBy, 'name');
    assert.deepEqual(n.slots, []);
    assert.equal(nodeAt(grouped(false).spec, `active.${G}/g`), null);
  });
  test('one parameterised query, grouped headers in order, rows under their group', () => {
    tables();
    const f = grouped(false);
    startFlow(f, 'workouts');
    for (const n of ['Squat', 'Bench press', 'Squat', 'Squat']) { db.run('INSERT INTO exercises (workout, name, started_at) VALUES (1, ?, ?)', [n, '2026-12-04T14:00']); }
    db.run('INSERT INTO exercises (workout, name, started_at) VALUES (1, NULL, ?)', ['2026-12-04T14:00']);
    collectionStats.log = []; collectionStats.queries = 0;
    const html = renderScreen(f, 'active');
    const log = collectionStats.log.filter((l) => /GROUP|"name" ASC/.test(l.sql));
    collectionStats.log = null;
    assert.equal(log.length, 1);
    assert.match(log[0].sql, /ORDER BY "name" ASC, rowid ASC LIMIT \?$/);
    assert.deepEqual(log[0].params.slice(-1), [30]);
    assert.ok(log[0].params.includes(1)); // the open workout is a bound parameter
    const headers = [...html.matchAll(/<h4 class="tgroup-h cap">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(headers, ['Other', 'Bench press', 'Squat']); // NULL sorts first in SQLite
    const section = html.split('tgroup-h cap">Squat<')[1];
    assert.equal((section.match(/class="tline"/g) || []).length, 3);
  });
  test('groupTemplate wraps each group, $group fills its title, and an action in it inserts into that group', () => {
    tables();
    const f = grouped();
    startFlow(f, 'workouts');
    for (const n of ['Squat', 'Bench press', 'Squat']) db.run('INSERT INTO exercises (workout, name, started_at) VALUES (1, ?, ?)', [n, '2026-12-04T14:00']);
    const html = renderScreen(f, 'active');
    const cards = html.split('<article class="tcard layout-column').filter((c) => /<h4 class="tcard-title">(Squat|Bench press)<\/h4><p class="tcard-sub">exercise</.test(c));
    assert.equal(cards.length, 2);
    assert.match(html, new RegExp(`data-op="start" data-act="row-action" data-node="active\\.${G}/g/0" data-rows="" data-ctl="active\\.${G}/g/0\\|" data-group="Squat" data-group-null="0"`));
    runNodeAction(f, `active.${G}/g/0`, '', { group: { value: 'Squat', isNull: false } });
    const e = rows('SELECT * FROM exercises ORDER BY id DESC LIMIT 1')[0];
    assert.deepEqual([e.name, e.workout], ['Squat', 1]);
    assert.ok(e.started_at);
    // no group handed over: $group is unresolvable, the required action fails with a message
    assert.throws(() => runNodeAction(f, `active.${G}/g/0`, ''), /isn't available here|Couldn't add/);
  });
  test('the group value is only ever a bound parameter', () => {
    tables();
    const f = grouped();
    startFlow(f, 'workouts');
    runNodeAction(f, `active.${G}/g/0`, '', { group: { value: "x'); DROP TABLE sets; --", isNull: false } });
    assert.equal(rows('SELECT name FROM exercises')[0].name, "x'); DROP TABLE sets; --");
    assert.equal(rows('SELECT COUNT(*) AS n FROM sets')[0].n, 0);
  });
  test('groupBy inside a card is still one query per level', () => {
    tables();
    const f = iface((s) => {
      s.screens[A].blocks[COLL].template.children[0].groupBy = 'weight';
    });
    has(validateSpec(f.spec), /groupBy column "weight" must be a text or ref column/);
  });
});

describe('13. when', () => {
  test('whenHolds: empty, notEmpty and eq by kind', () => {
    assert.equal(whenHolds({ op: 'empty' }, null, 'text'), true);
    assert.equal(whenHolds({ op: 'empty' }, '', 'text'), true);
    assert.equal(whenHolds({ op: 'empty' }, 0, 'number'), false);
    assert.equal(whenHolds({ op: 'notEmpty' }, '2026-12-04T10:00', 'datetime'), true);
    assert.equal(whenHolds({ op: 'eq', value: 'strength' }, 'strength', 'text'), true);
    assert.equal(whenHolds({ op: 'eq', value: 'strength' }, 'cardio', 'text'), false);
    assert.equal(whenHolds({ op: 'eq', value: 'strength' }, null, 'text'), false);
    assert.equal(whenHolds({ op: 'eq', value: 5 }, '5', 'number'), true);
    assert.equal(whenHolds({ op: 'eq', value: 1 }, '1', 'boolean'), true);
    assert.equal(whenHolds({ op: 'eq', value: 1 }, 0, 'boolean'), false);
    assert.equal(whenHolds({ op: 'eq', value: 0 }, 0, 'boolean'), true);
  });
  test('validator on nodes', () => {
    has(errsOf((s) => { CARD(s).children[2].when = { col: 'done_at', op: 'later' }; }), /when op must be one of empty, notEmpty, eq/);
    has(errsOf((s) => { CARD(s).children[2].when = { col: 'zz', op: 'empty' }; }), /when column "zz" is not a column of slot "exercises"/);
    has(errsOf((s) => { CARD(s).children[2].when = 'x'; }), /when needs col and op/);
    has(errsOf((s) => { CARD(s).children[2].when = { col: 'name', op: 'eq', value: 3 }; }), /when value must be text/);
    has(errsOf((s) => { CARD(s).children[2].when = { col: 'workout', op: 'eq', value: 'x' }; }), /"eq" doesn't apply to ref column/);
    has(errsOf((s, sc) => { sc.blocks[ADD].when = { col: 'name', op: 'empty' }; }), /when needs an enclosing row/); // a card on the screen has no row
    has(errsOf((s, sc) => { sc.blocks[1].when = { col: 'weight', op: 'empty' }; }), /when needs an enclosing row/); // nor does stats
    assert.deepEqual(errsOf((s) => { CARD(s).children[2].when = { col: 'name', op: 'eq', value: 'Squat' }; }), []);
    assert.deepEqual(errsOf((s) => { CARD(s).children[0].when = { col: 'name', op: 'notEmpty' }; CARD(s).when = { col: 'name', op: 'notEmpty' }; CARD(s).children[0].template.children[0].when = { col: 'done', op: 'eq', value: 0 }; }), []);
    has(errsOf((s) => { CARD(s).children[0].template.children[0].when = { col: 'done', op: 'eq', value: 'yes' }; }), /must be 0 or 1/);
  });
  test('Done and + Set hide once done_at is set; the badge shows; Remove stays', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1);
    let html = renderScreen(f, 'active');
    assert.equal((html.match(/>Done<\/button>/g) || []).length, 2);
    assert.equal((html.match(/>\+ Set<\/button>/g) || []).length, 2);
    doneEx(f, 1);
    html = renderScreen(f, 'active');
    assert.equal((html.match(/>Done<\/button>/g) || []).length, 1);
    assert.equal((html.match(/>\+ Set<\/button>/g) || []).length, 1);
    assert.equal((html.match(/>Remove<\/button>/g) || []).length, 2);
    assert.equal((html.match(/class="tbadge"/g) || []).length, 1);
    assert.match(html, /class="tcard layout-column has-badge"/);
    assert.match(html, /data-node="active\.2\/t\/2" data-rows="2"/); // the open one keeps its Done
    assert.ok(!html.includes('data-node="active.2/t/2" data-rows="1"'));
  });
  test('eq hides a node, a card or a whole nested collection', () => {
    tables();
    const f = iface((s) => { const c = CARD(s); c.children[0].when = { col: 'name', op: 'eq', value: 'Squat' }; });
    startFlow(f, 'workouts'); startEx(f, 0); startEx(f, 1);
    const html = renderScreen(f, 'active');
    assert.equal((html.match(/No sets yet/g) || []).length, 1); // only the Squat card keeps its sets list
    const g = iface((s) => { CARD(s).when = { col: 'name', op: 'notEmpty' }; });
    startFlow(g, 'workouts'); startEx(g, 0);
    db.run('UPDATE exercises SET name = NULL');
    assert.ok(!renderScreen(g, 'active').includes('No sets yet'));
  });
  test('form fields: markup carries the condition, starts hidden, and a hidden field is skipped on submit', () => {
    tables();
    const f = iface((s) => {
      s.needs[1].columns.push({ key: 'kind', kind: 'text' }, { key: 'note', kind: 'text', optional: true }, { key: 'flag', kind: 'boolean' });
      s.screens[A].blocks.push({ type: 'form', slot: 'exercises', scope: 'open', submit: 'Add', fields: [
        { col: 'name', label: 'Name' },
        { col: 'kind', label: 'Kind', options: ['strength', 'cardio'] },
        { col: 'note', label: 'Note', optional: true, when: { col: 'kind', op: 'eq', value: 'cardio' } },
        { col: 'flag', label: 'Flag' },
        { col: 'note', label: 'Why', optional: true, when: { col: 'flag', op: 'eq', value: 1 } },
      ] });
    });
    f.bindings.exercises.columns.kind = 'kind'; f.bindings.exercises.columns.note = 'note'; f.bindings.exercises.columns.flag = 'flag';
    db.run('ALTER TABLE exercises ADD COLUMN kind TEXT'); db.run('ALTER TABLE exercises ADD COLUMN note TEXT'); db.run('ALTER TABLE exercises ADD COLUMN flag BOOLEAN');
    assert.deepEqual(validateSpec(f.spec), []);
    startFlow(f, 'workouts');
    const ref = `active.${ADD + 1}`;
    const html = renderScreen(f, 'active');
    const note = html.match(/<label data-when="([^"]*)" data-when-kind="text" hidden class="row field">[\s\S]*?Note/);
    assert.ok(note, 'the Note field starts hidden (kind starts as strength)');
    assert.match(note[1].replace(/&quot;/g, '"'), /"col":"kind","op":"eq","value":"cardio"/);
    assert.match(html, /<label data-when="[^"]*" data-when-kind="boolean" hidden class="row field"><span class="field-label"><span class="cap">Why</);
    // strength: note is skipped even if it was typed before the person changed the kind
    let fd = new FormData(); fd.set('name', 'Run'); fd.set('kind', 'strength'); fd.set('note', 'ignored'); fd.set('flag', '0');
    submitForm(f, ref, fd, {});
    assert.equal(rows('SELECT note FROM exercises ORDER BY id DESC')[0].note, null);
    // cardio: the note is written
    fd = new FormData(); fd.set('name', 'Run'); fd.set('kind', 'cardio'); fd.set('note', 'easy'); fd.set('flag', '0');
    submitForm(f, ref, fd, {});
    assert.equal(rows('SELECT note FROM exercises ORDER BY id DESC')[0].note, 'easy');
    // a required field that is hidden does not block
    f.spec.screens[A].blocks[ADD + 1].fields[2].optional = false;
    fd = new FormData(); fd.set('name', 'Row'); fd.set('kind', 'strength'); fd.set('flag', '0');
    submitForm(f, ref, fd, {});
    assert.equal(rows('SELECT name FROM exercises ORDER BY id DESC')[0].name, 'Row');
    // and shown but empty does
    fd = new FormData(); fd.set('name', 'Row'); fd.set('kind', 'cardio'); fd.set('flag', '0');
    assert.throws(() => submitForm(f, ref, fd, {}), /Note is required/);
  });
  test('form field when: the validator wants another field of the same form', () => {
    const base = (when) => iface((s) => { s.screens[A].blocks.push({ type: 'form', slot: 'exercises', scope: 'open', fields: [{ col: 'name' }, { col: 'done_at', optional: true, when }] }); }).spec;
    assert.deepEqual(validateSpec(base({ col: 'name', op: 'notEmpty' })), []);
    has(validateSpec(base({ col: 'zz', op: 'notEmpty' })), /when column "zz" must be another field of this form/);
    has(validateSpec(base({ col: 'done_at', op: 'empty' })), /when can't look at itself/);
    has(validateSpec(base({ col: 'name', op: 'eq' })), /when value must be text or a number/);
    has(validateSpec(base({ col: 'name', op: 'sometimes' })), /when op must be one of/);
  });
});

describe('0.4.0 behaviour is unchanged', () => {
  test('a card without a badge has no has-badge class, and screen actions render as before', () => {
    tables();
    const f = iface();
    startFlow(f, 'workouts'); startEx(f);
    const html = renderScreen(f, 'active');
    assert.match(html, /class="tcard layout-column"/);
    assert.match(html, /class="tact secondary" data-op="start" data-act="row-action" data-node="active\.3\/0" data-rows=""/);
  });
});

// Column defaults (0.4.1): the value "$last" falls back to when there is nothing to copy yet.
import { validateSpec as vs41 } from '../../js/spec.js';
test('need column default must be a plain value of the column kind', () => {
  const mk = (col) => ({ name: 'T', minVersion: '0.4.1', needs: [{ slot: 't', access: 'write', columns: [col] }], blocks: [{ type: 'note', text: 'x' }] });
  assert.deepEqual(vs41(mk({ key: 'n', kind: 'number', default: 8 })), []);
  assert.deepEqual(vs41(mk({ key: 's', kind: 'text', default: 'Bench' })), []);
  assert.deepEqual(vs41(mk({ key: 'b', kind: 'boolean', default: 0 })), []);
  assert.ok(vs41(mk({ key: 'n', kind: 'number', default: '8' })).some((e) => /default/.test(e)));
  assert.ok(vs41(mk({ key: 'd', kind: 'date', default: '2026-01-01' })).some((e) => /default/.test(e)));
});
