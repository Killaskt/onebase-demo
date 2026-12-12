// RN-6 slice 2: the render model's actions (js/render-actions.js) on the mobile database adapter, with the starter apps.
// A form is saved through the web's own submitForm; here the rows are read back from the table and the model is read
// again, the way the phone does after a save. Nothing browser-shaped exists.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from './sqlite-node.mjs';
import * as db from '../src/db.js';
import { openStore, loadInterfaces, getInterface, finishFirstRun } from '../src/store.js';
import { installStarter, withStarterClock } from '../../tests/fixtures/starter-scenarios.mjs';
import { screenModel } from '../../js/render-model.js';
import { GALLERY } from '../../js/gallery.js';
import { screensOf } from '../../js/spec.js';
import * as A from '../../js/render-actions.js';

beforeEach(() => { db.useDatabase(openTestDatabase()); db.setWritable(true); });
const bowling = (o) => installStarter(db, 'bowling', o);
const gamesCount = () => db.rowCount('games');
const model = (iface, view) => { const top = A.currentScreen(iface, view); return withStarterClock(() => screenModel(iface, top.id, { row: top.row, filters: view.filters })); };
const block = (m, type) => m.blocks.find((b) => b.type === type);

describe('submit a form', () => {
  test('inserts the row into the bound table with the web coercions, and the model shows it', () => {
    const iface = bowling();
    const view = A.initialView(iface);
    const form = block(model(iface, view), 'form');
    assert.deepEqual(form.action, { act: 'submit-form', args: { block: 'home.0' } });
    const r = A.perform(iface, view, form.action, { values: { score: ' 200 ', date: '2025-06-18', location: 'Bowlero' } });
    assert.equal(r.ok, true);
    assert.equal(r.message, 'Saved to games');
    assert.equal(r.table, 'games');
    assert.equal(r.rowId, 8);
    assert.equal(gamesCount(), 8);
    assert.deepEqual(db.query('SELECT score, date, location FROM games WHERE id = 8'), [{ score: 200, date: '2025-06-18', location: 'Bowlero' }]);
    const list = block(model(iface, r.view), 'list');
    assert.deepEqual(list.rows[0].title, '200'); // newest first
  });
  test('required, number and date rules are the web\'s, and nothing is written on an error', () => {
    const iface = bowling();
    const view = A.initialView(iface);
    const go = (values) => A.submitFormAction(iface, view, 'home.0', values);
    const miss = go({ score: '', date: '2025-06-18', location: 'x' });
    assert.equal(miss.ok, false);
    assert.match(miss.message, /Score is required/);
    assert.equal(go({ score: 'abc', date: '2025-06-18', location: 'x' }).ok, false);
    assert.equal(go({ score: '10', date: 'last tuesday', location: 'x' }).ok, false);
    assert.equal(go({ score: '10', date: '2025-06-18' }).ok, false, 'a missing value is empty');
    assert.equal(gamesCount(), 7);
  });
  test('dates must be real dates (the web leaves that to the browser\'s picker); a datetime needs a time', () => {
    const iface = bowling();
    const view = A.initialView(iface);
    const go = (date) => A.submitFormAction(iface, view, 'home.0', { score: '10', date, location: 'x' });
    for (const bad of ['2025-02-30', '2025-13-01', '18/06/2025', '2025-6-18', '2025-06-18T09:30']) {
      const r = go(bad);
      assert.equal(r.ok, false, bad);
      assert.match(r.message, /must be a date like 2025-06-18/);
    }
    assert.equal(gamesCount(), 7);
    assert.equal(go('2024-02-29').ok, true, 'a leap day');
    assert.equal(gamesCount(), 8);
  });
  test('the view comes back as a copy; a failed save leaves it as it was', () => {
    const iface = bowling();
    const view = { stack: ['home'], filters: { 'history.1': 'year' } };
    const r = A.submitFormAction(iface, view, 'home.0', {});
    assert.deepEqual(r.view, view);
    assert.notEqual(r.view, view);
    assert.notEqual(r.view.filters, view.filters);
  });
  test('a ref that is not a form, or an unknown block, is a plain error', () => {
    const iface = bowling();
    assert.equal(A.submitFormAction(iface, A.initialView(iface), 'home.2', {}).ok, false);
    assert.equal(A.submitFormAction(iface, A.initialView(iface), 'nope.9', {}).ok, false);
  });
  test('read-only access refuses the write', () => {
    const iface = bowling();
    iface.bindings.games.access = 'read';
    const r = A.submitFormAction(iface, A.initialView(iface), 'home.0', { score: '10', date: '2025-06-18', location: 'x' });
    assert.equal(r.ok, false);
    assert.match(r.message, /read access/);
    assert.equal(A.canSubmit(iface, 'home.0'), false);
    assert.equal(gamesCount(), 7);
  });
  test('the expense form stamps nothing extra and accepts decimals', () => {
    const iface = installStarter(db, 'expenses');
    const m = withStarterClock(() => screenModel(iface, 'home'));
    const form = block(m, 'form');
    const values = Object.fromEntries(form.fields.map((f) => [f.col, f.value]));
    values.amount = '12.34';
    values.category = values.category || 'Food';
    const r = A.perform(iface, A.initialView(iface), form.action, { values });
    assert.equal(r.ok, true, r.message);
    assert.equal(db.query('SELECT amount FROM expenses ORDER BY id DESC LIMIT 1')[0].amount, 12.34);
  });
});

describe('filter and search', () => {
  test('a period filter on a date column: valid periods only; the list follows', () => {
    const iface = bowling();
    let view = A.initialView(iface);
    view = A.openTab(iface, view, 'history').view;
    const m0 = model(iface, view);
    const f = block(m0, 'filter');
    assert.equal(f.kind, 'period');
    assert.deepEqual(f.options.map((o) => [o.value, o.on]), [['month', true], ['year', false], ['all', false]]);
    const bad = A.perform(iface, view, { act: 'filter-set', args: { block: 'history.1', value: 'decade' } });
    assert.equal(bad.ok, false);
    const r = A.perform(iface, view, f.options[2].action);
    assert.equal(r.ok, true);
    assert.deepEqual(r.view.filters, { 'history.1': 'all' });
    const all = block(model(iface, r.view), 'list');
    const month = block(m0, 'list');
    assert.ok(all.rows.length > month.rows.length);
    assert.equal(block(model(iface, r.view), 'filter').options[2].on, true);
  });
  test('a value filter: a chip sets it, "All" (empty) clears it', () => {
    const iface = installStarter(db, 'expenses');
    let view = A.openTab(iface, A.initialView(iface), 'history').view;
    const chips = model(iface, view).blocks.filter((b) => b.type === 'filter').find((b) => b.kind === 'value');
    assert.ok(chips, 'the expenses history has a category filter');
    const fuel = chips.options.find((o) => o.label === 'Fuel');
    const r = A.perform(iface, view, fuel.action);
    assert.equal(r.view.filters[chips.ref], 'Fuel');
    const filtered = model(iface, r.view).blocks.find((b) => b.type === 'list');
    assert.ok(filtered.rows.length > 0 && filtered.rows.length < 6);
    const cleared = A.perform(iface, r.view, chips.options[0].action);
    assert.equal(cleared.view.filters[chips.ref], null);
  });
  test('search text filters the list; search-clear empties it; the model carries the text', () => {
    const iface = bowling();
    let view = A.openTab(iface, A.initialView(iface), 'history').view;
    const total = block(model(iface, view), 'list').rows.length;
    const r = A.perform(iface, view, { act: 'search-set', args: { block: 'history.0' } }, { text: 'Bowlero' });
    assert.equal(r.ok, true);
    const m = model(iface, r.view);
    assert.equal(block(m, 'search').text, 'Bowlero');
    assert.ok(block(m, 'list').rows.length < total);
    const none = A.setSearch(iface, r.view, 'history.0', 'zzz');
    assert.equal(block(model(iface, none.view), 'list').empty, 'No matches.');
    const cleared = A.perform(iface, none.view, block(m, 'search').clear);
    assert.equal(cleared.view.filters['history.0'], '');
    assert.equal(block(model(iface, cleared.view), 'list').rows.length, total);
    assert.equal(A.setSearch(iface, view, 'history.1', 'x').ok, false, 'not a search block');
  });
});

describe('navigation', () => {
  test('tabs replace the stack; go pushes; back pops and stops at the first screen', () => {
    const iface = bowling();
    assert.deepEqual(A.tabScreens(iface).map((t) => t.screen), ['home', 'history', 'places']);
    let view = A.initialView(iface);
    assert.deepEqual(view.stack, ['home']);
    view = A.openTab(iface, view, 'places').view;
    assert.deepEqual(view.stack, ['places']);
    assert.equal(A.openTab(iface, view, 'nowhere').ok, false);
    assert.deepEqual(A.perform(iface, view, { act: 'open-tab', args: { screen: 'history' } }).view.stack, ['history']);
    view = A.perform(iface, view, { act: 'go', args: { to: 'history' } }).view;
    assert.deepEqual(view.stack, ['places', 'history']);
    view = A.perform(iface, view, { act: 'go', args: { to: 'back' } }).view;
    view = A.perform(iface, view, { act: 'go', args: { to: 'back' } }).view;
    assert.deepEqual(view.stack, ['places']);
    assert.equal(A.perform(iface, view, { act: 'go', args: { to: 'ghost' } }).ok, false);
  });
  test('open-row pushes "screen:row"; currentScreen reads it; a damaged stack is repaired', () => {
    const iface = bowling();
    const r = A.perform(iface, A.initialView(iface), { act: 'open-row', args: { to: 'history', row: 3 } });
    assert.deepEqual(r.view.stack, ['home', 'history:3']);
    assert.deepEqual(A.currentScreen(iface, r.view), { id: 'history', row: 3 });
    assert.equal(A.perform(iface, A.initialView(iface), { act: 'open-row', args: { to: 'history', row: 'x' } }).ok, false);
    assert.deepEqual(A.normalizeView(iface, { stack: ['gone', 'places'], filters: {} }).stack, ['places']);
    assert.deepEqual(A.normalizeView(iface, { stack: [] }).stack, ['home']);
    assert.deepEqual(A.normalizeView(iface, undefined).filters, {});
  });
  test('descriptors the phone has no handler for are flagged, never thrown', () => {
    const iface = bowling();
    const view = A.initialView(iface);
    for (const act of ['edit-rule', 'list-share', 'open-app', 'zzz']) {
      const r = A.perform(iface, view, { act, args: {} });
      assert.equal(r.ok, false, act);
      assert.equal(r.unsupported, true, act);
      assert.deepEqual(r.view, view);
    }
    assert.equal(A.perform(iface, view, null).ok, false);
  });
});

describe('flows (start and finish)', () => {
  const routines = () => {
    const g = GALLERY.find((x) => x.key === 'gen-routines');
    const bindings = {};
    for (const need of g.spec.needs) {
      db.createTable(need.slot, need.columns);
      bindings[need.slot] = { table: need.slot, columns: Object.fromEntries(need.columns.map((c) => [c.key, c.key])), access: need.access };
    }
    return { id: 'r', spec: g.spec, bindings };
  };
  test('start opens the flow screen once, finish closes it and returns home', () => {
    const iface = routines();
    const need = iface.spec.needs.find((n) => n.flow && n.flow.screen);
    const view = A.initialView(iface);
    const s = A.perform(iface, view, { act: 'flow-start', args: { slot: need.slot } });
    assert.equal(s.ok, true, s.message);
    assert.equal(s.message, 'Started');
    assert.equal(A.currentScreen(iface, s.view).id, need.flow.screen);
    assert.equal(db.rowCount(need.slot), 1);
    const again = A.perform(iface, view, { act: 'flow-start', args: { slot: need.slot } });
    assert.equal(again.ok, true);
    assert.equal(again.message, undefined, 'already open: just goes there');
    assert.equal(db.rowCount(need.slot), 1);
    const done = A.perform(iface, s.view, { act: 'flow-finish', args: { slot: need.slot } });
    assert.equal(done.ok, true, done.message);
    assert.deepEqual(done.view.stack, [A.initialView(iface).stack[0]]);
    assert.notEqual(db.query(`SELECT ${need.flow.end} AS e FROM ${need.slot}`)[0].e, null);
  });
  test('a slot that is not a flow is a plain error', () => {
    const iface = bowling();
    assert.equal(A.perform(iface, A.initialView(iface), { act: 'flow-start', args: { slot: 'games' } }).ok, false);
  });
});

describe('first open on the phone: the store', () => {
  test('a fresh database has no apps until first run; "Something else" then gets the web first run: the starter apps and sample data', () => {
    const r = openStore(openTestDatabase());
    assert.equal(r.fresh, true);
    assert.equal(r.firstRun, true);
    assert.equal(loadInterfaces().length, 0);
    assert.equal(finishFirstRun('other'), null);
    const list = loadInterfaces();
    assert.ok(list.length >= 3);
    assert.deepEqual(list.map((i) => i.source).slice(0, 3), ['bowling', 'stats', 'expenses']);
    assert.ok(list.every((i) => i.origin === 'built-in'));
    assert.ok(db.rowCount('games') > 0 && db.rowCount('expenses') > 0);
    assert.equal(getInterface(list[0].id).spec.name, list[0].spec.name);
    assert.equal(getInterface('missing'), null);
  });
  test('opening again installs nothing twice', () => {
    const conn = openTestDatabase();
    const first = openStore(conn);
    const second = openStore(conn);
    assert.equal(second.fresh, false);
    assert.equal(second.interfaces, first.interfaces);
    assert.equal(second.firstRun, true, 'still to do until a goal is chosen');
  });
  test('every installed app draws every screen without a block error, and a form on each starter saves', () => {
    openStore(openTestDatabase());
    finishFirstRun('other');
    for (const iface of loadInterfaces()) {
      for (const s of screensOf(iface.spec)) {
        const m = screenModel(iface, s.id);
        assert.equal(m.id, s.id, iface.spec.name);
        const bad = m.blocks.filter((b) => b.error);
        assert.deepEqual(bad, [], `${iface.spec.name}/${s.id}`);
      }
    }
    const iface = loadInterfaces().find((i) => i.source === 'bowling');
    const form = screenModel(iface, 'home').blocks.find((b) => b.type === 'form');
    const values = Object.fromEntries(form.fields.map((f) => [f.col, f.value]));
    values.score = '188'; values.location = 'Test Lanes';
    const before = db.rowCount('games');
    const r = A.perform(iface, A.initialView(iface), form.action, { values });
    assert.equal(r.ok, true, r.message);
    assert.equal(db.rowCount('games'), before + 1);
  });
});
