// Toolkit v2 (0.14.0): tags columns. Pure helpers (js/tags.js), the SQL "has" condition on a real sql.js database,
// binding to existing text columns (kindsFit / matchTable), and storing typed tags (render.js typedValue).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { parseTags, formatTags, tagsText, cellHasTag, hasTagCond, allTags, TAGS_MAX, TAG_MAX_LEN } from '../../js/tags.js';
import { helpers, whereCond, typedValue, fmt, editFields, updateRow, renderScreen } from '../../js/render.js';
import { kindsFit, matchTable, validateSpec } from '../../js/spec.js';

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}

describe('parseTags', () => {
  test('a JSON array of strings', () => assert.deepEqual(parseTags('["work","health"]'), ['work', 'health']));
  test('an array as is', () => assert.deepEqual(parseTags(['a', ' b ']), ['a', 'b']));
  test('plain "a, b" text from an existing text column', () => assert.deepEqual(parseTags('work, health ,gym'), ['work', 'health', 'gym']));
  test('null, undefined, empty and blank give no tags', () => {
    for (const v of [null, undefined, '', '   ', '[]', {}, () => 1]) assert.deepEqual(parseTags(v), [], String(v));
  });
  test('junk never throws: broken JSON is read as plain text, non-string items are dropped', () => {
    assert.deepEqual(parseTags('["a",'), ['["a"']);
    assert.deepEqual(parseTags('[1, {"x": 2}, null, "x", true]'), ['1', 'x']);
    assert.deepEqual(parseTags('{"a":1}'), ['{"a":1}']);
    assert.deepEqual(parseTags(7), ['7']);
    assert.deepEqual(parseTags(NaN), []);
  });
  test('trims, collapses spaces, drops empties and case-insensitive repeats (first spelling wins)', () => {
    assert.deepEqual(parseTags('["Work", "work", " deep   focus ", "", "WORK"]'), ['Work', 'deep focus']);
    assert.deepEqual(parseTags(',, a,,A ,'), ['a']);
  });
  test(`at most ${TAGS_MAX} tags of at most ${TAG_MAX_LEN} characters`, () => {
    assert.equal(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, TAGS_MAX);
    assert.equal(parseTags(['x'.repeat(60)])[0].length, TAG_MAX_LEN);
    assert.equal([...parseTags(['🌿'.repeat(50)])[0]].length, TAG_MAX_LEN); // code points, not UTF-16 units
  });
});

describe('formatTags, tagsText, cellHasTag, allTags', () => {
  test('formatTags stores a clean JSON array, and null for no tags', () => {
    assert.equal(formatTags(['work', ' Work', 'gym']), '["work","gym"]');
    assert.equal(formatTags('a, b'), '["a","b"]');
    assert.equal(formatTags([]), null);
    assert.equal(formatTags(null), null);
    assert.deepEqual(parseTags(formatTags(['a, b'])), ['a, b']); // a comma inside one tag survives the JSON round trip
  });
  test('tagsText is "a, b" for CSV and search', () => {
    assert.equal(tagsText('["work","health"]'), 'work, health');
    assert.equal(tagsText(null), '');
  });
  test('cellHasTag is case-insensitive and exact per tag', () => {
    assert.equal(cellHasTag('["Work","health"]', 'work'), true);
    assert.equal(cellHasTag('["workout"]', 'work'), false);
    assert.equal(cellHasTag('work, gym', 'gym'), true);
    assert.equal(cellHasTag(null, 'x'), false);
    assert.equal(cellHasTag('["a"]', ''), false);
  });
  test('allTags: most used first, then A to Z, first spelling kept', () => {
    assert.deepEqual(allTags(['["b","a"]', '["A","c"]', null, 'c, d', '["c"]']), ['c', 'a', 'b', 'd']);
    assert.deepEqual(allTags([{ t: '["x"]' }, { t: '["y","x"]' }], 't'), ['x', 'y']);
    assert.deepEqual(allTags(null), []);
  });
});

describe('hasTagCond on a real sql.js database', () => {
  beforeEach(async () => {
    await freshDb();
    db.run('CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT, tags TEXT)');
    const cells = ['["Work","health"]', 'work, gym', 'junk', null, '5', '{"a":1}', '[1,"x"]', '["50%_off"]', '[', '["workout"]', '[]'];
    cells.forEach((c, i) => db.run('INSERT INTO notes (body, tags) VALUES (?, ?)', [`n${i + 1}`, c]));
  });
  const spec = { name: 'N', needs: [{ slot: 'notes', access: 'write', columns: [{ key: 'body', kind: 'text' }, { key: 'tags', kind: 'tags' }] }], blocks: [] };
  const iface = { spec, bindings: { notes: { table: 'notes', access: 'write', columns: { body: 'body', tags: 'tags' } } } };
  const ids = (tag) => { const c = hasTagCond(helpers(iface), 'notes', 'tags', tag); return db.query(`SELECT id FROM notes WHERE ${c.sql} ORDER BY id`, c.params).map((r) => r.id); };
  test('sql.js has JSON1 (json_valid, json_type, json_each)', () => {
    assert.deepEqual(db.query(`SELECT json_valid('["a"]') AS v, json_type('["a"]') AS t, (SELECT COUNT(*) FROM json_each('["a","b"]')) AS n`), [{ v: 1, t: 'array', n: 2 }]);
  });
  test('JSON arrays match per tag, case-insensitively; plain "a, b" text matches too', () => {
    assert.deepEqual(ids('work'), [1, 2]);
    assert.deepEqual(ids('HEALTH'), [1]);
    assert.deepEqual(ids('gym'), [2]);
  });
  test('a tag is matched whole: "work" does not match "workout"', () => assert.deepEqual(ids('workout'), [10]));
  test('LIKE wildcards in a tag are literal', () => {
    assert.deepEqual(ids('50%_off'), [8]);
    assert.deepEqual(ids('50'), []);
  });
  test('junk cells never break the query; they read like parseTags reads them', () => {
    assert.deepEqual(ids('junk'), [3]);
    assert.deepEqual(ids('x'), [7]);
    assert.deepEqual(ids('1'), [7]);
    assert.deepEqual(ids('a'), []); // an object is not a tag list
    assert.deepEqual(ids('5'), []); // a JSON number is not a list either
  });
  test('the SQL agrees with cellHasTag on every cell', () => {
    const rows = db.query('SELECT id, tags FROM notes');
    for (const tag of ['work', 'gym', 'health', 'junk', 'x', '50%_off', 'workout']) {
      assert.deepEqual(ids(tag), rows.filter((r) => cellHasTag(r.tags, tag)).map((r) => r.id), tag);
    }
  });
  test('whereCond turns op "has" into the tag condition; other ops are unchanged', () => {
    const h = helpers(iface);
    assert.deepEqual(whereCond(h, 'notes', { col: 'tags', op: 'has', value: 'gym' }), hasTagCond(h, 'notes', 'tags', 'gym'));
    assert.deepEqual(whereCond(h, 'notes', { col: 'body', op: 'eq', value: 'n1' }), { sql: '"body" = ?', params: ['n1'] });
  });
  test('a list with where has shows only the tagged rows; a filter on a tags column filters by one tag', () => {
    const s = { name: 'N', minVersion: '0.14.0', needs: spec.needs, blocks: [
      { type: 'filter', slot: 'notes', col: 'tags' },
      { type: 'list', slot: 'notes', cols: { title: 'body' }, where: [{ col: 'tags', op: 'has', value: 'work' }] },
      { type: 'list', slot: 'notes', cols: { title: 'body' }, limit: 20 },
    ] };
    assert.deepEqual(validateSpec(s), []);
    const f = { spec: s, bindings: iface.bindings };
    const titles = (filters) => [...renderScreen(f, 'home', { filters }).matchAll(/<section class="block">.*?<\/section>/gs)].slice(1)
      .map((m) => [...m[0].matchAll(/class="item-title">([^<]*)</g)].map((x) => x[1]).sort());
    // No filter: the first list has the two "work" rows; the second is not filtered at all.
    const all = titles({});
    assert.deepEqual(all[0], ['n1', 'n2']);
    assert.equal(all[1].length, 11);
    // The "gym" filter chip applies to both lists on the slot: only n2 is tagged gym.
    assert.deepEqual(titles({ 'home.0': 'gym' }), [['n2'], ['n2']]);
  });
});

describe('binding a tags or longtext slot to an existing text column (Review 1 #2)', () => {
  test('kindsFit', () => {
    assert.equal(kindsFit('tags', 'text'), true);
    assert.equal(kindsFit('longtext', 'text'), true);
    assert.equal(kindsFit('tags', 'tags'), true);
    assert.equal(kindsFit('text', 'longtext'), true);
    assert.equal(kindsFit('text', 'tags'), false); // plain text written into a tags column would not be a list
    assert.equal(kindsFit('tags', 'number'), false);
    assert.equal(kindsFit('longtext', 'choice'), false);
    assert.equal(kindsFit('tags', 'longtext'), false);
    // unchanged
    assert.equal(kindsFit('choice', 'text'), true);
    assert.equal(kindsFit('text', 'choice'), false);
  });
  test('matchTable binds them to the text columns of a real table, by name first', async () => {
    await freshDb();
    db.run('CREATE TABLE journal (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, entry TEXT, labels TEXT, mood REAL)');
    const need = { slot: 'journal', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'entry', kind: 'longtext' }, { key: 'labels', kind: 'tags' }] };
    const m = matchTable(need, 'journal');
    assert.equal(m.ok, true);
    assert.deepEqual(m.columns, { day: 'day', entry: 'entry', labels: 'labels' });
    assert.equal(m.nameMatches, 3);
    const other = matchTable({ ...need, columns: [{ key: 'notes', kind: 'longtext' }, { key: 'tags', kind: 'tags' }] }, 'journal');
    assert.equal(other.ok, true); // no name match: any free text column will do
    assert.equal(matchTable({ ...need, columns: [{ key: 'mood', kind: 'tags' }] }, 'journal').columns.mood, 'entry');
  });
  test('createTable stores both kinds in TEXT columns, which read back as text', async () => {
    await freshDb();
    db.createTable('j2', [{ key: 'labels', kind: 'tags' }, { key: 'entry', kind: 'longtext' }]);
    assert.deepEqual(db.columns('j2').map((c) => [c.name, c.type, c.kind]), [['labels', 'TEXT', 'text'], ['entry', 'TEXT', 'text']]);
  });
});

describe('storing and showing tags and long text', () => {
  test('typedValue: tags typed as "a, b" are stored as a JSON array; long text keeps its line breaks', () => {
    assert.equal(typedValue('work, gym, Work', { kind: 'tags' }, null, 'Tags'), '["work","gym"]');
    assert.equal(typedValue('["a"]', { kind: 'tags' }, null, 'Tags'), '["a"]');
    assert.equal(typedValue(',,', { kind: 'tags' }, null, 'Tags'), null);
    assert.equal(typedValue('line 1\r\nline 2\rline 3', { kind: 'longtext' }, null, 'Notes'), 'line 1\nline 2\nline 3');
  });
  test('fmt shows tags as "a, b" and an empty tags cell as a dash', () => {
    assert.equal(fmt('["work","gym"]', { kind: 'tags' }), 'work, gym');
    assert.equal(fmt('[]', { kind: 'tags' }), '—');
    assert.equal(fmt('a\nb', { kind: 'longtext' }), 'a\nb');
  });
  test('the edit sheet shows tags as "a, b" and saves them back as JSON', async () => {
    await freshDb();
    db.run('CREATE TABLE j (id INTEGER PRIMARY KEY AUTOINCREMENT, labels TEXT, entry TEXT)');
    db.run('INSERT INTO j (labels, entry) VALUES (?, ?)', ['["work","gym"]', 'a\nb']);
    const s = { name: 'J', minVersion: '0.14.0', needs: [{ slot: 'j', access: 'write', columns: [{ key: 'labels', kind: 'tags' }, { key: 'entry', kind: 'longtext' }] }], blocks: [{ type: 'list', slot: 'j', cols: { title: 'entry' }, edit: true }] };
    const f = { spec: s, bindings: { j: { table: 'j', access: 'write', columns: { labels: 'labels', entry: 'entry' } } } };
    const ef = editFields(f, 'j', 1);
    assert.equal(ef.fields.find((x) => x.label && x.value === 'work, gym') !== undefined, true);
    updateRow(f, 'j', 1, { get: (k) => ({ labels: 'gym, home', entry: 'x\r\ny' }[k]) });
    assert.deepEqual(db.query('SELECT labels, entry FROM j'), [{ labels: '["gym","home"]', entry: 'x\ny' }]);
  });
});
