// Phase 2a (0.5.0) section C: reorder, search block, share as text (validator, position writes, LIKE escaping, text building).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec, FEATURES_0_5, moveIds, reorderIds, positionPairs, escapeLike, likePattern, formatShareDate, shareLine, shareText, sharePlaceholders, SHARE_DATE_FORMATS, reorderTargets } from '../../js/spec.js';
import { renderScreen, renderScreenParts, submitForm, runNodeAction, moveRow, nextPosition, shareListText, setNow } from '../../js/render.js';
import { lintSpec } from '../../js/lint.js';
import { CATALOG, trainingLog, workoutCards } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 11, 5, 9, 0, 0)); });

const ITEM_COLS = [
  { key: 'name', kind: 'text' }, { key: 'kind', kind: 'choice', options: ['Push', 'Pull'] }, { key: 'pos', kind: 'number', whole: true },
  { key: 'note', kind: 'text', optional: true }, { key: 'day', kind: 'date' }, { key: 'took', kind: 'duration' }, { key: 'miles', kind: 'number' },
  { key: 'plan', kind: 'ref', to: 'plans', optional: true },
];
const PLAN_COLS = [{ key: 'title', kind: 'text' }];
const spec = (blocks = [], access = 'write') => ({
  name: 'Lists', minVersion: '0.5.0',
  needs: [
    { slot: 'plans', label: 'Plans', access: 'write', columns: clone(PLAN_COLS) },
    { slot: 'items', label: 'Items', access, columns: clone(ITEM_COLS) },
  ],
  screens: [{ id: 'home', title: 'Home', blocks }],
});
const LIST = { type: 'list', slot: 'items', title: 'Items', reorder: 'pos', cols: { title: 'name', subtitle: 'kind' } };
const bind = (s, access = 'write') => ({ spec: s, bindings: Object.fromEntries(s.needs.map((n) => [n.slot, { table: n.slot, access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }])) });
const errs = (blocks, access) => validateSpec(spec(blocks, access));
const has = (e, re) => assert.match(e.join(' | '), re);
const setup = () => { db.createTable('plans', PLAN_COLS); db.createTable('items', ITEM_COLS); };
const addItems = (names, plan = null) => names.forEach((n, i) => db.run('INSERT INTO items (name, kind, pos, plan, day, took, miles) VALUES (?, ?, ?, ?, ?, ?, ?)', [n, i % 2 ? 'Pull' : 'Push', i + 1, plan, `2026-12-0${(i % 9) + 1}`, 90 + i * 60, 3.5 + i]));
const names = (sql = 'SELECT name FROM items ORDER BY pos, rowid') => db.query(sql).map((r) => r.name);
const posOf = () => db.query('SELECT name, pos FROM items ORDER BY rowid').map((r) => `${r.name}:${r.pos}`);

describe('C1 reorder: validator', () => {
  test('a number column of a writable slot validates, on a list and a collection', () => {
    assert.deepEqual(errs([LIST]), []);
    assert.deepEqual(errs([{ type: 'collection', slot: 'items', reorder: 'pos', template: { type: 'card', title: '$row.name' } }]), []);
  });
  test('reorder must name a number column of that slot', () => {
    has(errs([{ ...LIST, reorder: 'nope' }]), /reorder "nope" is not a column of slot "items"/);
    has(errs([{ ...LIST, reorder: 'name' }]), /reorder column "name" must be a number column/);
    has(errs([{ ...LIST, reorder: 'day' }]), /must be a number column/);
    has(errs([{ ...LIST, reorder: 7 }]), /reorder "7" is not a column/);
    has(errs([{ type: 'collection', slot: 'items', reorder: 'kind', template: { type: 'card', title: '$row.name' } }]), /must be a number column/);
  });
  test('reorder needs write access, and does not combine with sort, groupBy or a ranking rule', () => {
    has(errs([LIST], 'read'), /reorder needs write access/);
    has(errs([{ ...LIST, sort: { col: 'name', dir: 'asc' } }]), /reorder replaces sort/);
    has(errs([{ ...LIST, rule: true }]), /ranking rule/);
    has(errs([{ type: 'collection', slot: 'items', reorder: 'pos', groupBy: 'kind', template: { type: 'card', title: '$row.name' } }]), /groupBy/);
  });
  test('lint notes a missing minVersion for the new features', () => {
    const s = spec([LIST, { type: 'search', slot: 'items', cols: ['name'] }, { ...LIST, reorder: undefined, share: { line: '{name}' } }]);
    delete s.minVersion;
    const hit = FEATURES_0_5.filter((f) => f.uses(s)).map((f) => f.name);
    for (const n of ['reorder', 'search blocks', 'share as text']) assert.ok(hit.includes(n), n);
    assert.match(lintSpec(s).join(' | '), /0\.5\.0/);
  });
});

describe('C2 search: validator', () => {
  const S = (o) => [{ type: 'search', slot: 'items', cols: ['name', 'kind'], placeholder: 'Search items', ...o }, LIST];
  test('text and choice columns, 1 to 4, on an existing slot', () => {
    assert.deepEqual(errs(S()), []);
    assert.deepEqual(errs(S({ cols: ['name'] })), []);
    assert.deepEqual(errs(S({ cols: ['name', 'kind', 'note'] })), []);
  });
  test('rejects other kinds, unknown columns, bad counts and unknown slots', () => {
    has(errs(S({ cols: ['miles'] })), /search column "miles" must be text/);
    has(errs(S({ cols: ['day'] })), /must be text/);
    has(errs(S({ cols: ['nope'] })), /"nope" is not a column of slot "items"/);
    has(errs(S({ cols: [] })), /1 to 4 text columns/);
    has(errs(S({ cols: ['name', 'kind', 'note', 'name', 'kind'] })), /1 to 4 text columns/);
    has(errs(S({ cols: 'name' })), /1 to 4 text columns/);
    has(errs(S({ cols: ['name', 'name'] })), /must not repeat/);
    has(errs(S({ slot: 'ghost' })), /unknown slot "ghost"/);
    has(errs(S({ placeholder: 'x'.repeat(61) })), /placeholder must be short text/);
  });
  test('at most two search blocks per screen; lint wants something to filter', () => {
    has(errs([...S(), ...S(), ...S()]), /at most 2 search blocks/);
    const alone = spec([{ type: 'search', slot: 'items', cols: ['name'] }, { type: 'note', text: 'x' }]);
    assert.deepEqual(validateSpec(alone), []);
    assert.match(lintSpec(alone).join(' | '), /search on "items" but no stats/);
  });
});

describe('C3 share: validator', () => {
  const L = (share) => [{ ...LIST, reorder: undefined, share }];
  test('placeholders are column keys; date format from the closed list', () => {
    for (const f of SHARE_DATE_FORMATS) assert.deepEqual(errs(L({ line: '{day} · {took} · {miles} mi', date: f, title: 'Runs' })), [], f);
    assert.deepEqual(errs(L({ line: '{name}' })), []);
  });
  test('rejects unknown or ref placeholders, bad dates, long lines, and stray braces', () => {
    has(errs(L({ line: '{nope}' })), /placeholder \{nope\} is not a column/);
    has(errs(L({ line: '{plan}' })), /ref column/);
    has(errs(L({ line: 'no placeholders' })), /at least one \{column\}/);
    has(errs(L({ line: '{name} {' })), /stray/);
    has(errs(L({ line: '{name}', date: 'MM/DD' })), /share date must be one of/);
    has(errs(L({ line: `{name}${'x'.repeat(200)}` })), /longer than 200/);
    has(errs(L({ line: '' })), /share needs a line/);
    has(errs(L({ line: '{name}', title: 'x'.repeat(61) })), /share title must be short text/);
    has(errs(L('{name}')), /share needs line/);
  });
  test('a line of exactly 200 characters is fine', () => {
    assert.deepEqual(errs(L({ line: `{name}${'x'.repeat(194)}` })), []);
  });
});

describe('C1 reorder: position helpers', () => {
  test('moving index i to j yields the new order, and contiguous positions', () => {
    const ids = [10, 20, 30, 40, 50];
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) {
      const out = reorderIds(ids, i, j);
      assert.equal(out[j], ids[i]);
      assert.deepEqual([...out].sort((a, b) => a - b), ids);
      assert.deepEqual(positionPairs(out).map((p) => p.position), [1, 2, 3, 4, 5]);
    }
    assert.deepEqual(reorderIds(ids, 2, 0), [30, 10, 20, 40, 50]);
    assert.deepEqual(reorderIds(ids, 0, 4), [20, 30, 40, 50, 10]);
    assert.deepEqual(reorderIds(ids, 9, 0), ids); // out of range: unchanged
  });
  test('moveIds: before and after another row, or null for no change / unknown ids', () => {
    const ids = [1, 2, 3, 4];
    assert.deepEqual(moveIds(ids, 3, { before: 1 }), [3, 1, 2, 4]);
    assert.deepEqual(moveIds(ids, 1, { after: 4 }), [2, 3, 4, 1]);
    assert.deepEqual(moveIds(ids, 2, { after: 3 }), [1, 3, 2, 4]);
    assert.equal(moveIds(ids, 2, { before: 3 }), null); // already there
    assert.equal(moveIds(ids, 2, { after: 1 }), null);
    assert.equal(moveIds(ids, 9, { before: 1 }), null);
    assert.equal(moveIds(ids, 2, { before: 9 }), null);
    assert.equal(moveIds(ids, 2, {}), null);
  });
});

describe('C1 reorder: writes', () => {
  test('moveRow rewrites contiguous positions in one batch, and the list renders in that order', () => {
    setup(); addItems(['A', 'B', 'C', 'D']);
    const ctx = bind(spec([LIST]));
    const r = moveRow(ctx, 'home.0', 3, { before: 1 });
    assert.equal(r.moved, true);
    assert.deepEqual(names(), ['C', 'A', 'B', 'D']);
    assert.deepEqual(db.query('SELECT pos FROM items ORDER BY pos').map((x) => x.pos), [1, 2, 3, 4]);
    const html = renderScreen(ctx, 'home');
    assert.deepEqual([...html.matchAll(/<span class="item-title">(.*?)<\/span>/g)].map((m) => m[1]), ['C', 'A', 'B', 'D']);
    assert.equal(moveRow(ctx, 'home.0', 3, { before: 1 }).moved, false); // already first
    moveRow(ctx, 'home.0', 3, { after: 4 });
    assert.deepEqual(names(), ['A', 'B', 'D', 'C']);
  });
  test('rows with no position sort last by id, and a move numbers them all', () => {
    setup();
    db.run("INSERT INTO items (name, pos) VALUES ('A', NULL)"); db.run("INSERT INTO items (name, pos) VALUES ('B', 5)"); db.run("INSERT INTO items (name, pos) VALUES ('C', NULL)");
    const ctx = bind(spec([LIST]));
    assert.deepEqual([...renderScreen(ctx, 'home').matchAll(/<span class="item-title">(.*?)<\/span>/g)].map((m) => m[1]), ['B', 'A', 'C']);
    moveRow(ctx, 'home.0', 3, { before: 2 });
    assert.deepEqual(names(), ['C', 'B', 'A']);
    assert.deepEqual(posOf(), ['A:3', 'B:2', 'C:1']);
  });
  test('read access, a missing row or an unknown target refuse', () => {
    setup(); addItems(['A', 'B']);
    assert.throws(() => moveRow(bind(spec([LIST]), 'read'), 'home.0', 1, { after: 2 }), /read access/);
    assert.throws(() => moveRow(bind(spec([LIST])), 'home.0', 99, { after: 2 }), /no longer exists/);
    assert.throws(() => moveRow(bind(spec([LIST])), 'home.0', 1, { after: 99 }), /no longer exists/);
    assert.throws(() => moveRow(bind(spec([{ type: 'note', text: 'x' }])), 'home.0', 1, { after: 2 }), /no longer be reordered/);
    assert.deepEqual(posOf(), ['A:1', 'B:2']);
  });
  test('a scoped collection reorders only the rows of one parent', () => {
    setup();
    db.run("INSERT INTO plans (title) VALUES ('P1')"); db.run("INSERT INTO plans (title) VALUES ('P2')");
    addItems(['A', 'B', 'C'], 1); addItems(['X', 'Y'], 2);
    const s = spec([{ type: 'collection', slot: 'plans', template: { type: 'card', title: '$row.title', children: [
      { type: 'collection', slot: 'items', scope: 'parent', reorder: 'pos', template: { type: 'line', title: '$row.name' } }] } }]);
    assert.deepEqual(validateSpec(s), []);
    const ctx = bind(s);
    const t = reorderTargets(s);
    assert.equal(t.length, 1); assert.equal(t[0].ref, 'plan');
    moveRow(ctx, 'home.0/t/0', 3, { before: 1 }); // C before A, in P1
    assert.deepEqual(db.query("SELECT name FROM items WHERE plan = 1 ORDER BY pos").map((r) => r.name), ['C', 'A', 'B']);
    assert.deepEqual(db.query("SELECT name, pos FROM items WHERE plan = 2 ORDER BY pos").map((r) => `${r.name}:${r.pos}`), ['X:1', 'Y:2']);
    assert.throws(() => moveRow(ctx, 'home.0/t/0', 4, { before: 1 }), /no longer exists/); // X is not in P1's list
    const html = renderScreen(ctx, 'home');
    assert.match(html, /class="rrow"/);
    assert.equal([...html.matchAll(/data-act="row-move"/g)].length, 10);
  });
});

describe('C1 reorder: new rows go to the end', () => {
  test('unscoped: max(position)+1 over the whole slot (form and insert action)', () => {
    setup(); addItems(['A', 'B', 'C']);
    const s = spec([LIST, { type: 'form', slot: 'items', title: 'Add', fields: [{ col: 'name' }, { col: 'kind' }, { col: 'day' }, { col: 'took' }, { col: 'miles' }] },
      { type: 'card', title: 'x', children: [{ type: 'action', label: 'Add', op: 'insert', target: 'items', set: { name: 'Z', kind: 'Push', day: '2026-12-01', took: 60, miles: 1 } }] }]);
    assert.deepEqual(validateSpec(s), []);
    const ctx = bind(s);
    const fd = new Map(Object.entries({ name: 'D', kind: 'Push', day: '2026-12-05', took: '10:00', miles: '2' }));
    submitForm(ctx, 'home.1', { get: (k) => fd.get(k) ?? null });
    assert.equal(db.query("SELECT pos FROM items WHERE name = 'D'")[0].pos, 4);
    runNodeAction(ctx, 'home.2/0', '');
    assert.equal(db.query("SELECT pos FROM items WHERE name = 'Z'")[0].pos, 5);
    assert.deepEqual(names().slice(-2), ['D', 'Z']);
  });
  test('an empty slot starts at 1; an explicit position is kept; nothing changes without reorder', () => {
    setup();
    const ctx = bind(spec([LIST]));
    assert.deepEqual(nextPosition(ctx, 'items'), { key: 'pos', value: 1 });
    assert.equal(nextPosition(bind(spec([{ type: 'note', text: 'x' }])), 'items'), null);
    const s = spec([LIST, { type: 'card', title: 'x', children: [{ type: 'action', label: 'Add', op: 'insert', target: 'items', set: { name: 'Q', pos: 40 } }] }]);
    runNodeAction(bind(s), 'home.1/0', '');
    assert.equal(db.query("SELECT pos FROM items WHERE name = 'Q'")[0].pos, 40);
    const plain = spec([{ type: 'card', title: 'x', children: [{ type: 'action', label: 'Add', op: 'insert', target: 'items', set: { name: 'R' } }] }]);
    runNodeAction(bind(plain), 'home.0/0', '');
    assert.equal(db.query("SELECT pos FROM items WHERE name = 'R'")[0].pos, null);
  });
  test('scoped: max within the same parent only', () => {
    setup();
    db.run("INSERT INTO plans (title) VALUES ('P1')"); db.run("INSERT INTO plans (title) VALUES ('P2')");
    addItems(['A', 'B', 'C'], 1); addItems(['X'], 2);
    const s = spec([{ type: 'collection', slot: 'plans', template: { type: 'card', title: '$row.title', children: [
      { type: 'collection', slot: 'items', scope: 'parent', reorder: 'pos', template: { type: 'line', title: '$row.name' } },
      { type: 'action', label: 'Add', op: 'insert', target: 'items', set: { name: 'N', plan: '$row' } }] } }]);
    const ctx = bind(s);
    assert.deepEqual(validateSpec(s), []);
    assert.deepEqual(nextPosition(ctx, 'items', (k) => (k === 'plan' ? 1 : null)), { key: 'pos', value: 4 });
    assert.deepEqual(nextPosition(ctx, 'items', (k) => (k === 'plan' ? 2 : null)), { key: 'pos', value: 2 });
    runNodeAction(ctx, 'home.0/t/1', '2');
    assert.equal(db.query("SELECT pos FROM items WHERE name = 'N'")[0].pos, 2);
  });
});

describe('C2 search: LIKE escaping and in-place parts', () => {
  test('escapeLike escapes % _ and the backslash', () => {
    assert.equal(escapeLike('50%_off\\x'), '50\\%\\_off\\\\x');
    assert.equal(likePattern('a_b'), '%a\\_b%');
    assert.equal(escapeLike('plain'), 'plain');
  });
  test('typing % or _ matches those characters only, not everything; case-insensitive over several columns', () => {
    setup();
    ['100% cotton', 'a_b', 'axb', 'Back\\slash', 'Plain'].forEach((n) => db.run('INSERT INTO items (name, kind, pos) VALUES (?, ?, ?)', [n, 'Push', 1]));
    const s = spec([
      { type: 'search', slot: 'items', cols: ['name', 'kind'] },
      { type: 'list', slot: 'items', limit: 20, cols: { title: 'name' } },
      { type: 'stats', slot: 'items', items: [{ agg: 'count', label: 'Found' }] },
    ]);
    assert.deepEqual(validateSpec(s), []);
    const ctx = bind(s);
    const shown = (q) => { const p = renderScreenParts(ctx, 'home', { filters: { 'home.0': q } }); return { list: [...p.blocks['home.1'].matchAll(/<span class="item-title">(.*?)<\/span>/g)].map((m) => m[1]), count: /stat-value">(\d+)</.exec(p.blocks['home.2'])[1] }; };
    assert.equal(shown('').list.length, 5);
    assert.deepEqual(shown('%').list, ['100% cotton']);
    assert.deepEqual(shown('_').list, ['a_b']);
    assert.deepEqual(shown('a_b').list, ['a_b']);
    assert.deepEqual(shown('\\').list, ['Back\\slash']);
    assert.deepEqual(shown('PLAIN').list, ['Plain']);
    assert.equal(shown('PLAIN').count, '1');
    assert.equal(shown('push').list.length, 5); // matches the choice column too
    assert.deepEqual(shown('nothing').list, []);
    assert.match(renderScreenParts(ctx, 'home', { filters: { 'home.0': 'nothing' } }).blocks['home.1'], /No matches\./);
    assert.deepEqual(shown("x' OR 1=1 --").list, []); // bound, never spliced
  });
  test('only: renders just the named blocks, tagged with their ref', () => {
    setup(); addItems(['A']);
    const s = spec([{ type: 'search', slot: 'items', cols: ['name'] }, { type: 'list', slot: 'items', cols: { title: 'name' } }]);
    const p = renderScreenParts(bind(s), 'home', { only: new Set(['home.1']), tag: true });
    assert.deepEqual(Object.keys(p.blocks), ['home.1']);
    assert.match(p.main, /^<section class="block" data-bref="home.1">/);
    const search = renderScreenParts(bind(s), 'home', { filters: { 'home.0': 'ab c' } }).blocks['home.0'];
    assert.match(search, /type="search"[^>]*value="ab c"/);
    assert.match(search, /aria-label="Search name"/);
    assert.doesNotMatch(search, /search-clear"[^>]*hidden/);
  });
});

describe('C3 share: text building', () => {
  test('each date format from the closed list', () => {
    const d = '2026-12-05'; // a Saturday
    assert.equal(formatShareDate(d, 'YYYY-MM-DD'), '2026-12-05');
    assert.equal(formatShareDate(d, 'D MMM'), '5 Dec');
    assert.equal(formatShareDate(d, 'D MMM YYYY'), '5 Dec 2026');
    assert.equal(formatShareDate(d, 'ddd D MMM'), 'Sat 5 Dec');
    assert.equal(formatShareDate(d, 'dddd D MMMM'), 'Saturday 5 December');
    assert.equal(formatShareDate('2026-01-09T07:30', 'ddd D MMM'), 'Fri 9 Jan'); // a datetime uses its day
    assert.equal(formatShareDate('not a date', 'D MMM'), 'not a date');
    assert.equal(formatShareDate('2026-02-31', 'D MMM'), '2026-02-31');
    assert.equal(formatShareDate(d), '5 Dec');
  });
  test('shareLine and shareText: placeholders, empties, title line', () => {
    assert.deepEqual(sharePlaceholders('{a} · {b} min {c}'), ['a', 'b', 'c']);
    const cell = (k) => ({ a: 'x', b: '', c: null }[k]);
    assert.equal(shareLine('{a} · {b} min {c}', cell), 'x · min');
    const rows = [{ a: '1' }, { a: '2' }];
    assert.equal(shareText({ line: 'n{a}', title: 'Runs' }, rows, (r, k) => r[k]), 'Runs\nn1\nn2');
    assert.equal(shareText({ line: 'n{a}' }, rows, (r, k) => r[k]), 'n1\nn2');
  });
  test('shareListText: the rows the list shows (sort, limit, search, filter), a date format and a duration column', () => {
    setup();
    db.run("INSERT INTO items (name, kind, pos, day, took, miles) VALUES ('Easy', 'Push', 1, '2026-12-05', 1800, 3.1)");
    db.run("INSERT INTO items (name, kind, pos, day, took, miles) VALUES ('Long run', 'Pull', 2, '2026-12-03', 5025, 12)");
    db.run("INSERT INTO items (name, kind, pos, day, took, miles) VALUES ('Hills', 'Push', 3, '2026-12-01', 2400, 1250.5)");
    const s = spec([
      { type: 'search', slot: 'items', cols: ['name'] },
      { type: 'list', slot: 'items', title: 'Runs', limit: 2, sort: { col: 'day', dir: 'desc' }, cols: { title: 'name' }, share: { line: '{day} · {name} · {took} · {miles} mi', date: 'ddd D MMM', title: 'Runs this week' } },
    ]);
    assert.deepEqual(validateSpec(s), []);
    const ctx = bind(s);
    const r = shareListText(ctx, 'home.1');
    assert.equal(r.text, 'Runs this week\nSat 5 Dec · Easy · 30:00 · 3.1 mi\nThu 3 Dec · Long run · 1:23:45 · 12 mi');
    assert.equal(r.count, 2);
    const q = shareListText(ctx, 'home.1', { filters: { 'home.0': 'hill' } });
    assert.equal(q.text, 'Runs this week\nTue 1 Dec · Hills · 40:00 · 1,250.5 mi');
    const none = shareListText(ctx, 'home.1', { filters: { 'home.0': 'zzz' } });
    assert.equal(none.count, 0);
    assert.throws(() => shareListText(ctx, 'home.0'), /nothing to share/);
    const html = renderScreen(ctx, 'home');
    assert.match(html, /data-act="list-share" data-block="home.1" aria-label="Share Runs as text"/);
  });
});

describe('backward compatibility', () => {
  test('every seed, gallery spec and fixture still validates with zero errors', async () => {
    const all = [...CATALOG.map((c) => [`seed:${c.key}`, c.spec]), ...GALLERY.map((g) => [`gallery:${g.key}`, g.spec]), ['trainingLog', trainingLog], ['workoutCards', workoutCards]];
    const root = new URL('../fixtures/', import.meta.url);
    const walk = async (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) await walk(u);
        else if (e.name.endsWith('.mjs')) {
          const mod = await import(u.href);
          for (const [k, v] of Object.entries(mod)) if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.needs)) all.push([`${e.name}:${k}`, v]);
        }
      }
    };
    await walk(root);
    assert.ok(all.length > 20, `only ${all.length} specs found`);
    for (const [k, spec] of all) assert.deepEqual(validateSpec(spec), [], k);
  });
  test('a list without reorder or share draws exactly as before (no handles, no header, same row markup)', () => {
    setup(); addItems(['A']);
    const html = renderScreen(bind(spec([{ type: 'list', slot: 'items', title: 'T', cols: { title: 'name' } }])), 'home');
    assert.doesNotMatch(html, /rrow|rhandle|share-btn|block-head/);
    assert.match(html, /<section class="block"><h3 class="block-title">T<\/h3>/);
  });
});
