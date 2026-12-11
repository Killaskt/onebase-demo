// Toolkit v2 PR C (0.16.0): the pager, start with copy, insight and open another app. Validator, lint, pure maths and
// drawing against a real sql.js database.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreenParts, setNow, runNodeAction, undoStartCopy, startFlow } from '../../js/render.js';
import { pagerIndex } from '../../js/render-toolkit.js';
import { insightText, insightPlan } from '../../js/render-insight.js';
import { openAppChoice, noAppText } from '../../js/open-app.js';
import { kidsOf, INSIGHT_MIN_PAIRS } from '../../js/toolkit.js';
import { validateSpec, FEATURES_0_16, isPagerSpec, allNodes, walkNodes, countNodes, nodeAt, blockAt, screenNodes } from '../../js/spec.js';
import { lintSpec, addMinVersion } from '../../js/lint.js';
import { showcases } from '../fixtures/toolkit-showcase.mjs';

const NOW = new Date(2026, 5, 17, 10); // Wed 17 Jun 2026
async function fresh() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  setNow(NOW);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const NEEDS = [
  { slot: 'weights', access: 'write', columns: [col('day', 'date'), col('kg', 'number')] },
  { slot: 'cups', access: 'write', columns: [col('day', 'date'), col('n', 'number'), col('note', 'text', { optional: true })] },
  { slot: 'tags', access: 'write', columns: [col('name', 'text')] },
];
const mk = (blocks, extra = {}) => ({ name: 'T', minVersion: '0.16.0', needs: clone(NEEDS), screens: [{ id: 'home', title: 'T', blocks }], ...extra });
const errs = (blocks, extra) => validateSpec(mk(blocks, extra));
const ok = (blocks, extra) => assert.deepEqual(errs(blocks, extra), []);
const has = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected an error matching ${re}, got:\n${list.join('\n') || '(none)'}`);
const T = (text) => ({ type: 'text', text });
const page = (label, ...children) => ({ label, children: children.length ? children : [T(label)] });
const pager = (...pages) => ({ type: 'pager', pages });
const side = (of, extra = {}) => ({ of, date: 'day', col: of === 'weights' ? 'kg' : 'n', agg: 'avg', ...extra });
const insight = (extra = {}) => ({ type: 'insight', a: side('cups', { agg: 'sum' }), b: side('weights'), ...extra });

describe('pager: validator', () => {
  test('two to six pages with a label and children', () => {
    ok([pager(page('One'), page('Two'))]);
    ok([pager(...['a', 'b', 'c', 'd', 'e', 'f'].map((l) => page(l)))]);
    ok([{ type: 'stack', children: [pager(page('One', T('x'), T('y')), page('Two'))] }]);
  });
  test('counts, labels and page keys have their own messages', () => {
    has(errs([pager(page('One'))]), /a pager needs pages: a list of 2 to 6 pages/);
    has(errs([pager(...Array.from({ length: 7 }, (_, i) => page(`p${i}`)))]), /a pager needs pages: a list of 2 to 6 pages/);
    has(errs([{ type: 'pager' }]), /a pager needs pages/);
    has(errs([pager({ label: '', children: [T('x')] }, page('Two'))]), /page 1: a page needs a label/);
    has(errs([pager({ label: 'x'.repeat(25), children: [T('x')] }, page('Two'))]), /page 1: a page needs a label \(1 to 24/);
    has(errs([pager({ label: 'One', children: [] }, page('Two'))]), /page 1: a page needs children/);
    has(errs([pager({ label: 'One', children: [T('x')], extra: 1 }, page('Two'))]), /page 1: a page has no "extra"/);
    has(errs([pager('nope', page('Two'))]), /page 1: a page must be/);
    has(errs([{ ...pager(page('a'), page('b')), children: [T('x')] }]), /a pager has no "children"/);
  });
  test('errors inside a page name the page and the child', () => {
    has(errs([pager(page('One', { type: 'number', value: { agg: 'sum', of: 'nope', col: 'x' } }), page('Two'))]), /block 1 › page 1 › child 1/);
  });
  test('nesting counts toward the 4-level container limit', () => {
    const deep = pager(page('a', { type: 'stack', children: [{ type: 'stack', children: [{ type: 'stack', children: [{ type: 'stack', children: [T('x')] }] }] }] }), page('b'));
    has(errs([deep]), /nested more than 4 levels/);
  });
  test('it works inside a collection template and its children obey the template rules', () => {
    const coll = (child) => ({ type: 'collection', slot: 'tags', template: { type: 'card', title: '$row.name', children: [child] } });
    ok([coll(pager(page('One', T('$row.name')), page('Two')))]);
    has(errs([coll(pager(page('One', { type: 'list', slot: 'tags', cols: { title: 'name' } }), page('Two')))]), /inside a template a pager can hold/);
    has(errs([coll(pager(page('One', { type: 'matrix', slot: 'weights' }), page('Two')))]), /draws a whole table/);
  });
  test('needs minVersion 0.16.0', () => {
    const spec = mk([pager(page('a'), page('b'))], { minVersion: '0.15.0' });
    has(validateSpec(spec), /uses pager, which need OneBase 0\.16\.0/);
    delete spec.minVersion;
    has(validateSpec(spec), /uses pager/);
    assert.equal(addMinVersion(spec).minVersion, '0.16.0');
    assert.equal(addMinVersion({ ...spec, minVersion: '0.20.0' }).minVersion, '0.20.0');
  });
});

describe('pager: addressing and walkers', () => {
  const spec = mk([{ type: 'stack', children: [pager(page('One', T('a'), T('b')), page('Two', T('c')))] }]);
  test('kidsOf lists the pages children in order', () => {
    assert.deepEqual(kidsOf(spec.screens[0].blocks[0].children[0]).map((n) => n.text), ['a', 'b', 'c']);
    assert.deepEqual(kidsOf({ type: 'stack', children: [T('x')] }).length, 1);
    assert.deepEqual(kidsOf(null), []);
    assert.deepEqual(kidsOf({ type: 'pager' }), []);
  });
  test('allNodes, walkNodes, countNodes, nodeAt, blockAt and screenNodes reach every page', () => {
    const texts = []; walkNodes(spec, (n) => { if (n.type === 'text') texts.push(n.text); });
    assert.deepEqual(texts, ['a', 'b', 'c']);
    assert.deepEqual(allNodes(spec).filter((x) => x.node.type === 'text').map((x) => x.addr), ['home.0/0/0', 'home.0/0/1', 'home.0/0/2']);
    assert.equal(countNodes(spec.screens[0].blocks[0]), 5); // the stack, the pager and three texts
    assert.equal(nodeAt(spec, 'home.0/0/2').node.text, 'c');
    assert.equal(nodeAt(spec, 'home.0/0/3'), null);
    assert.equal(blockAt(spec, 'home.0/0/1').text, 'b');
    assert.deepEqual(screenNodes(spec, 'home').map((x) => x.ref), ['home.0', 'home.0/0', 'home.0/0/0', 'home.0/0/1', 'home.0/0/2']);
  });
  test('a form on a page is reachable by its ref (it stays a screen-level form)', () => {
    const f = { type: 'form', slot: 'weights', submit: 'Save', fields: [{ col: 'day' }, { col: 'kg' }] };
    const s = mk([pager(page('One', f), page('Two'))]);
    assert.deepEqual(validateSpec(s), []);
    assert.equal(blockAt(s, 'home.0/0').type, 'form');
  });
});

describe('insight: validator', () => {
  test('two sides over date and number columns', () => {
    ok([insight()]);
    ok([insight({ bucket: 'week', lag: 1, range: 60, title: 'Cups and kilos' })]);
    ok([{ type: 'insight', a: { of: 'cups', date: 'day' }, b: side('weights') }]); // count of rows per day
    ok([{ type: 'stack', children: [insight()] }]);
  });
  test('each mistake has its own message', () => {
    has(errs([{ type: 'insight', b: side('weights') }]), /insight a must be \{/);
    has(errs([insight({ a: side('nope') })]), /insight a: "of" must name a slot/);
    has(errs([insight({ a: side('cups', { date: 'n' }) })]), /insight a: date must be a date or datetime column, "n" is number/);
    has(errs([insight({ a: side('cups', { date: 'zz' }) })]), /insight a: date "zz" is not a column/);
    has(errs([insight({ a: side('cups', { col: 'note' }) })]), /insight a: col must be a number or duration column/);
    has(errs([insight({ a: side('cups', { col: 'zz' }) })]), /insight a: col "zz" is not a column/);
    has(errs([insight({ a: { of: 'cups', date: 'day', agg: 'avg' } })]), /insight a: avg needs "col"/);
    has(errs([insight({ a: side('cups', { agg: 'median' }) })]), /insight a: agg must be one of sum, avg, count, max, min/);
    has(errs([insight({ b: side('cups', { agg: 'sum' }) })]), /insight a and b are the same figure/);
    has(errs([insight({ bucket: 'month' })]), /bucket must be one of day, week/);
    has(errs([insight({ lag: 2 })]), /lag must be 0/);
    has(errs([insight({ range: 3 })]), /range must be a whole number of days from 7 to 365/);
    has(errs([insight({ range: 400 })]), /range must be a whole number of days from 7 to 365/);
    has(errs([insight({ title: '' })]), /title must be text/);
    has(errs([insight({ a: { ...side('cups'), extra: 1 } })]), /insight a has no "extra"/);
    has(errs([{ ...insight(), foo: 1 }]), /a insight has no "foo"/);
  });
  test('needs minVersion 0.16.0', () => {
    has(validateSpec(mk([insight()], { minVersion: '0.15.0' })), /uses insight, which need OneBase 0\.16\.0/);
    assert.ok(FEATURES_0_16.find((f) => f.name === 'insight').uses(mk([insight()])));
  });
});

describe('open another app: validator', () => {
  const tile = (open) => ({ type: 'stack', open, children: [T('Moves')] });
  test('open {app: slot} names a slot of this interface', () => {
    ok([tile({ app: 'weights' })]);
    ok([{ type: 'grid', columns: 2, children: [tile({ app: 'weights' }), tile({ app: 'cups' })] }]);
  });
  test('errors', () => {
    has(errs([tile({ app: 'nope' })]), /open \{"app": "nope"\} must name a slot of this interface/);
    has(errs([tile({})]), /open \{"app": "undefined"\}/);
    has(errs([tile({ app: 'weights', screen: 'x' })]), /open has no "screen"/);
    has(errs([tile({ app: 5 })]), /must name a slot/);
  });
  test('a screen id open still works, and does not need a slot', () => {
    const s = mk([{ type: 'collection', slot: 'tags', template: { type: 'stack', open: 'detail', children: [T('$row.name')] } }]);
    s.screens.push({ id: 'detail', title: 'D', blocks: [T('x')] });
    assert.deepEqual(validateSpec(s), []);
  });
  test('needs minVersion 0.16.0 and works on a single-screen spec', () => {
    const s = mk([tile({ app: 'weights' })], { minVersion: '0.15.0' });
    has(validateSpec(s), /uses open another app, which need OneBase 0\.16\.0/);
    ok([tile({ app: 'weights' })]);
  });
});

describe('open another app: which app', () => {
  const ifc = (id, name, table, access, extra = {}) => ({ id, spec: { name }, bindings: { s: { table, access, columns: {}, ...extra } } });
  test('one other writer is the owner', () => {
    const l = [ifc('hub', 'Hub', 'moves', 'read'), ifc('log', 'Log', 'moves', 'write')];
    assert.deepEqual(openAppChoice(l, 'hub', 's'), { kind: 'open', id: 'log', table: 'moves' });
  });
  test('read-only apps and the app itself never count', () => {
    const l = [ifc('hub', 'Hub', 'moves', 'write'), ifc('other', 'Other', 'moves', 'read')];
    assert.equal(openAppChoice(l, 'hub', 's').kind, 'none');
    assert.equal(openAppChoice([ifc('hub', 'Hub', 'moves', 'read')], 'hub', 's').kind, 'none');
  });
  test('several writers: the one that created the table, else a chooser', () => {
    const l = [ifc('hub', 'Hub', 'moves', 'read'), ifc('a', 'A', 'moves', 'write'), ifc('b', 'B', 'moves', 'delete', { created: true }), ifc('c', 'C', 'other', 'write')];
    assert.deepEqual(openAppChoice(l, 'hub', 's'), { kind: 'open', id: 'b', table: 'moves' });
    const two = [l[0], l[1], ifc('b', 'B', 'moves', 'write')];
    const c = openAppChoice(two, 'hub', 's');
    assert.equal(c.kind, 'choose');
    assert.deepEqual(c.options, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
    const both = [l[0], ifc('a', 'A', 'moves', 'write', { created: true }), ifc('b', 'B', 'moves', 'write', { created: true })];
    assert.equal(openAppChoice(both, 'hub', 's').kind, 'choose');
  });
  test('an unbound slot, a missing app and junk never throw', () => {
    assert.equal(openAppChoice([], 'hub', 's').kind, 'none');
    assert.equal(openAppChoice(null, 'hub', 's').kind, 'none');
    assert.equal(openAppChoice([{ id: 'hub', spec: { name: 'H' }, bindings: {} }], 'hub', 's').kind, 'none');
    assert.equal(openAppChoice([ifc('hub', 'H', 'm', 'read'), { id: 'x' }, null], 'hub', 's').kind, 'none');
    assert.match(noAppText('Diary'), /No other app fills "Diary" yet/);
    assert.match(noAppText(''), /No other app fills this yet/);
  });
});

describe('insight: words', () => {
  const base = { aLabel: 'coffee', bLabel: 'sleep', bucket: 'day' };
  test('too few days says how many more to log', () => {
    const t = insightText({ ...base, stats: { pairs: 3 } });
    assert.equal(t.state, 'few');
    assert.match(t.body, /Log 4 more days of coffee and sleep together/);
    assert.match(insightText({ ...base, stats: { pairs: INSIGHT_MIN_PAIRS - 1 } }).body, /Log 1 more day of/);
    assert.match(insightText({ ...base, bucket: 'week', stats: { pairs: 0 } }).body, /Log 7 more weeks/);
    assert.match(insightText({ ...base, stats: null }).body, /Log 7 more days/);
  });
  test('no link, and a link in either direction', () => {
    assert.equal(insightText({ ...base, stats: { pairs: 20, r: 0.02, strength: 'none', direction: null } }).state, 'none');
    const neg = insightText({ ...base, lag: 1, stats: { pairs: 20, r: -0.7, strength: 'strong', direction: 'negative', b_mean_when_a_high: 6.04, b_mean_when_a_low: 7.96 } });
    assert.equal(neg.head, 'Strong link');
    assert.match(neg.body, /After days with more coffee, sleep tends to be lower the next day\./);
    assert.match(neg.body, /averaged 6; in the bottom half, 8\./);
    const pos = insightText({ ...base, stats: { pairs: 20, r: 0.4, strength: 'moderate', direction: 'positive', b_mean_when_a_high: 120, b_mean_when_a_low: 80 } });
    assert.match(pos.body, /On days with more coffee, sleep tends to be higher\./);
    assert.match(pos.note, /20 days compared on this device\. Correlation is not cause\./);
  });
  test('a little data is said, and the same data always gives the same words', () => {
    const s = { pairs: 7, r: 0.6, strength: 'strong', direction: 'positive', b_mean_when_a_high: 1, b_mean_when_a_low: 0 };
    assert.match(insightText({ ...base, stats: s }).note, /Little data so far/);
    assert.deepEqual(insightText({ ...base, stats: s }), insightText({ ...base, stats: clone(s) }));
  });
});

// ---- drawing and running against a real database ----
const bindAll = (spec) => Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
const draw = (iface, filters = {}) => renderScreenParts(iface, 'home', { now: NOW, filters }).main;
const dayAgo = (n) => { const d = new Date(NOW); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

describe('pager: drawing', () => {
  const spec = mk([pager(page('Sleep', T('Slept well')), page('Money', T('Spent little')), page('Moving', T('Moved a lot'))), { type: 'text', text: 'after' }]);
  const iface = { id: 't', spec, bindings: bindAll(spec) };
  test('pages, dots, labels and the current page', async () => {
    await fresh();
    db.batch((e) => { e('CREATE TABLE weights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, kg REAL)'); });
    const html = draw(iface);
    assert.equal((html.match(/class="tk-page"/g) || []).length, 3);
    assert.equal((html.match(/class="tk-dot/g) || []).length, 3);
    assert.match(html, /aria-roledescription="carousel"/);
    assert.match(html, /aria-label="1 of 3: Sleep"/);
    assert.match(html, /aria-label="Money, page 2 of 3"/);
    assert.match(html, /class="tk-dot on"[^>]*aria-current="true"/);
    assert.match(html, /data-page-now="0"/);
    assert.match(html, /<div class="tk-pager-track"[^>]*tabindex="0"/);
    const second = draw(iface, { 'page:home.0': 1 });
    assert.match(second, /data-page-now="1"/);
    assert.match(second, /class="tk-dot on"[^>]*data-page="1"/);
    assert.match(second, /Moved a lot/);
  });
  test('the remembered page is clamped and junk falls back to the first', () => {
    assert.equal(pagerIndex({ filters: { 'page:a': 2 } }, 'a', 3), 2);
    assert.equal(pagerIndex({ filters: { 'page:a': 3 } }, 'a', 3), 0);
    assert.equal(pagerIndex({ filters: { 'page:a': -1 } }, 'a', 3), 0);
    assert.equal(pagerIndex({ filters: { 'page:a': 'x' } }, 'a', 3), 0);
    assert.equal(pagerIndex({}, 'a', 3), 0);
    assert.equal(pagerIndex(null, 'a', 3), 0);
  });
  test('children draw in order across pages and escape their text', async () => {
    await fresh();
    const s = mk([pager(page('A', T('<b>one</b>'), T('two')), page('B', T('three')))]);
    const html = draw({ id: 't', spec: s, bindings: {} });
    assert.ok(html.indexOf('one') < html.indexOf('two') && html.indexOf('two') < html.indexOf('three'));
    assert.ok(!html.includes('<b>one</b>'));
  });
});

describe('insight: drawing', () => {
  async function setup(pairs) {
    await fresh();
    db.batch((e) => {
      e('CREATE TABLE weights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, kg REAL)');
      e('CREATE TABLE cups (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, n REAL, note TEXT)');
      e('CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
      for (let i = 1; i <= pairs; i += 1) {
        const c = (i * 7) % 5;
        e('INSERT INTO cups (day, n) VALUES (?, ?)', [dayAgo(i), c]);
        e('INSERT INTO weights (day, kg) VALUES (?, ?)', [dayAgo(i), 80 - c * 1.5 + (i % 2) * 0.1]);
      }
    });
  }
  const make = (extra = {}) => { const spec = mk([insight({ a: side('cups', { agg: 'sum', label: 'cups' }), b: side('weights', { label: 'weight' }), ...extra })]); return { id: 't', spec, bindings: bindAll(spec) }; };
  test('0.18.0 polish: `empty` is optional; the default sentence stays, and a given one replaces it while there is too little data', async () => {
    ok([insight()]);
    ok([insight({ empty: 'Log cups and weight for a week to see a link.' })]);
    has(errs([insight({ empty: 'x'.repeat(121) })]), /empty must be text of 1 to 120 characters/);
    await setup(3);
    assert.match(draw(make()), /Not enough yet[\s\S]*Log 4 more days of cups and weight together/);
    const html = draw(make({ empty: 'Log cups and weight for a week to see a link.' }));
    assert.match(html, /tk-insight-few/);
    assert.match(html, /Log cups and weight for a week to see a link\./);
    assert.doesNotMatch(html, /Log 4 more days/);
  });
  test('says how many more days to log when there is too little data', async () => {
    await setup(3);
    const html = draw(make());
    assert.match(html, /tk-insight-few/);
    assert.match(html, /Log 4 more days of cups and weight together/);
  });
  test('states a link from the data, the same way every time', async () => {
    await setup(25);
    const a = draw(make());
    assert.match(a, /tk-insight-link/);
    assert.match(a, /Strong link/);
    assert.match(a, /On days with more cups, weight tends to be lower\./);
    assert.match(a, /Correlation is not cause/);
    assert.equal(draw(make()), a);
  });
  test('uses the next period with lag and weeks when asked', async () => {
    await setup(25);
    assert.match(draw(make({ lag: 1 })), /(After days with more cups|No clear link|Moderate|Weak|Strong)/);
    assert.match(draw(make({ bucket: 'week' })), /weeks|Not enough yet/);
  });
  test('an unbound slot draws nothing instead of failing', async () => {
    await setup(5);
    const spec = mk([insight()]);
    assert.equal(draw({ id: 't', spec, bindings: { cups: bindAll(spec).cups } }).includes('tk-insight'), false);
    assert.equal(insightPlan(insight(), { table: () => '', col: () => '' }), null);
  });
  test('no model call: the module imports nothing from the network layer', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../js/render-insight.js', import.meta.url), 'utf8');
    assert.ok(!/fetch\(|askModel|XMLHttpRequest|agent\.js|free-chat/.test(src));
  });
});

describe('open another app: drawing', () => {
  test('a tile with open {app} is a button that carries the slot', async () => {
    await fresh();
    db.batch((e) => { e('CREATE TABLE weights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, kg REAL)'); });
    const spec = mk([{ type: 'stack', surface: 'card', open: { app: 'weights' }, children: [T('Weights')] }]);
    const html = draw({ id: 't', spec, bindings: bindAll(spec) });
    assert.match(html, /<button type="button" class="tk-open tk-open-app" data-act="open-app" data-slot="weights">/);
    assert.ok(!html.includes('[object Object]'));
  });
});

// ---- start with copy ----
describe('start with copy', () => {
  const routine = () => showcases(NOW).find((s) => s.id === 'tk-routines');
  async function setupRoutines() {
    await fresh();
    const sc = routine();
    for (const t of sc.tables) {
      db.createTable(t.name, t.columns);
      const keys = t.columns.map((c) => c.key);
      for (const r of t.rows) db.run(`INSERT INTO "${t.name}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, r);
    }
    const iface = { id: sc.id, spec: sc.spec, bindings: Object.fromEntries(sc.spec.needs.map((n) => [n.slot, { table: sc.bindings[n.slot], access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }])) };
    return iface;
  }
  const count = (t) => db.query(`SELECT COUNT(*) AS n FROM ${t}`)[0].n;
  // The Start action of the first routine card: home.0 is the collection; /t is its template; /t/1 is the action.
  const startAddr = 'home.0/t/1';
  const rows = (iface) => [{ slot: 'routines', id: 1 }].map((r) => r.id).join(',');

  test('the showcase validates, and the action is a start with copy', async () => {
    const sc = routine();
    assert.deepEqual(validateSpec(sc.spec), []);
    assert.ok(FEATURES_0_16.find((f) => f.name === 'start with copy').uses(sc.spec));
    assert.deepEqual(lintSpec(sc.spec, { shapes: ['calculator'] }), []);
  });
  test('copies the routine rows into the new workout, in order, and links the workout to the routine', async () => {
    const iface = await setupRoutines();
    const before = { w: count('tk_workouts'), e: count('tk_exercises'), items: count('tk_items') };
    const r = runNodeAction(iface, startAddr, '1');
    assert.equal(r.op, 'start');
    assert.equal(r.copied, 3);
    assert.equal(r.existed, false);
    assert.equal(r.screen, 'active');
    assert.equal(count('tk_workouts'), before.w + 1);
    assert.equal(count('tk_exercises'), before.e + 3);
    assert.equal(count('tk_items'), before.items); // the routine itself is untouched
    const w = db.query('SELECT * FROM tk_workouts WHERE id = ?', [r.id])[0];
    assert.equal(w.routine, 1);
    assert.ok(w.started_at && !w.done_at);
    const ex = db.query('SELECT name, weight, reps, done, workout FROM tk_exercises WHERE workout = ? ORDER BY id', [r.id]);
    assert.deepEqual(ex.map((x) => [x.name, x.weight, x.reps, x.done]), [['Bench press', 60, 8, 0], ['Overhead press', 40, 8, 0], ['Dips', 0, 12, 0]]);
    assert.equal(r.copyIds.length, 3);
    // The other routine's items were not copied.
    assert.equal(ex.some((x) => x.name === 'Row'), false);
  });
  test('starting again while it is open writes nothing (no duplicates)', async () => {
    const iface = await setupRoutines();
    const first = runNodeAction(iface, startAddr, '1');
    const n = [count('tk_workouts'), count('tk_exercises')];
    const again = runNodeAction(iface, startAddr, '1');
    assert.equal(again.existed, true);
    assert.equal(again.id, first.id);
    assert.equal(again.copied, 0);
    assert.deepEqual([count('tk_workouts'), count('tk_exercises')], n);
    // Another routine can't start either while a workout is open.
    assert.equal(runNodeAction(iface, startAddr, '2').existed, true);
  });
  test('an empty routine starts an empty workout', async () => {
    const iface = await setupRoutines();
    db.run('INSERT INTO tk_routines (name) VALUES (?)', ['Empty']);
    const r = runNodeAction(iface, startAddr, '3');
    assert.equal(r.copied, 0);
    assert.equal(r.existed, false);
    assert.equal(count('tk_exercises'), 1);
  });
  test('the second routine copies its own rows', async () => {
    const iface = await setupRoutines();
    const r = runNodeAction(iface, startAddr, '2');
    assert.deepEqual(db.query('SELECT name FROM tk_exercises WHERE workout = ? ORDER BY id', [r.id]).map((x) => x.name), ['Row', 'Pull-ups']);
  });
  test('it is all or nothing: a failure part-way leaves no workout and no exercises', async () => {
    const iface = await setupRoutines();
    db.run('DROP TABLE tk_exercises'); // the copies can't be saved, after the new workout row went in
    const n = [count('tk_workouts')];
    assert.throws(() => runNodeAction(iface, startAddr, '1'));
    assert.equal(count('tk_workouts'), n[0]);
  });
  test('it needs write access to both slots', async () => {
    const iface = await setupRoutines();
    iface.bindings.exercises.access = 'read';
    assert.throws(() => runNodeAction(iface, startAddr, '1'), /read access/);
    assert.equal(count('tk_workouts'), 1);
  });
  test('Undo removes only what the start made', async () => {
    const iface = await setupRoutines();
    const r = runNodeAction(iface, startAddr, '1');
    undoStartCopy(iface, r);
    assert.equal(count('tk_workouts'), 1);
    assert.equal(count('tk_exercises'), 1);
    assert.equal(db.query('SELECT name FROM tk_exercises')[0].name, 'Bench press');
    assert.equal(count('tk_items'), 5);
    // And it can start again.
    assert.equal(runNodeAction(iface, startAddr, '1').copied, 3);
  });
  test('Undo refuses when something was added under the new workout since', async () => {
    const iface = await setupRoutines();
    const r = runNodeAction(iface, startAddr, '1');
    db.run('INSERT INTO tk_exercises (workout, name, weight, reps, done) VALUES (?, ?, ?, ?, ?)', [r.id, 'Extra', 0, 8, 0]);
    assert.throws(() => undoStartCopy(iface, r), /added to it since/);
    assert.equal(count('tk_exercises'), 5);
    assert.equal(count('tk_workouts'), 2);
  });
  test('the home screen draws the routines with a Start button, and the active screen the copies', async () => {
    const iface = await setupRoutines();
    const home = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(home, /Push day/);
    assert.equal((home.match(/data-op="start"/g) || []).length, 2);
    const r = runNodeAction(iface, startAddr, '1');
    startFlow; // (the flow is open now)
    const active = renderScreenParts(iface, 'active', { now: NOW }).main;
    assert.match(active, /Bench press/);
    assert.match(active, /Overhead press/);
    assert.match(active, /Dips/);
    assert.equal(r.slot, 'workouts');
  });
});

describe('start with copy: validator', () => {
  const NEEDS_R = [
    { slot: 'routines', access: 'write', columns: [col('name', 'text')] },
    { slot: 'items', access: 'write', columns: [col('routine', 'ref', { to: 'routines' }), col('name', 'text'), col('kg', 'number'), col('reps', 'number', { whole: true }), col('kind', 'choice', { options: ['a', 'b'] })] },
    { slot: 'runs', access: 'write', flow: { start: 'at', end: 'end', screen: 'active' }, columns: [col('at', 'datetime'), col('end', 'datetime', { optional: true }), col('routine', 'ref', { to: 'routines', optional: true })] },
    { slot: 'steps', access: 'write', columns: [col('run', 'ref', { to: 'runs' }), col('name', 'text'), col('kg', 'number'), col('what', 'text'), col('kind', 'choice', { options: ['a', 'b', 'c'] }), col('done', 'boolean')] },
  ];
  const act = (extra = {}, copy = {}) => ({ type: 'action', label: 'Start', op: 'start', target: 'runs', set: { routine: '$row' }, copy: { from: 'items', to: 'steps', set: { name: '$src.name', kg: '$src.kg' }, ...copy }, ...extra });
  const spec = (a, needs = NEEDS_R) => ({ name: 'R', minVersion: '0.16.0', needs: clone(needs), screens: [
    { id: 'home', title: 'R', blocks: [{ type: 'collection', slot: 'routines', template: { type: 'card', title: '$row.name', children: [a] } }, { type: 'form', slot: 'routines', submit: 'Add', fields: [{ col: 'name' }] }] },
    { id: 'active', title: 'Run', blocks: [{ type: 'action', label: 'Done', op: 'finish', target: 'runs' }].map((x) => ({ type: 'card', title: 'x', children: [x] })) },
  ] });
  const e = (a, needs) => validateSpec(spec(a, needs));
  test('a valid start with copy', () => {
    assert.deepEqual(e(act()), []);
    assert.deepEqual(e(act({}, { set: { name: '$src.name', what: '$src.name', kind: '$src.kind', done: 0, kg: '$src.reps' } })), []);
  });
  test('it needs an enclosing row and a top-level flow', () => {
    const s = spec(act()); s.screens[0].blocks = [{ type: 'card', title: 'x', children: [act()] }];
    has(validateSpec(s), /start with copy needs an enclosing row/);
    has(e(act({ target: 'steps' })), /start with copy needs a flow slot to start/);
    has(e(act({ target: 'routines' })), /needs a flow slot to start/);
  });
  test('from and to must be linked the right way', () => {
    has(e(act({}, { from: 'nope' })), /copy from "nope" is not a slot/);
    has(e(act({}, { to: 'nope' })), /copy to "nope" is not a slot/);
    has(e(act({}, { from: 'steps', set: { name: '$src.name' } })), /copy from "steps" needs exactly one ref column pointing to "routines"/);
    has(e(act({}, { to: 'items' })), /copy to "items" needs exactly one ref column pointing to "runs"/);
    has(e(act({}, { to: 'items', from: 'items' })), /same slot/);
  });
  test('copy.set values: kinds, tokens, columns and the filled-in link', () => {
    has(e(act({}, { set: {} })), /copy\.set needs at least one column/);
    has(e(act({}, { set: { nope: 1 } })), /copy\.set "nope" is not a column of slot "steps"/);
    has(e(act({}, { set: { name: '$src.nope' } })), /"nope" is not a column of slot "items"/);
    has(e(act({}, { set: { name: '$src.kg' } })), /"\$src\.kg" \(number\) is not the same kind of value as "name" \(text\)/);
    has(e(act({}, { set: { run: '$src.name' } })), /fills "run" itself/);
    has(e(act({}, { set: { name: '$src' } })), /isn't a known token/);
    has(e(act({}, { set: { name: '$row.name' } })), /\$row is not available while copying/);
    has(e(act({}, { set: { name: '$src.routine' } })), /never carries a link/);
    has(e(act({}, { set: { done: 'yes' } })), /"done" must be 0 or 1/);
  });
  test('shapes and access', () => {
    has(e(act({ copy: 'x' })), /copy must be/);
    has(e(act({}, { extra: 1 })), /copy has no "extra"/);
    const ro = clone(NEEDS_R); ro[3].access = 'read';
    has(e(act(), ro), /copy to needs write access on slot "steps"/);
    const ro2 = clone(NEEDS_R); ro2[2].access = 'read';
    has(e(act(), ro2), /start needs write access on slot "runs"/);
    has(e(act({ set: { at: '$now' } })), /start fills "at" itself/);
  });
  test('a child flow cannot be started with copy, and start without copy keeps its old rule', () => {
    const needs = clone(NEEDS_R); needs[3].flow = { start: 'st', end: 'en', screen: null }; needs[3].columns.push(col('st', 'datetime'), col('en', 'datetime', { optional: true }));
    has(e(act({ target: 'steps' }), needs), /starts a top-level flow|needs a flow slot/);
    has(e(act({ copy: undefined })), /start needs a child flow slot/);
  });
  test('needs minVersion 0.16.0', () => {
    const s = spec(act()); s.minVersion = '0.15.0';
    has(validateSpec(s), /uses start with copy, which need OneBase 0\.16\.0/);
  });
});

describe('lint: PR C pieces', () => {
  const lint = (blocks, extra = {}) => lintSpec(mk(blocks, extra), { shapes: ['calculator'] });
  const hasL = (l, re) => assert.ok(l.some((x) => re.test(x)), `expected ${re}, got:\n${l.join('\n') || '(none)'}`);
  test('a pager inside a pager', () => {
    hasL(lint([pager(page('a', pager(page('x'), page('y'))), page('b'))]), /a pager inside a pager/);
  });
  test('a long page', () => {
    hasL(lint([pager(page('a', ...Array.from({ length: 7 }, (_, i) => T(`t${i}`))), page('b'))]), /pager page 1 \("a"\) holds 7 nodes/);
    assert.ok(!lint([pager(page('a', ...Array.from({ length: 6 }, (_, i) => T(`t${i}`))), page('b'))]).some((x) => /pager page/.test(x)));
  });
  test('an insight over a short window', () => {
    hasL(lint([insight({ range: 10 })]), /looks at only the last 10 days/);
    assert.ok(!lint([insight({ range: 10, bucket: 'week' })]).some((x) => /only the last/.test(x)));
    assert.ok(!lint([insight()]).some((x) => /only the last/.test(x)));
  });
  test('open {app} on a slot this app writes to', () => {
    hasL(lint([{ type: 'stack', open: { app: 'weights' }, children: [T('x')] }]), /open \{"app": "weights"\} is on a slot this app writes to/);
    const readOnly = mk([{ type: 'stack', open: { app: 'weights' }, children: [T('x')] }]); readOnly.needs[0].access = 'read';
    assert.ok(!lintSpec(readOnly, { shapes: ['calculator'] }).some((x) => /writes to/.test(x)));
  });
  test('a copy source nothing can fill', () => {
    const sc = showcases(NOW).find((s) => s.id === 'tk-routines');
    const s = clone(sc.spec);
    s.screens[0].blocks[0].template.children = s.screens[0].blocks[0].template.children.filter((c) => c.label !== '+ Item');
    hasL(lintSpec(s, { shapes: ['calculator'] }), /copies the rows of "items", but nothing in this interface lets the person add them/);
  });
  test('addMinVersion picks 0.16.0 over the older pieces', () => {
    const s = mk([{ type: 'stack', children: [insight()] }], { minVersion: undefined }); delete s.minVersion;
    assert.equal(addMinVersion(s).minVersion, '0.16.0');
    assert.equal(isPagerSpec({ minVersion: '0.16.0' }), true);
    assert.equal(isPagerSpec({ minVersion: '0.15.0' }), false);
  });
});

describe('showcases of PR C', () => {
  test('all five validate and lint clean', () => {
    const list = showcases(NOW).filter((s) => ['tk-routines', 'tk-pager', 'tk-insight', 'tk-moves', 'tk-hub'].includes(s.id));
    assert.equal(list.length, 5);
    for (const sc of list) {
      assert.deepEqual(validateSpec(sc.spec), [], sc.id);
      assert.deepEqual(lintSpec(sc.spec, { shapes: ['calculator'] }), [], sc.id);
    }
  });
});
