// RN-3: the shared core (../js) runs unchanged on the mobile database adapter (src/db.js). The loader swaps js/db.js
// for src/db.js exactly as Metro does on the phone; the database is Node's built-in SQLite standing in for expo-sqlite.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openTestDatabase } from './sqlite-node.mjs';
import * as db from '../src/db.js';
import { ensureMeta, isSeeded } from '../../js/seed.js';
import { STARTERS } from '../../js/starters.js';
import { validateSpec } from '../../js/spec.js';
import { installedInterfaces } from '../../js/rows.js';
import { parseSource, inferColumns, guessMapping } from '../../js/import.js';
import { importTargets, runImport, undoImport } from '../../js/import-store.js';

const fixture = (n) => readFileSync(new URL(`../../tests/fixtures/import/${n}`, import.meta.url), 'utf8');

beforeEach(() => { db.useDatabase(openTestDatabase()); db.setWritable(true); });

describe('the adapter keeps the web contract', () => {
  test('query returns plain row objects; run and batch return a resolved "saved" promise', async () => {
    assert.equal(await db.run('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, n REAL, ok BOOLEAN)'), true);
    assert.equal(await db.batch((exec) => { exec('INSERT INTO t (a, n, ok) VALUES (?, ?, ?)', ['x', 1.5, true]); exec('INSERT INTO t (a) VALUES (?)', [undefined]); }), true);
    assert.deepEqual(db.query('SELECT a, n, ok FROM t ORDER BY id'), [{ a: 'x', n: 1.5, ok: 1 }, { a: null, n: null, ok: null }]);
    assert.equal(await db.whenSaved(), true);
  });
  test('a failing batch writes nothing', () => {
    db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT NOT NULL)');
    assert.throws(() => db.batch((exec) => { exec('INSERT INTO t (a) VALUES (?)', ['kept?']); exec('INSERT INTO t (a) VALUES (NULL)'); }));
    assert.equal(db.rowCount('t'), 0);
  });
  test('read-only mode refuses writes, as on the web', () => {
    db.setWritable(false);
    assert.throws(() => db.run('CREATE TABLE t (a)'), /read-only/);
  });
  test('the schema helpers are identical to the web build', () => {
    for (const n of ['validIdent', 'qi', 'kindOf', 'userTables', 'columns', 'rowCount', 'schemaSummary', 'createTable', 'addColumns', 'query', 'run', 'batch']) {
      assert.equal(typeof db[n], 'function', n);
    }
    const kinds = { INTEGER: 'number', REAL: 'number', DATE: 'date', DATETIME: 'datetime', BOOLEAN: 'boolean', TEXT: 'text', 'numeric(5,2)': 'number' };
    for (const [t, k] of Object.entries(kinds)) assert.equal(db.kindOf(t), k, t);
    assert.throws(() => db.qi('a"; DROP TABLE x'), /Invalid identifier/);
  });
});

describe('shared modules run on the adapter', () => {
  test('seed bookkeeping tables are created and hidden from the person', () => {
    ensureMeta();
    assert.equal(isSeeded(), true);
    assert.deepEqual(db.userTables(), []); // only _ob_* tables so far
  });
  test('every starter app passes the shared validator', () => {
    const names = Object.keys(STARTERS);
    assert.ok(names.length >= 3);
    for (const k of names) assert.deepEqual(validateSpec(STARTERS[k].spec), [], k);
  });
  test('the import pipeline: CSV into an installed app, then the same file again is all duplicates; undo removes it', () => {
    ensureMeta();
    const spec = { name: 'Gym', icon: '🏋️', description: 'Lifts', minVersion: '0.7.0',
      needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }],
      screens: [{ id: 'home', title: 'Lifts', blocks: [{ type: 'list', slot: 'lifts', title: 'Lifts', cols: { title: 'exercise', value: 'reps' } }] }] };
    db.batch((exec) => {
      exec('CREATE TABLE lifts (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, exercise TEXT, weight REAL, reps REAL, note TEXT)');
      const bindings = { lifts: { table: 'lifts', access: 'delete', columns: { day: 'day', exercise: 'exercise', weight: 'weight', reps: 'reps', note: 'note' } } };
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym', JSON.stringify(spec), JSON.stringify(bindings), '[]', 1, null]);
    });
    assert.equal(installedInterfaces().length, 1);
    const targets = importTargets();
    const src = parseSource(fixture('strong-workouts.csv'), { name: 'strong-workouts.csv' });
    assert.equal(src.ok, true);
    const g = guessMapping(src.headers, inferColumns(src.headers, src.rows), targets, { defaultDateFormat: 'YMD' });
    assert.ok(g.mapping, 'the device guess finds the Gym app');
    const parsed = { headers: src.headers, rows: src.rows, format: src.format };
    const first = runImport({ parsed, mapping: g.mapping, source: { name: 'strong-workouts.csv', kind: 'file' }, targets, save: true });
    assert.equal(first.added, 6);
    const again = runImport({ parsed, mapping: g.mapping, source: { name: 'strong-workouts.csv', kind: 'file' }, targets });
    assert.equal(again.added, 0);
    assert.equal(again.duplicates, 6);
    assert.equal(db.rowCount('lifts'), 6);
    const u = undoImport(first.importId);
    assert.equal(u.removed, 6);
    assert.equal(db.rowCount('lifts'), 0);
  });
});
