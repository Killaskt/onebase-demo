// Connectors (native v1, docs/native-plan.md section 2): one contract for every outside source that feeds tables.
// Shared by the iPhone app (mobile/) and, later, the web. Browser-free; the database comes from './db.js'.
//
// A connector declares the tables and columns it writes. A pull hands over rows, each with a stable source id
// (a HealthKit sample UUID, "steps:2026-12-12", a bank row fingerprint), and an anchor (where the next pull starts).
// applyPull() writes them in ONE batch, so a failed pull writes nothing, and:
//   - mode 'insert' (default): a source id seen before is skipped, so a repeat pull never duplicates;
//   - mode 'upsert': a source id seen before updates that same row (a day's step count that grew since the last pull).
// Rows the person deleted stay deleted: their source id is remembered, so an insert pull doesn't bring them back.
// Tables are ordinary user tables, so apps and the builder bind to them like any other. Nothing here is ever dropped.
import { query, batch, qi, validIdent, columns, userTables } from './db.js';

export const CONNECTORS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_connectors (id TEXT PRIMARY KEY, anchor TEXT, last_pull TEXT, last_added INTEGER, last_updated INTEGER, status TEXT, error TEXT)';
export const SOURCE_ROWS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_source_rows (connector TEXT NOT NULL, source_id TEXT NOT NULL, tbl TEXT NOT NULL, row_id INTEGER, PRIMARY KEY (connector, source_id))';
export const CONNECTOR_META_SQL = [CONNECTORS_SQL, SOURCE_ROWS_SQL];

const KINDS = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', boolean: 'BOOLEAN', duration: 'INTEGER' };

// Check a connector definition. Returns a list of problems (empty when fine).
export function connectorProblems(def) {
  const p = [];
  if (!def || typeof def !== 'object') return ['A connector must be an object.'];
  if (!/^[a-z][a-z0-9-]*$/.test(def.id || '')) p.push('Connector id must be lower-case letters, digits and dashes.');
  if (!def.label) p.push('Connector needs a label.');
  if (!Array.isArray(def.tables) || !def.tables.length) p.push('Connector must declare at least one table.');
  const seenTables = new Set();
  for (const t of def.tables || []) {
    if (validIdent(t.name) && seenTables.has(t.name.toLowerCase())) p.push(`Table ${t.name} is declared twice`);
    seenTables.add(String(t.name).toLowerCase());
    if (!validIdent(t.name) || /^_ob_|^sqlite_/.test(t.name)) p.push(`Bad table name: ${t.name}`);
    if (!Array.isArray(t.columns) || !t.columns.length) p.push(`Table ${t.name} needs columns.`);
    const seenCols = new Set();
    for (const c of t.columns || []) {
      // SQLite names are case-insensitive: "ID" would clash with the id column, "Day" and "day" with each other.
      if (!validIdent(c.key) || String(c.key).toLowerCase() === 'id') p.push(`Bad column ${t.name}.${c.key}`);
      else if (seenCols.has(c.key.toLowerCase())) p.push(`Column ${t.name}.${c.key} is declared twice`);
      else seenCols.add(c.key.toLowerCase());
      if (!KINDS[c.kind]) p.push(`Unknown kind ${c.kind} for ${t.name}.${c.key}`);
    }
  }
  return p;
}

// What the person is shown before the first pull: plain words, the tables and columns that will be written.
export function describeConnector(def) {
  return def.tables.map((t) => ({ table: t.name, label: t.label || t.name, columns: t.columns.map((c) => c.label || c.key) }));
}

// Create the connector's tables (and the bookkeeping tables) if missing; add declared columns a table lacks.
// Existing tables and rows are never dropped or rewritten.
export function ensureConnector(def) {
  const problems = connectorProblems(def);
  if (problems.length) throw new Error(problems.join(' '));
  const have = new Set(userTables().map((n) => n.toLowerCase()));
  return batch((exec) => {
    CONNECTOR_META_SQL.forEach((s) => exec(s));
    for (const t of def.tables) {
      if (!have.has(t.name.toLowerCase())) {
        exec(`CREATE TABLE ${qi(t.name)} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${t.columns.map((c) => `${qi(c.key)} ${KINDS[c.kind]}`).join(', ')})`);
      } else {
        const existing = new Set(columns(t.name).map((c) => c.name.toLowerCase()));
        for (const c of t.columns) if (!existing.has(c.key.toLowerCase())) exec(`ALTER TABLE ${qi(t.name)} ADD COLUMN ${qi(c.key)} ${KINDS[c.kind]}`);
      }
    }
    exec('INSERT OR IGNORE INTO _ob_connectors (id, status) VALUES (?, ?)', [def.id, 'ready']);
  });
}

export function connectorState(id) {
  try { return query('SELECT * FROM _ob_connectors WHERE id = ?', [id])[0] || null; } catch { return null; }
}

// Write one pull. rows: [{ table, sourceId, values: { col: value }, mode? }]. Returns { added, updated, skipped, saved }.
// Throws (and writes nothing) if any row names an undeclared table or column.
export function applyPull(def, { rows = [], anchor = null } = {}, { now = new Date() } = {}) {
  const tables = new Map(def.tables.map((t) => [t.name, new Set(t.columns.map((c) => c.key))]));
  for (const r of rows) {
    const cols = tables.get(r.table);
    if (!cols) throw new Error(`${def.id}: table ${r.table} was not declared`);
    if (!r.sourceId) throw new Error(`${def.id}: every row needs a source id`);
    for (const k of Object.keys(r.values || {})) if (!cols.has(k)) throw new Error(`${def.id}: column ${r.table}.${k} was not declared`);
  }
  let added = 0, updated = 0, skipped = 0;
  const seenInPull = new Set();
  const saved = batch((exec) => {
    for (const r of rows) {
      const key = String(r.sourceId);
      if (seenInPull.has(key)) { skipped++; continue; } // the same sample twice in one pull
      seenInPull.add(key);
      const prev = query('SELECT row_id FROM _ob_source_rows WHERE connector = ? AND source_id = ?', [def.id, key])[0];
      const keys = Object.keys(r.values || {});
      if (prev) {
        const live = prev.row_id != null && query(`SELECT 1 AS x FROM ${qi(r.table)} WHERE id = ?`, [prev.row_id]).length;
        if ((r.mode || 'insert') === 'upsert' && live && keys.length) {
          exec(`UPDATE ${qi(r.table)} SET ${keys.map((k) => `${qi(k)} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => r.values[k]), prev.row_id]);
          updated++;
        } else skipped++;
        continue;
      }
      if (keys.length) exec(`INSERT INTO ${qi(r.table)} (${keys.map(qi).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => r.values[k]));
      else exec(`INSERT INTO ${qi(r.table)} DEFAULT VALUES`); // a row with no values is still a row (the syntax "()" is an error)
      const id = query('SELECT last_insert_rowid() AS id')[0].id;
      exec('INSERT INTO _ob_source_rows (connector, source_id, tbl, row_id) VALUES (?, ?, ?, ?)', [def.id, key, r.table, id]);
      added++;
    }
    exec('UPDATE _ob_connectors SET anchor = COALESCE(?, anchor), last_pull = ?, last_added = ?, last_updated = ?, status = ?, error = NULL WHERE id = ?',
      [anchor == null ? null : String(anchor), now.toISOString(), added, updated, 'ok', def.id]);
  });
  return { added, updated, skipped, saved };
}

// Record a failed pull (the rows were not written). Shown on My Base; the next pull retries.
export function markPullFailed(def, error, { now = new Date() } = {}) {
  return batch((exec) => {
    CONNECTOR_META_SQL.forEach((s) => exec(s));
    exec('INSERT OR IGNORE INTO _ob_connectors (id) VALUES (?)', [def.id]);
    exec('UPDATE _ob_connectors SET status = ?, error = ?, last_pull = ? WHERE id = ?', ['error', String(error && error.message || error).slice(0, 300), now.toISOString(), def.id]);
  });
}
