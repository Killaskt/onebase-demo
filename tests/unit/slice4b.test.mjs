// Slice 4 (0.4.0) phase 1a, section 6: collection, card, line, toggle, stepper, action and the tokens.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec, nodeAt, scopeOf, countNodes, MAX_NODES_PER_SCREEN, SCREEN_NODE_TYPES } from '../../js/spec.js';
import { renderScreen, renderScreenParts, resolveToken, runNodeAction, toggleRowCol, stepRowCol, collectionStats, setNow } from '../../js/render.js';
import { deleteImpact, deleteRows, restoreRows } from '../../js/rows.js';
import { WORKOUT, WORKOUT_TABLES, workoutBindings } from '../fixtures/workout-spec.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const rowsOf = (sql, p) => db.query(sql, p);

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 11, 4, 14, 30)); });

const ACTIVE = 1; // index of the active screen
// A fresh Workout spec with a mutation applied to the active screen; returns the validation errors.
const errsOf = (mutate) => { const s = clone(WORKOUT); mutate(s.screens[ACTIVE], s); return validateSpec(s); };
const exerciseCard = (sc) => sc.blocks[1].template;
const setsCollection = (sc) => exerciseCard(sc).children[0];
const setLine = (sc) => setsCollection(sc).template;
const sameKinds = (errs, re) => assert.match(errs.join(' | '), re);

describe('validator: valid Workout', () => {
  test('the Workout fixture is valid', () => assert.deepEqual(validateSpec(WORKOUT), []));
  test('screen-level types include the new blocks, and the old message still starts the same', () => {
    assert.deepEqual(SCREEN_NODE_TYPES.slice(0, 7), ['form', 'stats', 'chart', 'list', 'note', 'button', 'filter']);
    const e = errsOf((sc) => { sc.blocks.push({ type: 'map' }); });
    sameKinds(e, /type must be one of form, stats, chart, list, note, button, filter, collection, card, action/);
  });
  test('only screen-level blocks count toward the 8-block cap (this screen nests 12+ nodes in 4 blocks)', () => {
    assert.ok(countNodes(WORKOUT.screens[ACTIVE].blocks[1]) > 8);
    const ok = errsOf((sc) => { while (sc.blocks.length < 8) sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'exercises', set: { workout: '$open' } }); });
    assert.deepEqual(ok, []);
    sameKinds(errsOf((sc) => { while (sc.blocks.length < 9) sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'exercises', set: { workout: '$open' } }); }), /at most 8 blocks/);
  });
  test('"$row" and "$parent" both validate for a ref inside the exercise card', () => {
    assert.deepEqual(errsOf((sc) => { exerciseCard(sc).children[1].set.exercise = '$row'; }), []);
    assert.deepEqual(errsOf((sc) => { exerciseCard(sc).children[1].set.exercise = '$parent'; }), []);
  });
  test('a standalone card, with children and no row, is valid', () => {
    assert.deepEqual(errsOf((sc) => { sc.blocks.push({ type: 'card', title: 'Hi', layout: 'row', children: [{ type: 'action', label: 'Go', op: 'finish', target: 'workouts' }] }); }), []);
  });
});

describe('validator: collection', () => {
  test('unknown slot, missing or wrong template', () => {
    sameKinds(errsOf((sc) => { sc.blocks[1].slot = 'nope'; }), /unknown slot "nope"/);
    sameKinds(errsOf((sc) => { delete sc.blocks[1].template; }), /needs a template that is a card or a line/);
    sameKinds(errsOf((sc) => { sc.blocks[1].template = { type: 'action', label: 'x', op: 'insert', target: 'sets' }; }), /template that is a card or a line/);
  });
  test('scope: open needs a flow parent, parent needs a ref to the enclosing slot, row needs an opened row', () => {
    sameKinds(errsOf((sc) => { sc.blocks[1].scope = 'row'; }), /scope "row" needs a screen opened by a list/);
    sameKinds(errsOf((sc) => { sc.blocks[1].scope = 'sideways'; }), /scope must be open, row or parent/);
    // scope parent without an enclosing row
    sameKinds(errsOf((sc) => { sc.blocks[1].scope = 'parent'; }), /needs an enclosing card or line row/);
    // scope parent whose slot has no ref to the enclosing slot (workouts has no ref to exercises)
    sameKinds(errsOf((sc) => { exerciseCard(sc).children[0].slot = 'workouts'; exerciseCard(sc).children[0].sort = null; setLine(sc).children = []; setLine(sc).title = null; }), /scope "parent" needs a ref column in slot "workouts" that points to the enclosing row's slot "exercises"/);
    // open and row are not allowed inside a row
    sameKinds(errsOf((sc) => { setsCollection(sc).scope = 'open'; }), /isn't available inside a template row/);
    // open needs a ref to a flow slot: sets has none (its ref goes to exercises, which has no flow)
    sameKinds(errsOf((sc) => { sc.blocks[1].slot = 'sets'; sc.blocks[1].template = clone(setLine(sc)); }), /scope "open" needs a ref column in slot "sets"/);
  });
  test('limit 1-50, empty, sort, where and range work as on lists', () => {
    for (const bad of [0, 51, 2.5, 'x']) sameKinds(errsOf((sc) => { sc.blocks[1].limit = bad; }), /limit must be 1-50/);
    assert.deepEqual(errsOf((sc) => { sc.blocks[1].limit = 50; }), []);
    sameKinds(errsOf((sc) => { sc.blocks[1].empty = 'x'.repeat(121); }), /empty must be short text/);
    sameKinds(errsOf((sc) => { sc.blocks[1].sort = { col: 'zzz', dir: 'asc' }; }), /sort column "zzz" is not a column/);
    sameKinds(errsOf((sc) => { sc.blocks[1].sort = { col: 'name', dir: 'up' }; }), /sort\.dir must be asc or desc/);
    sameKinds(errsOf((sc) => { sc.blocks[1].where = [{ col: 'name', op: 'like', value: 'a' }]; }), /where op must be one of/);
    sameKinds(errsOf((sc) => { sc.blocks[1].range = { col: 'name', period: 'week' }; }), /range column "name" must be date or datetime/);
    assert.deepEqual(errsOf((sc) => { sc.blocks[1].where = [{ col: 'name', op: 'eq', value: 'Bench' }]; sc.blocks[1].range = { col: 'done_at', period: 'week' }; }), []);
  });
});

describe('validator: card, line and limits', () => {
  test('a card holds at most 6 children; 7 is rejected', () => {
    const act = { type: 'action', label: 'x', op: 'stamp', target: 'row', cols: ['done_at'] };
    assert.deepEqual(errsOf((sc) => { exerciseCard(sc).children = Array.from({ length: 6 }, () => clone(act)); }), []);
    sameKinds(errsOf((sc) => { exerciseCard(sc).children = Array.from({ length: 7 }, () => clone(act)); }), /a card holds at most 6 children/);
  });
  test('a line holds at most 3 children, and only controls or actions: 4 inline is rejected', () => {
    const tg = { type: 'toggle', col: 'done' };
    assert.deepEqual(errsOf((sc) => { setLine(sc).children = [clone(tg), clone(tg), clone(tg)]; }), []);
    sameKinds(errsOf((sc) => { setLine(sc).children = [clone(tg), clone(tg), clone(tg), clone(tg)]; }), /a line holds at most 3 children/);
    // Hidden-by-when children still count, and the message points at the fix (one line per kind).
    sameKinds(errsOf((sc) => { setLine(sc).children = [1, 2, 3, 4].map((v) => ({ ...clone(tg), when: { col: 'done', op: 'eq', value: v } })); }), /counting ones hidden by when\. For different controls per kind, make the template a card holding one line per kind/);
    sameKinds(errsOf((sc) => { setLine(sc).children = [{ type: 'card', title: 'x' }]; }), /a line can hold toggle, stepper, action, not "card"/);
    sameKinds(errsOf((sc) => { setLine(sc).children = [{ type: 'collection', slot: 'sets', template: { type: 'line' } }]; }), /a line can hold/);
  });
  test('template nesting deeper than 3 is rejected (depth 4), depth 3 is fine', () => {
    const nest = (n) => { let c = { type: 'card', title: 'in' }; for (let i = 1; i < n; i++) c = { type: 'card', title: 'x', children: [c] }; return c; };
    assert.deepEqual(errsOf((sc) => { sc.blocks.push(nest(3)); }), []);
    sameKinds(errsOf((sc) => { sc.blocks.push(nest(4)); }), /nested more than 3 levels deep/);
    // through collections: card > collection > card > collection > card > collection > line = 4 templates
    sameKinds(errsOf((sc) => {
      const deep = { type: 'card', title: '$row.name', children: [{ type: 'collection', slot: 'sets', scope: 'parent', template: { type: 'card', title: '$row.weight', children: [{ type: 'card', title: 'a', children: [{ type: 'card', title: 'b' }] }] } }] };
      sc.blocks[1].template = deep;
    }), /nested more than 3 levels deep/);
  });
  test('more than 60 nodes on a screen is rejected, 60 is fine (8 blocks, so the block cap is not what trips it)', () => {
    const acts = (n) => Array.from({ length: n }, () => ({ type: 'action', label: 'x', op: 'finish', target: 'workouts' }));
    const screen = (inner) => [...Array.from({ length: 7 }, () => ({ type: 'card', title: 'c', children: acts(6) })), { type: 'card', title: 'last', children: [...acts(5), { type: 'card', title: 'in', children: acts(inner) }] }];
    let n60 = 0, n61 = 0;
    assert.deepEqual(errsOf((sc) => { sc.blocks = screen(4); n60 = sc.blocks.reduce((t, b) => t + countNodes(b), 0); }), []);
    assert.equal(n60, MAX_NODES_PER_SCREEN);
    sameKinds(errsOf((sc) => { sc.blocks = screen(5); n61 = sc.blocks.reduce((t, b) => t + countNodes(b), 0); }), /at most 60 blocks and nested items per screen/);
    assert.equal(n61, MAX_NODES_PER_SCREEN + 1);
  });
  test('card and line text: tokens must be $row.col of the enclosing row or $now; plain text is free', () => {
    sameKinds(errsOf((sc) => { exerciseCard(sc).title = '$row.nope'; }), /"nope" is not a column of slot "exercises"/);
    sameKinds(errsOf((sc) => { exerciseCard(sc).title = '$bogus'; }), /isn't a known token/);
    sameKinds(errsOf((sc) => { exerciseCard(sc).title = '$row.workout'; }), /is a ref column/);
    sameKinds(errsOf((sc) => { sc.blocks[0].title = '$row.name'; }), /needs a row/);
    sameKinds(errsOf((sc) => { setLine(sc).badge = 'x'; }), /a line has no badge/);
    sameKinds(errsOf((sc) => { setLine(sc).layout = 'row'; }), /layout only applies to a card/);
    sameKinds(errsOf((sc) => { exerciseCard(sc).layout = 'grid'; }), /card layout must be column or row/);
    assert.deepEqual(errsOf((sc) => { exerciseCard(sc).title = '$5 off'; exerciseCard(sc).subtitle = '$now'; }), []);
  });
  test('line, toggle and stepper at screen level are rejected (they need a row)', () => {
    for (const b of [{ type: 'line', title: 'x' }, { type: 'toggle', col: 'done' }, { type: 'stepper', col: 'reps' }]) {
      sameKinds(errsOf((sc) => { sc.blocks.push(b); }), /only works inside a card or a collection template/);
    }
    sameKinds(errsOf((sc) => { sc.blocks.push({ type: 'card', title: 'x', children: [{ type: 'toggle', col: 'done' }] }); }), /toggle needs an enclosing row/);
  });
});

describe('validator: toggle, stepper', () => {
  test('toggle needs a boolean column, stepper a number column, and write access', () => {
    sameKinds(errsOf((sc) => { setLine(sc).children[1].col = 'reps'; }), /a toggle needs a boolean column, "reps" is number/);
    sameKinds(errsOf((sc) => { setLine(sc).children[0].col = 'done'; }), /a stepper needs a number column, "done" is boolean/);
    sameKinds(errsOf((sc) => { setLine(sc).children[0].col = 'nope'; }), /"nope" is not a column of slot "sets"/);
    sameKinds(errsOf((sc, s) => { s.needs[2].access = 'read'; }), /a toggle needs write access on slot "sets"/);
    sameKinds(errsOf((sc) => { setLine(sc).children[0].step = 0; }), /step must be a number above 0/);
    sameKinds(errsOf((sc) => { setLine(sc).children[0].min = 10; setLine(sc).children[0].max = 2; }), /min is above max/);
    assert.deepEqual(errsOf((sc) => { delete setLine(sc).children[0].step; delete setLine(sc).children[0].min; delete setLine(sc).children[0].max; }), []);
  });
});

describe('validator: action', () => {
  const act = (sc) => exerciseCard(sc).children;
  test('label and op', () => {
    sameKinds(errsOf((sc) => { act(sc)[1].op = 'explode'; }), /action op must be one of insert, delete, stamp, finish/);
    sameKinds(errsOf((sc) => { delete act(sc)[1].label; }), /action needs a short label/);
    sameKinds(errsOf((sc) => { act(sc)[1].style = 'huge'; }), /action style must be one of/);
    sameKinds(errsOf((sc) => { act(sc)[1].confirm = 'yes'; }), /confirm must be true or false/);
  });
  test('insert: target slot, write access, set keys and values', () => {
    sameKinds(errsOf((sc) => { act(sc)[1].target = 'ghosts'; }), /insert target "ghosts" is not a slot/);
    sameKinds(errsOf((sc) => { act(sc)[1].target = 'row'; }), /insert target "row" is not a slot/);
    sameKinds(errsOf((sc, s) => { s.needs[2].access = 'read'; }), /insert needs write access on slot "sets"/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.nope = 1; }), /set "nope" is not a column of slot "sets"/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.reps = 'lots'; }), /"reps" must be a number/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.done = 'yes'; }), /"done" must be 0 or 1/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.at = 'noon'; }), /"at" must be a datetime or \$now/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.reps = '$now'; }), /\$now only fits a date or datetime column/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.reps = '$bogus'; }), /isn't a known token/);
    sameKinds(errsOf((sc) => { act(sc)[1].set = [1]; }), /set must be an object/);
    assert.deepEqual(errsOf((sc) => { act(sc)[1].set.reps = null; act(sc)[1].set.weight = '$row.nope'; }).length, 1);
  });
  test('a ref column in set takes only $parent, $open or $row, never a literal', () => {
    sameKinds(errsOf((sc) => { act(sc)[1].set.exercise = 3; }), /ref column "exercise" accepts only \$parent, \$open, \$row, never a literal/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.exercise = 'Bench'; }), /accepts only/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.exercise = '$now'; }), /accepts only/);
    sameKinds(errsOf((sc) => { act(sc)[1].set.exercise = '$row.name'; }), /accepts only/);
    // $parent with no enclosing row of the ref's slot (screen-level insert into sets)
    sameKinds(errsOf((sc) => { sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'sets', set: { exercise: '$parent' } }); }), /\$parent needs an enclosing row of slot "exercises"/);
    // $row must be a row of the ref's slot: inside the set line the row is a set, not an exercise
    sameKinds(errsOf((sc) => { setLine(sc).children = [{ type: 'action', label: 'x', op: 'insert', target: 'sets', set: { exercise: '$row' } }]; }), /\$row must be a row of slot "exercises"/);
    // ...but $parent climbs out of the line to the exercise
    assert.deepEqual(errsOf((sc) => { setLine(sc).children = [{ type: 'action', label: 'x', op: 'insert', target: 'sets', set: { exercise: '$parent' } }]; }), []);
    // $open needs the ref's slot to have a flow (sets -> exercises has none)
    sameKinds(errsOf((sc) => { sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'sets', set: { exercise: '$open' } }); }), /\$open needs slot "exercises" to have a flow/);
    assert.deepEqual(errsOf((sc) => { sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'exercises', set: { workout: '$open' } }); }), []);
  });
  test('$row.col copies a value of the enclosing row, when the kinds agree', () => {
    assert.deepEqual(errsOf((sc) => { sc.blocks.push({ type: 'action', label: 'x', op: 'insert', target: 'exercises', set: { name: '$row.name' } }); }).length, 1); // no row at screen level
    assert.deepEqual(errsOf((sc) => { act(sc)[1].set = { exercise: '$parent', weight: '$row.name' }; }).length, 1); // text into number
    assert.deepEqual(errsOf((sc) => { setLine(sc).children = [{ type: 'action', label: 'Again', op: 'insert', target: 'sets', set: { exercise: '$parent', reps: '$row.reps', weight: '$row.weight' } }]; }), []);
  });
  test('delete: target row only, needs an enclosing row and delete access', () => {
    sameKinds(errsOf((sc) => { act(sc)[3].target = 'sets'; }), /delete target must be "row"/);
    sameKinds(errsOf((sc) => { sc.blocks.push({ type: 'action', label: 'x', op: 'delete', target: 'row' }); }), /needs an enclosing row/);
    sameKinds(errsOf((sc, s) => { s.needs[1].access = 'write'; }), /delete needs delete access on slot "exercises"/);
    sameKinds(errsOf((sc, s) => { s.needs[1].access = 'read'; }), /delete needs delete access/);
  });
  test('stamp: target row, datetime columns of the enclosing row, 1 to 3, write access', () => {
    sameKinds(errsOf((sc) => { act(sc)[2].cols = ['name']; }), /stamp column "name" must be a datetime column/);
    sameKinds(errsOf((sc) => { act(sc)[2].cols = ['nope']; }), /stamp column "nope" is not a column of slot "exercises"/);
    sameKinds(errsOf((sc) => { act(sc)[2].cols = []; }), /stamp needs cols/);
    sameKinds(errsOf((sc) => { delete act(sc)[2].cols; }), /stamp needs cols/);
    sameKinds(errsOf((sc) => { act(sc)[2].target = 'exercises'; }), /stamp target must be "row"/);
    sameKinds(errsOf((sc, s) => { s.needs[1].access = 'read'; }), /stamp needs write access on slot "exercises"/);
    // a date column does not qualify: only datetime
    sameKinds(errsOf((sc, s) => { s.needs[1].columns.push({ key: 'day', kind: 'date' }); act(sc)[2].cols = ['day']; }), /must be a datetime column/);
  });
  test('finish: target row (a flow slot row) or a flow slot; on a non-flow it is rejected', () => {
    // finish on "row" inside the exercise card: exercises has no flow
    sameKinds(errsOf((sc) => { act(sc).push({ type: 'action', label: 'End', op: 'finish', target: 'row' }); }), /slot "exercises" has no flow to finish/);
    sameKinds(errsOf((sc) => { sc.blocks[0].children[0].target = 'sets'; }), /slot "sets" has no flow to finish/);
    sameKinds(errsOf((sc) => { sc.blocks[0].children[0].target = 'ghosts'; }), /finish target must be "row" or a slot with a flow/);
    sameKinds(errsOf((sc) => { sc.blocks[0].children[0].target = 'row'; }), /needs an enclosing row/);
    sameKinds(errsOf((sc, s) => { s.needs[0].access = 'read'; }), /finish needs write access on slot "workouts"/);
    // on a row of a flow slot it is fine
    assert.deepEqual(errsOf((sc, s) => {
      sc.blocks.push({ type: 'collection', slot: 'workouts', template: { type: 'card', title: '$row.started_at', children: [{ type: 'action', label: 'End', op: 'finish', target: 'row' }] } });
    }), []);
  });
  test('optional on a need column must be a boolean', () => {
    sameKinds(errsOf((sc, s) => { s.needs[1].columns[1].optional = 'maybe'; }), /optional must be true or false/);
    assert.deepEqual(errsOf((sc, s) => { s.needs[1].columns[1].optional = true; }), []);
  });
});

describe('spec helpers: nodeAt, scopeOf parent', () => {
  test('nodeAt walks templates and children and reports the enclosing row slots', () => {
    assert.equal(nodeAt(WORKOUT, 'active.1').node.type, 'collection');
    assert.deepEqual(nodeAt(WORKOUT, 'active.1').slots, []);
    const t = nodeAt(WORKOUT, 'active.1/t');
    assert.equal(t.node.type, 'card');
    assert.deepEqual(t.slots, ['exercises']);
    const stepper = nodeAt(WORKOUT, 'active.1/t/0/t/0');
    assert.equal(stepper.node.type, 'stepper');
    assert.deepEqual(stepper.slots, ['exercises', 'sets']);
    for (const bad of ['active.1/x', 'active.1/t/9', 'active.9', 'nope.0', 'active.0/t', 'active.1/t/0/t/0/0']) assert.equal(nodeAt(WORKOUT, bad), null, bad);
  });
  test('scopeOf parent', () => {
    const coll = setsCollection(WORKOUT.screens[ACTIVE]);
    assert.deepEqual(scopeOf(WORKOUT, coll, 'active', 'exercises'), { mode: 'parent', ref: 'exercise', parent: 'exercises' });
    assert.equal(scopeOf(WORKOUT, coll, 'active', 'workouts'), null);
    assert.equal(scopeOf(WORKOUT, coll, 'active'), null);
  });
});

// ---------- runtime ----------
const iface = () => ({ spec: clone(WORKOUT), bindings: workoutBindings() });
function seedWorkout({ exercises = 2, sets = 3 } = {}) {
  for (const [t, cols] of WORKOUT_TABLES) db.createTable(t, cols);
  db.run("INSERT INTO workouts (started_at) VALUES ('2026-12-04T14:00')");
  for (let e = 1; e <= exercises; e++) {
    db.run('INSERT INTO exercises (workout, name) VALUES (1, ?)', [`Ex ${e}`]);
    for (let s = 1; s <= sets; s++) db.run('INSERT INTO sets (exercise, reps, weight, done, at) VALUES (?, ?, ?, ?, ?)', [e, 5 + s, 40 + s * 2.5, s === 1 ? 1 : 0, `2026-12-04T14:${String(10 + s).padStart(2, '0')}`]);
  }
}
const after = (fn) => fn();

describe('rendering', () => {
  test('exercise cards with their sets, controls and actions', () => {
    seedWorkout();
    const html = renderScreen(iface(), 'active');
    assert.equal((html.match(/class="tcard layout-column"/g) || []).length, 3); // Workout card + 2 exercises
    assert.match(html, /<h4 class="tcard-title">Workout<\/h4><p class="tcard-sub">In progress<\/p>/);
    assert.match(html, /<h4 class="tcard-title">Ex 1<\/h4>/);
    assert.equal((html.match(/class="tline"/g) || []).length, 6);
    assert.match(html, /<span class="item-title">42\.5<\/span><span class="item-sub">kg<\/span>/);
    assert.equal((html.match(/data-act="row-toggle"/g) || []).length, 6);
    assert.equal((html.match(/aria-checked="true"/g) || []).length, 2); // first set of each exercise
    assert.equal((html.match(/class="stepper compact"/g) || []).length, 6);
    assert.match(html, /<span class="step-val mono">6<\/span>/);
    for (const label of ['+ Set', 'Done', 'Remove', 'Finish workout', '+ Exercise', '+ Squat']) assert.ok(html.includes(`>${label}</button>`), label);
    // an exercise's three actions share one row
    assert.equal((html.match(/class="tacts"/g) || []).length, 3);
    // addresses
    assert.match(html, /data-act="row-step" data-dir="1" data-node="active\.1\/t\/0\/t\/0" data-rows="1,2"/);
    assert.match(html, /data-act="row-action" data-node="active\.1\/t\/2" data-rows="2"/);
    assert.match(html, /class="btn wide" data-op="insert" data-act="row-action" data-node="active\.2" data-rows=""/);
  });
  test('empty collections show their message; nested ones show theirs per card', () => {
    seedWorkout({ exercises: 0 });
    assert.match(renderScreen(iface(), 'active'), /No exercises yet\. Add one below\./);
    db.run("INSERT INTO exercises (workout, name) VALUES (1, 'Lonely')");
    assert.match(renderScreen(iface(), 'active'), /No sets yet/);
  });
  test('scope open follows the open flow; nothing open shows the empty message', () => {
    seedWorkout();
    db.run("UPDATE workouts SET ended_at = '2026-12-04T15:00'");
    assert.match(renderScreen(iface(), 'active'), /No exercises yet/);
  });
  test('sort and limit apply per parent; text is escaped; where values are bound', () => {
    seedWorkout({ exercises: 2, sets: 5 });
    db.run("UPDATE exercises SET name = '<b>x</b>' WHERE id = 1");
    const f = iface();
    setsCollection(f.spec.screens[ACTIVE]).limit = 2;
    setsCollection(f.spec.screens[ACTIVE]).sort = { col: 'weight', dir: 'desc' };
    const html = renderScreen(f, 'active');
    assert.ok(!html.includes('<b>x</b>'));
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
    assert.equal((html.match(/class="tline"/g) || []).length, 4); // 2 per exercise
    const titles = [...html.matchAll(/class="item-title">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(titles, ['52.5', '50', '52.5', '50']); // highest weights first, per exercise
  });
  test('collection SQL is parameterised: values and ids are bound, identifiers come from bindings', () => {
    seedWorkout();
    const f = iface();
    f.spec.screens[ACTIVE].blocks[1].where = [{ col: 'name', op: 'eq', value: "x'; DROP TABLE exercises; --" }];
    collectionStats.log = [];
    const html = renderScreen(f, 'active');
    const log = collectionStats.log;
    collectionStats.log = null;
    assert.match(html, /No exercises yet/);
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM exercises')[0].n, 2);
    assert.equal(log.length, 1);
    assert.ok(!log[0].sql.includes('DROP'));
    assert.ok(log[0].params.includes("x'; DROP TABLE exercises; --"));
    assert.match(log[0].sql, /LIMIT \?$/);
    // the nested level binds every parent id and the per-parent limit
    const g = iface();
    collectionStats.log = [];
    renderScreen(g, 'active');
    const nested = collectionStats.log[1];
    collectionStats.log = null;
    assert.match(nested.sql, /"exercise" IN \(\?, \?\)/);
    assert.match(nested.sql, /"__n" <= \?/);
    assert.deepEqual(nested.params, [1, 2, 20]);
  });
  test('nested level: ONE query per level, not one per card', () => {
    seedWorkout({ exercises: 30, sets: 10 });
    collectionStats.queries = 0;
    const big = iface();
    big.spec.screens[ACTIVE].blocks[1].limit = 50;
    const html = renderScreen(big, 'active');
    assert.equal(collectionStats.queries, 2); // exercises + sets for all 30 at once
    assert.equal((html.match(/class="tline"/g) || []).length, 300);
  });
  test('30 parents x 10 children render inside a time budget (< 300 ms in Node)', () => {
    seedWorkout({ exercises: 30, sets: 10 });
    const big = iface();
    big.spec.screens[ACTIVE].blocks[1].limit = 50;
    renderScreen(big, 'active'); // warm up
    const t0 = performance.now();
    const html = renderScreen(big, 'active');
    assert.equal((html.match(/class="tline"/g) || []).length, 300);
    const ms = performance.now() - t0;
    assert.ok(ms < 300, `rendered in ${ms.toFixed(1)} ms`);
  });
  test('a standalone card on a screen renders without any row', () => {
    seedWorkout();
    const parts = renderScreenParts(iface(), 'active');
    assert.match(parts.main, /<section class="block"><article class="tcard layout-column">/);
  });
  test('card layout row, value and badge', () => {
    seedWorkout();
    const f = iface();
    f.spec.screens[ACTIVE].blocks[1].template.layout = 'row';
    f.spec.screens[ACTIVE].blocks[1].template.value = '$row.name';
    db.run("UPDATE exercises SET done_at = '2026-12-04T14:20' WHERE id = 1");
    const html = renderScreen(f, 'active');
    assert.match(html, /layout-row/);
    assert.match(html, /<span class="tbadge">Dec 4, 2:20 PM<\/span>/);
    assert.match(html, /<span class="tcard-value mono">Ex 1<\/span>/);
  });
  test('a block that cannot reach its table does not crash the screen', () => {
    seedWorkout();
    const f = iface();
    delete f.bindings.sets;
    const html = renderScreen(f, 'active');
    assert.match(html, /can't reach its table/);
  });
});

describe('tokens', () => {
  const env = (rows) => ({ iface: iface(), rows });
  test('$now: a datetime, or today for a date column', () => {
    assert.equal(resolveToken('$now', env([]), { kind: 'datetime' }), '2026-12-04T14:30');
    assert.equal(resolveToken('$now', env([]), { kind: 'date' }), '2026-12-04');
  });
  test('$row and $row.col read the enclosing row; $parent finds the row of the ref target; $open finds the open flow row', () => {
    seedWorkout();
    const rows = [{ slot: 'exercises', id: 2 }, { slot: 'sets', id: 4 }];
    assert.equal(resolveToken('$row', env(rows), null), 4);
    assert.equal(resolveToken('$row', env(rows), { kind: 'ref', to: 'sets' }), 4);
    assert.equal(resolveToken('$row', env(rows), { kind: 'ref', to: 'exercises' }), undefined); // wrong slot
    assert.equal(resolveToken('$row.reps', env(rows)), 6);
    assert.equal(resolveToken('$row.nope', env(rows)), undefined);
    assert.equal(resolveToken('$parent', env(rows), { kind: 'ref', to: 'exercises' }), 2);
    assert.equal(resolveToken('$parent', env(rows), { kind: 'ref', to: 'workouts' }), undefined);
    assert.equal(resolveToken('$parent', env(rows), { kind: 'number' }), undefined);
    assert.equal(resolveToken('$open', env([]), { kind: 'ref', to: 'workouts' }), 1);
    db.run("UPDATE workouts SET ended_at = '2026-12-04T15:00'");
    assert.equal(resolveToken('$open', env([]), { kind: 'ref', to: 'workouts' }), undefined);
    assert.equal(resolveToken('$open', env([]), { kind: 'ref', to: 'exercises' }), undefined); // no flow there
    assert.equal(resolveToken('$unknown', env(rows)), undefined);
  });
});

describe('actions', () => {
  const run = (f, addr, ids) => runNodeAction(f, addr, ids);
  test('insert with $parent, $now and literals; the exercise card is the enclosing row', () => {
    seedWorkout({ exercises: 2, sets: 0 });
    const f = iface();
    run(f, 'active.1/t/1', '2');
    assert.deepEqual(rowsOf('SELECT exercise, reps, weight, done, at FROM sets'), [{ exercise: 2, reps: 8, weight: 60, done: 0, at: '2026-12-04T14:30' }]);
  });
  test('insert with $row works the same inside the exercise card', () => {
    seedWorkout({ exercises: 2, sets: 0 });
    const f = iface();
    exerciseCard(f.spec.screens[ACTIVE]).children[1].set.exercise = '$row';
    run(f, 'active.1/t/1', '1');
    assert.equal(rowsOf('SELECT exercise FROM sets')[0].exercise, 1);
  });
  test('insert with $open at screen level, then a second one', () => {
    seedWorkout({ exercises: 0 });
    const f = iface();
    assert.equal(run(f, 'active.2', '').op, 'insert');
    run(f, 'active.3', '');
    assert.deepEqual(rowsOf('SELECT workout, name FROM exercises ORDER BY id'), [{ workout: 1, name: 'Bench' }, { workout: 1, name: 'Squat' }]);
  });
  test('an unresolvable token in a required column gives a friendly error, never a crash, and writes nothing', () => {
    seedWorkout({ exercises: 0 });
    db.run("UPDATE workouts SET ended_at = '2026-12-04T15:00'"); // nothing open
    const f = iface();
    assert.throws(() => run(f, 'active.2', ''), /Nothing is open to add this to\. Start workouts first\./);
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM exercises')[0].n, 0);
  });
  test('an unresolvable token in an optional column writes NULL', () => {
    seedWorkout({ exercises: 0 });
    db.run("UPDATE workouts SET ended_at = '2026-12-04T15:00'");
    const f = iface();
    f.spec.needs[1].columns[0].optional = true;
    run(f, 'active.2', '');
    assert.deepEqual(rowsOf('SELECT workout, name FROM exercises'), [{ workout: null, name: 'Bench' }]);
  });
  test('a $row.col that is empty in a required column is a friendly error', () => {
    seedWorkout({ exercises: 1, sets: 1 });
    db.run('UPDATE sets SET weight = NULL');
    const f = iface();
    setLine(f.spec.screens[ACTIVE]).children = [{ type: 'action', label: 'Again', op: 'insert', target: 'sets', set: { exercise: '$parent', weight: '$row.weight' } }];
    assert.throws(() => run(f, 'active.1/t/0/t/0', '1,1'), /Couldn't add: Weight isn't available here\./);
  });
  test('a NOT NULL constraint of the table becomes a readable error', () => {
    db.run('CREATE TABLE workouts (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at DATETIME, ended_at DATETIME)');
    db.run('CREATE TABLE exercises (id INTEGER PRIMARY KEY AUTOINCREMENT, workout INTEGER, name TEXT NOT NULL, done_at DATETIME)');
    db.run('CREATE TABLE sets (id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER, reps REAL, weight REAL, done BOOLEAN, at DATETIME)');
    db.run("INSERT INTO workouts (started_at) VALUES ('2026-12-04T14:00')");
    const f = iface();
    f.spec.screens[ACTIVE].blocks[2].set = { workout: '$open' };
    assert.throws(() => run(f, 'active.2', ''), /Couldn't add: a required value is missing/);
  });
  test('stamp writes $now to the named columns of the enclosing row only', () => {
    seedWorkout();
    run(iface(), 'active.1/t/2', '2');
    assert.deepEqual(rowsOf('SELECT id, done_at FROM exercises ORDER BY id'), [{ id: 1, done_at: null }, { id: 2, done_at: '2026-12-04T14:30' }]);
  });
  test('finish: target a flow slot ends the open workout; target row ends that row once', () => {
    seedWorkout();
    const f = iface();
    assert.deepEqual(run(f, 'active.0/0', '').slot, 'workouts');
    assert.match(rowsOf('SELECT ended_at FROM workouts')[0].ended_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/); // start/finish flow use the real clock
    assert.equal(run(f, 'active.0/0', '').none, true); // nothing open any more: no change
    db.run("UPDATE workouts SET ended_at = NULL");
    const g = iface();
    g.spec.screens[ACTIVE].blocks.push({ type: 'collection', slot: 'workouts', template: { type: 'card', title: 'w', children: [{ type: 'action', label: 'End', op: 'finish', target: 'row' }] } });
    setNow(new Date(2026, 11, 4, 16, 0));
    run(g, 'active.4/t/0', '1');
    assert.equal(rowsOf('SELECT ended_at FROM workouts')[0].ended_at, '2026-12-04T16:00');
    setNow(new Date(2026, 11, 4, 17, 0));
    run(g, 'active.4/t/0', '1'); // already ended: untouched
    assert.equal(rowsOf('SELECT ended_at FROM workouts')[0].ended_at, '2026-12-04T16:00');
  });
  test('delete is resolved, not run, so the app can confirm; with the safe-delete plan counting its sets', () => {
    seedWorkout();
    const f = iface();
    const r = run(f, 'active.1/t/3', '1');
    assert.deepEqual({ op: r.op, slot: r.slot, id: r.id }, { op: 'delete', slot: 'exercises', id: 1 });
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM exercises')[0].n, 2);
    const plan = deleteImpact(r.slot, r.id, { iface: f, interfaces: [] });
    assert.equal(plan.blockedBy, null);
    assert.equal(plan.total, 3);
    assert.deepEqual(plan.tables.map((t) => [t.table, t.count]), [['sets', 3]]);
    const d = deleteRows(plan, { confirm: true });
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM sets')[0].n, 3);
    restoreRows(d.rows);
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM sets')[0].n, 6);
    assert.deepEqual(rowsOf('SELECT id FROM exercises ORDER BY id').map((x) => x.id), [1, 2]);
  });
  test('writes need write access on the bound table; a gone row is a readable error', () => {
    seedWorkout();
    const f = iface();
    f.bindings.sets.access = 'read';
    assert.throws(() => run(f, 'active.1/t/1', '1'), /only has read access/);
    assert.throws(() => run(iface(), 'active.1/t/1', '99'), /That row no longer exists/);
    assert.throws(() => run(iface(), 'active.1/t/1', ''), /That row no longer exists/); // wrong number of ids
    assert.throws(() => run(iface(), 'active.1/t/1', '1; DROP TABLE sets'), /That row no longer exists/);
    assert.throws(() => run(iface(), 'active.9', ''), /no longer on this screen/);
    assert.throws(() => run(iface(), 'active.1', ''), /Not an action/);
    assert.equal(rowsOf('SELECT COUNT(*) AS n FROM sets')[0].n, 6);
  });
});

describe('row controls', () => {
  test('toggle flips a boolean of the enclosing row and back', () => {
    seedWorkout({ exercises: 1, sets: 2 });
    const addr = 'active.1/t/0/t/1';
    assert.equal(toggleRowCol(iface(), addr, '1,2').value, 1);
    assert.equal(rowsOf('SELECT done FROM sets WHERE id = 2')[0].done, 1);
    assert.equal(toggleRowCol(iface(), addr, '1,2').value, 0);
    assert.equal(rowsOf('SELECT done FROM sets WHERE id = 1')[0].done, 1); // others untouched
  });
  test('stepper nudges by step and stops at min and max; disabled buttons render at the ends', () => {
    seedWorkout({ exercises: 1, sets: 1 });
    const addr = 'active.1/t/0/t/0';
    const f = iface();
    assert.equal(stepRowCol(f, addr, '1,1', 1).value, 7);
    assert.equal(stepRowCol(f, addr, '1,1', -1).value, 6);
    db.run('UPDATE sets SET reps = 0');
    assert.equal(stepRowCol(f, addr, '1,1', -1).changed, false);
    assert.match(renderScreen(f, 'active'), /<button type="button" class="step" data-act="row-step" data-dir="-1"[^>]*disabled>/);
    db.run('UPDATE sets SET reps = 99');
    assert.equal(stepRowCol(f, addr, '1,1', 1).changed, false);
    assert.equal(rowsOf('SELECT reps FROM sets')[0].reps, 99);
  });
  test('stepper step can be fractional and a NULL starts at min (or 0)', () => {
    seedWorkout({ exercises: 1, sets: 1 });
    const f = iface();
    setLine(f.spec.screens[ACTIVE]).children[0] = { type: 'stepper', col: 'weight', step: 2.5, min: 0 };
    db.run('UPDATE sets SET weight = NULL');
    assert.equal(stepRowCol(f, 'active.1/t/0/t/0', '1,1', 1).value, 2.5);
    assert.equal(stepRowCol(f, 'active.1/t/0/t/0', '1,1', 1).value, 5);
  });
  test('controls refuse read-only bindings and the wrong node type', () => {
    seedWorkout({ exercises: 1, sets: 1 });
    const f = iface();
    f.bindings.sets.access = 'read';
    assert.throws(() => toggleRowCol(f, 'active.1/t/0/t/1', '1,1'), /only has read access/);
    assert.throws(() => stepRowCol(f, 'active.1/t/0/t/1', '1,1', 1), /Not a stepper/);
    assert.throws(() => toggleRowCol(iface(), 'active.1/t/0/t/0', '1,1'), /Not a toggle/);
  });
});
