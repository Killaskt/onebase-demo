// Toolkit v2 (0.14.0): blocks inside containers at screen level are addressed "<screen>.<i>/<j>"; filters, searches, forms,
// lists, rules and row controls find them by that address. Also the tags and long text UI: the chip input, filter chips,
// forms, the edit sheet, My Base (chips, search, CSV) and import.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreenParts, renderScreen, setNow, submitForm, shareListText, editFields, editFieldRow, updateRow, toggleRowCol } from '../../js/render.js';
import { blockAt, screenNodes, nodeAt, allNodes, validateSpec, rowSlotsOf } from '../../js/spec.js';
import { tagsFieldHtml, addTags, removeTag, suggestionsFor } from '../../js/tag-input.js';
import { tagColumns, tagValues, tableRows, tableCsvRows, fieldStats } from '../../js/base-data.js';
import { entrySheet, tableScreen } from '../../js/my-base.js';
import { META_SQL } from '../../js/seed.js';
import { convertCell, guessMapping, validateMapping } from '../../js/import.js';
import { importTargets } from '../../js/import-store.js';

const NOW = new Date(2026, 5, 17, 10, 0, 0);
const clone = (o) => JSON.parse(JSON.stringify(o));
const NEEDS = [{ slot: 'entries', access: 'write', columns: [
  { key: 'day', kind: 'date' }, { key: 'title', kind: 'text' }, { key: 'body', kind: 'longtext' }, { key: 'tags', kind: 'tags' }, { key: 'done', kind: 'boolean' },
] }];
const BIND = { entries: { table: 'entries', access: 'write', columns: { day: 'day', title: 'title', body: 'body', tags: 'tags', done: 'done' } } };
const ROWS = [
  ['2026-06-15', 'Alpha', 'first line\nsecond line', '["work","home"]', 0],
  ['2026-06-16', 'Beta', 'beta body', '["home"]', 0],
  ['2026-06-17', 'Gamma', 'gamma body', null, 1],
];
// Home: a stack that holds a tags filter and a search; a row that holds a list and a stats block; a section with a
// collection (with a toggle); the form on the 'new' screen sits inside a stack too.
const SPEC = {
  name: 'Notes', minVersion: '0.14.0', needs: NEEDS,
  screens: [
    { id: 'home', title: 'Notes', blocks: [
      { type: 'stack', children: [
        { type: 'search', slot: 'entries', cols: ['title', 'body', 'tags'] },
        { type: 'filter', slot: 'entries', col: 'tags' },
      ] },
      { type: 'row', children: [
        { type: 'list', slot: 'entries', cols: { title: 'title', subtitle: 'body', value: 'day' }, share: { line: '{title}' }, edit: true },
        { type: 'stats', slot: 'entries', items: [{ agg: 'count', label: 'Notes' }] },
      ] },
      { type: 'section', title: 'Tick off', children: [
        { type: 'collection', slot: 'entries', template: { type: 'line', title: '$row.title', children: [{ type: 'toggle', col: 'done' }] } },
      ] },
      { type: 'button', label: 'New', to: 'new', style: 'link' },
    ] },
    { id: 'new', title: 'New', blocks: [{ type: 'stack', children: [{ type: 'form', slot: 'entries', submit: 'Save', then: 'home', fields: [{ col: 'day' }, { col: 'title' }, { col: 'body', optional: true }, { col: 'tags', optional: true }] }] }] },
  ],
};
const iface = { id: 'n', spec: SPEC, bindings: BIND };

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  db.batch((exec) => {
    META_SQL.forEach((s) => exec(s));
    exec('CREATE TABLE entries (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, title TEXT, body TEXT, tags TEXT, done BOOLEAN)');
    for (const r of ROWS) exec('INSERT INTO entries (day, title, body, tags, done) VALUES (?, ?, ?, ?, ?)', r);
    exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['n', JSON.stringify(SPEC), JSON.stringify(BIND), '[]', 1, null]);
  });
  setNow(NOW);
});
afterEach(() => setNow(null));

describe('addresses', () => {
  test('the spec is valid', () => assert.deepEqual(validateSpec(SPEC), []));
  test('blockAt reads top-level refs as before and nested refs through containers only', () => {
    assert.equal(blockAt(SPEC, 'home.0').type, 'stack');
    assert.equal(blockAt(SPEC, 'home.0/1').type, 'filter');
    assert.equal(blockAt(SPEC, 'home.1/0').type, 'list');
    assert.equal(blockAt(SPEC, 'home.2/0').type, 'collection');
    assert.equal(blockAt(SPEC, 'new.0/0').type, 'form');
    assert.equal(blockAt(SPEC, 'home.3').type, 'button');
    assert.equal(blockAt(SPEC, 'home.2/0/t'), null); // a template is not a screen block
    assert.equal(blockAt(SPEC, 'home.2/0/0'), null); // a collection has no children to address
    assert.equal(blockAt(SPEC, 'home.0/9'), null);
    assert.equal(blockAt(SPEC, 'home.3/0'), null); // a button holds nothing
    assert.equal(blockAt(SPEC, 'home.0/x'), null);
    assert.equal(blockAt(SPEC, 'nope.0/0'), null);
  });
  test('screenNodes lists every screen-level node with its address, in drawing order, not entering templates', () => {
    assert.deepEqual(screenNodes(SPEC, 'home').map((x) => `${x.ref}:${x.node.type}`), [
      'home.0:stack', 'home.0/0:search', 'home.0/1:filter', 'home.1:row', 'home.1/0:list', 'home.1/1:stats', 'home.2:section', 'home.2/0:collection', 'home.3:button',
    ]);
    assert.deepEqual(screenNodes(SPEC, 'nope'), []);
  });
  test('every screenNodes address is the one nodeAt and allNodes use', () => {
    const all = allNodes(SPEC).map((x) => x.addr);
    for (const { ref, node } of screenNodes(SPEC, 'home')) { assert.ok(all.includes(ref), ref); assert.equal(nodeAt(SPEC, ref).node, node); }
  });
});

describe('filters, searches and lists find each other wherever they sit', () => {
  const titles = (p) => [...new Set([...p.main.matchAll(/class="item-title">([^<]*)</g)].map((m) => m[1]))].sort();
  const stat = (p) => (p.main.match(/stat-value">(\d+)</) || [])[1];
  const draw = (filters, opts = {}) => renderScreenParts(iface, 'home', { now: NOW, filters, tag: true, ...opts });
  test('a nested tags filter narrows a nested list, a stats block and a collection', () => {
    assert.deepEqual(titles(draw({})), ['Alpha', 'Beta', 'Gamma']);
    const p = draw({ 'home.0/1': 'work' });
    assert.deepEqual(titles(p), ['Alpha']);
    assert.equal(stat(p), '1');
  });
  test('the tag chips of the nested filter are one per tag, tall, and carry the nested address', () => {
    const p = draw({ 'home.0/1': 'home' });
    assert.match(p.main, /<div class="fchips tk-tall" data-chips="home.0\/1"/);
    const chips = [...p.main.matchAll(/data-act="filter-set" data-block="home.0\/1" data-value="([^"]*)" aria-pressed="(true|false)"/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(chips, [['', 'false'], ['home', 'true'], ['work', 'false']]); // most used first
    assert.deepEqual(titles(p), ['Alpha', 'Beta']);
  });
  test('a nested search narrows by title, body and tag text', () => {
    assert.deepEqual(titles(draw({ 'home.0/0': 'beta' })), ['Beta']);
    assert.deepEqual(titles(draw({ 'home.0/0': 'second line' })), ['Alpha']);
    assert.match(draw({ 'home.0/0': 'zzz' }).main, /No matches\./);
  });
  test('a search block updates only the blocks it filters, found by address', () => {
    const p = renderScreenParts(iface, 'home', { now: NOW, filters: { 'home.0/0': 'beta' }, tag: true, only: new Set(['home.1/0', 'home.1/1', 'home.2/0']) });
    assert.deepEqual(Object.keys(p.blocks), ['home.1/0', 'home.1/1', 'home.2/0']);
    assert.ok(p.blocks['home.1/0'].startsWith('<section class="block" data-bref="home.1/0">'));
    assert.deepEqual(titles(p), ['Beta']);
    assert.equal(p.main.includes('searchbox'), false);
  });
  test('a top-level filter still narrows a list inside a container', () => {
    const spec = clone(SPEC);
    spec.screens[0].blocks.unshift({ type: 'filter', slot: 'entries', col: 'title' });
    const i2 = { id: 'n', spec, bindings: BIND };
    const p = renderScreenParts(i2, 'home', { now: NOW, filters: { 'home.0': 'Beta' } });
    assert.deepEqual(titles(p), ['Beta']);
  });
  test('the list subtitle of a long text column is a one-line preview', () => {
    const p = draw({});
    assert.match(p.main, /<span class="item-sub clamp1">first line second line<\/span>/);
  });
});

describe('forms, shares, rules and row controls by nested address', () => {
  test('a form inside a stack submits by its address, tags and long text stored', () => {
    const fd = new FormData();
    fd.set('day', '2026-06-18'); fd.set('title', 'Delta'); fd.set('body', 'one\r\ntwo'); fd.set('tags', '["Work", "work", "new"]');
    const r = submitForm(iface, 'new.0/0', fd, {});
    assert.equal(r.table, 'entries');
    assert.equal(r.then, 'home');
    const row = db.query('SELECT * FROM entries WHERE title = ?', ['Delta'])[0];
    assert.equal(row.body, 'one\ntwo');
    assert.equal(row.tags, '["Work","new"]');
  });
  test('tags typed as "a, b" and an empty optional tags field', () => {
    const fd = new FormData();
    fd.set('day', '2026-06-18'); fd.set('title', 'Eps'); fd.set('body', ''); fd.set('tags', 'x, y ,x');
    submitForm(iface, 'new.0/0', fd, {});
    assert.equal(db.query('SELECT tags FROM entries WHERE title = ?', ['Eps'])[0].tags, '["x","y"]');
    const fd2 = new FormData();
    fd2.set('day', '2026-06-18'); fd2.set('title', 'Zeta'); fd2.set('body', ''); fd2.set('tags', '');
    submitForm(iface, 'new.0/0', fd2, {});
    assert.equal(db.query('SELECT tags FROM entries WHERE title = ?', ['Zeta'])[0].tags, null);
  });
  test('the form is drawn with the nested address, a chip input and a textarea', () => {
    const p = renderScreenParts(iface, 'new', { now: NOW });
    assert.match(p.main, /<form class="card form" data-form="new.0\/0">/);
    assert.match(p.main, /<textarea id="f-new-0-0-body" name="body" rows="4" >/);
    assert.match(p.main, /data-tagsin/);
    assert.match(p.main, /<input type="hidden" name="tags" value="" data-tags-value>/);
  });
  test('the list share text of a nested list follows the filters', () => {
    const r = shareListText(iface, 'home.1/0', { now: NOW, filters: { 'home.0/1': 'work' } });
    assert.equal(r.count, 1);
    assert.match(r.text, /Alpha/);
    assert.throws(() => shareListText(iface, 'home.1/1', { now: NOW }), /nothing to share/);
  });
  test('a toggle in a collection inside a section answers to its address', () => {
    const p = renderScreenParts(iface, 'home', { now: NOW });
    assert.match(p.main, /data-act="row-toggle" data-node="home.2\/0\/t\/0" data-rows="1"/);
    toggleRowCol(iface, 'home.2/0/t/0', '1');
    assert.equal(db.query('SELECT done FROM entries WHERE id = 1')[0].done, 1);
  });
  test('rowSlotsOf and scope resolution see through containers', () => {
    const spec = clone(SPEC);
    spec.screens[0].blocks[1].children[0].open = 'new';
    assert.deepEqual(rowSlotsOf(spec, 'new'), ['entries']);
  });
});

describe('tags and long text controls', () => {
  test('pure helpers: add, remove, suggestions', () => {
    assert.deepEqual(addTags(['a'], 'b, A , c'), ['a', 'b', 'c']);
    assert.deepEqual(addTags([], '  '), []);
    assert.deepEqual(addTags('["x"]', 'y'), ['x', 'y']);
    assert.deepEqual(removeTag(['a', 'B', 'c'], 'b'), ['a', 'c']);
    assert.deepEqual(suggestionsFor(['a'], ['A', 'b', 'c']), ['b', 'c']);
    assert.equal(suggestionsFor([], Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 12);
  });
  test('tagsFieldHtml: chips, hidden JSON value, suggestions not yet chosen, escaping', () => {
    const out = tagsFieldHtml({ key: 'tags', label: 'Tags' }, ['a<b', 'c'], ['c', 'd', 'e"f'], 'f1');
    assert.match(out, /name="tags" value="\[&quot;a&lt;b&quot;,&quot;c&quot;\]" data-tags-value/);
    assert.match(out, /<button type="button" class="tchip" data-act="tag-remove" data-tag="a&lt;b" aria-label="Remove tag a&lt;b">/);
    assert.match(out, /data-act="tag-add" data-tag="d"/);
    assert.match(out, /data-tag="e&quot;f"/);
    assert.equal(out.includes('data-act="tag-add" data-tag="c"'), false);
    assert.equal(out.includes('<b>'), false);
    assert.match(out, /placeholder="Add another"/);
    assert.match(tagsFieldHtml({ key: 'tags', label: 'Tags' }, [], [], 'f2'), /data-tags-sugg role="group" aria-label="Tags you used before" hidden/);
  });
  test('the edit sheet: tags as the chip input, long text as a textarea, saved back', () => {
    const m = editFields(iface, 'entries', 1);
    const tags = m.fields.find((f) => f.key === 'tags');
    const body = m.fields.find((f) => f.key === 'body');
    assert.equal(tags.value, 'work, home');
    assert.deepEqual(tags.used, ['home', 'work']);
    assert.match(editFieldRow(tags, tags.value), /data-tagsin/);
    assert.match(editFieldRow(tags, tags.value), /value="\[&quot;work&quot;,&quot;home&quot;\]"/);
    assert.match(editFieldRow(body, body.value), /<textarea id="ef-body" name="body" rows="4" >first line\nsecond line<\/textarea>/);
    const fd = new FormData();
    for (const f of m.fields) fd.set(f.key, f.kind === 'tags' ? '["work","new"]' : f.kind === 'boolean' ? '0' : f.value);
    updateRow(iface, 'entries', 1, fd);
    assert.equal(db.query('SELECT tags FROM entries WHERE id = 1')[0].tags, '["work","new"]');
  });
  test('a tags filter on a table with plain "a, b" text still works', () => {
    db.run('UPDATE entries SET tags = ? WHERE id = 3', ['home, family']);
    const p = renderScreenParts(iface, 'home', { now: NOW, filters: { 'home.0/1': 'family' } });
    assert.deepEqual([...new Set([...p.main.matchAll(/class="item-title">([^<]*)</g)].map((m) => m[1]))], ['Gamma']);
  });
});

describe('My Base: tags as chips, search, edit, CSV', () => {
  test('tagColumns names the table columns bound as tags, by kind in the spec', () => {
    assert.deepEqual([...tagColumns('entries')], ['tags']);
    assert.deepEqual([...tagColumns('nothing')], []);
    assert.deepEqual(tagValues('entries', 'tags'), ['home', 'work']);
    assert.deepEqual(tagValues('entries', 'no;col'), []);
  });
  test('search matches a tag, not the brackets of its stored form', () => {
    const titles = (q) => tableRows('entries', { q }, { now: NOW }).rows.map((r) => r.title).sort();
    assert.deepEqual(titles('work'), ['Alpha']);
    assert.deepEqual(titles('HOM'), ['Alpha', 'Beta']);
    assert.deepEqual(titles('["'), []);
    assert.deepEqual(titles('"'), []);
    assert.deepEqual(titles('beta'), ['Beta']);
    assert.deepEqual(titles('100%'), []);
  });
  test('Export CSV writes tags as "a, b"', () => {
    const { header, rows } = tableCsvRows('entries', {}, { now: NOW });
    const t = header.indexOf('tags');
    assert.deepEqual(rows.map((r) => r[t]).sort(), ['', 'home', 'work, home']);
  });
  test('the table view shows tags as chips; the entry sheet edits them with the chip input', () => {
    const html = tableScreen({ id: 'entries', tab: 'entries', q: '', sort: 'newest', period: 'all', filter: null }, { now: NOW });
    assert.match(html, /<span class="tk-badges tv-tags"><span class="tk-badge">work<\/span><span class="tk-badge">home<\/span><\/span>/);
    assert.equal(html.includes('[&quot;work&quot;'), false);
    const sheet = entrySheet({ kind: 'entry', table: 'entries', rid: 1, values: {}, links: [], confirm: false });
    assert.match(sheet, /data-tagsin/);
    assert.match(sheet, /name="tags" value="\[&quot;work&quot;,&quot;home&quot;\]" data-tags-value data-orig="\[&quot;work&quot;,&quot;home&quot;\]"/);
  });
  test('the Fields tab says Tags', () => {
    assert.equal(fieldStats('entries').find((f) => f.name === 'tags').kind, 'tags');
    assert.match(tableScreen({ id: 'entries', tab: 'fields', q: '', sort: 'newest', period: 'all', filter: null }, { now: NOW }), /Tags · filled in 2 of 3/);
  });
});

describe('import maps "a, b" or a JSON list into a tags column', () => {
  test('convertCell', () => {
    assert.equal(convertCell('work, home', 'text', null, 'tags'), '["work","home"]');
    assert.equal(convertCell('["work","Home","work"]', 'text', null, 'tags'), '["work","Home"]');
    assert.equal(convertCell(['a', 'b'], 'text', null, 'tags'), '["a","b"]');
    assert.equal(convertCell('', 'text', null, 'tags'), null);
    assert.equal(convertCell(' , ', 'text', null, 'tags'), null);
    assert.equal(convertCell('plain', 'text', null, 'text'), 'plain');
  });
  test('the import targets say which columns are tags, and a tags column accepts text only', () => {
    const t = importTargets().find((x) => x.table === 'entries');
    assert.deepEqual(t.columns.find((c) => c.name === 'tags'), { name: 'tags', kind: 'tags' });
    assert.equal(t.columns.find((c) => c.name === 'title').kind, 'text');
    const m = { target: { interfaceId: t.interfaceId, table: 'entries' }, columns: { Labels: { to: 'tags', as: 'text' }, N: { to: 'day', as: 'text' } } };
    assert.equal(validateMapping({ ...m, columns: { Labels: { to: 'tags', as: 'text' } } }, ['Labels'], [t]).ok, true);
    assert.equal(validateMapping({ ...m, columns: { Labels: { to: 'tags', as: 'number' } } }, ['Labels'], [t]).ok, false);
  });
  test('a column named tags in the file maps to the tags column', () => {
    const t = importTargets().find((x) => x.table === 'entries');
    const g = guessMapping(['Title', 'Tags'], [{ name: 'Title', type: 'text' }, { name: 'Tags', type: 'text' }], [t]);
    assert.equal(g.mapping.columns.Tags.to, 'tags');
    assert.equal(g.mapping.columns.Tags.as, 'text');
  });
});
