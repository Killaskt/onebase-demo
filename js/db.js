// One SQLite database (sql.js), persisted to IndexedDB after writes (batched: see "batched saves").
// Everything else in the app goes through query() / run().
//
// Data-safety rules this module enforces:
// - "No database yet" (the key is missing) is told apart from "the read failed".
//   A failed or unreadable read throws DbReadError and nothing is ever written.
// - The very first save of a brand new database is create-only: if a record
//   turns up in IndexedDB by then, the save is refused instead of overwriting it.
// - Only the tab that holds the writer claim may save. The claim is a key in the
//   same object store, checked inside the same transaction as every write, so a
//   tab that lost the claim can never save over the active tab's data.

const IDB_NAME = 'onebase';
const IDB_STORE = 'files';
const IDB_KEY = 'onebase.sqlite';
const OWNER_KEY = 'writer';
// A save that was only stashed while the page was closing (see stashForExit).
const STASH_KEY = 'onebase.pending';
const STASH_MAX_BYTES = 3_000_000;
const IDB_TIMEOUT_MS = 8000;

export const TAB_ID = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

let SQL = null;
let db = null;
let writable = false;
let needsCreate = false;

export class DbReadError extends Error {
  constructor(message, cause) { super(message); this.name = 'DbReadError'; this.cause = cause; }
}
export class ReadOnlyError extends Error {
  constructor() { super('OneBase is open in another tab. Changes here are not saved.'); this.name = 'ReadOnlyError'; }
}
export class NotOwnerError extends Error {
  constructor() { super('Another tab took over OneBase. This change was not saved.'); this.name = 'NotOwnerError'; }
}
export class ExistsError extends Error {
  constructor() { super('Saved data appeared while starting fresh. Nothing was overwritten. Reload to open it.'); this.name = 'ExistsError'; }
}

// One connection is kept open and reused, so a save started while the page is closing
// (pagehide) can create its transaction at once instead of waiting for an open.
let conn = null;
let connFactory = null;
function idb() {
  if (conn && connFactory === globalThis.indexedDB) return Promise.resolve(conn);
  conn = null;
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('IndexedDB did not open in time')); } }, IDB_TIMEOUT_MS);
    let req;
    try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { clearTimeout(timer); reject(e); return; }
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => {
      clearTimeout(timer);
      if (done) { req.result.close(); return; }
      done = true;
      const c = req.result;
      const drop = () => { if (conn === c) conn = null; try { c.close(); } catch { /* already closed */ } };
      c.onversionchange = drop;
      c.onclose = () => { if (conn === c) conn = null; };
      conn = c;
      connFactory = globalThis.indexedDB;
      resolve(c);
    };
    req.onerror = () => { clearTimeout(timer); if (!done) { done = true; reject(req.error); } };
    req.onblocked = () => console.warn('IndexedDB open is blocked by another connection');
  });
}
// A cached connection can go stale (the browser closes it); a failed transaction start retries once on a fresh one.
async function withDb(fn) {
  let d = await idb();
  try { return await fn(d); } catch (e) {
    if (e && e.name === 'InvalidStateError') { conn = null; try { d.close(); } catch { /* ignore */ } d = await idb(); return fn(d); }
    throw e;
  }
}

// Resolves to the saved bytes, or null only when the key is definitely absent.
function idbGet() {
  return withDb((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE);
    const r = tx.objectStore(IDB_STORE).get(IDB_KEY);
    r.onsuccess = () => resolve(r.result === undefined ? null : r.result);
    r.onerror = () => reject(r.error);
    tx.onabort = () => reject(tx.error || new Error('read aborted'));
  }));
}

// Writes the database, but only while this tab owns the writer claim
// (and, for a brand new database, only if nothing is stored yet).
function idbSet(bytes, { createOnly = false } = {}) {
  return withDb((d) => {
    return new Promise((resolve, reject) => {
      const tx = d.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      let refused = null;
      const owner = store.get(OWNER_KEY);
      owner.onsuccess = () => {
        if (owner.result !== TAB_ID) { refused = new NotOwnerError(); tx.abort(); return; }
        const write = () => {
          try { store.put(bytes, IDB_KEY); } catch (e) { refused = e; tx.abort(); }
        };
        if (!createOnly) { write(); return; }
        const existing = store.getKey(IDB_KEY);
        existing.onsuccess = () => {
          if (existing.result !== undefined) { refused = new ExistsError(); tx.abort(); return; }
          write();
        };
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(refused || tx.error || new Error('save aborted'));
      tx.onerror = (e) => { if (refused) e.preventDefault(); };
    });
  });
}

// ---- exit stash: IndexedDB writes started while a page is closing are aborted when the page goes
// away (and the normal write checks the claim in a callback), so a reload right after a write could
// lose it. localStorage is synchronous, so the latest bytes go there too, and are applied (or dropped)
// by the next claimWriter(). ----
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (t) => { const s = atob(t); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
function readStash() {
  try { const raw = localStorage.getItem(STASH_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function clearStash() { try { localStorage.removeItem(STASH_KEY); } catch { /* storage unavailable */ } }

// Take the writer claim for this tab. Runs after any in-flight write of the
// previous owner (IndexedDB serialises readwrite transactions on a store).
// A stash left by the page that held the claim until now is applied here; one from anyone else is dropped.
export function claimWriter() {
  return withDb((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const owner = store.get(OWNER_KEY);
    owner.onsuccess = () => {
      const st = readStash();
      if (st && st.tab === owner.result && typeof st.b64 === 'string') {
        try { store.put(unb64(st.b64), IDB_KEY); } catch (e) { console.warn('stashed save could not be applied', e); }
      }
      clearStash();
      store.put(TAB_ID, OWNER_KEY);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('claim aborted'));
  }));
}

// ---------- save state ----------

const saveListeners = new Set();
let saveState = { status: 'idle', error: null };
export function onSaveState(fn) { saveListeners.add(fn); return () => saveListeners.delete(fn); }
export function getSaveState() { return saveState; }
function setSaveState(next) {
  saveState = next;
  for (const fn of saveListeners) { try { fn(next); } catch (e) { console.error(e); } }
}

// ---------- batched saves ----------
// Every write marks the database dirty and asks for a save. Saves are coalesced: the whole
// database is exported at most once per SAVE_DELAY_MS (a burst of writes waits until it goes
// quiet, but never longer than SAVE_MAX_WAIT_MS). A pending save is flushed right away when the
// page is hidden or closed, and whenSaved() flushes it too. The writer-claim check runs inside
// every IndexedDB write (idbSet), so every flush is checked.
export const SAVE_DELAY_MS = 400;
export const SAVE_MAX_WAIT_MS = 2000;

let persistChain = Promise.resolve(true);
let inflight = 0;       // exports handed to IndexedDB and not finished yet
let dirty = false;      // writes since the last export
let waiters = [];       // resolve functions of persist() calls waiting for the next export
let timer = null;
let firstDirtyAt = 0;
let exportCount = 0;
// For tests: how many times the database was exported, and whether a save is waiting.
export function getSaveStats() { return { exports: exportCount, pending: dirty, inflight }; }

function settleWaiters(list, ok) { for (const fn of list) fn(ok); }

// The page is going away: also leave the latest bytes where they survive (see "exit stash").
function stashForExit() {
  if (!writable || needsCreate || (!dirty && inflight === 0)) return;
  try {
    const bytes = db.export();
    if (bytes.length <= STASH_MAX_BYTES) localStorage.setItem(STASH_KEY, JSON.stringify({ tab: TAB_ID, b64: b64(bytes) }));
  } catch (e) { console.warn('exit save failed', e); }
}

// Export now (if anything is dirty) and queue the IndexedDB write. Returns the chain.
function flush(exiting = false) {
  clearTimeout(timer);
  timer = null;
  if (exiting) stashForExit();
  if (!dirty) return persistChain;
  dirty = false;
  const mine = waiters;
  waiters = [];
  if (!writable) {
    setSaveState({ status: 'error', error: new ReadOnlyError() });
    settleWaiters(mine, false);
    return persistChain;
  }
  let bytes;
  try { bytes = db.export(); exportCount++; } catch (e) {
    console.error('export failed', e);
    setSaveState({ status: 'error', error: e });
    settleWaiters(mine, false);
    return persistChain;
  }
  const createOnly = needsCreate;
  needsCreate = false;
  inflight++;
  persistChain = persistChain
    .then(() => idbSet(bytes, { createOnly }))
    .then(() => {
      inflight--;
      if (inflight === 0 && !dirty) { clearStash(); setSaveState({ status: 'saved', error: null, at: Date.now() }); }
      settleWaiters(mine, true);
      return true;
    }, (e) => {
      inflight--;
      console.error('save failed', e);
      if (createOnly) needsCreate = true; // nothing reached the store: the next save is still the first
      if (e instanceof NotOwnerError || e instanceof ExistsError) writable = false;
      setSaveState({ status: 'error', error: e });
      settleWaiters(mine, false);
      return false;
    });
  return persistChain;
}

// Ask for a save of the current database. Resolves to true when it reached IndexedDB, false when
// it failed (the failure is reported via onSaveState). Many calls in a burst share one export.
export function persist() {
  if (!writable) {
    setSaveState({ status: 'error', error: new ReadOnlyError() });
    return Promise.resolve(false);
  }
  const now = Date.now();
  if (!dirty) firstDirtyAt = now;
  dirty = true;
  if (saveState.status !== 'error') setSaveState({ status: 'saving', error: null });
  const done = new Promise((resolve) => waiters.push(resolve));
  clearTimeout(timer);
  timer = setTimeout(flush, Math.max(0, Math.min(SAVE_DELAY_MS, firstDirtyAt + SAVE_MAX_WAIT_MS - now)));
  return done;
}
// Save immediately instead of waiting out the delay.
export function persistNow() { const p = persist(); flush(); return p; }
// Flush a pending save and resolve when everything is written (true) or a save failed (false).
export function whenSaved() { flush(); return persistChain; }
export const retrySave = () => persistNow();

// Flush when the page is hidden or going away. Exported so a test can hand it fake targets.
export function installFlushHooks(win, doc) {
  if (win && win.addEventListener) win.addEventListener('pagehide', () => { flush(true); });
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') flush(true); });
}
installFlushHooks(typeof window !== 'undefined' ? window : null, typeof document !== 'undefined' ? document : null);

// ---------- open ----------

export async function loadSql() {
  if (!SQL) SQL = await window.initSqlJs({ locateFile: (f) => `vendor/${f}` });
  return SQL;
}

const toBytes = (v) => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null);

// Open the saved database. Returns { fresh: true } only when IndexedDB was read
// successfully and holds no database yet (the caller may seed it). Throws
// DbReadError when the read failed or the stored file can't be opened; in that
// case nothing is written and the stored record is left exactly as it was.
export async function openFromStore() {
  await loadSql();
  // Anything still waiting to be saved belongs to the database being replaced.
  clearTimeout(timer); timer = null; dirty = false; settleWaiters(waiters, false); waiters = [];
  let saved;
  try { saved = await idbGet(); } catch (e) { throw new DbReadError(`Couldn't read your saved data (${e && e.message ? e.message : e}).`, e); }
  if (saved === null) {
    if (db) db.close();
    db = new SQL.Database();
    needsCreate = true;
    return { fresh: true };
  }
  const bytes = toBytes(saved);
  if (!bytes) throw new DbReadError('Your saved data is in an unexpected format.');
  let next;
  try {
    next = new SQL.Database(bytes);
    next.exec('SELECT count(*) FROM sqlite_master');
  } catch (e) {
    if (next) next.close();
    throw new DbReadError(`Your saved database couldn't be opened (${e.message || e}).`, e);
  }
  if (db) db.close();
  db = next;
  needsCreate = false;
  return { fresh: false };
}

export function setWritable(v) { writable = !!v; }
export function isWritable() { return writable; }
export const isOpen = () => !!db;

function guard() { if (!writable) throw new ReadOnlyError(); }

export function query(sql, params = []) {
  const st = db.prepare(sql);
  try {
    st.bind(params);
    const rows = [];
    while (st.step()) rows.push(st.getAsObject());
    return rows;
  } finally {
    st.free();
  }
}

export function run(sql, params = []) {
  guard();
  db.run(sql, params);
  return persist();
}

// Several statements, one save.
export function batch(fn) {
  guard();
  db.run('BEGIN');
  try {
    fn((sql, params = []) => db.run(sql, params));
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
  return persist();
}

export function exportBytes() {
  return db.export();
}

// ---------- restore ----------

const HEADER = 'SQLite format 3\0';

// Check that bytes are a SQLite database sql.js can open and OneBase can show.
// Returns { ok, error } or { ok, summary }.
export async function inspectSqlite(bytes) {
  await loadSql();
  if (!bytes || bytes.length < 100) return { ok: false, error: 'That file is too small to be a SQLite database.' };
  const head = String.fromCharCode(...bytes.subarray(0, 16));
  if (head !== HEADER) return { ok: false, error: 'That file is not a SQLite database.' };
  let t;
  try {
    t = new SQL.Database(bytes);
    const check = t.exec('PRAGMA quick_check');
    const verdict = check[0] && check[0].values[0] && check[0].values[0][0];
    if (verdict !== 'ok') return { ok: false, error: `The database is damaged (${verdict || 'integrity check failed'}).` };
    const rowsOf = (sql) => { const r = t.exec(sql); return r[0] ? r[0].values : []; };
    const tables = rowsOf("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_ob\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").map((r) => r[0]);
    for (const name of tables) {
      if (!validIdent(name)) return { ok: false, error: `The table name "${name}" isn't supported yet (letters, digits and _ only).` };
      for (const c of rowsOf(`PRAGMA table_info(${qi(name)})`)) {
        if (!validIdent(c[1])) return { ok: false, error: `The column "${name}.${c[1]}" isn't supported yet (letters, digits and _ only).` };
      }
    }
    let interfaces = 0;
    const hasMeta = rowsOf("SELECT name FROM sqlite_master WHERE type='table' AND name='_ob_interfaces'").length > 0;
    if (hasMeta) {
      try {
        const list = rowsOf('SELECT id, spec, bindings, chat, position, source FROM _ob_interfaces');
        for (const [, spec, bindings, chat] of list) { JSON.parse(spec); JSON.parse(bindings); JSON.parse(chat); }
        rowsOf('SELECT id, iface, spec, note, at FROM _ob_versions LIMIT 1');
        interfaces = list.length;
      } catch (e) {
        return { ok: false, error: 'The OneBase interface data in that file is damaged.' };
      }
    }
    const rows = tables.reduce((n, name) => n + rowsOf(`SELECT COUNT(*) FROM ${qi(name)}`)[0][0], 0);
    return { ok: true, summary: { tables: tables.length, rows, interfaces, hasMeta } };
  } catch (e) {
    return { ok: false, error: `sql.js couldn't open that file (${e.message || e}).` };
  } finally {
    if (t) t.close();
  }
}

// Replace the whole database with bytes (already checked with inspectSqlite).
// prepare(exec) can add missing bookkeeping tables before the save. If the save
// fails, the previous database stays both in memory and in IndexedDB.
export async function replaceWith(bytes, prepare) {
  guard();
  const old = db;
  const next = new SQL.Database(bytes);
  try {
    if (prepare) prepare((sql, params = []) => next.run(sql, params));
  } catch (e) {
    next.close();
    throw e;
  }
  db = next;
  const ok = await persistNow();
  if (!ok) {
    db = old;
    next.close();
    return false;
  }
  old.close();
  return true;
}

// ---------- schema helpers ----------

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export function validIdent(name) {
  return IDENT.test(name || '');
}
// Quote an identifier. Only names that pass validIdent ever reach SQL.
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

// The user's tables. App bookkeeping lives in _ob_* tables and is not listed.
export function userTables() {
  return query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_ob\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid"
  ).map((r) => r.name);
}

// Data columns of a table (the id primary key is left out).
export function columns(table) {
  return query(`PRAGMA table_info(${qi(table)})`)
    .filter((c) => !c.pk)
    .map((c) => ({ name: c.name, type: c.type, kind: kindOf(c.type) }));
}

export function rowCount(table) {
  return query(`SELECT COUNT(*) AS n FROM ${qi(table)}`)[0].n;
}

// What the agent is allowed to see: table and column names with their kinds. No rows.
export function schemaSummary() {
  return userTables().map((t) => ({ table: t, columns: columns(t).map((c) => ({ name: c.name, kind: c.kind })) }));
}

const sqlType = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', ref: 'INTEGER', boolean: 'BOOLEAN', choice: 'TEXT', duration: 'INTEGER', tags: 'TEXT', longtext: 'TEXT' };

export function createTable(name, cols) {
  const defs = cols.map((c) => `${qi(c.key)} ${sqlType[c.kind] || 'TEXT'}`).join(', ');
  return run(`CREATE TABLE ${qi(name)} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${defs})`);
}

// Preview tables (_ob_pv_*): empty stand-ins so a draft app can be drawn before it is saved. Hidden like every _ob_ table,
// dropped when the preview closes and on every start. They never hold or touch the person's data.
export function createPreviewTable(name, cols) {
  if (!/^_ob_pv_\d+$/.test(name)) throw new Error('Not a preview table name');
  return createTable(name, cols);
}
export function dropPreviewTables() {
  const names = query("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '\\_ob\\_pv\\_%' ESCAPE '\\'").map((r) => r.name);
  if (!names.length) return Promise.resolve(true);
  return batch((exec) => { for (const n of names) exec(`DROP TABLE ${qi(n)}`); });
}

// Add columns to an existing table. Existing rows keep their data; the new columns start empty.
// Never drops or rewrites anything. The statements run before this returns; the promise is the save.
export function addColumns(table, cols) {
  let saved = Promise.resolve(true);
  for (const c of cols) saved = run(`ALTER TABLE ${qi(table)} ADD COLUMN ${qi(c.key)} ${sqlType[c.kind] || 'TEXT'}`);
  return saved;
}
