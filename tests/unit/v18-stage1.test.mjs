// OneBase 0.18.0 stage 1: renderer, validator and builder-plumbing fixes from the 0.17 review
// (docs/toolkit-v2/after-review.md "Ranked fixes" 1, 4 to 9). No network: fetch is replaced where askModel runs.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { askModel, setKey, todayLine, SYSTEM, MAX_REPAIRS } from '../../js/agent.js';
import { renderScreenParts, setNow, submitForm } from '../../js/render.js';
import { validateSpec } from '../../js/spec.js';
import { expandComponents } from '../../js/components.js';
import { daysSince, daysLeft } from '../../js/derived.js';
import { visiblePositions } from '../../js/data-shapes.js';
import { unitFor } from '../../js/render-toolkit.js';
import { EXAMPLES } from '../../js/examples.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = new Date(2026, 11, 11, 10); // Fri 11 Dec 2026
const clone = (o) => JSON.parse(JSON.stringify(o));
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });

// ---------- fix 1: today's date in the request, not in SYSTEM ----------
describe('fix 1: today in the request message', () => {
  const realFetch = globalThis.fetch;
  let calls;
  beforeEach(() => { calls = []; localStorage.clear(); setKey('sk-ant-test-0000'); });
  afterEach(() => { globalThis.fetch = realFetch; setKey(''); });
  const reply = (text) => new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const mock = (...rs) => { globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return rs[Math.min(calls.length, rs.length) - 1].clone(); }; };

  test('todayLine names the weekday, day, month and year of a fixed date', () => {
    assert.match(todayLine(NOW), /^Today is Fri 11 Dec 2026 \(2026-12-11\)\./);
    assert.match(todayLine(new Date(2027, 0, 3)), /^Today is Sun 3 Jan 2027 \(2027-01-03\)\./);
  });
  test('a new build and an edit both carry it in the user message; SYSTEM never does', async () => {
    mock(reply('Sure.'));
    await askModel({ chat: [{ role: 'user', text: 'Track my weight until June' }], schema: [], now: NOW });
    await askModel({ chat: [{ role: 'user', text: 'Change the goal' }], schema: [], currentSpec: { name: 'X' }, now: NOW });
    assert.equal(calls.length, 2);
    for (const body of calls) {
      assert.match(body.messages.at(-1).content, /Today is Fri 11 Dec 2026/);
      assert.ok(!JSON.stringify(body.system || '').includes('Today is'), 'the system prompt stays cacheable');
    }
    assert.ok(!SYSTEM.includes('Today is'));
  });
});

// ---------- fix 7: two repair passes, hard errors only for the second ----------
describe('fix 7: bounded repair passes', () => {
  const realFetch = globalThis.fetch;
  let calls;
  beforeEach(() => { calls = []; localStorage.clear(); setKey('sk-ant-test-0000'); });
  afterEach(() => { globalThis.fetch = realFetch; setKey(''); });
  const reply = (text) => new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const fenced = (spec) => `Here.\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;
  const GOOD = { name: 'Mileage', needs: [{ slot: 'trips', access: 'write', columns: [{ key: 'date', kind: 'date' }, { key: 'miles', kind: 'number' }] }], blocks: [{ type: 'form', slot: 'trips', fields: [{ col: 'miles' }] }, { type: 'list', slot: 'trips', cols: { title: 'miles' }, sort: { col: 'date', dir: 'desc' }, edit: true }] };
  const BAD = { ...GOOD, blocks: [{ type: 'map', slot: 'trips' }] };
  const mock = (...rs) => { globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return rs[Math.min(calls.length, rs.length) - 1].clone(); }; };
  const ask = () => askModel({ chat: [{ role: 'user', text: 'Track my car mileage for work trips' }], schema: [] });

  test('MAX_REPAIRS is 2', () => assert.equal(MAX_REPAIRS, 2));
  test('a hard error that survives the first repair gets a second, which shows the new errors', async () => {
    mock(reply(fenced(BAD)), reply(fenced(BAD)), reply(fenced(GOOD)));
    const out = await ask();
    assert.equal(calls.length, 3);
    assert.deepEqual(out.spec, GOOD);
    assert.match(calls[2].messages.at(-1).content, /rejected by the validator/);
  });
  test('still invalid after two repairs: three requests, then the failure', async () => {
    mock(reply(fenced(BAD)));
    const out = await ask();
    assert.equal(calls.length, 3);
    assert.equal(out.spec, null);
    assert.match(out.reply, /couldn't produce a valid interface/);
  });
  test('a clean answer needs no repair; a repair that works stops the loop', async () => {
    mock(reply(fenced(GOOD)));
    await ask();
    assert.equal(calls.length, 1);
    calls = [];
    mock(reply(fenced(BAD)), reply(fenced(GOOD)));
    await ask();
    assert.equal(calls.length, 2);
  });
});

// ---------- fix 7: tokens inside text ----------
const TEXT_NEEDS = [
  { slot: 'sets', access: 'write', columns: [col('name', 'text'), col('reps', 'number'), col('day', 'date')] },
  { slot: 'jobs', access: 'write', columns: [col('company', 'text'), col('applied_on', 'date'), col('due', 'date'), col('stage', 'text')] },
  { slot: 'weights', access: 'write', columns: [col('weighed_at', 'datetime'), col('kg', 'number')] },
  { slot: 'cats', access: 'write', columns: [col('name', 'text'), col('cap', 'number', { format: 'currency' })] },
  { slot: 'spends', access: 'write', columns: [col('cat', 'ref', { to: 'cats' }), col('amount', 'number', { format: 'currency' }), col('day', 'date')] },
  { slot: 'plan', access: 'write', columns: [col('day', 'date'), col('meal', 'choice', { options: ['Breakfast', 'Lunch', 'Dinner'] }), col('dish', 'text')] },
  { slot: 'classes', access: 'write', columns: [col('subject', 'text'), col('dow', 'weekday'), col('at', 'time')] },
];
const mk = (blocks, extra = {}) => ({ name: 'T', minVersion: '0.17.0', needs: clone(TEXT_NEEDS), screens: [{ id: 'home', title: 'T', blocks }], ...extra });
const COLL = (template, extra = {}) => ({ type: 'collection', slot: 'sets', sort: { col: 'name', dir: 'asc' }, template, ...extra });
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

describe('fix 7: a token inside text is interpolation', () => {
  test('"$row.reps reps" validates; a wrong column inside the text is still named', async () => {
    const good = mk([COLL({ type: 'card', title: '$row.name', subtitle: '$row.reps reps' })]);
    assert.deepEqual(validateSpec(good), []);
    const bad = mk([COLL({ type: 'card', title: '$row.name', subtitle: '$row.nope reps' })]);
    assert.ok(validateSpec(bad).some((e) => /"\$row\.nope": "nope" is not a column/.test(e)), validateSpec(bad).join('\n'));
  });
  test('it draws with the value filled in, and nothing when the value is empty', async () => {
    const spec = mk([COLL({ type: 'card', title: '$row.name', subtitle: '$row.reps reps' })]);
    const iface = await fresh(spec, { sets: [{ name: 'Squat', reps: 8 }, { name: 'Row', reps: null }] });
    const html = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(html, /8 reps/);
    assert.ok(!/\$row/.test(html));
    assert.equal((html.match(/reps/g) || []).length, 1, 'the empty row shows no stray unit');
  });
});

// ---------- fix 5: days_left phrases and days_since ----------
describe('fix 5: days_since and the words beside the number', () => {
  test('daysSince counts whole days back', () => {
    assert.equal(daysSince('2026-12-01', '2026-12-11'), 10);
    assert.equal(daysSince('2026-12-11', '2026-12-11'), 0);
    assert.equal(daysSince('2026-12-12', '2026-12-11'), -1);
    assert.equal(daysSince('nope', '2026-12-11'), null);
    assert.equal(daysLeft('2026-12-14', '2026-12-11'), 3);
  });
  const num = (value, unit) => ({ type: 'number', unit, value });
  const jobs = (value, unit) => mk([{ type: 'collection', slot: 'jobs', sort: { col: 'company', dir: 'asc' }, template: num(value, unit) }]);
  const rows = { jobs: [{ company: 'A', applied_on: '2026-12-10', due: '2026-12-01', stage: 'x' }, { company: 'B', applied_on: '2026-12-11', due: '2026-12-11', stage: 'x' }, { company: 'C', applied_on: '2026-12-01', due: '2026-12-12', stage: 'x' }] };
  test('validates {calc: days_since, from} and its short name ago; keeps the old days_since of a table', () => {
    assert.deepEqual(validateSpec(jobs({ calc: 'days_since', from: '$row.applied_on' })), []);
    assert.deepEqual(validateSpec(jobs({ calc: 'ago', from: '$row.applied_on' })), []);
    const e = validateSpec(jobs({ calc: 'days_since', from: '$row.stage' }));
    assert.ok(e.some((m) => /days_since from "\$row\.stage" must be a date/.test(m)), e.join('\n'));
    assert.ok(validateSpec(jobs({ calc: 'days_since', from: '$row.applied_on', to: 1 })).some((m) => /"to" is not part of days_since/.test(m)));
    const old = mk([{ type: 'stats', slot: 'jobs', items: [{ label: 'Since', calc: 'days_since', of: 'jobs', col: 'applied_on' }] }]);
    assert.deepEqual(validateSpec(old), [], 'the older table calc is untouched');
  });
  test('draws "N days ago", "today", "1 day ago" as a number plus a small caption', async () => {
    const iface = await fresh(jobs({ calc: 'days_since', from: '$row.applied_on' }), rows);
    const html = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(html, /tk-number-value">1<\/span><span class="tk-number-unit tk-number-cap">day ago</);
    assert.match(html, /tk-number-value">10<\/span><span class="tk-number-unit tk-number-cap">days ago</);
    assert.match(html, /<span class="tk-number-unit tk-number-cap">today</);
    assert.match(html, /aria-label="10 days ago"/);
  });
  test('days_left: overdue and today are caption-size words next to the number, not the big value', async () => {
    const iface = await fresh(jobs({ calc: 'days_left', to: '$row.due' }, 'days'), rows);
    const html = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(html, /tk-number-value">10<\/span><span class="tk-number-unit tk-number-cap">days overdue</);
    assert.match(html, /tk-phrase tk-phrase-late/);
    assert.match(html, /<span class="tk-number-unit tk-number-cap">due today</);
    assert.ok(!/tk-number-value">due today/.test(html) && !/tk-number-value">10 days overdue/.test(html));
    assert.match(html, /tk-number-value">1<\/span><span class="tk-number-unit">day</, 'a future date stays a plain count with a singular unit');
  });
  test('singular units: 1 day, 1 rep; other units and numbers are untouched', () => {
    assert.equal(unitFor('days', 1), 'day');
    assert.equal(unitFor('days', 2), 'days');
    assert.equal(unitFor('Days', 1), 'Day');
    assert.equal(unitFor('reps', '1'), 'rep');
    assert.equal(unitFor('kg', 1), 'kg');
    assert.equal(unitFor(undefined, 1), undefined);
  });
  test('the builder reference lists days_since', () => assert.match(SYSTEM, /"calc":"days_since","from":VALUE/));
});

// ---------- fix 6: unknown keys ----------
describe('fix 6: unknown keys are rejected with the allowed list', () => {
  test('a stats item with where names the key and where it belongs', () => {
    const e = validateSpec(mk([{ type: 'stats', slot: 'jobs', items: [{ label: 'Left', agg: 'count', where: [{ col: 'stage', op: 'eq', value: 'x' }] }] }]));
    assert.ok(e.some((m) => /a stats item has no "where" \(where, range and scope go on the stats block.*takes label, agg, col/.test(m)), e.join('\n'));
    assert.deepEqual(validateSpec(mk([{ type: 'stats', slot: 'jobs', where: [{ col: 'stage', op: 'eq', value: 'x' }], items: [{ label: 'Left', agg: 'count' }] }])), []);
  });
  test('collection templates (card, line, collection) reject strays', () => {
    const e = validateSpec(mk([COLL({ type: 'card', title: '$row.name', where: [{ col: 'name', op: 'eq', value: 'x' }] })]));
    assert.ok(e.some((m) => /a card has no "where" \(where goes on the collection.*takes title, subtitle, value, badge, layout, children/.test(m)), e.join('\n'));
    assert.ok(validateSpec(mk([COLL({ type: 'line', title: '$row.name', colour: 'red' })])).some((m) => /a line has no "colour"/.test(m)));
    assert.ok(validateSpec(mk([{ ...COLL({ type: 'card', title: '$row.name' }), filter: 1 }])).some((m) => /a collection has no "filter"/.test(m)));
    assert.deepEqual(validateSpec(mk([COLL({ type: 'card', title: '$row.name', when: { col: 'name', op: 'notEmpty' }, open: 'home' })])), []);
  });
  test('component items already reject strays (stat_tiles item)', () => {
    const e = validateSpec(mk([{ type: 'stat_tiles', items: [{ label: 'A', value: 1, where: [] }, { label: 'B', value: 2 }] }]));
    assert.ok(e.some((m) => /stat_tiles item 1 has no "where"/.test(m)), e.join('\n'));
  });
  test('the review specs: only meal-week fails, for its misplaced where; the baseline specs and the examples all pass', () => {
    const failing = [];
    for (const dir of ['after-specs', 'baseline-specs']) {
      for (const f of readdirSync(path.join(ROOT, 'docs/toolkit-v2', dir))) {
        const j = JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2', dir, f), 'utf8'));
        if (!j.spec) continue;
        if (validateSpec(j.spec).length) failing.push(`${dir}/${f}`);
      }
    }
    assert.deepEqual(failing, ['after-specs/meal-week.json']);
    const meal = JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2/after-specs/meal-week.json'), 'utf8')).spec;
    assert.match(validateSpec(meal).join('\n'), /stats item has no "where"/);
    for (const ex of EXAMPLES) assert.deepEqual(validateSpec(ex.spec), [], ex.id);
  });
  test('the failed routines build now passes the validator (its text token is interpolation)', () => {
    const f = JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2/after-specs/routines.json'), 'utf8'));
    assert.ok(f.failedSpec);
    assert.deepEqual(validateSpec(f.failedSpec), []);
  });
});

describe('fix 6: quick_add stamps the slot\'s only date column', () => {
  const spec = (fields, cols) => mk([{ type: 'quick_add', slot: 'weights', fields }], cols ? { needs: cols } : {});
  test('the expansion stamps weighed_at when the fields leave it out', () => {
    const [form] = expandComponents(spec(['kg'])).screens[0].blocks;
    assert.equal(form.type, 'form');
    assert.deepEqual(form.stamp, ['weighed_at']);
    assert.deepEqual(validateSpec(spec(['kg'])), []);
  });
  test('no stamp when the date is a field, or when the slot has two date columns', () => {
    assert.equal(expandComponents(spec(['kg', 'weighed_at'])).screens[0].blocks[0].stamp, undefined);
    const two = clone(TEXT_NEEDS); two.find((n) => n.slot === 'weights').columns.push(col('d2', 'date'));
    assert.equal(expandComponents(spec(['kg'], two)).screens[0].blocks[0].stamp, undefined);
  });
  test('saving a one-field add writes now into the date column; a date column is written as a day', async () => {
    const iface = await fresh(spec(['kg']), {});
    const fd = new FormData(); fd.set('kg', '87.9');
    submitForm(iface, 'home.0', fd);
    const [r] = db.query('SELECT weighed_at, kg FROM weights');
    assert.equal(r.kg, 87.9);
    assert.match(r.weighed_at, /^2026-12-11T10:00/);
    const sp = mk([{ type: 'quick_add', slot: 'sets', fields: ['name'] }]);
    const i2 = await fresh(sp, {});
    const f2 = new FormData(); f2.set('name', 'Squat');
    submitForm(i2, 'home.0', f2);
    assert.equal(db.query('SELECT day FROM sets')[0].day, '2026-12-11');
  });
  test('a stamp must name a date column that is not already a field', () => {
    const form = (extra) => mk([{ type: 'form', slot: 'weights', fields: [{ col: 'kg' }], ...extra }]);
    assert.deepEqual(validateSpec(form({ stamp: ['weighed_at'] })), []);
    assert.ok(validateSpec(form({ stamp: ['kg'] })).length);
    assert.ok(validateSpec(form({ stamp: ['kg', 'x'] })).length);
    assert.ok(validateSpec(form({ stamp: 'weighed_at' })).some((m) => /stamp must be a list/.test(m)));
  });
});

// ---------- fix 8: matrix ----------
describe('fix 8: matrix readability', () => {
  const wk = (today = -1) => ({ by: 'weekday', keys: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], today });
  test('weekend columns with no rows are hidden; used weekend days and today stay', () => {
    assert.deepEqual(visiblePositions(wk(), new Set([0, 3])), [0, 1, 2, 3, 4]);
    assert.deepEqual(visiblePositions(wk(), new Set([0, 5])), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(visiblePositions(wk(6), new Set()), [0, 1, 2, 3, 4, 6]);
    assert.deepEqual(visiblePositions(wk(), new Set(), { keepAll: true }), [0, 1, 2, 3, 4, 5, 6]);
  });
  test('hours shrink to the rows that exist (one spare hour when a cell can be added); no rows keeps them all', () => {
    const hr = { by: 'hour', keys: [8, 9, 10, 11, 12, 13, 14, 15, 16], today: -1 };
    assert.deepEqual(visiblePositions(hr, new Set([1, 5])), [1, 2, 3, 4, 5]);
    assert.deepEqual(visiblePositions(hr, new Set([1, 5]), { canAdd: true }), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(visiblePositions(hr, new Set([8]), { canAdd: true }), [8]);
    assert.equal(visiblePositions(hr, new Set()).length, 9);
    assert.deepEqual(visiblePositions({ by: 'options', keys: ['x', 'y'], today: -1 }, new Set()), [0, 1]);
  });
  const MX = (extra = {}) => mk([{ type: 'matrix', slot: 'plan', x: { col: 'day', by: 'weekday' }, y: { col: 'meal', by: 'options' }, cell: { type: 'text', text: '$row.dish' }, add: true, today: true, ...extra }]);
  test('a "+" only on today\'s column; weekend with no rows is not drawn; cell text is not cut by the renderer', async () => {
    const iface = await fresh(MX(), { plan: [{ day: '2026-12-08', meal: 'Dinner', dish: 'Chicken curry with rice' }] });
    const html = renderScreenParts(iface, 'home', { now: NOW }).main; // Fri 11 Dec: Mon 7 .. Sun 13
    assert.equal((html.match(/data-act="matrix-add"/g) || []).length, 3 * 5 - 1, '5 weekday columns x 3 meals, one filled; no Sat or Sun');
    assert.ok(!/Sat/.test(html) && !/Sun/.test(html));
    const plusOn = [...html.matchAll(/<button[^>]*matrix-add[^>]*data-x="(\d)"[^>]*><span aria-hidden="true">([^<]*)<\/span>/g)].filter((m) => m[2] === '+').map((m) => m[1]);
    assert.deepEqual([...new Set(plusOn)], ['4'], 'only Friday, today, shows a +');
    assert.match(html, /Chicken curry with rice/);
  });
  test('with no today column (two option axes) the + stays on every empty cell, drawn quiet', async () => {
    const needs = clone(TEXT_NEEDS); needs.find((n) => n.slot === 'plan').columns.push(col('who', 'choice', { options: ['Me', 'You'] }));
    const spec = mk([{ type: 'matrix', slot: 'plan', x: { col: 'meal', by: 'options' }, y: { col: 'who', by: 'options' }, cell: { type: 'text', text: '$row.dish' }, add: true }], { needs });
    const html = renderScreenParts(await fresh(spec, {}), 'home', { now: NOW }).main;
    assert.equal((html.match(/<span aria-hidden="true">\+<\/span>/g) || []).length, 6);
    assert.equal((html.match(/tk-mx-quiet/g) || []).length, 6);
  });
  test('a timetable draws only the hours with classes', async () => {
    const spec = mk([{ type: 'matrix', slot: 'classes', x: { col: 'dow', by: 'weekday' }, y: { col: 'at', by: 'hour', from: 8, to: 17 }, cell: { type: 'text', text: '$row.subject' }, add: true }]);
    const iface = await fresh(spec, { classes: [{ subject: 'Maths', dow: 1, at: '09:00' }, { subject: 'Biology', dow: 3, at: '11:00' }] });
    const html = renderScreenParts(iface, 'home', { now: NOW }).main;
    assert.match(html, /09:00/); assert.match(html, /11:00/); assert.match(html, /12:00/, 'one spare hour to add to');
    assert.ok(!/08:00/.test(html) && !/13:00/.test(html));
  });
});

// ---------- fix 9: ring set ----------
describe('fix 9: ring set shows what is left in the middle, least left first', () => {
  const RS = mk([{ type: 'ring_set', slot: 'cats', limit: 'cap', of: 'spends', col: 'amount' }]);
  const rows = { cats: [{ name: 'Food', cap: 400 }, { name: 'Fun', cap: 100 }, { name: 'Bills', cap: 250 }], spends: [{ cat: 1, amount: 120, day: '2026-12-03' }, { cat: 2, amount: 130, day: '2026-12-04' }, { cat: 3, amount: 50, day: '2026-12-05' }] };
  test('validates; the ring centre is the left figure with the word left under it', async () => {
    assert.deepEqual(validateSpec(RS), []);
    const html = renderScreenParts(await fresh(RS, rows), 'home', { now: NOW }).main;
    assert.match(html, /tk-ring-value">\$280(\.00)?<\/span><small class="tk-ring-unit">left</);
    assert.ok(!/Left<\/span>/.test(html), 'the figure is said once: no second "Left" line');
  });
  test('Fun (over by 30) comes first, then Bills (200 left), then Food (280)', async () => {
    const html = renderScreenParts(await fresh(RS, rows), 'home', { now: NOW }).main;
    const order = ['Fun', 'Bills', 'Food'].map((n) => html.indexOf(`>${n}<`));
    assert.ok(order.every((i) => i > 0), JSON.stringify(order));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });
});
