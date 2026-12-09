// Import (0.8.0), the fixed loader and its bookkeeping: js/import-store.js on a real (in-memory) SQLite database.
// Targets, the loader (mapping applied to every row, duplicates, history), batch undo (only that batch, edited rows
// flagged, all or nothing, linked rows) and saved mappings (same columns straight in, changed columns ask again).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { ensureMeta } from '../../js/seed.js';
import { parseSource, inferColumns, guessMapping } from '../../js/import.js';
import { importTargets, runImport, listImports, getImport, planUndo, previewUndo, undoImport, findSavedMapping, ensureImportTables, IMPORT_SQL } from '../../js/import-store.js';

const fx = (n) => readFileSync(new URL(`../fixtures/import/${n}`, import.meta.url), 'utf8');
const rows = (sql, p) => db.query(sql, p);
const count = (t) => rows(`SELECT COUNT(*) AS n FROM ${t}`)[0].n;

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}

const GYM_SPEC = { name: 'Gym', icon: '🏋️', description: 'Sets', needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }], screens: [{ id: 'home', title: 'Sets', blocks: [] }] };
const NOTES_SPEC = { name: 'Lift Notes', icon: '📝', description: 'Notes on lifts', needs: [
  { slot: 'lifts', access: 'read', columns: [{ key: 'exercise', kind: 'text' }] },
  { slot: 'notes', access: 'delete', columns: [{ key: 'lift', kind: 'ref', to: 'lifts' }, { key: 'text', kind: 'text' }] },
], screens: [{ id: 'home', title: 'Notes', blocks: [] }] };
const BOOKS_SPEC = { name: 'Books', icon: '📚', description: 'Read', needs: [{ slot: 'books', access: 'read', columns: [{ key: 'title', kind: 'text' }] }], screens: [{ id: 'home', title: 'Books', blocks: [] }] };

function install(id, spec, bindings) {
  db.run('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', 1, null]);
}
const bind = (table, cols, access = 'delete') => ({ table, access, columns: Object.fromEntries(cols.map((c) => [c, c])) });

beforeEach(async () => {
  await freshDb();
  ensureMeta();
  db.run('CREATE TABLE lifts (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, exercise TEXT, weight REAL, reps REAL, note TEXT)');
  db.run('CREATE TABLE lift_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, lift INTEGER, text TEXT)');
  db.run('CREATE TABLE books (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT)');
  install('igym', GYM_SPEC, { lifts: bind('lifts', ['day', 'exercise', 'weight', 'reps', 'note']) });
  install('ibooks', BOOKS_SPEC, { books: bind('books', ['title'], 'read') });
});

const STRONG = () => parseSource(fx('strong-workouts.csv'), { name: 'strong.csv' });
function prepare(file = 'strong-workouts.csv') {
  const r = parseSource(fx(file), { name: file });
  const parsed = { headers: r.headers, rows: r.rows, format: r.format };
  const targets = importTargets();
  const g = guessMapping(r.headers, inferColumns(r.headers, r.rows), targets, {});
  return { parsed, targets, mapping: g.mapping, source: { name: file, kind: 'file' } };
}
const load = (extra = {}) => { const p = prepare(); return { p, r: runImport({ ...p, ...extra }) }; };

describe('targets', () => {
  test('tables of installed apps with write access, with their real columns; read-only apps are left out', () => {
    const t = importTargets();
    assert.equal(t.length, 1);
    assert.deepEqual(t[0], { interfaceId: 'igym', name: 'Gym', about: 'Sets', table: 'lifts', rows: 0, columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }, { name: 'reps', kind: 'number' }, { name: 'note', kind: 'text' }] });
  });
});

describe('the loader', () => {
  test('applies the mapping to every row, and records the import and each row it added', async () => {
    const { p, r } = load({ save: true });
    await r.saved;
    assert.equal(r.added, 6);
    assert.equal(r.duplicates, 0);
    const lifts = rows('SELECT day, exercise, weight, reps, note FROM lifts ORDER BY id');
    assert.equal(lifts.length, 6);
    assert.deepEqual(lifts[1], { day: '2024-03-04', exercise: 'Bench Press', weight: 62.5, reps: 6, note: 'Felt heavy, slow lockout' });
    assert.equal(lifts[3].note, 'Belt on\r\nsecond line of the note');
    assert.equal(lifts[0].note, null);
    const imp = rows('SELECT * FROM _ob_imports')[0];
    assert.equal(imp.id, r.importId);
    assert.deepEqual([imp.source, imp.kind, imp.target_iface, imp.target_table, imp.rows_added, imp.rows_skipped, imp.status], ['strong-workouts.csv', 'file', 'igym', 'lifts', 6, 0, 'active']);
    assert.match(imp.created_at, /^\d{4}-\d\d-\d\dT/);
    assert.ok(imp.mapping_id);
    assert.equal(rows('SELECT COUNT(*) AS n FROM _ob_import_mappings WHERE id = ?', [imp.mapping_id])[0].n, 1);
    const ir = rows('SELECT * FROM _ob_import_rows WHERE import_id = ? ORDER BY row_id', [r.importId]);
    assert.equal(ir.length, 6);
    assert.deepEqual(ir.map((x) => x.row_id), rows('SELECT id FROM lifts ORDER BY id').map((x) => x.id));
    assert.ok(ir.every((x) => x.tbl === 'lifts' && /^[0-9a-f]{28}$/.test(x.hash)));
    assert.equal(p.mapping.columns.Notes.to, 'note');
  });
  test('pasted text is recorded as kind paste', () => {
    const { r } = load({ source: { name: 'Pasted text', kind: 'paste' } });
    assert.equal(getImport(r.importId).kind, 'paste');
  });
  test('a mapping that does not validate against the real columns is refused before anything is written', () => {
    const p = prepare();
    const bad = JSON.parse(JSON.stringify(p.mapping)); bad.columns.Weight.to = 'kilos';
    assert.throws(() => runImport({ ...p, mapping: bad }), /can't be used/);
    assert.equal(count('lifts'), 0);
    assert.equal(count('_ob_imports'), 0);
  });
  test('the table name comes from the validated target, never from the mapping text', () => {
    const p = prepare();
    const evil = { ...p.mapping, target: { interfaceId: 'igym', table: 'lifts"; DROP TABLE books; --' } };
    assert.throws(() => runImport({ ...p, mapping: evil }));
    assert.equal(count('books'), 0);
    assert.equal(rows("SELECT name FROM sqlite_master WHERE name = 'books'").length, 1);
  });
  test('all or nothing: a failing row rolls back every row, the history and the saved mapping', () => {
    db.run("CREATE TRIGGER no_squat BEFORE INSERT ON lifts WHEN NEW.exercise = 'Deadlift' BEGIN SELECT RAISE(ABORT, 'nope'); END");
    assert.throws(() => load({ save: true }), /nope/);
    assert.equal(count('lifts'), 0);
    assert.equal(count('_ob_imports'), 0);
    assert.equal(count('_ob_import_rows'), 0);
    assert.equal(count('_ob_import_mappings'), 0);
  });
  test('duplicates: re-importing the same file adds nothing and says so; rows already in the table count too', async () => {
    db.run("INSERT INTO lifts (day, exercise, weight, reps, note) VALUES ('2024-03-04', 'bench press', 60, 8, NULL)");
    const first = load({ save: true }).r;
    assert.equal(first.added, 5);
    assert.equal(first.duplicates, 1);
    const again = runImport({ ...prepare(), mappingId: 'x' });
    assert.equal(again.added, 0);
    assert.equal(again.duplicates, 6);
    assert.equal(count('lifts'), 6);
    const h = listImports();
    assert.deepEqual(h.map((x) => [x.rows_added, x.rows_skipped]), [[0, 6], [5, 1]]);
  });
  test('a duplicate inside the file is skipped too', () => {
    const p = prepare();
    p.parsed.rows.push([...p.parsed.rows[0]]);
    const r = runImport(p);
    assert.equal(r.added, 6);
    assert.equal(r.duplicates, 1);
  });
  test('history is newest first', () => {
    load();
    const p = prepare(); p.parsed.rows = [['2025-01-01 10:00:00', 'X', 'Curl', '1', '10', '10', '']];
    runImport({ ...p, source: { name: 'second.csv', kind: 'file' }, now: new Date(Date.now() + 5000) });
    assert.deepEqual(listImports().map((x) => x.source), ['second.csv', 'strong-workouts.csv']);
  });
  test('the bookkeeping tables are created idempotently, and reads work before they exist', () => {
    db.run('DROP TABLE _ob_imports');
    assert.deepEqual(listImports(), []);
    ensureImportTables(); ensureImportTables();
    for (const n of ['_ob_import_mappings', '_ob_imports', '_ob_import_rows']) assert.equal(rows('SELECT name FROM sqlite_master WHERE name = ?', [n]).length, 1);
    assert.equal(IMPORT_SQL.length, 5);
  });
  test('a few thousand rows load in one batch without trouble', () => {
    const p = prepare();
    p.parsed.rows = Array.from({ length: 4000 }, (_, i) => ['2024-03-04 10:00:00', 'W', `Ex ${i}`, '1', String(i), '5', '']);
    const t0 = Date.now();
    const r = runImport(p);
    assert.equal(r.added, 4000);
    assert.ok(Date.now() - t0 < 15000);
    assert.equal(count('_ob_import_rows'), 4000);
  });
});

describe('undo (batch)', () => {
  test('removes exactly that batch: other rows and other imports stay', async () => {
    db.run("INSERT INTO lifts (day, exercise, weight, reps) VALUES ('2020-01-01', 'Mine', 1, 1)");
    const a = load().r;
    const p = prepare(); p.parsed.rows = [['2025-01-01 10:00:00', 'X', 'Curl', '1', '10', '10', '']];
    const b = runImport({ ...p, source: { name: 'b.csv', kind: 'file' } });
    assert.equal(count('lifts'), 8);
    const u = undoImport(a.importId);
    await u.saved;
    assert.equal(u.removed, 6);
    assert.deepEqual(rows('SELECT exercise FROM lifts ORDER BY id').map((x) => x.exercise), ['Mine', 'Curl']);
    assert.equal(getImport(a.importId).status, 'undone');
    assert.equal(getImport(b.importId).status, 'active');
    assert.throws(() => undoImport(a.importId), /already undone/);
  });
  test('after an undo the same file imports again (its rows are gone, so they are not duplicates)', () => {
    const a = load().r;
    undoImport(a.importId);
    assert.equal(runImport(prepare()).added, 6);
  });
  test('rows edited since the import are flagged and kept by default; deleted rows are noticed', () => {
    const a = load().r;
    const ids = rows('SELECT id FROM lifts ORDER BY id').map((x) => x.id);
    db.run('UPDATE lifts SET reps = 99 WHERE id = ?', [ids[0]]);
    db.run('UPDATE lifts SET note = ? WHERE id = ?', ['changed', ids[1]]);
    db.run('UPDATE lifts SET exercise = ? WHERE id = ?', ['Changed', ids[2]]);
    db.run('DELETE FROM lifts WHERE id = ?', [ids[5]]);
    const p = planUndo(a.importId);
    assert.deepEqual(p.edited, [ids[0], ids[1], ids[2]]);
    assert.deepEqual(p.untouched, [ids[3], ids[4]]);
    assert.equal(p.gone, 1);
    const pv = previewUndo(a.importId);
    assert.equal(pv.edited.length, 3);
    const u = undoImport(a.importId); // default: keep edited rows
    assert.equal(u.removed, 2);
    assert.equal(u.kept, 3);
    assert.equal(u.gone, 1);
    assert.deepEqual(rows('SELECT id FROM lifts ORDER BY id').map((x) => x.id), [ids[0], ids[1], ids[2]]);
    const imp = getImport(a.importId);
    assert.equal(imp.status, 'undone');
    assert.equal(imp.kept, 3);
  });
  test('removeEdited: true removes the changed rows as well', () => {
    const a = load().r;
    const first = rows('SELECT id FROM lifts ORDER BY id')[0].id;
    db.run('UPDATE lifts SET reps = 99 WHERE id = ?', [first]);
    const u = undoImport(a.importId, { removeEdited: true });
    assert.equal(u.removed, 6);
    assert.equal(count('lifts'), 0);
  });
  test('a change in a column the import did not write is not an edit', () => {
    const p = prepare();
    p.mapping.columns.Notes = null;
    const a = runImport(p);
    db.run("UPDATE lifts SET note = 'mine'");
    assert.equal(planUndo(a.importId).edited.length, 0);
  });
  test('one batch, all or nothing: a delete that fails leaves every row and the history as they were', () => {
    const a = load().r;
    db.run("CREATE TRIGGER keep_dl BEFORE DELETE ON lifts WHEN OLD.exercise = 'Deadlift' BEGIN SELECT RAISE(ABORT, 'blocked'); END");
    assert.throws(() => undoImport(a.importId), /blocked/);
    assert.equal(count('lifts'), 6);
    assert.equal(getImport(a.importId).status, 'active');
    db.run('DROP TRIGGER keep_dl');
    assert.equal(undoImport(a.importId).removed, 6);
  });
  test('the status change is inside the same transaction as the deletes: if it fails, the rows come back', () => {
    const a = load().r;
    db.run("CREATE TRIGGER no_status BEFORE UPDATE ON _ob_imports BEGIN SELECT RAISE(ABORT, 'status'); END");
    assert.throws(() => undoImport(a.importId), /status/);
    assert.equal(count('lifts'), 6);
    assert.equal(getImport(a.importId).status, 'active');
    db.run('DROP TRIGGER no_status');
  });
  test('linked rows in another table go with an imported row (previewed first); a read-only binder blocks it', () => {
    install('inotes', NOTES_SPEC, { lifts: bind('lifts', ['exercise'], 'read'), notes: { table: 'lift_notes', access: 'delete', columns: { lift: 'lift', text: 'text' } } });
    const a = load().r;
    const first = rows('SELECT id FROM lifts ORDER BY id')[0].id;
    db.run('INSERT INTO lift_notes (lift, text) VALUES (?, ?)', [first, 'n1']);
    db.run('INSERT INTO lift_notes (lift, text) VALUES (?, ?)', [first, 'n2']);
    assert.equal(previewUndo(a.importId).children, 2);
    const u = undoImport(a.importId);
    assert.equal(u.removed, 6);
    assert.equal(u.children, 2);
    assert.equal(count('lift_notes'), 0);
  });
  test('linked rows that another app may not delete block the undo, and nothing is removed', () => {
    install('inotes', { ...NOTES_SPEC, needs: [NOTES_SPEC.needs[0], { ...NOTES_SPEC.needs[1], access: 'write' }] }, { lifts: bind('lifts', ['exercise'], 'read'), notes: { table: 'lift_notes', access: 'write', columns: { lift: 'lift', text: 'text' } } });
    const a = load().r;
    db.run('INSERT INTO lift_notes (lift, text) VALUES (?, ?)', [rows('SELECT id FROM lifts')[0].id, 'n1']);
    assert.match(previewUndo(a.importId).blockedBy, /Lift Notes can't delete rows in lift_notes/);
    assert.throws(() => undoImport(a.importId), /Nothing was removed/);
    assert.equal(count('lifts'), 6);
    assert.equal(getImport(a.importId).status, 'active');
  });
  test('works after the app was uninstalled (the table and the history remain)', () => {
    const a = load().r;
    db.run("DELETE FROM _ob_interfaces WHERE id = 'igym'");
    assert.equal(undoImport(a.importId).removed, 6);
  });
  test('an import that added nothing can still be marked undone', () => {
    load();
    const again = runImport(prepare());
    assert.equal(again.added, 0);
    assert.equal(undoImport(again.importId).removed, 0);
    assert.equal(count('lifts'), 6);
  });
});

describe('saved mappings (repeat imports)', () => {
  const savedFor = (headers, targets = importTargets(), o = {}) => findSavedMapping(headers, targets, o);
  test('the same columns into the same target are found again, whatever the order or case', () => {
    const { p, r } = load({ save: true });
    const hit = savedFor(p.parsed.headers);
    assert.ok(hit);
    assert.equal(hit.id, getImport(r.importId).mapping_id);
    assert.deepEqual(hit.mapping.target, { interfaceId: 'igym', table: 'lifts' });
    const shuffled = [...p.parsed.headers].reverse().map((h) => h.toUpperCase());
    const hit2 = savedFor(shuffled);
    assert.ok(hit2);
    assert.equal(hit2.mapping.columns['WEIGHT'].to, 'weight');
    assert.equal(hit2.mapping.columns['NOTES'].to, 'note');
  });
  test('the saved mapping imports with no questions: same rows, all duplicates the second time', () => {
    const { p } = load({ save: true });
    const hit = savedFor(p.parsed.headers);
    const again = runImport({ ...p, mapping: hit.mapping, mappingId: hit.id });
    assert.equal(again.added, 0);
    assert.equal(again.duplicates, 6);
    assert.equal(getImport(again.importId).mapping_id, hit.id);
    assert.equal(count('_ob_import_mappings'), 1);
  });
  test('changed columns ask again: a new, renamed or missing column has no saved mapping', () => {
    const { p } = load({ save: true });
    assert.equal(savedFor([...p.parsed.headers, 'RPE']), null);
    assert.equal(savedFor(p.parsed.headers.slice(1)), null);
    assert.equal(savedFor(p.parsed.headers.map((h) => (h === 'Weight' ? 'Weight (kg)' : h))), null);
  });
  test('without save: true nothing is remembered', () => {
    const { p } = load();
    assert.equal(savedFor(p.parsed.headers), null);
  });
  test('confirming again updates the one saved mapping instead of adding another', () => {
    const { p } = load({ save: true });
    const m2 = JSON.parse(JSON.stringify(p.mapping)); m2.columns.Reps = null;
    runImport({ ...p, mapping: m2, save: true });
    assert.equal(count('_ob_import_mappings'), 1);
    assert.equal(savedFor(p.parsed.headers).mapping.columns.Reps, null);
  });
  test('it is not used when its target no longer exists or no longer fits', () => {
    const { p } = load({ save: true });
    assert.equal(savedFor(p.parsed.headers, []), null);
    db.run("UPDATE _ob_interfaces SET bindings = ? WHERE id = 'igym'", [JSON.stringify({ lifts: bind('lifts', ['day'], 'read') })]);
    assert.equal(savedFor(p.parsed.headers), null); // read only now
    db.run("UPDATE _ob_interfaces SET bindings = ? WHERE id = 'igym'", [JSON.stringify({ lifts: bind('lifts', ['day']) })]);
    assert.ok(savedFor(p.parsed.headers));
    db.run('ALTER TABLE lifts RENAME COLUMN reps TO repetitions');
    assert.equal(savedFor(p.parsed.headers), null); // the mapped column is gone
  });
  test('opened from one app, only that app\'s mappings count', () => {
    const { p } = load({ save: true });
    assert.ok(savedFor(p.parsed.headers, importTargets(), { iface: 'igym' }));
    assert.equal(savedFor(p.parsed.headers, importTargets(), { iface: 'ibooks' }), null);
  });
  test('two columns that differ only by case never use a saved mapping', () => {
    const { p } = load({ save: true });
    assert.equal(savedFor(['A', 'a']), null);
    assert.equal(findSavedMapping(p.parsed.headers, importTargets()) !== null, true);
  });
  test('the saved mapping is only data: it is re-validated against today\'s table before use', () => {
    const { p } = load({ save: true });
    db.run("UPDATE _ob_import_mappings SET mapping = replace(mapping, '\"to\":\"weight\"', '\"to\":\"x; DROP TABLE lifts\"')");
    assert.equal(savedFor(p.parsed.headers), null);
    assert.equal(rows("SELECT name FROM sqlite_master WHERE name = 'lifts'").length, 1);
  });
});
