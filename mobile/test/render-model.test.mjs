// RN-6 slice 1: the view model (js/render-model.js) on the mobile database adapter. Each starter app is installed on a
// fresh database with a few rows and the model of every screen is checked: counts, formatted numbers, chart points,
// list rows and the actions as { act, args } descriptors. The same model is what the web draws as HTML (root test
// tests/unit/render-model.test.mjs); here nothing browser-shaped exists.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from './sqlite-node.mjs';
import * as db from '../src/db.js';
import { installStarter, withStarterClock, GAME_ROWS, EXPENSE_ROWS } from '../../tests/fixtures/starter-scenarios.mjs';
import { screenModel } from '../../js/render-model.js';
import { screensOf } from '../../js/spec.js';

beforeEach(() => { db.useDatabase(openTestDatabase()); db.setWritable(true); });
const model = (key, screen, opts, o = {}) => { const iface = installStarter(db, key, o); return withStarterClock(() => screenModel(iface, screen, opts)); };
const byType = (m, type) => m.blocks.filter((b) => b.type === type);
const num = (c) => c.content;

describe('bowling', () => {
  test('home: hero average and trend, quick add form, two tiles, score chart, latest games', () => {
    const m = model('bowling', 'home');
    assert.equal(m.title, 'Bowling Log');
    assert.equal(m.hero.type, 'number');
    assert.equal(m.hero.value, '180'); // (180 + 150 + 210) / 3 this month
    assert.equal(m.hero.unit, 'pins');
    assert.equal(m.hero.label, 'Average score this month');
    assert.deepEqual({ dir: m.hero.trend.dir, tone: m.hero.trend.tone, text: m.hero.trend.text }, { dir: 'up', tone: 'good', text: '+38%' }); // May averaged 130
    assert.deepEqual(m.blocks.map((b) => b.type), ['form', 'grid', 'chart', 'list']);
    const form = m.blocks[0];
    assert.equal(form.submit, 'Add game');
    assert.deepEqual(form.fields.map((f) => [f.col, f.kind, f.required]), [['score', 'number', true], ['date', 'date', true], ['location', 'text', true]]);
    assert.equal(form.fields[1].value, '2025-06-18'); // today
    assert.deepEqual(form.fields[2].suggestions, ['Bowlero', 'Home Lanes', 'Lucky Strike']);
    assert.deepEqual(form.action, { act: 'submit-form', args: { block: 'home.0' } });
    const tiles = m.blocks[1];
    assert.equal(tiles.columns, 2);
    assert.deepEqual(tiles.children.map((c) => [num(c).label, num(c).value, num(c).unit, num(c).shared.surface]), [['Best this month', '210', 'pins', 'card'], ['Games this month', '3', 'games', 'card']]);
  });
  test('home: the chart has one point per game in the last 90 days, oldest first, with labels', () => {
    const chart = model('bowling', 'home').blocks[2];
    assert.equal(chart.kind, 'line');
    assert.equal(chart.title, 'Score per game (last 90 days)');
    assert.deepEqual(chart.points.map((p) => p.y), [160, 140, 120, 210, 150, 180]); // 12 Apr .. 17 Jun; 10 Jan is outside the range
    assert.deepEqual(chart.points[0], { x: '2025-04-12', y: 160, xLabel: 'Apr 12', yLabel: '160' });
    assert.equal(chart.points[chart.maxIndex].y, 210);
  });
  test('home: latest games are the newest three, with formatted cells and an edit action', () => {
    const list = model('bowling', 'home').blocks[3];
    assert.equal(list.title, 'Latest games');
    assert.deepEqual(list.rows.map((r) => [r.id, r.title, r.subtitle, r.value, r.rank]), [[1, '180', 'Lucky Strike', 'Jun 17', null], [2, '150', 'Lucky Strike', 'Jun 10', null], [3, '210', null, 'Jun 3', null]]);
    assert.deepEqual(list.rows[0].edit, { act: 'edit-row', args: { block: 'home.3', row: 1 } });
    assert.equal(list.rows[0].open, null);
  });
  test('history: search, period filter and the full list with ranks and a rule', () => {
    const m = model('bowling', 'history');
    assert.deepEqual(m.blocks.map((b) => b.type), ['search', 'filter', 'list']);
    assert.deepEqual({ ph: m.blocks[0].placeholder, text: m.blocks[0].text, aria: m.blocks[0].ariaLabel }, { ph: 'Search location', text: '', aria: 'Search location' });
    const f = m.blocks[1];
    assert.equal(f.kind, 'period');
    assert.deepEqual(f.options.map((o) => [o.value, o.label, o.on]), [['month', 'Month', true], ['year', 'Year', false], ['all', 'All', false]]);
    assert.deepEqual(f.options[1].action, { act: 'filter-set', args: { block: 'history.1', value: 'year' } });
    const list = m.blocks[2];
    assert.equal(list.rows.length, 3); // this month only
    assert.deepEqual(list.rows.map((r) => r.rank), [1, 2, 3]);
    assert.deepEqual(list.rule, { text: 'Most recent first · up to 200', action: { act: 'edit-rule', args: { block: 'history.2' } } });
  });
  test('history: the chosen period and the typed search change the rows', () => {
    const iface = installStarter(db, 'bowling');
    const rows = (filters) => withStarterClock(() => screenModel(iface, 'history', { filters })).blocks[2].rows.length;
    assert.equal(rows({ 'history.1': 'all' }), GAME_ROWS.length);
    assert.equal(rows({ 'history.1': 'all', 'history.0': 'bowl' }), 2); // Bowlero twice
    assert.equal(rows({ 'history.0': 'lucky' }), 2); // this month only
    const noMatch = withStarterClock(() => screenModel(iface, 'history', { filters: { 'history.0': 'zzz' } }));
    assert.equal(noMatch.blocks[0].text, 'zzz');
    assert.deepEqual([noMatch.blocks[2].rows.length, noMatch.blocks[2].empty], [0, 'No matches.']);
    assert.equal(withStarterClock(() => screenModel(iface, 'history', { filters: { 'history.1': 'year' } })).blocks[1].options[1].on, true);
  });
  test('places: bars by place (average, one decimal) and games per month', () => {
    const [byPlace, perMonth] = model('bowling', 'places').blocks;
    assert.equal(byPlace.kind, 'bar');
    assert.deepEqual(byPlace.bars.map((b) => [b.label, b.valueLabel, b.pct]), [['—', '210', 100], ['Lucky Strike', '163.3', 77.8], ['Bowlero', '130', 61.9], ['Home Lanes', '100', 47.6]]);
    assert.deepEqual(perMonth.bars.map((b) => [b.label, b.value, b.pct]), [['Jan 2025', 1, 33.3], ['Apr 2025', 1, 33.3], ['May 2025', 2, 66.7], ['Jun 2025', 3, 100]]);
  });
  test('an empty table: zeros and a plain empty message, no crash', () => {
    const home = model('bowling', 'home', {}, { rows: false });
    assert.equal(home.hero.value, '—');
    assert.equal(home.hero.trend, null);
    assert.deepEqual(home.blocks[1].children.map((c) => num(c).value), ['—', '0']);
    assert.deepEqual([home.blocks[2].kind, home.blocks[2].emptyText], ['empty', 'No data yet.']);
    assert.deepEqual([home.blocks[3].rows.length, home.blocks[3].empty], [0, 'Nothing here yet. Tap + to add one.']);
  });
});

describe('sports stats (read-only)', () => {
  test('home: overall average, best, count, chart, five latest; the list has no edit action', () => {
    const m = model('stats', 'home');
    assert.equal(m.hero.value, '151.43'); // 1060 / 7
    assert.deepEqual(m.blocks.map((b) => b.type), ['grid', 'chart', 'list']);
    assert.deepEqual(m.blocks[0].children.map((c) => [num(c).label, num(c).value]), [['Best game', '210'], ['Games played', '7']]);
    assert.equal(m.blocks[1].points.length, 7);
    const list = m.blocks[2];
    assert.deepEqual(list.rows.map((r) => r.title), ['180', '150', '210', '120', '140']);
    assert.deepEqual(list.rows.map((r) => [r.edit, r.open]), Array(5).fill([null, null]));
    assert.equal(list.empty, 'Nothing here yet.'); // read access: no "Tap + to add"
  });
  test('history: four periods, the first selected', () => {
    const f = model('stats', 'history').blocks[0];
    assert.deepEqual(f.options.map((o) => [o.value, o.label, o.on]), [['last30', '30 days', true], ['last90', '90 days', false], ['year', 'Year', false], ['all', 'All', false]]);
  });
});

describe('spend log', () => {
  test('home: money hero with a falling-is-good trend, quick add, bars by category, latest five', () => {
    const m = model('expenses', 'home');
    assert.equal(m.hero.value, '$59.75'); // 12.50 + 40 + 7.25
    assert.deepEqual({ dir: m.hero.trend.dir, tone: m.hero.trend.tone, text: m.hero.trend.text }, { dir: 'down', tone: 'good', text: '-25%' }); // last month was $80
    assert.deepEqual(m.blocks.map((b) => b.type), ['form', 'chart', 'list']);
    assert.deepEqual(m.blocks[0].fields.map((f) => f.col), ['amount', 'category']);
    assert.deepEqual(m.blocks[0].stamp, ['date']);
    const bars = m.blocks[1];
    assert.deepEqual(bars.bars.map((b) => [b.label, b.valueLabel, b.pct]), [['Fuel', '$40.00', 100], ['Food', '$19.75', 49.4]]);
    assert.deepEqual(m.blocks[2].rows.map((r) => [r.title, r.subtitle, r.value]), [['Food', 'Jun 16', '$12.50'], ['Fuel', 'Jun 12', '$40.00'], ['Food', 'Jun 2', '$7.25'], ['Fuel', 'May 28', '$60.00'], ['Food', 'May 15', '$20.00']]);
  });
  test('history: period chips, category chips (All first), stats tiles, every expense with ranks', () => {
    const iface = installStarter(db, 'expenses');
    const m = withStarterClock(() => screenModel(iface, 'history', { filters: { 'history.0': 'all', 'history.1': 'Food' } }));
    assert.deepEqual(m.blocks.map((b) => b.type), ['filter', 'filter', 'stats', 'list']);
    assert.deepEqual(m.blocks[0].options.map((o) => [o.value, o.on]), [['month', false], ['last90', false], ['year', false], ['all', true]]);
    const cats = m.blocks[1];
    assert.equal(cats.kind, 'value');
    assert.deepEqual(cats.options.map((o) => [o.value, o.label, o.on]), [['', 'All', false], ['Food', 'Food', true], ['Fuel', 'Fuel', false], ['Gifts', 'Gifts', false]]);
    assert.deepEqual(cats.options[0].action, { act: 'filter-set', args: { block: 'history.1', value: '' } });
    assert.deepEqual(m.blocks[2].items, [{ label: 'Total spent', value: '$39.75' }, { label: 'Largest', value: '$20.00' }]);
    assert.deepEqual(m.blocks[3].rows.map((r) => [r.rank, r.title, r.value]), [[1, 'Food', '$12.50'], [2, 'Food', '$7.25'], [3, 'Food', '$20.00']]);
    assert.equal(m.blocks[3].rows.length, EXPENSE_ROWS.filter((r) => r[2] === 'Food').length);
  });
});

describe('every screen of every starter', () => {
  test('has a model for every block, no unsupported or failed block, and JSON-safe values', () => {
    for (const key of ['bowling', 'stats', 'expenses']) {
      const iface = installStarter(db, key);
      for (const sc of screensOf(iface.spec)) {
        const m = withStarterClock(() => screenModel(iface, sc.id));
        const json = JSON.stringify(m);
        assert.deepEqual(JSON.parse(json), m, `${key}/${sc.id}`);
        assert.ok(!json.includes('"unsupported"') && !json.includes('"error"'), `${key}/${sc.id}`);
        assert.ok(!/<[a-z][^>]*>/i.test(json), `${key}/${sc.id} holds markup`);
        assert.equal(m.blocks.length, (iface.spec.screens.find((s) => s.id === sc.id).blocks || []).length, `${key}/${sc.id}`);
      }
    }
  });
});
