// OneBase 0.18.0 stage 2: the requirement checks (js/lint.js lintRequirements, requirementReport) and the toolkit tiers by
// model (js/spec.js validateSpec { tier }, js/agent.js tierOfModel). Spec: docs/build-instructions.md. No network: fetch is
// replaced where askModel runs.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lintRequirements, requirementReport, requirementErrors, REQUIREMENT_SEVERITY, homeHeight, PHONE_SCREEN_PX } from '../../js/lint.js';
import { validateSpec, tierErrors, SIMPLE_PIECES, ADVANCED_PIECES } from '../../js/spec.js';
import { askModel, setKey, setModel, tierOfModel, SYSTEM } from '../../js/agent.js';
import { guardEdit } from '../../js/edit-guard.js';
import { EXAMPLES } from '../../js/examples.js';
import { GALLERY } from '../../js/gallery.js';
import { trainingLog } from '../../js/seed.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const clone = (o) => JSON.parse(JSON.stringify(o));
const ids = (spec) => lintRequirements(spec).map((f) => f.id);
const has = (spec, id) => ids(spec).includes(id);

// A small app that meets every checkable requirement: weigh-ins added from home, listed with edit (delete access), a
// history tab and a chart tab.
const good = () => ({
  name: 'Weight', minVersion: '0.17.0',
  needs: [{ slot: 'weighins', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'kg', kind: 'number' }] }],
  tabs: [{ screen: 'home', label: 'Today', icon: '⚖️' }, { screen: 'history', label: 'History', icon: '🕘' }, { screen: 'trend', label: 'Trend', icon: '📈' }],
  screens: [
    { id: 'home', title: 'Weight', header: 'hero', hero: { type: 'hero_number', label: 'Now', unit: 'kg', value: { agg: 'latest', of: 'weighins', col: 'kg' } }, blocks: [
      { type: 'quick_add', slot: 'weighins', fields: ['kg'], submit: 'Log weight' },
      { type: 'list', slot: 'weighins', title: 'Recent', cols: { title: 'day', value: 'kg' }, sort: { col: 'day', dir: 'desc' }, limit: 5, edit: true },
    ] },
    { id: 'history', title: 'History', blocks: [{ type: 'filter', slot: 'weighins', col: 'day', periods: ['month', 'all'] }, { type: 'list', slot: 'weighins', cols: { title: 'day', value: 'kg' }, sort: { col: 'day', dir: 'desc' }, limit: 50, edit: true }] },
    { id: 'trend', title: 'Trend', blocks: [{ type: 'chart', slot: 'weighins', kind: 'line', x: 'day', y: 'kg' }] },
  ],
});

describe('requirement checks: a good app passes every one', () => {
  test('the good app validates and has no findings', () => {
    assert.deepEqual(validateSpec(good()), []);
    assert.deepEqual(lintRequirements(good()), []);
  });
  test('every finding id has a severity, error or warn', () => {
    for (const [id, sev] of Object.entries(REQUIREMENT_SEVERITY)) assert.ok(['error', 'warn'].includes(sev), id);
  });
  test('a spec without needs gives nothing', () => assert.deepEqual(lintRequirements({ name: 'x' }), []));
});

describe('R2: one main action, one tap from home', () => {
  test('fail: an app that writes has nothing to tap on home', () => {
    const s = good();
    s.screens[0].blocks = [s.screens[0].blocks[1]];
    const f = lintRequirements(s).find((x) => x.id === 'req2_main_action');
    assert.ok(f);
    assert.equal(f.severity, 'error');
    assert.equal(f.req, 2);
  });
  test('pass: a primary button, a button to an add sheet, or a tab to a form page', () => {
    const s = good();
    s.screens.push({ id: 'add', present: 'sheet', blocks: [{ type: 'form', slot: 'weighins', fields: [{ col: 'day' }, { col: 'kg' }] }] });
    s.screens[0].blocks = [{ type: 'button', label: 'Log', to: 'add', style: 'secondary' }, s.screens[0].blocks[1]];
    assert.ok(!has(s, 'req2_main_action'));
    const t = clone(s);
    t.screens[0].blocks = [t.screens[0].blocks[1]];
    t.tabs.push({ screen: 'add', label: 'Add', icon: '➕' });
    assert.ok(!has(t, 'req2_main_action'));
  });
  test('pass: a tick in a row on home (toggle) or a matrix that adds', () => {
    const s = { name: 'Ticks', needs: [{ slot: 't', access: 'write', columns: [{ key: 'what', kind: 'choice', options: ['A', 'B'] }, { key: 'day', kind: 'date' }] }],
      screens: [{ id: 'home', blocks: [{ type: 'habit_grid', slot: 't', habit: 'what', col: 'day' }] }], minVersion: '0.17.0' };
    assert.ok(!has(s, 'req2_main_action'));
  });
  test('n/a: a read-only dashboard', () => {
    const d = EXAMPLES.find((e) => e.id === 'dashboard').spec;
    assert.ok(!has(d, 'req2_main_action'));
    assert.equal(requirementReport(d).find((r) => r.req === 2).status, 'na');
  });
});

describe('R3: full loop for every table the app writes', () => {
  test('fail: rows are added but never listed (error)', () => {
    const s = good();
    s.screens[0].blocks = [s.screens[0].blocks[0]];
    s.screens[1].blocks = [{ type: 'chart', slot: 'weighins', kind: 'line', x: 'day', y: 'kg' }];
    const f = lintRequirements(s);
    assert.equal(f.find((x) => x.id === 'req3_seen').severity, 'error');
    assert.equal(f.find((x) => x.id === 'req3_edit').severity, 'error'); // 0.18.0 stage 3: promoted from a warning
  });
  test('fail: nothing adds a row (error), unless the app only changes rows in place (warn)', () => {
    const s = good();
    s.screens[0].blocks = [s.screens[0].blocks[1]];
    assert.equal(lintRequirements(s).find((x) => x.id === 'req3_add').severity, 'error');
    const t = { name: 'Plants', needs: [{ slot: 'p', access: 'write', columns: [{ key: 'name', kind: 'text' }, { key: 'watered', kind: 'datetime' }] }],
      screens: [{ id: 'home', blocks: [{ type: 'collection', slot: 'p', empty: 'No plants', template: { type: 'card', children: [{ type: 'action', label: 'Watered', op: 'stamp', target: 'row', cols: ['watered'] }] } }] }] };
    assert.ok(has(t, 'req3_add_soft') && !has(t, 'req3_add'));
  });
  test('delete: write access names the fix (delete access) and the access levels', () => {
    const s = good();
    s.needs[0].access = 'write';
    const f = lintRequirements(s).find((x) => x.id === 'req3_delete');
    assert.ok(f);
    assert.equal(f.severity, 'warn');
    assert.match(f.message, /"access": "write", which adds and edits but can't delete/);
    assert.match(f.message, /Use "access": "delete"/);
    assert.match(f.message, /"read" only shows rows; "write" adds and edits them .*"delete" also deletes them/);
  });
  test('pass: a delete action on the rows, or a toggle matrix (a tap adds or removes a tick)', () => {
    const s = good(); // no edit lists: the rows are deleted by an action on each card
    s.screens[0].blocks = [s.screens[0].blocks[0]];
    s.screens[1].blocks = [{ type: 'collection', slot: 'weighins', empty: 'None yet', template: { type: 'card', children: [{ type: 'action', label: 'Remove', op: 'delete', target: 'row' }] } }];
    assert.ok(!has(s, 'req3_delete'));
    const h = EXAMPLES.find((e) => e.id === 'habits').spec;
    assert.deepEqual(ids(h), []);
  });
  test('edit counts board moves and in-place actions (update, stamp, toggle, stepper)', () => {
    const b = EXAMPLES.find((e) => e.id === 'board').spec;
    assert.ok(!has(b, 'req3_edit'));
  });
});

describe('R4: never lost', () => {
  test('fail: a screen nothing leads to (error)', () => {
    const s = good();
    s.screens.push({ id: 'orphan', blocks: [{ type: 'note', text: 'Hi' }] });
    const f = lintRequirements(s).find((x) => x.id === 'req4_unreachable');
    assert.equal(f.severity, 'error');
    assert.match(f.message, /"orphan"/);
  });
  test('fail: two destinations from home buttons and no tabs (error); pass with tabs', () => {
    const s = good();
    delete s.tabs;
    s.screens[0].blocks.push({ type: 'button', label: 'History', to: 'history', style: 'link' }, { type: 'button', label: 'Trend', to: 'trend', style: 'link' });
    assert.equal(lintRequirements(s).find((x) => x.id === 'req4_nav').severity, 'error');
    s.tabs = good().tabs;
    assert.ok(!has(s, 'req4_nav'));
  });
  test('pass: row detail screens, sheets and add pages are not destinations', () => {
    // 0.18.0 stage 3: the budget example has tabs now; without them and their screens it keeps a row detail (the envelope
    // opens from a ring) and a sheet, neither of which needs tabs.
    const j = clone(EXAMPLES.find((e) => e.id === 'budget').spec);
    delete j.tabs;
    j.screens = j.screens.filter((x) => !['spends', 'limits'].includes(x.id));
    assert.deepEqual(j.screens.map((x) => x.id), ['home', 'envelope', 'new']);
    assert.ok(!has(j, 'req4_nav') && !has(j, 'req4_unreachable'));
  });
  test('n/a for one screen', () => assert.equal(requirementReport({ ...good(), screens: [good().screens[0]], tabs: undefined }).find((r) => r.req === 4).status, 'na'));
});

describe('R6: a useful first open', () => {
  test('warn: a collection on home with only the default empty text; pass with "empty"', () => {
    const s = good();
    s.screens[0].blocks[1] = { type: 'collection', slot: 'weighins', limit: 5, template: { type: 'line', children: [] } };
    const f = lintRequirements(s).find((x) => x.id === 'req6_empty');
    assert.equal(f.severity, 'warn');
    s.screens[0].blocks[1].empty = 'No weigh-ins yet. Log one above.';
    assert.ok(!has(s, 'req6_empty'));
  });
  test('pass: a list always has its own empty line (the renderer draws "Nothing here yet")', () => assert.ok(!has(good(), 'req6_empty')));
});

describe('R7: fast entry, the date filled by default', () => {
  const app = (fields, stamp) => { const s = good(); s.screens[0].blocks[0] = { type: 'form', slot: 'weighins', fields, ...(stamp ? { stamp } : {}) }; return s; };
  test('fail: a form leaves out the only date and the app counts by it (error)', () => {
    const f = lintRequirements(app([{ col: 'kg' }])).find((x) => x.id === 'req7_date_default');
    assert.equal(f.severity, 'error');
    assert.match(f.message, /"stamp": \["day"\]/);
  });
  test('pass: the date in the fields (it starts at today), a stamp, or a quick_add (stamps it)', () => {
    assert.ok(!has(app([{ col: 'day' }, { col: 'kg' }]), 'req7_date_default'));
    assert.ok(!has(app([{ col: 'kg' }], ['day']), 'req7_date_default'));
    assert.ok(!has(good(), 'req7_date_default'));
  });
  test('warn only when nothing counts by the date (it only sorts or shows)', () => {
    const s = app([{ col: 'kg' }]);
    s.screens[1].blocks = [s.screens[1].blocks[1]]; // the history list only sorts by the date
    s.screens[2].blocks = [{ type: 'note', text: 'Soon' }];
    s.screens[0].hero.value = { agg: 'max', of: 'weighins', col: 'kg' };
    assert.deepEqual(ids(s).filter((i) => i.startsWith('req7')), ['req7_no_date']);
  });
  test('flow start and end columns and columns stamped by an action are not the entry date', () => {
    assert.ok(!ids(trainingLog).some((i) => i.startsWith('req7')));
  });
});

describe('R9: numbers with a unit and a period', () => {
  const fig = (n) => { const s = good(); s.screens[0].blocks.push(n); return lintRequirements(s).map((f) => f.id).filter((i) => i.startsWith('req9')); };
  test('warn: a sum of a plain number column with no unit', () => {
    assert.deepEqual(fig({ type: 'number', label: 'Average', value: { agg: 'avg', of: 'weighins', col: 'weight' } }), []); // unknown column: no guess
    assert.deepEqual(fig({ type: 'number', label: 'Average', value: { agg: 'avg', of: 'weighins', col: 'kg' } }), ['req9_unit']);
    assert.equal(REQUIREMENT_SEVERITY.req9_unit, 'warn');
  });
  test('pass: a unit, a format, a count, a day calc, or the column named in the label', () => {
    assert.deepEqual(fig({ type: 'number', label: 'Average', unit: 'kg', value: { agg: 'avg', of: 'weighins', col: 'kg' } }), []);
    assert.deepEqual(fig({ type: 'number', label: 'Average kg', value: { agg: 'avg', of: 'weighins', col: 'kg' } }), []);
    assert.deepEqual(fig({ type: 'number', label: 'Weigh-ins', value: { agg: 'count', of: 'weighins' } }), []);
    assert.deepEqual(fig({ type: 'number', label: 'Streak', value: { calc: 'streak', of: 'weighins', col: 'day' } }), []);
  });
  test('warn: a figure over a period whose label does not say which; pass when it does', () => {
    assert.deepEqual(fig({ type: 'number', label: 'Weigh-ins', value: { agg: 'count', of: 'weighins', range: { col: 'day', period: 'week' } } }), ['req9_period']);
    assert.deepEqual(fig({ type: 'number', label: 'Weigh-ins this week', value: { agg: 'count', of: 'weighins', range: { col: 'day', period: 'week' } } }), []);
    assert.deepEqual(fig({ type: 'stats', slot: 'weighins', title: 'This month', range: { col: 'day', period: 'month' }, items: [{ label: 'Weigh-ins', agg: 'count' }] }), []);
  });
});

describe('R11: say each thing once, do each thing one way', () => {
  test('fail: the same figure twice on home (error)', () => {
    const s = good();
    s.screens[0].blocks.push({ type: 'number', label: 'Current', unit: 'kg', value: { agg: 'latest', of: 'weighins', col: 'kg' } });
    const f = lintRequirements(s).find((x) => x.id === 'req11_same_figure');
    assert.equal(f.severity, 'error');
    assert.match(f.message, /"Now" and "Current"/);
  });
  test('pass: different filters or ranges are different figures', () => {
    const s = good();
    s.screens[0].blocks.push({ type: 'number', label: 'Lowest this month', unit: 'kg', value: { agg: 'min', of: 'weighins', col: 'kg', range: { col: 'day', period: 'month' } } });
    assert.ok(!has(s, 'req11_same_figure'));
  });
  test('fail: two ways to add the same table on home (error); a grid plus a button is a warning', () => {
    const s = good();
    s.screens.push({ id: 'add', present: 'sheet', blocks: [{ type: 'form', slot: 'weighins', fields: [{ col: 'day' }, { col: 'kg' }] }] });
    s.screens[0].blocks.push({ type: 'button', label: 'Add', to: 'add', style: 'secondary' });
    assert.equal(lintRequirements(s).find((x) => x.id === 'req11_add_paths').severity, 'error');
    const w = EXAMPLES.find((e) => e.id === 'week').spec;
    const t = clone(w);
    t.screens.push({ id: 'add', present: 'sheet', blocks: [{ type: 'form', slot: 'activities', fields: [{ col: 'what' }, { col: 'kid' }, { col: 'dow' }, { col: 'at' }] }] });
    t.screens[0].blocks.push({ type: 'button', label: 'Add activity', to: 'add', style: 'primary' });
    assert.deepEqual(ids(t).filter((i) => i.startsWith('req11')), ['req11_add_paths_grid']);
  });
});

describe('R12: home neither half empty nor many screens long', () => {
  test('fail: home holds only a button (error)', () => {
    const s = good();
    s.screens.push({ id: 'add', present: 'sheet', blocks: [{ type: 'form', slot: 'weighins', fields: [{ col: 'day' }, { col: 'kg' }] }] });
    s.screens[0] = { id: 'home', title: 'Weight', blocks: [{ type: 'button', label: 'Add', to: 'add', style: 'primary' }] };
    assert.equal(lintRequirements(s).find((x) => x.id === 'req12_short').severity, 'error');
  });
  test('warn: home more than three phone screens long', () => {
    const s = good();
    for (let i = 0; i < 4; i += 1) s.screens[0].blocks.push({ type: 'chart', slot: 'weighins', kind: 'line', x: 'day', y: 'kg', title: `Chart ${i}` });
    assert.ok(homeHeight(s).total > 3 * PHONE_SCREEN_PX);
    assert.equal(lintRequirements(s).find((x) => x.id === 'req12_long').severity, 'warn');
  });
  test('pass: one rich block (a habit grid) is not half empty', () => assert.ok(!has(EXAMPLES.find((e) => e.id === 'habits').spec, 'req12_short')));
});

describe('requirementReport: the shape the eval reads', () => {
  test('one entry per checked requirement, with status and findings', () => {
    const r = requirementReport(good());
    assert.deepEqual(r.map((x) => x.req), [2, 3, 4, 6, 7, 9, 11, 12]);
    for (const x of r) {
      assert.ok(['pass', 'fail', 'na'].includes(x.status));
      assert.equal(typeof x.title, 'string');
      assert.deepEqual(x.findings, []);
    }
    assert.ok(r.every((x) => x.status === 'pass'));
  });
  test('a warning fails the requirement in the report (severity only decides the repair)', () => {
    const s = good();
    s.needs[0].access = 'write';
    const r3 = requirementReport(s).find((x) => x.req === 3);
    assert.equal(r3.status, 'fail');
    assert.equal(r3.findings[0].severity, 'warn');
    assert.deepEqual(requirementErrors(s), []);
  });
});

// False positives make repairs worse: no saved good app may get a requirement error. The after-specs are the review's bad
// builds, so two errors there are expected (docs/toolkit-v2/after-review.md: budget income never listed, weight shown twice).
describe('no requirement errors on saved good apps', () => {
  const dir = (d) => readdirSync(path.join(ROOT, 'docs/toolkit-v2', d)).map((f) => [`${d}/${f}`, JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2', d, f), 'utf8')).spec]).filter(([, s]) => s);
  // 0.18.0 stage 3: req3_edit is an error. One baseline app misses it for real: habit-squares keeps its habits in a table
  // that no screen lets you fix (a habit's name or colour can only change by a chat edit).
  test('baseline-specs: none, except habit-squares\' habits that can\'t be fixed (req3_edit)', () => {
    for (const [n, s] of dir('baseline-specs')) {
      const want = n.endsWith('habit-squares.json') ? ['req3_edit'] : [];
      assert.deepEqual(lintRequirements(s).filter((f) => f.severity === 'error').map((f) => f.id), want, n);
    }
  });
  test('js/examples.js', () => { for (const e of EXAMPLES) assert.deepEqual(requirementErrors(e.spec), [], e.id); });
  test('the gallery and the Training Log', () => {
    for (const g of GALLERY) if (g && g.spec) assert.deepEqual(requirementErrors(g.spec), [], g.id || g.spec.name);
    assert.deepEqual(requirementErrors(trainingLog), []);
  });
  test('after-specs: the two errors the review found, and since stage 3 the tables that can\'t be fixed (req3_edit)', () => {
    const errs = dir('after-specs').flatMap(([n, s]) => lintRequirements(s).filter((f) => f.severity === 'error').map((f) => `${n}:${f.id}`));
    assert.deepEqual(errs.sort(), ['after-specs/budget-left.json:req3_edit', 'after-specs/budget-left.json:req3_edit', 'after-specs/budget-left.json:req3_seen',
      'after-specs/meal-week.json:req3_edit', 'after-specs/timetable.json:req3_edit', 'after-specs/weight-goal.json:req11_same_figure']);
  });
});

// ---------- tiers ----------
describe('toolkit tiers by model', () => {
  const withBlocks = (blocks, hero) => ({ name: 'T', minVersion: '0.17.0', needs: [{ slot: 'x', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'n', kind: 'number' }, { key: 'what', kind: 'choice', options: ['A', 'B'] }] }],
    screens: [{ id: 'home', title: 'T', ...(hero ? { header: 'hero', hero } : {}), blocks }] });
  const stack = { type: 'stack', children: [{ type: 'text', text: 'Hi' }, { type: 'number', label: 'N', unit: 'n', value: { agg: 'sum', of: 'x', col: 'n' } }] };
  const heat = { type: 'heatmap', of: 'x', col: 'day', weeks: 12 };
  test('the model id maps to its tier', () => {
    assert.equal(tierOfModel('claude-haiku-5-5'), 'haiku');
    assert.equal(tierOfModel('claude-sonnet-5-5'), 'sonnet');
    assert.equal(tierOfModel('claude-opus-5-5'), 'opus');
    assert.equal(tierOfModel('fable'), 'opus');
    assert.equal(tierOfModel('something-else'), null);
    assert.equal(tierOfModel(null), null);
  });
  test('without a tier everything is allowed (saved apps, the renderer, imports)', () => {
    assert.deepEqual(validateSpec(withBlocks([stack, heat])), []);
    for (const e of EXAMPLES) assert.deepEqual(validateSpec(e.spec), [], e.id);
  });
  test('Haiku: original blocks and prebuilt components only', () => {
    assert.deepEqual(validateSpec(withBlocks([{ type: 'habit_grid', slot: 'x', habit: 'what', col: 'day' }, { type: 'stat_tiles', items: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }] }]), { tier: 'haiku' }), []);
    const errs = validateSpec(withBlocks([stack]), { tier: 'haiku' });
    assert.equal(errs.length, 3); // stack, text, number
    assert.match(errs[0], /Screen "home", block 1: "stack" is not in the toolkit for Haiku\. Use only the original blocks \(form, stats, chart, list, note, button, filter, search, calculator\);.*prebuilt components \(stat_tiles,/);
    assert.ok(!/simple pieces/.test(errs[0]));
    assert.match(errs[1], /hero_number/);
    assert.match(validateSpec(withBlocks([{ type: 'note', text: 'Hi' }], { type: 'number', label: 'N', value: 1 }), { tier: 'haiku' })[0], /hero: "number" is not in the toolkit/);
  });
  test('Sonnet: + simple base pieces; advanced pieces refused with the allowed list', () => {
    assert.deepEqual(validateSpec(withBlocks([stack]), { tier: 'sonnet' }), []);
    const errs = validateSpec(withBlocks([{ type: 'section', title: 'Days', children: [heat] }]), { tier: 'sonnet' });
    assert.equal(errs.length, 1);
    assert.match(errs[0], /"heatmap" is not in the toolkit for Sonnet\. .*the simple pieces \(stack, row, grid, section, scroller, text, number, badge, icon, ring, divider, spacer\)/);
  });
  test('Opus: everything', () => {
    assert.deepEqual(validateSpec(withBlocks([stack, heat]), { tier: 'opus' }), []);
    for (const e of EXAMPLES) assert.deepEqual(validateSpec(e.spec, { tier: 'opus' }), [], e.id);
  });
  test('pieces inside templates, pager pages and section actions are checked too', () => {
    const d = EXAMPLES.find((e) => e.id === 'dashboard').spec;
    assert.deepEqual(tierErrors(d, 'sonnet').map((m) => /: "(\w+)" is not/.exec(m)[1]).sort(), ['heatmap', 'pager', 'sparkline']);
    const j = EXAMPLES.find((e) => e.id === 'journal').spec;
    assert.ok(tierErrors(j, 'sonnet').some((m) => /"backlinks"/.test(m))); // inside a collection template
  });
  test('an edit may keep the pieces the app already had', () => {
    assert.deepEqual(validateSpec(withBlocks([stack, heat]), { tier: 'haiku', keep: ['stack', 'text', 'number', 'heatmap'] }), []);
  });
  test('the tier lists match docs/build-instructions.md', () => {
    assert.deepEqual(SIMPLE_PIECES, ['stack', 'row', 'grid', 'section', 'scroller', 'text', 'number', 'badge', 'icon', 'ring', 'divider', 'spacer']);
    assert.deepEqual(ADVANCED_PIECES, ['pager', 'insight', 'matrix', 'board', 'calendar', 'heatmap', 'sparkline', 'backlinks']);
  });
});

// ---------- the builder: tier errors and requirement errors go back for repair ----------
describe('builder: tiers and requirements in the repair loop', () => {
  const realFetch = globalThis.fetch;
  let calls;
  beforeEach(() => { calls = []; localStorage.clear(); setKey('sk-ant-test-0000'); });
  afterEach(() => { globalThis.fetch = realFetch; setKey(''); localStorage.clear(); });
  const reply = (text) => new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const fenced = (spec) => `Here.\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;
  const mock = (...rs) => { globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return rs[Math.min(calls.length, rs.length) - 1].clone(); }; };
  const ask = (extra = {}) => askModel({ chat: [{ role: 'user', text: 'track my weight' }], schema: [], ...extra });
  const withHeat = () => { const s = good(); s.screens[2].blocks.push({ type: 'heatmap', of: 'weighins', col: 'day', weeks: 12 }); return s; };

  test('Sonnet: an advanced piece is a validation error that goes back for repair', async () => {
    setModel('claude-sonnet-5-5');
    mock(reply(fenced(withHeat())), reply(fenced(good())));
    const out = await ask();
    assert.equal(calls.length, 2);
    assert.match(calls[1].messages.at(-1).content, /rejected by the validator:\n- Screen "trend", block 2: "heatmap" is not in the toolkit for Sonnet/);
    assert.deepEqual(out.spec, good());
  });
  test('Opus (own key): the same spec is accepted with no repair', async () => {
    setModel('claude-opus-5-5');
    mock(reply(fenced(withHeat())));
    const out = await ask();
    assert.equal(calls.length, 1);
    assert.deepEqual(out.spec, withHeat());
  });
  test('an edit keeps the pieces the app had: a Sonnet edit of an app with a heatmap is not refused', async () => {
    setModel('claude-sonnet-5-5');
    mock(reply(fenced(withHeat())));
    const out = await ask({ currentSpec: withHeat() });
    assert.equal(calls.length, 1);
    assert.ok(out.spec);
  });
  test('a requirement error goes back like a lint problem; one repair, then the spec is kept', async () => {
    setModel('claude-sonnet-5-5');
    const twice = good();
    twice.screens[0].blocks.push({ type: 'number', label: 'Current', unit: 'kg', value: { agg: 'latest', of: 'weighins', col: 'kg' } });
    mock(reply(fenced(twice)));
    const out = await ask();
    assert.equal(calls.length, 2, 'one repair for quality problems');
    assert.match(calls[1].messages.at(-1).content, /Quality problems to fix:[\s\S]*same figure twice/);
    assert.deepEqual(out.spec, twice);
  });
  test('requirement warnings never cause a repair', async () => {
    setModel('claude-sonnet-5-5');
    const w = good();
    w.needs[0].access = 'write';
    assert.ok(lintRequirements(w).some((f) => f.severity === 'warn'));
    mock(reply(fenced(w)));
    await ask();
    assert.equal(calls.length, 1);
  });
  test('an edit is held only to requirement errors it adds', async () => {
    setModel('claude-sonnet-5-5');
    const twice = good();
    twice.screens[0].blocks.push({ type: 'number', label: 'Current', unit: 'kg', value: { agg: 'latest', of: 'weighins', col: 'kg' } });
    mock(reply(fenced(twice)));
    await ask({ currentSpec: twice });
    assert.equal(calls.length, 1);
  });
  test('the edit guard (free Haiku edits) refuses a new out-of-tier piece and a new requirement error', () => {
    assert.match(guardEdit(good(), withHeat(), { tier: 'haiku' })[0], /invalid: .*"stack"|invalid: .*not in the toolkit for Haiku/);
    assert.deepEqual(guardEdit(withHeat(), withHeat(), { tier: 'haiku', keep: ['heatmap', 'stack', 'text', 'number'] }), []);
    const twice = good();
    twice.screens[0].blocks.push({ type: 'number', label: 'Current', unit: 'kg', value: { agg: 'latest', of: 'weighins', col: 'kg' } });
    assert.ok(guardEdit(good(), twice).some((p) => /^requirement: .*same figure twice/.test(p)));
  });
  test('the builder SYSTEM prompt does not change in stage 2', () => {
    assert.doesNotMatch(SYSTEM, /req\d|requirementReport|tierOfModel/);
  });
});
