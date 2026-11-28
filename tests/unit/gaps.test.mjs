// js/gaps.js against fake-indexeddb and the vendored sql.js, set up the way db.test.mjs does it.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { GAPS_SQL, recordGaps, listGaps, clearGaps, gapsAsText } from '../../js/gaps.js';
import { META_SQL } from '../../js/seed.js';

async function boot() {
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}

beforeEach(async () => { globalThis.indexedDB = new IDBFactory(); await boot(); });

describe('gap log', () => {
  test('the table is part of the meta tables', () => {
    assert.ok(META_SQL.includes(GAPS_SQL));
    assert.match(GAPS_SQL, /_ob_gaps/);
  });
  test('listing before the table exists is empty, and recording creates it', async () => {
    assert.deepEqual(listGaps(), []);
    assert.equal(gapsAsText(), '');
    assert.equal(await recordGaps(['Bottom bar'], 'Training Log'), 1);
    assert.equal(listGaps().length, 1);
  });
  test('works after the meta tables are created too', async () => {
    META_SQL.forEach((sql) => db.run(sql));
    assert.deepEqual(listGaps(), []);
    await recordGaps(['x'], 'A');
    assert.equal(listGaps()[0].text, 'x');
  });
  test('records text, interface and date; newest first', async () => {
    await recordGaps(['First'], 'A');
    await recordGaps(['Second', 'Third'], 'B');
    const rows = listGaps();
    assert.deepEqual(rows.map((r) => r.text), ['Third', 'Second', 'First']);
    assert.deepEqual(rows.map((r) => r.iface), ['B', 'B', 'A']);
    assert.ok(!Number.isNaN(Date.parse(rows[0].at)));
  });
  test('identical text for the same interface is stored once; another interface keeps its own', async () => {
    assert.equal(await recordGaps(['Same', 'Same', '  Same  '], 'A'), 1);
    assert.equal(await recordGaps(['Same'], 'A'), 0);
    assert.equal(await recordGaps(['Same'], 'B'), 1);
    assert.equal(listGaps().length, 2);
  });
  test('lines are capped at 200 characters; blanks, bullets and non-arrays are handled', async () => {
    await recordGaps(['y'.repeat(500), '', '   ', '- Bulleted'], 'A');
    const texts = listGaps().map((r) => r.text);
    assert.equal(texts.length, 2);
    assert.ok(texts.includes('Bulleted'));
    assert.ok(texts.some((t) => t.length === 200));
    assert.equal(await recordGaps(undefined, 'A'), 0);
    assert.equal(await recordGaps([], 'A'), 0);
  });
  test('text values are bound, not interpolated', async () => {
    await recordGaps(["Robert'); DROP TABLE _ob_gaps;--"], "O'Brien");
    assert.equal(listGaps()[0].iface, "O'Brien");
    assert.match(listGaps()[0].text, /DROP TABLE/);
  });
  test('gapsAsText is plain text with the interface and date', async () => {
    await recordGaps(['Bottom bar', 'Voice input'], 'Training Log');
    const t = gapsAsText();
    assert.match(t, /^Things OneBase couldn't do yet:\n/);
    assert.match(t, /^- Voice input \(Training Log, \d{4}-\d{2}-\d{2}\)$/m);
    assert.ok(t.indexOf('Voice input') < t.indexOf('Bottom bar'));
  });
  test('clearGaps empties the log and is safe when the table is missing', async () => {
    await clearGaps();
    await recordGaps(['a', 'b'], 'A');
    await clearGaps();
    assert.deepEqual(listGaps(), []);
    assert.equal(gapsAsText(), '');
  });
  test('survives a save and reload', async () => {
    await recordGaps(['Keep me'], 'A');
    await db.whenSaved();
    await boot();
    assert.deepEqual(listGaps().map((r) => r.text), ['Keep me']);
  });
});
