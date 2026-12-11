// OneBase 0.18.0 polish: renderer and validator fixes from the comparison run (docs/toolkit-v2/v18-run.md).
// Fit-scaling and layout are pixels (tests/e2e/v18-polish.spec.mjs); here: the validator, the markup and stylesheet the pixels hang on,
// money text, plain words on screen, and the req-8 grid exemption.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreen, setNow, fmt, describeRule } from '../../js/render.js';
import { validateSpec } from '../../js/spec.js';
import { UNIT_MAX, sparkRange, bannedWord, plainEmpty } from '../../js/toolkit.js';
import { lintSpec } from '../../js/lint.js';
import { checkPhone, isDenseGridCell } from '../eval/reqs-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CSS = readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const SPECS = path.join(ROOT, 'docs/toolkit-v2/v18-specs');
const failed = (f) => JSON.parse(readFileSync(path.join(SPECS, f), 'utf8')).failedSpec;

const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const NEEDS = [{ slot: 'spend', access: 'write', columns: [col('day', 'date'), col('amount', 'number', { format: 'currency' }), col('note', 'text', { optional: true })] }];
const mk = (blocks) => ({ name: 'T', minVersion: '0.18.0', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'T', blocks }], look: undefined });
const errs = (blocks) => validateSpec(mk(blocks));

describe('validator: units and optional empty', () => {
  test('a unit may be 1 to 16 characters (was 8), on stat_tiles and on a number', () => {
    assert.equal(UNIT_MAX, 16);
    const tiles = (unit) => [{ type: 'stat_tiles', items: [{ label: 'A', unit, value: { agg: 'count', of: 'spend' } }, { label: 'B', value: { agg: 'count', of: 'spend' } }] }];
    assert.deepEqual(errs(tiles('servings left')), []);
    assert.deepEqual(errs(tiles('x'.repeat(16))), []);
    assert.ok(errs(tiles('x'.repeat(17))).some((e) => /stat_tiles item 1 unit must be text of 1 to 16 characters/.test(e)));
    assert.deepEqual(errs([{ type: 'number', value: { agg: 'count', of: 'spend' }, unit: 'meals planned' }]), []);
  });
  test('an insight or sparkline may carry its own empty text, and a sparkline range may be a period word', () => {
    const spark = (extra) => ({ type: 'sparkline', of: 'spend', x: 'day', y: 'amount', agg: 'sum', bucket: 'day', ...extra });
    assert.deepEqual(errs([spark({ empty: 'No spending yet.' })]), []);
    assert.deepEqual(errs([spark({ range: 'last30' })]), []);
    assert.ok(errs([spark({ range: { col: 'nope', period: 'last30' } })]).length > 0);
    assert.ok(errs([spark({ range: 'forever' })]).length > 0);
    assert.deepEqual(sparkRange(spark({ range: 'last30' })), { col: 'day', period: 'last30' });
    assert.equal(sparkRange(spark({})), undefined);
  });
  test('the two builds that failed in the 0.18.0 run no longer fail on those errors', () => {
    const coffee = validateSpec(failed('opus-run1/coffee-sleep.json'), { tier: 'opus' });
    assert.deepEqual(coffee, []);
    const meal = validateSpec(failed('haiku-run2/meal-week.json'), { tier: 'haiku' });
    assert.ok(!meal.some((e) => /unit must be text/.test(e)), meal.join('\n'));
  });
});

describe('money text', () => {
  test('a currency figure always has two decimals, and a negative one has the sign before the dollar sign', () => {
    const m = { kind: 'number', format: 'currency' };
    assert.equal(fmt(136, m), '$136.00');
    assert.equal(fmt(136.5, m), '$136.50');
    assert.equal(fmt(1234.5, m), '$1,234.50');
    assert.equal(fmt(-8, m), '-$8.00');
    assert.equal(fmt(-0.001, m), '$0.00');
  });
});

describe('rows and tiles: the markup and stylesheet the layout rests on', () => {
  test('a number tile of 5+ characters carries --tk-chars even inside a card stack (not only a direct grid child)', async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
    setNow(new Date(2026, 5, 17, 10));
    db.batch((e) => { e('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, amount REAL, note TEXT)'); e('INSERT INTO spend (day, amount) VALUES (?, ?)', ['2026-06-16', 136]); });
    const spec = mk([{ type: 'grid', columns: 2, children: [{ type: 'stack', surface: 'card', children: [{ type: 'number', label: 'Spent', size: 'lg', format: 'currency', value: { agg: 'sum', of: 'spend', col: 'amount' } }] }, { type: 'stack', surface: 'card', children: [{ type: 'number', label: 'N', value: { agg: 'count', of: 'spend' } }] }] }]);
    assert.deepEqual(validateSpec(spec), []);
    const bindings = { spend: { table: 'spend', access: 'write', columns: { day: 'day', amount: 'amount', note: 'note' } } };
    const html = renderScreen({ id: 't', spec, bindings }, 'home');
    assert.match(html, /tk-number tk-size-lg"[^>]*style="--tk-chars:7"[^>]*>[\s\S]*\$136\.00/);
    assert.doesNotMatch(html, /tk-size-md[^>]*--tk-chars/); // "1" is short: no fitting needed
  });
  test('the stylesheet fits and never wraps a long figure for every number outside a row', () => {
    assert.match(CSS, /\.tk-number\[style\*="--tk-chars"\] \.tk-number-value \{ white-space: nowrap; overflow-wrap: normal; \}/);
    assert.match(CSS, /\.tk-number\[style\*="--tk-chars"\]:not\(\.tk-row \.tk-number\) \{ container-type: inline-size; \}/);
    assert.match(CSS, /font-size: clamp\(0\.875rem, calc\(100cqi \/ \(var\(--tk-chars\) \* 0\.62\)\), var\(--tk-fit-max\)\)/);
    assert.match(CSS, /\.tk-number\.tk-size-lg\[style\*="--tk-chars"\] \{ --tk-fit-max: 38px; \}/);
  });
  test('a line is a text stack, then the figure in its own column; value cells use the app font, not mono', () => {
    assert.match(CSS, /\.tline \.item-main \{ flex-direction: column;/);
    assert.match(CSS, /\.tline \.item-sub \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
    assert.match(CSS, /\.tline > \.item-value \{ flex: none; align-self: center;/);
    assert.match(CSS, /\.item-value \{ font-family: var\(--font\);/);
    assert.match(CSS, /\.tcard-value\.mono \{ font-family: var\(--font\); \}/);
  });
  test('a board fades its edges as it scrolls (where the browser supports scroll-driven animation)', () => {
    assert.match(CSS, /@supports \(animation-timeline: scroll\(\)\) \{\s*\.tk-board-cols \{/);
    assert.match(CSS, /@keyframes tk-fade-r/);
  });
});

describe('plain words on a person-facing screen', () => {
  test('a ranking bar says "Showing ... up to N" with a Change button; an empty list says "Nothing here yet."', async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
    db.batch((e) => { e('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, amount REAL, note TEXT)'); });
    const spec = { name: 'T', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'T', blocks: [{ type: 'list', slot: 'spend', title: 'Spends', cols: { title: 'note', value: 'amount' }, rule: true, sort: { col: 'day', dir: 'desc' }, limit: 100 }] }] };
    const iface = { id: 't', spec, bindings: { spend: { table: 'spend', access: 'write', columns: { day: 'day', amount: 'amount', note: 'note' } } } };
    const html = renderScreen(iface, 'home');
    assert.match(html, /<span class="rule-cap">Showing<\/span>Most recent first · up to 100/);
    assert.match(html, />Change<\/span>/);
    assert.match(html, /Nothing here yet\./);
    for (const bad of [/Ranking rule/i, /Edit ranking/i, /Nothing matches this rule/, /Writes to/, /Saves to/, /eval_|\bspend\b<\/b>/]) assert.doesNotMatch(html, bad);
    assert.equal(describeRule(spec.screens[0].blocks[0], iface), 'Most recent first · up to 100');
  });
  test('a form shows no table name beside its button', async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
    db.batch((e) => { e('CREATE TABLE eval_spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, amount REAL, note TEXT)'); });
    const spec = { name: 'T', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'T', blocks: [{ type: 'form', slot: 'spend', submit: 'Add spend', fields: [{ col: 'amount' }] }] }] };
    const iface = { id: 't', spec, bindings: { spend: { table: 'eval_spend', access: 'write', columns: { day: 'day', amount: 'amount', note: 'note' } } } };
    const html = renderScreen(iface, 'home');
    assert.match(html, /Add spend/);
    assert.doesNotMatch(html, /eval_spend|Writes to|Saves to/);
  });
});

describe('req 8: dense grid cells', () => {
  const m = (small) => ({ innerW: 390, innerH: 844, sideways: [], cut: [], squeezed: [], small, primaries: [], submits: [], taps: [], empties: [], tabs: [], contentH: 1200 });
  const shot = (small) => ({ screens: [{ name: 'home', m: m(small) }], empty: null });
  test('a cell of 32 px or more in a row of 7 or more is exempt; fewer columns, smaller cells or other controls are not', () => {
    const cell = (over) => ({ label: 'done', width: 38.5, height: 44, act: 'matrix-tap', gridCols: 7, ...over });
    assert.ok(isDenseGridCell(cell()));
    assert.ok(isDenseGridCell(cell({ width: 32, height: 32 })));
    assert.ok(!isDenseGridCell(cell({ width: 31.9 })));
    assert.ok(!isDenseGridCell(cell({ gridCols: 5 })));
    assert.ok(!isDenseGridCell(cell({ gridCols: undefined })));
    const pass = checkPhone(shot([cell(), cell({ width: 39 })]));
    assert.equal(pass.status, 'pass');
    assert.match(pass.detail, /2 dense grid cells, 32 px or more, exempt/);
    assert.equal(checkPhone(shot([cell({ gridCols: 5 })])).status, 'fail');
    assert.equal(checkPhone(shot([cell({ width: 28 })])).status, 'fail');
    const mixed = checkPhone(shot([cell(), { label: 'Remove', width: 59, height: 36, act: 'row-action' }]));
    assert.equal(mixed.status, 'fail');
    assert.match(mixed.detail, /1 control under 44px \("Remove" 59x36\)/);
  });
});

describe('banned on-screen words', () => {
  test('bannedWord: whole words, tokens skipped, "Record weight" is fine', () => {
    assert.equal(bannedWord('Nothing matches this rule'), 'rule');
    assert.equal(bannedWord('Writes to eval_meals'), 'eval_meals');
    assert.equal(bannedWord('Pick a Slot'), 'slot');
    assert.equal(bannedWord('No fields here'), 'fields');
    assert.equal(bannedWord('Delete this record?'), 'record');
    for (const ok of ['Tap a slot in the Week grid to add one.', 'Record weight', 'Nothing here yet. Tap + to add one.', 'Ruled out', 'Tabletop games', '$row.eval_meals', 'Spent {amount_usd}', 'Specs of the bike'.replace('Specs', 'Specials'), '']) assert.equal(bannedWord(ok), null, ok);
    assert.equal(bannedWord(null), null);
  });
  test('plainEmpty keeps a plain text and swaps a banned or missing one', () => {
    assert.equal(plainEmpty('No jobs yet. Tap New job.', true), 'No jobs yet. Tap New job.');
    assert.equal(plainEmpty('Nothing matches this rule', true), 'Nothing here yet. Tap + to add one.');
    assert.equal(plainEmpty(undefined, true), 'Nothing here yet. Tap + to add one.');
    assert.equal(plainEmpty('   ', false), 'Nothing here yet.');
    assert.equal(plainEmpty('No rows in the table', false, 'Nothing on this day.'), 'Nothing on this day.');
  });
  const spec = (blocks, extra = {}) => ({ name: 'T', minVersion: '0.18.0', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'T', blocks }], ...extra });
  const words = (s) => lintSpec(s, { shapes: [] }).filter((m) => /Rewrite it in everyday words/.test(m));
  test('lint flags a banned word in displayed text only, with a targeted note', () => {
    const bad = words(spec([{ type: 'collection', slot: 'spend', empty: 'Nothing matches this rule', template: { type: 'line', title: '$row.note' } }, { type: 'button', label: 'Edit slot', to: 'home' }]));
    assert.deepEqual(bad, ['The empty text "Nothing matches this rule" uses "rule". Rewrite it in everyday words.', 'The label "Edit slot" uses "slot". Rewrite it in everyday words.']);
    const fine = words(spec([{ type: 'list', slot: 'spend', title: 'note', cols: { title: 'note', value: 'amount' } }, { type: 'collection', slot: 'spend', where: [{ col: 'note', op: 'eq', value: 'the rule table' }], empty: 'No spending yet. Tap Add.', template: { type: 'line', title: '$row.note' } }]));
    assert.deepEqual(fine, []);
  });
  test('the empty text falls back to plain words when it is banned', async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
    db.batch((e) => { e('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, amount REAL, note TEXT)'); });
    const s = spec([{ type: 'collection', slot: 'spend', empty: 'Nothing matches this rule', template: { type: 'line', title: '$row.note' } }]);
    const html = renderScreen({ id: 't', spec: s, bindings: { spend: { table: 'spend', access: 'write', columns: { day: 'day', amount: 'amount', note: 'note' } } } }, 'home');
    assert.match(html, /Nothing here yet\. Tap \+ to add one\./);
    assert.doesNotMatch(html, /this rule/);
    const s2 = JSON.parse(JSON.stringify(s)); s2.needs[0].access = 'read';
    const ro = renderScreen({ id: 't', spec: s2, bindings: { spend: { table: 'spend', access: 'read', columns: { day: 'day', amount: 'amount', note: 'note' } } } }, 'home');
    assert.match(ro, /coll-empty">Nothing here yet\.</);
  });
});
