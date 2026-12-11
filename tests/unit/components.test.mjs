// Toolkit v2 PR D (0.17.0): prebuilt components (js/components.js). Per component: its expansion, its own validation
// messages, and a drawing smoke test against a real sql.js database. Plus: the stored spec keeps the short form, every
// reader sees the expansion (screensOf), errors inside an expansion are reported where the component sits.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreenParts, setNow, submitForm, matrixTap } from '../../js/render.js';
import { COMPONENT_TYPES, expandComponents, componentErrors, hasComponents } from '../../js/components.js';
import { validateSpec, screensOf, blockAt, allNodes, openProblem, FEATURES_0_17 } from '../../js/spec.js';
import { lintSpec, addMinVersion } from '../../js/lint.js';
import { CATALOG } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';
import { showcases } from '../fixtures/toolkit-showcase.mjs';

const NOW = new Date(2026, 5, 17, 10); // Wed 17 Jun 2026
const clone = (o) => JSON.parse(JSON.stringify(o));
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const NEEDS = [
  { slot: 'ticks', access: 'write', columns: [col('habit', 'choice', { options: ['Read', 'Walk', 'Water'] }), col('day', 'date')] },
  { slot: 'jobs', access: 'write', columns: [col('company', 'text'), col('role', 'text'), col('stage', 'choice', { options: ['Applied', 'Interview', 'Offer'] }), col('applied', 'date')] },
  { slot: 'cats', access: 'write', columns: [col('name', 'text'), col('cap', 'number', { format: 'currency' })] },
  { slot: 'spends', access: 'write', columns: [col('cat', 'ref', { to: 'cats' }), col('amount', 'number', { format: 'currency' }), col('day', 'date'), col('note', 'text')] },
  { slot: 'meals', access: 'write', columns: [col('day', 'date'), col('meal', 'choice', { options: ['Breakfast', 'Lunch', 'Dinner'] }), col('dish', 'text')] },
  { slot: 'weights', access: 'write', columns: [col('day', 'date'), col('kg', 'number')] },
  { slot: 'notes', access: 'read', columns: [col('day', 'date'), col('title', 'text'), col('body', 'longtext')] },
];
const mk = (blocks, extra = {}, screen = {}) => ({ name: 'T', minVersion: '0.17.0', needs: clone(NEEDS), screens: [{ id: 'home', title: 'T', blocks, ...screen }], ...extra });
const errs = (blocks, extra, screen) => validateSpec(mk(blocks, extra, screen));
const ok = (blocks, extra, screen) => assert.deepEqual(errs(blocks, extra, screen), []);
const has = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected an error matching ${re}, got:\n${list.join('\n') || '(none)'}`);
const home = (spec) => screensOf(spec)[0];

// One valid use of every component (hero_number as a hero).
const C = {
  stat_tiles: { type: 'stat_tiles', items: [{ label: 'Jobs', value: { agg: 'count', of: 'jobs' } }, { label: 'Kg', unit: 'kg', value: { agg: 'latest', of: 'weights', col: 'kg' }, trend: { calc: 'trend', agg: 'avg', of: 'weights', col: 'kg', period: 'week' }, better: 'down' }] },
  quick_add: { type: 'quick_add', slot: 'weights', fields: ['kg', 'day'] },
  habit_grid: { type: 'habit_grid', slot: 'ticks', habit: 'habit', col: 'day' },
  ring_set: { type: 'ring_set', slot: 'cats', limit: 'cap', of: 'spends', col: 'amount' },
  week_planner: { type: 'week_planner', slot: 'meals', day: 'day', slotCol: 'meal' },
  month_calendar: { type: 'month_calendar', slot: 'meals', col: 'day', show: 'dish' },
  kanban: { type: 'kanban', slot: 'jobs', col: 'stage', title: 'company', subtitle: 'role' },
  goal_chart: { type: 'goal_chart', slot: 'weights', x: 'day', y: 'kg', goal: 85, by: '2026-12-01', unit: 'kg' },
  timeline: { type: 'timeline', slot: 'notes', col: 'day', title: 'title', subtitle: 'body' },
  top_bars: { type: 'top_bars', slot: 'jobs', group: 'stage', agg: 'count', title: 'By stage' },
};
const HERO = { type: 'hero_number', label: 'Left', format: 'currency', value: { calc: 'left', limit: { agg: 'sum', of: 'cats', col: 'cap' }, used: { agg: 'sum', of: 'spends', col: 'amount', range: { col: 'day', period: 'month' } } } };
// detail_header goes on a screen opened for a row.
const detailSpec = () => mk([{ type: 'list', slot: 'jobs', title: 'Jobs', cols: { title: 'company' }, sort: { col: 'company', dir: 'asc' }, open: 'job' }], {
  screens: [
    { id: 'home', title: 'T', blocks: [{ type: 'list', slot: 'jobs', title: 'Jobs', cols: { title: 'company' }, sort: { col: 'company', dir: 'asc' }, open: 'job' }] },
    { id: 'job', title: 'Job', blocks: [{ type: 'detail_header', slot: 'jobs', title: 'company', subtitle: 'role', badges: ['stage'] }] },
  ],
});

describe('components: the list', () => {
  test('every component in the spec that has its pieces built is here (photo_gallery waits for photos; insight is a base element)', () => {
    assert.deepEqual([...COMPONENT_TYPES].sort(), ['detail_header', 'goal_chart', 'habit_grid', 'hero_number', 'kanban', 'month_calendar', 'quick_add', 'ring_set', 'stat_tiles', 'timeline', 'top_bars', 'week_planner']);
  });
  test('each valid use validates, and its expansion has no component left and lints clean', () => {
    for (const [type, node] of Object.entries(C)) {
      const spec = mk([node]);
      assert.deepEqual(validateSpec(spec), [], type);
      const x = expandComponents(spec);
      assert.equal(hasComponents(x), false, type);
      assert.deepEqual(validateSpec(x), [], `${type} expanded`);
      assert.deepEqual(lintSpec(spec, { shapes: [] }).filter((m) => /grid has one child|ring has no goal|no "add"|no "move"|nav/.test(m)), [], type);
    }
    assert.deepEqual(validateSpec(mk([C.quick_add], {}, { header: 'hero', hero: HERO })), []);
    assert.deepEqual(validateSpec(detailSpec()), []);
  });
  test('components work inside containers and pager pages', () => {
    ok([{ type: 'section', title: 'S', children: [C.stat_tiles, C.quick_add] }]);
    ok([{ type: 'pager', pages: [{ label: 'A', children: [C.kanban] }, { label: 'B', children: [C.top_bars] }] }]);
  });
});

describe('components: stored form and expansion', () => {
  test('expandComponents is pure and shares the nodes it does not replace', () => {
    const note = { type: 'note', text: 'hi' };
    const spec = mk([note, C.stat_tiles]);
    const before = clone(spec);
    const x = expandComponents(spec);
    assert.deepEqual(spec, before, 'input untouched');
    assert.equal(x.screens[0].blocks[0], note, 'shared');
    assert.equal(x.screens[0].blocks[1].type, 'grid');
    const plain = mk([note]);
    assert.equal(expandComponents(plain), plain, 'same object without components');
  });
  test('screensOf (and so the renderer, blockAt and the walkers) sees the expansion; the stored spec keeps the component', () => {
    const spec = mk([C.kanban, C.quick_add]);
    assert.equal(spec.screens[0].blocks[0].type, 'kanban');
    assert.equal(home(spec).blocks[0].type, 'board');
    assert.equal(blockAt(spec, 'home.1').type, 'form');
    assert.equal(screensOf(spec), screensOf(spec), 'cached: the same objects on every call');
    assert.ok(allNodes(spec).some((x) => x.node.type === 'board'));
    assert.ok(!allNodes(spec).some((x) => x.node.type === 'kanban'));
    const plain = mk([{ type: 'note', text: 'x' }]);
    assert.equal(screensOf(plain), plain.screens, 'specs without components are untouched');
  });
  test('a v1 spec (top-level blocks) expands too', () => {
    const v1 = { name: 'T', minVersion: '0.17.0', needs: clone(NEEDS), blocks: [C.top_bars] };
    assert.deepEqual(validateSpec(v1), []);
    assert.equal(screensOf(v1)[0].blocks[0].type, 'chart');
  });
  test('needs minVersion 0.17.0; addMinVersion adds it; an older OneBase says "newer"', () => {
    const spec = mk([C.kanban], { minVersion: '0.16.0' });
    has(validateSpec(spec), /uses components, which need OneBase 0\.17\.0/);
    assert.equal(FEATURES_0_17[0].uses(spec), true);
    delete spec.minVersion;
    assert.equal(addMinVersion(spec).minVersion, '0.17.0');
    assert.deepEqual(validateSpec(addMinVersion(spec)), []);
    assert.equal(openProblem(mk([C.kanban])), null);
  });
  test('gallery, seed and showcase specs have no components and are untouched', () => {
    for (const s of [...CATALOG.map((c) => c.spec), ...GALLERY.map((g) => g.spec).filter(Boolean), ...showcases(NOW).map((x) => x.spec)]) {
      assert.equal(hasComponents(s), false, s.name);
      if (Array.isArray(s.screens)) assert.equal(screensOf(s), s.screens, s.name);
    }
  });
});

describe('components: their own messages', () => {
  test('unknown keys and slots', () => {
    has(errs([{ ...C.kanban, colour: 'red' }]), /block 1: kanban has no "colour" \(it takes slot, col, title, subtitle, empty\)/);
    has(errs([{ ...C.kanban, slot: 'nope' }]), /kanban "slot" must name a slot of this interface \(got "nope"\)/);
  });
  test('stat_tiles', () => {
    has(errs([{ type: 'stat_tiles', items: [C.stat_tiles.items[0]] }]), /stat_tiles needs items: 2 to 6 tiles/);
    has(errs([{ type: 'stat_tiles', items: [{ value: 1 }, { label: 'x', value: 2 }] }]), /stat_tiles item 1 needs a label/);
    has(errs([{ type: 'stat_tiles', items: [{ label: 'a' }, { label: 'x', value: 2 }] }]), /stat_tiles item 1 needs "value"/);
    has(errs([{ type: 'stat_tiles', items: [{ label: 'a', value: 1, size: 'xl' }, { label: 'x', value: 2 }] }]), /stat_tiles item 1 has no "size"/);
  });
  test('a problem the expansion still has is reported at the component, not at nodes the model never wrote', () => {
    const e = errs([{ type: 'stat_tiles', items: [{ label: 'a', value: { agg: 'sum', of: 'nope', col: 'x' } }, { label: 'b', value: 1 }] }]);
    has(e, /^Screen "home", block 1 \(stat_tiles\): item 1: .*"of" must name a slot.*Check the stat_tiles parameters\.$/);
    assert.ok(!e.some((m) => /› child/.test(m)), e.join('\n'));
  });
  test('hero_number: only as a hero', () => {
    has(errs([{ ...HERO }]), /hero_number goes in the screen's "hero" key/);
    has(errs([C.quick_add], {}, { header: 'compact', hero: HERO }), /hero_number needs "header": "hero"/);
    has(errs([C.quick_add], {}, { hero: { type: 'kanban', slot: 'jobs', col: 'stage', title: 'company' } }), /a hero holds one big figure; use hero_number/);
    const spec = mk([C.quick_add], {}, { hero: HERO });
    assert.deepEqual(validateSpec(spec), [], 'header defaults to hero');
    assert.equal(home(spec).header, 'hero');
    assert.equal(home(spec).hero.type, 'number');
    assert.equal(home(spec).hero.size, 'xl');
  });
  test('quick_add', () => {
    has(errs([{ type: 'quick_add', slot: 'weights', fields: [] }]), /quick_add needs fields: 1 to 3/);
    has(errs([{ type: 'quick_add', slot: 'weights', fields: ['kg', 'day', 'kg', 'day'] }]), /quick_add needs fields: 1 to 3/);
    has(errs([{ type: 'quick_add', slot: 'weights', fields: ['lbs'] }]), /quick_add field "lbs" is not a column of slot "weights"/);
    has(errs([{ type: 'quick_add', slot: 'spends', fields: ['cat'] }]), /quick_add field "cat" is a ref column/);
    has(errs([{ type: 'quick_add', slot: 'notes', fields: ['title'] }]), /slot "notes" needs "access": "write"/);
  });
  test('habit_grid', () => {
    has(errs([{ ...C.habit_grid, habit: 'day' }]), /habit_grid habit must be a choice column, "day" is date/);
    has(errs([{ ...C.habit_grid, col: 'habit' }]), /habit_grid col must be a date or datetime column/);
    has(errs([{ ...C.habit_grid, weeks: 2 }]), /weeks must be a whole number from 4 to 26/);
    const spec = mk([C.habit_grid]);
    spec.needs[0].columns[0].options = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    has(validateSpec(spec), /at most 8 habits/);
  });
  test('ring_set', () => {
    has(errs([{ ...C.ring_set, limit: 'name' }]), /ring_set limit must be a number column/);
    has(errs([{ ...C.ring_set, of: 'weights', col: 'kg' }]), /exactly one ref column in slot "weights" pointing to slot "cats" \(it has 0\)/);
    has(errs([{ ...C.ring_set, period: 'year' }]), /period must be "week" or "month"/);
  });
  test('week_planner, month_calendar, kanban', () => {
    has(errs([{ ...C.week_planner, slotCol: 'dish' }]), /week_planner slotCol must be a choice column/);
    has(errs([{ ...C.week_planner, day: 'dish' }]), /week_planner day must be a date or datetime or weekday column/);
    has(errs([{ ...C.month_calendar, col: 'meal' }]), /month_calendar col must be a date or datetime column/);
    has(errs([{ ...C.kanban, col: 'company' }]), /kanban col must be a choice column/);
    has(errs([{ type: 'kanban', slot: 'jobs', col: 'stage' }]), /kanban needs "title"/);
  });
  test('goal_chart, detail_header, timeline, top_bars', () => {
    has(errs([{ ...C.goal_chart, by: undefined }]), /goal_chart needs "by"/);
    has(errs([{ ...C.goal_chart, y: 'day' }]), /goal_chart y must be a number or duration column/);
    const d = detailSpec(); d.screens[1].blocks[0].badges = ['stage', 'nope'];
    has(validateSpec(d), /detail_header badge "nope" is not a column/);
    has(errs([{ ...C.timeline, limit: 99 }]), /timeline limit must be a whole number from 1 to 50/);
    has(errs([{ ...C.top_bars, agg: 'sum' }]), /top_bars needs "col"/);
    has(errs([{ ...C.top_bars, agg: 'median' }]), /top_bars agg must be one of/);
  });
  test('a component inside a template is refused with its own message', () => {
    has(errs([{ type: 'collection', slot: 'jobs', sort: { col: 'company', dir: 'asc' }, template: { type: 'stack', children: [C.top_bars] } }]), /top_bars is a screen-level component; it can't sit inside a template/);
  });
  test('componentErrors is empty for specs without components', () => {
    assert.deepEqual(componentErrors(mk([{ type: 'note', text: 'x' }])), []);
  });
});

describe('components: expansions', () => {
  const x = (node) => home(mk([node])).blocks[0];
  test('stat_tiles: a grid of card numbers, 3 columns for 3 or 6 tiles', () => {
    const g = x(C.stat_tiles);
    assert.equal(g.type, 'grid');
    assert.equal(g.columns, 2);
    assert.deepEqual(g.children.map((c) => [c.type, c.surface, c.label]), [['number', 'card', 'Jobs'], ['number', 'card', 'Kg']]);
    assert.equal(g.children[1].better, 'down');
    assert.equal(x({ type: 'stat_tiles', items: [1, 2, 3].map((v) => ({ label: `n${v}`, value: v })) }).columns, 3);
  });
  test('quick_add: a form with an Add button', () => {
    assert.deepEqual(x(C.quick_add), { type: 'form', slot: 'weights', submit: 'Add', fields: [{ col: 'kg' }, { col: 'day' }] });
    assert.equal(x({ ...C.quick_add, submit: 'Log', scope: 'open' }).scope, 'open');
  });
  test('habit_grid: a toggle matrix then a streak and a heatmap per habit', () => {
    const s = x(C.habit_grid);
    assert.equal(s.type, 'stack');
    const [mx, ...cards] = s.children;
    assert.deepEqual([mx.type, mx.add, mx.today, mx.nav, mx.x.by, mx.y.by], ['matrix', 'toggle', true, true, 'weekday', 'options']);
    assert.equal(cards.length, 3);
    const read = cards[0];
    assert.equal(read.children[0].children[1].value.calc, 'streak');
    assert.deepEqual(read.children[0].children[1].value.where, [{ col: 'habit', op: 'eq', value: 'Read' }]);
    assert.deepEqual(read.children[1].where, [{ col: 'habit', op: 'eq', value: 'Read' }]);
    assert.equal(read.children[1].weeks, 12);
  });
  test('ring_set: a grid collection of rings against $row limits with what is left this month', () => {
    const c = x({ ...C.ring_set, rowOpen: 'home' });
    assert.deepEqual([c.type, c.layout, c.columns], ['collection', 'grid', 2]);
    const [ring, name] = c.template.children;
    assert.equal(ring.goal, '$row.cap');
    assert.deepEqual(ring.value, { calc: 'sum', of: 'spends', col: 'amount', range: { col: 'day', period: 'month' } });
    assert.equal(name.text, '$row.name');
    // 0.18.0: the middle of the ring shows what is left (the same figure the old "Left" line showed), least left first.
    assert.deepEqual([ring.center.calc, ring.unit], ['left', 'left']);
    assert.deepEqual(ring.center.used, ring.value);
    assert.deepEqual([c.sort.by.calc, c.sort.dir], ['left', 'asc']);
    assert.equal(c.template.children.length, 2);
    assert.equal(c.template.open, 'home');
  });
  test('week_planner, month_calendar, kanban', () => {
    const m = x(C.week_planner);
    assert.deepEqual([m.type, m.add, m.nav, m.cell.text], ['matrix', true, true, '$row.dish']);
    const cal = x(C.month_calendar);
    assert.deepEqual([cal.type, cal.view, cal.mark, cal.add, cal.template.text], ['calendar', 'month', 'dot', true, '$row.dish']);
    const b = x(C.kanban);
    assert.deepEqual([b.type, b.col, b.move], ['board', 'stage', true]);
    const ro = mk([C.kanban]); ro.needs[1].access = 'read';
    assert.equal(home(ro).blocks[0].move, undefined, 'a read-only board does not move');
  });
  test('goal_chart: now, projection, and a goal line chart with a projection', () => {
    const s = x(C.goal_chart);
    const [tiles, chart] = s.children;
    assert.deepEqual(tiles.children.map((n) => n.value.agg || n.value.calc), ['latest', 'projection']);
    assert.deepEqual([chart.type, chart.kind, chart.goal, chart.projection, chart.by], ['chart', 'line', 85, true, '2026-12-01']);
  });
  test('detail_header, timeline, top_bars', () => {
    const d = screensOf(detailSpec())[1].blocks[0];
    assert.deepEqual([d.type, d.scope, d.limit, d.template.children[0].role], ['collection', 'row', 1, 'display']);
    assert.equal(d.template.children[2].children[0].value, '$row.stage');
    const t = x(C.timeline);
    assert.deepEqual([t.type, t.sort.dir, t.limit, t.template.type], ['collection', 'desc', 30, 'row']);
    assert.deepEqual(x(C.top_bars), { type: 'chart', slot: 'jobs', kind: 'bar', title: 'By stage', x: 'stage', groupBy: 'value', agg: 'count' });
  });
});

// ---- drawing against a real database ----
async function fresh(spec, rows = {}) {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  setNow(NOW);
  for (const n of spec.needs) {
    db.createTable(n.slot, n.columns);
    for (const r of rows[n.slot] || []) db.run(`INSERT INTO "${n.slot}" (${Object.keys(r).map((k) => `"${k}"`).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`, Object.values(r));
  }
  return { id: 't', spec, bindings: Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }])) };
}
const ROWS = {
  ticks: [{ habit: 'Read', day: '2026-06-17' }, { habit: 'Read', day: '2026-06-16' }, { habit: 'Walk', day: '2026-06-15' }],
  jobs: [{ company: 'Acme', role: 'Designer', stage: 'Applied', applied: '2026-06-10' }, { company: 'Brightly', role: 'Lead', stage: 'Interview', applied: '2026-06-01' }],
  cats: [{ name: 'Food', cap: 400 }, { name: 'Fun', cap: 100 }],
  spends: [{ cat: 1, amount: 120, day: '2026-06-03', note: 'Shop' }, { cat: 2, amount: 130, day: '2026-06-12', note: 'Gig' }],
  meals: [{ day: '2026-06-16', meal: 'Lunch', dish: 'Soup' }],
  weights: [{ day: '2026-05-01', kg: 92 }, { day: '2026-05-20', kg: 90.5 }, { day: '2026-06-10', kg: 89.6 }],
  notes: [{ day: '2026-06-14', title: 'A slow day', body: 'Read on the porch.' }],
};
describe('components: drawing', () => {
  const draw = async (spec, screen = 'home', opts = {}) => renderScreenParts(await fresh(spec, ROWS), screen, { now: NOW, ...opts });
  test('stat_tiles, hero_number and quick_add', async () => {
    const p = await draw(mk([C.stat_tiles, C.quick_add], {}, { hero: HERO }));
    assert.match(p.main, /tk-gridbox/);
    assert.match(p.main, /Jobs/);
    assert.match(p.main, /class="card form/);
    assert.match(p.hero, /Left/);
    assert.match(p.hero, /250/); // 500 of limits less 250 spent this month
  });
  test('quick_add saves a row through the expanded form', async () => {
    const iface = await fresh(mk([C.quick_add]), {});
    const fd = new FormData(); fd.set('kg', '88.4'); fd.set('day', '2026-06-17');
    submitForm(iface, 'home.0', fd);
    assert.deepEqual(db.query('SELECT kg, day FROM weights'), [{ kg: 88.4, day: '2026-06-17' }]);
  });
  test('habit_grid draws the matrix, a streak per habit and heatmaps; a tap ticks today', async () => {
    const spec = mk([C.habit_grid]);
    const iface = await fresh(spec, ROWS);
    const html = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(html, /tk-mx-grid/);
    assert.equal((html.match(/tk-heat-grid/g) || []).length, 3);
    assert.match(html, /Streak/);
    assert.match(html, /home\.0\/0/, 'the matrix keeps an address inside the expansion');
    const r = matrixTap(iface, 'home.0/0', 0, 2, { now: NOW }); // Monday x Water
    assert.equal(r.op, 'added');
    assert.deepEqual(db.query("SELECT habit, day FROM ticks WHERE habit = 'Water'"), [{ habit: 'Water', day: '2026-06-15' }]);
    assert.equal(matrixTap(iface, 'home.0/0', 0, 2, { now: NOW }).op, 'remove', 'a second tap offers to remove it');
  });
  test('ring_set draws a ring per category with what is left', async () => {
    const html = (await draw(mk([C.ring_set]))).main;
    assert.match(html, /Food/);
    assert.match(html, /Fun/);
    assert.match(html, /tk-ring/);
    assert.match(html, /280/); // Food: 400 - 120 left
  });
  test('week_planner, month_calendar, kanban, top_bars, timeline, goal_chart', async () => {
    const html = (await draw(mk([C.week_planner, C.month_calendar, C.kanban, C.top_bars, C.timeline, C.goal_chart]))).main;
    assert.match(html, /tk-mx-grid/);
    assert.match(html, /Soup/);
    assert.match(html, /tk-cal-grid/);
    assert.match(html, /tk-board-cols/);
    assert.match(html, /Brightly/);
    assert.match(html, /By stage/);
    assert.match(html, /A slow day/);
    assert.match(html, /chart-goal/);
  });
  test('detail_header draws the row the screen was opened for', async () => {
    const spec = detailSpec();
    const iface = await fresh(spec, ROWS);
    const html = renderScreenParts(iface, 'job', { now: NOW, row: 2 }).main;
    assert.match(html, /Brightly/);
    assert.match(html, /Interview/);
    assert.doesNotMatch(html, /Acme/);
  });
});
