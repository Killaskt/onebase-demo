// OneBase mobile database: the same functions as js/db.js (the web build), on expo-sqlite's synchronous API.
// Shared modules in ../js import './db.js'; metro.config.js points that import here, so they run unchanged.
//
// Differences from the web build:
// - The database is a file in the app's Documents folder (expo-sqlite's default), not bytes in IndexedDB, so Apple's
//   device backup includes it. Each statement is written by SQLite itself; there is no export-and-save step, so
//   run() and batch() return an already-resolved "saved" promise to keep the web contract (callers .then() on it).
// - There is only one writer (no tabs), so writer locks and read-only mode are not needed. setWritable() is kept so
//   shared code that calls it still works.
//
// The connection is injected with useDatabase(): the app passes SQLite.openDatabaseSync('onebase.sqlite'); tests pass
// a small wrapper over Node's built-in SQLite. Both offer getAllSync(sql, params), runSync(sql, params), execSync(sql).

let conn = null;
let writable = true;
let inBatch = false;

export class ReadOnlyError extends Error { constructor() { super('OneBase is read-only right now.'); this.name = 'ReadOnlyError'; } }

export const TAB_ID = 'mobile';

export function useDatabase(c) { conn = c; }
export const isOpen = () => !!conn;
export function setWritable(v) { writable = !!v; }
export function isWritable() { return writable; }

function need() { if (!conn) throw new Error('The database is not open yet.'); return conn; }
function guard() { if (!writable) throw new ReadOnlyError(); }
const done = () => Promise.resolve(true);
// sql.js accepts booleans and undefined in params; SQLite drivers want numbers and null.
const bind = (params = []) => params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

export function query(sql, params = []) {
  return need().getAllSync(sql, bind(params));
}

export function run(sql, params = []) {
  guard();
  need().runSync(sql, bind(params));
  return done();
}

// Several statements, one transaction: all or nothing, like the web build.
export function batch(fn) {
  guard();
  const c = need();
  if (inBatch) throw new Error('batch() cannot be nested');
  inBatch = true;
  c.execSync('BEGIN');
  try {
    fn((sql, params = []) => c.runSync(sql, bind(params)));
    c.execSync('COMMIT');
  } catch (e) {
    c.execSync('ROLLBACK');
    throw e;
  } finally {
    inBatch = false;
  }
  return done();
}

// Every statement is already on disk.
export function whenSaved() { return done(); }
export const persistNow = whenSaved;
export const retrySave = whenSaved;
export function onSaveState() { return () => {}; }
export function getSaveState() { return { status: 'saved', error: null }; }

// ---------- the same helpers as js/db.js (kept identical so shared code behaves the same) ----------
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export function validIdent(name) { return IDENT.test(name || ''); }
export function qi(name) {
  if (!validIdent(name)) throw new Error(`Invalid identifier: ${name}`);
  return `"${name}"`;
}

export function kindOf(declaredType) {
  const t = String(declaredType || '').toUpperCase();
  if (t.includes('BOOL')) return 'boolean';
  if (t.includes('DATETIME') || t.includes('TIMESTAMP')) return 'datetime';
  if (t.includes('DATE') || t.includes('TIME')) return 'date';
  if (/INT|REAL|NUM|FLOA|DOUB|DEC/.test(t)) return 'number';
  return 'text';
}

export function userTables() {
  return query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_ob\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid"
  ).map((r) => r.name);
}

export function columns(table) {
  return query(`PRAGMA table_info(${qi(table)})`)
    .filter((c) => !c.pk)
    .map((c) => ({ name: c.name, type: c.type, kind: kindOf(c.type) }));
}

export function rowCount(table) {
  return query(`SELECT COUNT(*) AS n FROM ${qi(table)}`)[0].n;
}

export function schemaSummary() {
  return userTables().map((t) => ({ table: t, columns: columns(t).map((c) => ({ name: c.name, kind: c.kind })) }));
}

const sqlType = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', ref: 'INTEGER', boolean: 'BOOLEAN', choice: 'TEXT', duration: 'INTEGER', tags: 'TEXT', longtext: 'TEXT' };

export function createTable(name, cols) {
  const defs = cols.map((c) => `${qi(c.key)} ${sqlType[c.kind] || 'TEXT'}`).join(', ');
  return run(`CREATE TABLE ${qi(name)} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${defs})`);
}

export function addColumns(table, cols) {
  let saved = done();
  for (const c of cols) saved = run(`ALTER TABLE ${qi(table)} ADD COLUMN ${qi(c.key)} ${sqlType[c.kind] || 'TEXT'}`);
  return saved;
}
