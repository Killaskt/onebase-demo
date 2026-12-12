// RN-7 slice 2: first run (goal, then data, then app) and rows (edit, delete, Undo) on the mobile adapter. The database is
// Node's built-in SQLite; the code is the same as on the phone. No network and no model are touched.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from './sqlite-node.mjs';
import * as db from '../src/db.js';
import { openStore, loadInterfaces, getInterface, finishFirstRun, firstRunDone, getMeta } from '../src/store.js';
import { screenModel } from '../../js/render-model.js';
import { screensOf, validateSpec } from '../../js/spec.js';
import { HEALTH } from '../../js/connector-health.js';
import { NATIVE_APPS } from '../../js/native-apps.js';
import * as A from '../../js/render-actions.js';

const conn = () => openTestDatabase();
beforeEach(() => { globalThis.fetch = () => { throw new Error('first run must not use the network'); }; });
const block = (m, type) => m.blocks.find((b) => b.type === type);
const model = (iface, view) => { const top = A.currentScreen(iface, view); return screenModel(iface, top.id, { row: top.row, filters: view.filters }); };

describe('first run', () => {
  test('a new database has no apps and first run still to do; nothing is installed until a goal is chosen', () => {
    const r = openStore(conn());
    assert.deepEqual([r.fresh, r.interfaces, r.firstRun], [true, 0, true]);
    assert.equal(firstRunDone(), false);
    assert.deepEqual(db.userTables(), []);
  });
  test('Fitness: one app on the Apple Health tables, empty, every screen draws, and it is remembered in the database', () => {
    openStore(conn());
    const id = finishFirstRun('fitness', 'type');
    const list = loadInterfaces();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, id);
    assert.equal(list[0].spec.name, 'Fitness');
    assert.equal(list[0].origin, 'built-in');
    assert.deepEqual(db.userTables().sort(), HEALTH.tables.map((t) => t.name).sort());
    for (const t of HEALTH.tables) assert.equal(db.rowCount(t.name), 0);
    assert.deepEqual(Object.values(list[0].bindings).map((b) => b.table).sort(), ['body_weight', 'steps_daily', 'workouts']);
    for (const s of screensOf(list[0].spec)) assert.deepEqual(screenModel(list[0], s.id).blocks.filter((b) => b.error || b.unsupported), [], s.id);
    assert.equal(firstRunDone(), true);
    assert.equal(getMeta('first_run_goal'), 'fitness');
    assert.equal(getMeta('first_run_data'), 'type');
  });
  test('Fitness: log a workout, a step count and a weight; the Health columns are filled', () => {
    openStore(conn());
    const iface = getInterface(finishFirstRun('fitness'));
    let view = A.initialView(iface);
    const form = block(model(iface, view), 'form');
    const r = A.perform(iface, view, form.action, { values: { activity: 'Run', minutes: '28', km: '5', kcal: '' } });
    assert.equal(r.ok, true, r.message);
    const w = db.query('SELECT * FROM workouts')[0];
    assert.equal(w.activity, 'Run');
    assert.equal(w.minutes, 28);
    assert.match(w.day, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(w.started, 'stamped with now');
    const hero = model(iface, r.view).hero;
    assert.ok(JSON.stringify(hero).includes('28'));
    view = A.openTab(iface, r.view, 'steps').view;
    assert.equal(A.perform(iface, view, block(model(iface, view), 'form').action, { values: { steps: '8421' } }).ok, true);
    view = A.openTab(iface, view, 'weight').view;
    assert.equal(A.perform(iface, view, block(model(iface, view), 'form').action, { values: { kg: '72.5' } }).ok, true);
    assert.deepEqual([db.rowCount('steps_daily'), db.rowCount('body_weight')], [1, 1]);
  });
  test('Money: the Spend Log on an empty expenses table; one expense is logged and drawn', () => {
    openStore(conn());
    const iface = getInterface(finishFirstRun('money', 'type'));
    assert.equal(iface.spec.name, 'Spend Log');
    assert.deepEqual(db.userTables(), ['expenses']);
    assert.equal(db.rowCount('expenses'), 0);
    const view = A.initialView(iface);
    const form = block(model(iface, view), 'form');
    const r = A.perform(iface, view, form.action, { values: { amount: '12.50', category: 'Coffee' } });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(db.query('SELECT amount, category FROM expenses'), [{ amount: 12.5, category: 'Coffee' }]);
    assert.equal(block(model(iface, r.view), 'list').rows.length, 1);
  });
  test('Something else: the starters with their sample data, as the web first run', () => {
    openStore(conn());
    assert.equal(finishFirstRun('other'), null);
    assert.deepEqual(loadInterfaces().map((i) => i.source).slice(0, 3), ['bowling', 'stats', 'expenses']);
    assert.ok(db.rowCount('games') > 0);
    assert.equal(firstRunDone(), true);
  });
  test('finishing twice installs the app once', () => {
    openStore(conn());
    const a = finishFirstRun('fitness');
    assert.equal(finishFirstRun('fitness'), a);
    assert.equal(loadInterfaces().length, 1);
  });
  test('first run done is remembered across opens; a database from an earlier build (apps, no mark) counts as done', () => {
    const c = conn();
    openStore(c);
    finishFirstRun('money');
    assert.equal(openStore(c).firstRun, false);
    const old = conn();
    openStore(old);
    finishFirstRun('other');
    db.run("DELETE FROM _ob_meta WHERE key = 'first_run'");
    const again = openStore(old);
    assert.equal(again.firstRun, false);
    assert.equal(firstRunDone(), true);
  });
  test('closing the app between screens does not lose first run: no apps and no mark means still to do', () => {
    const c = conn();
    openStore(c);
    assert.equal(openStore(c).firstRun, true);
  });
  test('the apps are the shared specs: both pass the validator', () => {
    for (const a of Object.values(NATIVE_APPS)) assert.deepEqual(validateSpec(a.spec), [], a.spec.name);
  });
});

describe('rows: edit sheet, delete and Undo', () => {
  const setup = () => {
    openStore(conn());
    const iface = getInterface(finishFirstRun('money'));
    db.batch((exec) => { for (const [d, a, c] of [['2025-06-16', 12.5, 'Food'], ['2025-06-12', 40, 'Fuel'], ['2025-06-02', 7.25, 'Food']]) exec('INSERT INTO expenses (date, amount, category) VALUES (?, ?, ?)', [d, a, c]); });
    const view = A.initialView(iface);
    const list = block(model(iface, view), 'list');
    return { iface, view, list };
  };
  test('the list rows carry an edit descriptor, and it opens a sheet with every field filled in', () => {
    const { iface, view, list } = setup();
    assert.equal(list.rows.length, 3);
    const first = list.rows[0];
    assert.deepEqual(first.edit, { act: 'edit-row', args: { block: list.ref, row: first.id } });
    const r = A.perform(iface, view, first.edit);
    assert.equal(r.ok, true);
    assert.equal(r.sheet.table, 'expenses');
    assert.equal(r.sheet.canDelete, true);
    assert.deepEqual(r.sheet.fields.map((f) => [f.col, f.value]), [['date', '2025-06-16'], ['amount', '12.5'], ['category', 'Food']]);
  });
  test('save changes the row with the web\'s coercions; a bad value is refused and nothing changes', () => {
    const { iface, view, list } = setup();
    const id = list.rows[0].id;
    const act = { act: 'update-row', args: { block: list.ref, row: id } };
    const bad = A.perform(iface, view, act, { values: { date: '2025-06-16', amount: 'abc', category: 'Food' } });
    assert.equal(bad.ok, false);
    const badDate = A.perform(iface, view, act, { values: { date: '2025-02-30', amount: '1', category: 'Food' } });
    assert.match(badDate.message, /must be a date like/);
    assert.equal(db.query('SELECT amount FROM expenses WHERE id = ?', [id])[0].amount, 12.5);
    const ok = A.perform(iface, view, act, { values: { date: '2025-06-17', amount: ' 15 ', category: 'Lunch' } });
    assert.equal(ok.ok, true, ok.message);
    assert.equal(ok.message, 'Saved to expenses');
    assert.deepEqual(db.query('SELECT date, amount, category FROM expenses WHERE id = ?', [id]), [{ date: '2025-06-17', amount: 15, category: 'Lunch' }]);
    assert.equal(db.rowCount('expenses'), 3);
  });
  test('delete removes the row and hands back what Undo needs; undo puts the same row back with its id', () => {
    const { iface, view, list } = setup();
    const id = list.rows[1].id;
    const before = db.query('SELECT * FROM expenses WHERE id = ?', [id])[0];
    const del = A.perform(iface, view, { act: 'delete-row', args: { block: list.ref, row: id } }, {});
    assert.equal(del.ok, true, del.message);
    assert.equal(del.message, 'Deleted');
    assert.equal(db.rowCount('expenses'), 2);
    assert.equal(db.query('SELECT 1 FROM expenses WHERE id = ?', [id]).length, 0);
    assert.equal(block(model(iface, del.view), 'list').rows.length, 2);
    const back = A.perform(iface, del.view, { act: 'undo', args: {} }, { captured: del.undo.captured });
    assert.equal(back.ok, true, back.message);
    assert.equal(back.message, 'Restored');
    assert.deepEqual(db.query('SELECT * FROM expenses WHERE id = ?', [id])[0], before);
    assert.equal(block(model(iface, back.view), 'list').rows.length, 3);
    // a second Undo of the same rows cannot duplicate them
    const twice = A.perform(iface, back.view, { act: 'undo', args: {} }, { captured: del.undo.captured });
    assert.equal(twice.ok, false);
    assert.equal(db.rowCount('expenses'), 3);
  });
  test('a row that is gone, a list without edit, and a bad id are plain errors', () => {
    const { iface, view, list } = setup();
    const gone = A.perform(iface, view, { act: 'edit-row', args: { block: list.ref, row: 999 } });
    assert.deepEqual([gone.ok, gone.message], [false, 'That row no longer exists.']);
    assert.equal(A.perform(iface, view, { act: 'edit-row', args: { block: list.ref, row: 'x' } }).ok, false);
    assert.equal(A.perform(iface, view, { act: 'edit-row', args: { block: 'nope.0', row: 1 } }).ok, false);
    assert.equal(A.perform(iface, view, { act: 'delete-row', args: { block: list.ref, row: 999 } }, {}).ok, false);
    assert.equal(A.perform(iface, view, { act: 'undo', args: {} }, {}).ok, false);
  });
  test('a read-only app cannot edit or delete', () => {
    const { iface, view, list } = setup();
    const ro = { ...iface, bindings: { ...iface.bindings, expenses: { ...iface.bindings.expenses, access: 'read' } } };
    assert.equal(A.perform(ro, view, { act: 'edit-row', args: { block: list.ref, row: list.rows[0].id } }).ok, false);
    assert.equal(A.perform(ro, view, { act: 'delete-row', args: { block: list.ref, row: list.rows[0].id } }, { confirm: true }).ok, false);
    assert.equal(db.rowCount('expenses'), 3);
  });
  test('a row other rows hang on asks first: no confirm, nothing deleted; confirm deletes the group and Undo restores all of it', () => {
    openStore(conn());
    // Monthly Budget (gallery): a category with spends.
    const spec = JSON.parse(JSON.stringify(loadGallery('gen-budget-left')));
    const bindings = {};
    db.batch((exec) => {
      for (const n of spec.needs) {
        exec(`CREATE TABLE "${n.slot}" (id INTEGER PRIMARY KEY AUTOINCREMENT, ${n.columns.map((c) => `"${c.key}" ${c.kind === 'number' || c.kind === 'ref' ? 'REAL' : 'TEXT'}`).join(', ')})`);
        bindings[n.slot] = { table: n.slot, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])), access: n.access };
      }
      exec("INSERT INTO categories (name, \"limit\") VALUES ('Food', 300)");
      exec("INSERT INTO spends (category, amount, day, note) VALUES (1, 5, '2025-06-01', 'a'), (1, 6, '2025-06-02', 'b')");
    });
    const iface = { id: 'x', spec, bindings };
    db.run('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['x', JSON.stringify(spec), JSON.stringify(bindings), '[]', 9, null]);
    const view = { stack: ['limits'], filters: {} };
    const list = block(model(iface, view), 'list');
    const act = { act: 'delete-row', args: { block: list.ref, row: 1 } };
    const ask = A.perform(iface, view, act, {});
    assert.equal(ask.ok, false);
    assert.equal(ask.needsConfirm, true);
    assert.deepEqual(ask.summary, ['2 rows in spends']);
    assert.equal(db.rowCount('categories') + db.rowCount('spends'), 3);
    const done = A.perform(iface, view, act, { confirm: true });
    assert.equal(done.ok, true, done.message);
    assert.equal(db.rowCount('categories') + db.rowCount('spends'), 0);
    assert.equal(A.perform(iface, view, { act: 'undo', args: {} }, { captured: done.undo.captured }).ok, true);
    assert.equal(db.rowCount('categories') + db.rowCount('spends'), 3);
  });
});

import { GALLERY } from '../../js/gallery.js';
function loadGallery(key) { return GALLERY.find((g) => g.key === key).spec; }
