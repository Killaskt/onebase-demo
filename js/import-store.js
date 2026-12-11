// The fixed import loader and its bookkeeping (0.8.0). A mapping from js/import.js is DATA: this file validates it
// against the target table's real columns and then runs the same fixed SQL for every row. Nothing from a file or from
// the AI is ever executed.
//
// Tables (all hidden _ob_* tables, created the same idempotent way as the others):
//   _ob_import_mappings  every confirmed mapping, found again by a hash of the file's column names and the target
//   _ob_imports          one row per import (history); status 'active' or 'undone'
//   _ob_import_rows      the rows an import added: table, rowid and a hash of the values as imported
//   _ob_import_ai        (0.9.0) every AI call made for importing: model, tokens and estimated cost; linked to its import
//                        when the import is finished (a call whose import was never finished keeps import_id NULL).
//                        Local only: nothing here is ever sent anywhere.
import { query, batch, qi, validIdent, columns } from './db.js';
import { canWrite } from './spec.js';
import { installedInterfaces, deleteImpact, deleteRows } from './rows.js';
import { interfaceSummary } from './tools.js';
import { tagColumns, timeColumns } from './base-data.js';
import { validateMapping, prepareRows, rowHash, headerSignature, columnsSignature } from './import.js';

export const IMPORT_MAPPINGS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_import_mappings (id TEXT PRIMARY KEY, sig TEXT UNIQUE, cols_sig TEXT, target_iface TEXT, target_table TEXT, mapping TEXT, confirmed_at TEXT)';
export const IMPORTS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_imports (id TEXT PRIMARY KEY, created_at TEXT, source TEXT, kind TEXT, target_iface TEXT, target_table TEXT, mapping_id TEXT, rows_added INTEGER, rows_skipped INTEGER, status TEXT, cols TEXT, kept INTEGER DEFAULT 0)';
export const IMPORT_ROWS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_import_rows (import_id TEXT, tbl TEXT, row_id INTEGER, hash TEXT)';
export const IMPORT_ROWS_INDEX_SQL = 'CREATE INDEX IF NOT EXISTS _ob_import_rows_by_import ON _ob_import_rows (import_id)';
export const IMPORT_AI_SQL = 'CREATE TABLE IF NOT EXISTS _ob_import_ai (id TEXT PRIMARY KEY, at TEXT, import_id TEXT, kind TEXT, path TEXT, model TEXT, tokens_in INTEGER, tokens_out INTEGER, cost_usd REAL)';
export const IMPORT_SQL = [IMPORT_MAPPINGS_SQL, IMPORTS_SQL, IMPORT_ROWS_SQL, IMPORT_ROWS_INDEX_SQL, IMPORT_AI_SQL];

export function ensureImportTables() { batch((exec) => IMPORT_SQL.forEach((s) => exec(s))); }

const CHUNK = 400;
const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

// ---------- where rows can go ----------

// The tables of installed apps that have write access, with their real columns:
// [{ interfaceId, name, about, table, rows, columns: [{ name, kind }] }]. One entry per (app, table).
export function importTargets(interfaces = installedInterfaces()) {
  const out = [];
  for (const i of interfaces) {
    if (!i || !i.spec || !i.bindings) continue;
    const sum = interfaceSummary(i, { enabled: false });
    const seen = new Set();
    for (const t of sum.tables) {
      if (!canWrite(t.access) || seen.has(t.table) || !validIdent(t.table)) continue;
      seen.add(t.table);
      let cols = [];
      // A column an app binds as tags (0.14.0) imports "a, b" or a JSON list as its stored list of labels.
      try { const tags = tagColumns(t.table, interfaces); const tw = timeColumns(t.table, interfaces); cols = columns(t.table).filter((c) => validIdent(c.name)).map((c) => ({ name: c.name, kind: tags.has(c.name) ? 'tags' : tw.get(c.name) || c.kind })); } catch { cols = []; }
      if (!cols.length) continue;
      out.push({ interfaceId: i.id, name: sum.name, about: sum.about, table: t.table, rows: t.rows, columns: cols });
    }
  }
  return out;
}

// Hashes of the rows already in the table, over the mapped columns only.
function existingHashes(table, cols) {
  const set = new Set();
  if (!cols.length) return set;
  const rows = query(`SELECT ${cols.map(qi).join(', ')} FROM ${qi(table)}`);
  for (const r of rows) set.add(rowHash(cols, r));
  return set;
}

// ---------- saved mappings ----------

function upsertMapping(exec, { headers, mapping, now }) {
  const sig = headerSignature(headers, mapping.target);
  const prev = query('SELECT id FROM _ob_import_mappings WHERE sig = ?', [sig])[0];
  const id = prev ? prev.id : newId('m');
  if (prev) exec('UPDATE _ob_import_mappings SET mapping = ?, confirmed_at = ? WHERE id = ?', [JSON.stringify(mapping), now, id]);
  else exec('INSERT INTO _ob_import_mappings (id, sig, cols_sig, target_iface, target_table, mapping, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, sig, columnsSignature(headers), mapping.target.interfaceId, mapping.target.table, JSON.stringify(mapping), now]);
  return id;
}

// The saved mapping for a file with these columns, if one still fits: the same columns (names, any order or case),
// into a target that still exists with write access, and a mapping that validates against it today.
// `iface` (an app id) limits the search to mappings into that app's tables. Returns { id, mapping } or null.
export function findSavedMapping(headers, targets, { iface = null } = {}) {
  const lower = headers.map((h) => String(h).trim().toLowerCase());
  if (new Set(lower).size !== lower.length) return null;
  let rows = [];
  try { rows = query('SELECT * FROM _ob_import_mappings WHERE cols_sig = ? ORDER BY confirmed_at DESC', [columnsSignature(headers)]); } catch { return null; }
  for (const r of rows) {
    if (iface && r.target_iface !== iface) continue;
    const saved = parse(r.mapping);
    if (!saved || !saved.columns) continue;
    // The saved keys were spelled as in the file it was made from; read them back by lower case.
    const byLower = new Map(Object.entries(saved.columns).map(([k, v]) => [k.trim().toLowerCase(), v]));
    const columnsNow = {};
    headers.forEach((h, i) => { columnsNow[h] = byLower.has(lower[i]) ? byLower.get(lower[i]) : null; });
    const v = validateMapping({ target: saved.target, columns: columnsNow }, headers, targets);
    if (v.ok) return { id: r.id, mapping: v.mapping };
  }
  return null;
}

// ---------- the loader ----------

// Apply a confirmed mapping to a parsed file and write the rows: one database batch, so it is all or nothing.
// With `save`, the mapping is saved for next time (same batch). With `mappingId` (a saved mapping used as it was), it is
// only linked in the history. `aiCalls` are the ids recordImportAi() gave the AI calls made for this import (linked in the same batch). Returns { importId, added, duplicates, blank, badCells, saved }.
export function runImport({ parsed, mapping, source, targets, save = false, mappingId = null, aiCalls = [], now = new Date() }) {
  const v = validateMapping(mapping, parsed.headers, targets);
  if (!v.ok) throw new Error(`That mapping can't be used: ${v.errors[0]}`);
  const target = v.target;
  const m = v.mapping;
  const prepared = prepareRows(parsed, m, target, existingHashes(target.table, Object.values(m.columns).filter(Boolean).map((c) => c.to)));
  const { cols, fresh } = prepared;
  const importId = newId('imp');
  const at = now.toISOString();
  let usedMapping = mappingId;
  const saved = batch((exec) => {
    IMPORT_SQL.forEach((s) => exec(s));
    if (save) usedMapping = upsertMapping(exec, { headers: parsed.headers, mapping: m, now: at });
    const insert = `INSERT INTO ${qi(target.table)} (${cols.map(qi).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    for (const r of fresh) {
      exec(insert, cols.map((c) => r.values[c]));
      exec('INSERT INTO _ob_import_rows (import_id, tbl, row_id, hash) VALUES (?, ?, last_insert_rowid(), ?)', [importId, target.table, r.hash]);
    }
    exec('INSERT INTO _ob_imports (id, created_at, source, kind, target_iface, target_table, mapping_id, rows_added, rows_skipped, status, cols, kept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
      [importId, at, String(source.name || 'Pasted text').slice(0, 120), source.kind === 'file' || source.kind === 'photo' ? source.kind : 'paste', target.interfaceId, target.table, usedMapping, fresh.length, prepared.duplicates, 'active', JSON.stringify(cols)]);
    for (const id of aiCalls) exec('UPDATE _ob_import_ai SET import_id = ? WHERE id = ? AND import_id IS NULL', [importId, id]);
  });
  return { importId, added: fresh.length, duplicates: prepared.duplicates, blank: prepared.blank, badCells: prepared.badCells, saved, target };
}

// ---------- metrics (0.9.0, L11): on this device only ----------

// Remember one AI call made for importing (kind 'map' or 'photo'): its tokens and what they cost at the price map in
// js/ai-prices.js. Returns the id to hand to runImport({ aiCalls }) once the import is finished.
export function recordImportAi({ kind, path, model, usage, costUsd, now = new Date() }) {
  const id = newId('ai');
  const u = usage || {};
  batch((exec) => {
    exec(IMPORT_AI_SQL);
    exec('INSERT INTO _ob_import_ai (id, at, import_id, kind, path, model, tokens_in, tokens_out, cost_usd) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)',
      [id, now.toISOString(), kind === 'photo' ? 'photo' : 'map', path === 'own' ? 'own' : 'free', String(model || '').slice(0, 64), Number(u.input_tokens) || 0, Number(u.output_tokens) || 0, Number(costUsd) || 0]);
  });
  return id;
}

// Imports finished vs undone, and what the AI cost. successRate is the share of imports that were not undone (null before
// the first import); avgCost is every AI call's cost (including calls whose import was never finished) per import.
export function importStats() {
  const z = { total: 0, undone: 0, finished: 0, successRate: null, aiCalls: 0, aiCost: 0, avgCost: null };
  try {
    const a = query("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status = 'undone' THEN 1 ELSE 0 END), 0) AS undone FROM _ob_imports")[0];
    const b = query('SELECT COUNT(*) AS calls, COALESCE(SUM(cost_usd), 0) AS cost FROM _ob_import_ai')[0];
    const total = Number(a.total) || 0; const undone = Number(a.undone) || 0;
    const aiCost = Number(b.cost) || 0;
    return { total, undone, finished: total - undone, successRate: total ? (total - undone) / total : null, aiCalls: Number(b.calls) || 0, aiCost, avgCost: total ? aiCost / total : null };
  } catch { return z; }
}
// The estimated AI cost of each finished import: Map(import id -> USD).
export function importCosts() {
  const m = new Map();
  try { for (const r of query('SELECT import_id, SUM(cost_usd) AS cost FROM _ob_import_ai WHERE import_id IS NOT NULL GROUP BY import_id')) m.set(r.import_id, Number(r.cost) || 0); } catch { /* no table yet */ }
  return m;
}

// ---------- history ----------

export function listImports(limit = 50) {
  try { return query('SELECT * FROM _ob_imports ORDER BY created_at DESC, rowid DESC LIMIT ?', [limit]); } catch { return []; }
}
export function getImport(id) {
  try { return query('SELECT * FROM _ob_imports WHERE id = ?', [id])[0] || null; } catch { return null; }
}

// ---------- undo ----------

// What undoing an import would do. Reads only.
//   untouched  row ids still exactly as imported        edited  row ids whose mapped values changed since
//   gone       rows already deleted (nothing to remove)
export function planUndo(importId) {
  const imp = getImport(importId);
  if (!imp) throw new Error('That import is no longer in the history.');
  if (imp.status !== 'active') throw new Error('That import was already undone.');
  const cols = (parse(imp.cols) || []).filter(validIdent);
  const rows = query('SELECT row_id, hash FROM _ob_import_rows WHERE import_id = ? ORDER BY row_id', [importId]);
  const now = new Map();
  if (cols.length && validIdent(imp.target_table)) {
    try {
      for (let k = 0; k < rows.length; k += CHUNK) {
        const ids = rows.slice(k, k + CHUNK).map((r) => r.row_id);
        const found = query(`SELECT rowid AS "__rid", ${cols.map(qi).join(', ')} FROM ${qi(imp.target_table)} WHERE rowid IN (${ids.map(() => '?').join(',')})`, ids);
        for (const f of found) { const { __rid, ...vals } = f; now.set(Number(__rid), rowHash(cols, vals)); }
      }
    } catch { /* the table is gone: every row counts as gone */ }
  }
  const untouched = []; const edited = []; let gone = 0;
  for (const r of rows) {
    if (!now.has(r.row_id)) gone++;
    else if (now.get(r.row_id) === r.hash) untouched.push(r.row_id);
    else edited.push(r.row_id);
  }
  return { imp, untouched, edited, gone };
}

// The rows.js delete plan for a set of rows of one table: each row's own plan (with its linked rows, as for any delete),
// merged. The acting interface is a stand-in with delete access to the table: undoing an import is not limited by the
// access the interface was given for adding rows. Other apps' limits on linked rows still apply.
export function deletePlanFor(table, ids, interfaces = installedInterfaces()) {
  const actor = { id: null, spec: { name: 'Import', needs: [{ slot: 'import', label: 'Imported rows', columns: [] }] }, bindings: { import: { table, access: 'delete', columns: {} } } };
  const ctx = { iface: actor, interfaces };
  const rows = []; const seen = new Set(); const also = new Map();
  let blockedBy = null;
  for (const id of ids) {
    let p;
    try { p = deleteImpact('import', id, ctx); } catch { continue; } // already gone
    if (p.blockedBy && !blockedBy) blockedBy = p.blockedBy;
    for (const r of p.rows) { const k = `${r.table}\u0000${r.id}`; if (!seen.has(k)) { seen.add(k); rows.push(r); } }
    for (const t of p.tables) { const e = also.get(t.table) || { ifaces: new Set(), slots: [] }; t.ifaces.forEach((x) => e.ifaces.add(x)); also.set(t.table, e); }
  }
  rows.sort((a, b) => a.depth - b.depth);
  const counts = new Map();
  for (const r of rows) if (r.depth > 0) counts.set(r.table, (counts.get(r.table) || 0) + 1);
  const tables = [...counts].map(([t, count]) => ({ table: t, count, ifaces: [...(also.get(t) ? also.get(t).ifaces : [])], slots: [] }));
  return { slot: 'import', table, id: ids[0], label: 'Imported rows', total: rows.filter((r) => r.depth > 0).length, tables, blockedBy, rows };
}

// What the undo sheet needs to ask: the counts, and the linked rows that would also go.
export function previewUndo(importId) {
  const p = planUndo(importId);
  const plan = p.untouched.length ? deletePlanFor(p.imp.target_table, p.untouched) : null;
  return { ...p, children: plan ? plan.total : 0, blockedBy: plan ? plan.blockedBy : null };
}

// Remove an import's rows: all or nothing, in ONE batch together with marking the import undone. Rows edited since the
// import stay unless removeEdited is true. Throws (and removes nothing) when something blocks the delete.
// -> { removed, kept, gone, children, saved }
export function undoImport(importId, { removeEdited = false } = {}) {
  const p = planUndo(importId);
  const ids = removeEdited ? [...p.untouched, ...p.edited] : p.untouched;
  const kept = removeEdited ? 0 : p.edited.length;
  const mark = (exec) => exec("UPDATE _ob_imports SET status = 'undone', kept = ? WHERE id = ?", [kept, importId]);
  const plan = ids.length ? deletePlanFor(p.imp.target_table, ids) : null;
  if (plan && plan.blockedBy) throw new Error(`${plan.blockedBy} Nothing was removed.`);
  if (!plan || !plan.rows.length) return { removed: 0, kept, gone: p.gone, children: 0, saved: batch(mark) };
  const r = deleteRows(plan, { confirm: true, also: mark });
  return { removed: plan.rows.filter((x) => x.depth === 0).length, kept, gone: p.gone, children: plan.total, saved: r.saved };
}
