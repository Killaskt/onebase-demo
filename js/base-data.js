// My Base (0.13.0): what the Base tab reads from, and writes to, the person's own tables. Every statement is parameterised;
// only names that pass validIdent (via qi) reach SQL, and nothing stored in a table is ever executed. The pure rules
// (wording, guards, the activity grid) live in js/base.js.
import { query, run, batch, qi, validIdent, userTables, columns, rowCount, kindOf } from './db.js';
import { editGuard, periodStart, dayKey, lockedColumn } from './base.js';
import { installedInterfaces } from './rows.js';
import { tagsText, allTags } from './tags.js';
import { weekdayName } from './times.js';

const day10 = (col) => `substr(CAST(${qi(col)} AS TEXT), 1, 10)`;
const DATEISH = (c) => kindOf(c.type) === 'date' || kindOf(c.type) === 'datetime';

// PRAGMA table_info with the kind of each column.
export function tableInfo(table) {
  return query(`PRAGMA table_info(${qi(table)})`).map((c) => ({ name: c.name, type: c.type, pk: !!c.pk, kind: kindOf(c.type) }));
}

// The column that says when an entry was added: one named like created_at / added_at / logged_at / timestamp / at when it
// holds dates, otherwise the table's first date or date-and-time column. null when the table has no dates at all.
export function addedColumn(info) {
  const dated = (info || []).filter((c) => !c.pk && DATEISH(c) && validIdent(c.name));
  return (dated.find((c) => /^(created|added|inserted|logged|recorded)(_at|_on)?$|^(timestamp|at)$/i.test(c.name)) || dated[0] || {}).name || null;
}

// Rough size of a table's data: the bytes its values take, plus a little per row. sql.js has no dbstat, so this is an
// estimate, shown as "about".
export function tableBytes(table, info = tableInfo(table)) {
  const cols = info.filter((c) => validIdent(c.name));
  if (!cols.length) return 0;
  const sum = cols.map((c) => `COALESCE(LENGTH(CAST(${qi(c.name)} AS BLOB)), 0)`).join(' + ');
  const r = query(`SELECT COALESCE(SUM(${sum}), 0) AS b, COUNT(*) AS n FROM ${qi(table)}`)[0];
  return Number(r.b) + Number(r.n) * (4 + cols.length);
}

// Which installed apps bind each table: Map(table -> [app names]).
export function appsByTable(interfaces = installedInterfaces()) {
  const out = new Map();
  for (const i of interfaces) {
    for (const b of Object.values(i.bindings || {})) {
      if (!b || !b.table) continue;
      if (!out.has(b.table)) out.set(b.table, []);
      const name = (i.spec && i.spec.name) || 'An app';
      if (!out.get(b.table).includes(name)) out.get(b.table).push(name);
    }
  }
  return out;
}

// Everything Explore and the usage card show about each table, biggest first.
export function tableStats({ now = new Date(), interfaces = installedInterfaces() } = {}) {
  const apps = appsByTable(interfaces);
  const today = dayKey(now);
  return userTables().filter(validIdent).map((table) => {
    const info = tableInfo(table);
    const col = addedColumn(info);
    let lastDay = null;
    if (col) {
      try { lastDay = query(`SELECT MAX(${day10(col)}) AS d FROM ${qi(table)} WHERE ${day10(col)} <= ?`, [today])[0].d || null; } catch { lastDay = null; }
    }
    return { table, n: rowCount(table), bytes: tableBytes(table, info), columns: columns(table), info, addedCol: col, lastDay, apps: apps.get(table) || [] };
  }).sort((a, b) => b.n - a.n);
}

// What the activity grid counts: the "added" value of every entry from the last `days` days, in every table.
export function activityValues({ now = new Date(), days = 28, stats = null } = {}) {
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days); // a day early: a UTC time can fall on the day before
  const out = [];
  for (const t of stats || tableStats({ now })) {
    if (!t.addedCol) continue;
    try {
      for (const r of query(`SELECT ${qi(t.addedCol)} AS v FROM ${qi(t.table)} WHERE ${day10(t.addedCol)} >= ?`, [dayKey(since)])) out.push(r.v);
    } catch { /* unreadable column: not counted */ }
  }
  return out;
}

// ---------- links between tables ----------

// parent table -> [{ child, col }]: from the ref columns apps bind, and any SQLite foreign keys (an imported file).
export function refEdges(interfaces = installedInterfaces()) {
  const edges = new Map();
  const add = (parent, child, col) => {
    if (!validIdent(parent) || !validIdent(child) || !validIdent(col)) return;
    if (!edges.has(parent)) edges.set(parent, []);
    if (!edges.get(parent).some((e) => e.child === child && e.col === col)) edges.get(parent).push({ child, col });
  };
  for (const i of interfaces) {
    for (const n of (i.spec && Array.isArray(i.spec.needs) ? i.spec.needs : [])) {
      const b = i.bindings && i.bindings[n.slot];
      if (!b) continue;
      for (const c of n.columns || []) {
        if (!c || c.kind !== 'ref' || !c.to) continue;
        const pb = i.bindings[c.to];
        const col = b.columns && b.columns[c.key];
        if (pb && col) add(pb.table, b.table, col);
      }
    }
  }
  for (const t of userTables()) {
    if (!validIdent(t)) continue;
    try { for (const fk of query(`PRAGMA foreign_key_list(${qi(t)})`)) add(fk.table, t, fk.from); } catch { /* none */ }
  }
  return edges;
}

// The columns of a table that point to another table's entries (shown as links, never summed or sorted as numbers).
export function linkColumns(table, interfaces = installedInterfaces()) {
  const out = new Map();
  for (const [parent, list] of refEdges(interfaces)) for (const e of list) if (e.child === table) out.set(e.col, parent);
  return out;
}

// The columns of a table that apps bind as tags (0.14.0). Their cells are JSON arrays of labels ('["work","health"]'); the
// table view shows them as chips, search matches a tag, the edit sheet uses the chip input and Export CSV writes "a, b".
export function tagColumns(table, interfaces = installedInterfaces()) {
  const out = new Set();
  for (const i of interfaces) {
    for (const n of (i.spec && Array.isArray(i.spec.needs) ? i.spec.needs : [])) {
      const b = i.bindings && i.bindings[n.slot];
      if (!b || b.table !== table) continue;
      for (const c of n.columns || []) if (c && c.kind === 'tags' && b.columns && validIdent(b.columns[c.key])) out.add(b.columns[c.key]);
    }
  }
  return out;
}

// The columns of a table that apps bind as a time of day or a weekday (0.15.0): Map name -> 'time' | 'weekday'. A time is
// stored as HH:MM text, a weekday as a whole number 1 to 7 (Monday first); the table view shows "09:30" and "Mon", the edit
// sheet uses the phone's time picker and a weekday list, and Export CSV writes the weekday as its name.
export function timeColumns(table, interfaces = installedInterfaces()) {
  const out = new Map();
  for (const i of interfaces) {
    for (const n of (i.spec && Array.isArray(i.spec.needs) ? i.spec.needs : [])) {
      const b = i.bindings && i.bindings[n.slot];
      if (!b || b.table !== table) continue;
      for (const c of n.columns || []) if (c && (c.kind === 'time' || c.kind === 'weekday') && b.columns && validIdent(b.columns[c.key])) out.set(b.columns[c.key], c.kind);
    }
  }
  return out;
}

// Every tag used in a tags column, most used first (the chip input's suggestions).
export function tagValues(table, col) {
  if (!validIdent(table) || !validIdent(col)) return [];
  return allTags(query(`SELECT ${qi(col)} AS v FROM ${qi(table)} WHERE ${qi(col)} IS NOT NULL AND ${qi(col)} <> ''`), 'v');
}

// The entries that point to one entry: [{ table, count }].
export function linksTo(table, id, interfaces = installedInterfaces()) {
  const out = [];
  for (const e of refEdges(interfaces).get(table) || []) {
    try {
      const n = query(`SELECT COUNT(*) AS n FROM ${qi(e.child)} WHERE ${qi(e.col)} = ?`, [Number(id)])[0].n;
      if (n > 0) out.push({ table: e.child, count: Number(n) });
    } catch { /* a missing table or column links nothing */ }
  }
  return out;
}

// ---------- the table view ----------

// The WHERE clause for search, period and a field filter. state: { q, period, filter: { col, value } }.
function whereFor(table, info, state, now) {
  const conds = [];
  const params = [];
  const names = new Set(info.map((c) => c.name));
  const q = String((state && state.q) || '').trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const cols = info.filter((c) => validIdent(c.name));
    const tags = tagColumns(table);
    if (cols.length) {
      // A tags column matches a tag's text, not the brackets and quotes of its stored form.
      const lk = (c) => `CAST(${qi(c.name)} AS TEXT) LIKE ? ESCAPE '\\'`;
      const one = (c) => (tags.has(c.name)
        ? `(CASE WHEN json_valid(${qi(c.name)}) THEN (CASE WHEN json_type(${qi(c.name)}) = 'array' THEN EXISTS (SELECT 1 FROM json_each(${qi(c.name)}) WHERE CAST(value AS TEXT) LIKE ? ESCAPE '\\') ELSE ${lk(c)} END) ELSE ${lk(c)} END)`
        : lk(c));
      conds.push(`(${cols.map(one).join(' OR ')})`);
      for (const c of cols) { params.push(like); if (tags.has(c.name)) params.push(like, like); }
    }
  }
  const col = addedColumn(info);
  const start = col && state ? periodStart(state.period, now) : null;
  if (start) { conds.push(`${day10(col)} >= ?`); params.push(start); }
  const f = state && state.filter;
  if (f && f.col && names.has(f.col) && validIdent(f.col)) {
    if (f.value === '') conds.push(`(${qi(f.col)} IS NULL OR ${qi(f.col)} = '')`);
    else { conds.push(`CAST(${qi(f.col)} AS TEXT) = ?`); params.push(String(f.value)); }
  }
  return { sql: conds.length ? ` WHERE ${conds.join(' AND ')}` : '', params };
}

// The ways a table can be sorted: [{ id, label }]. 'newest' and 'oldest' go by the added column (or entry order).
export function sortOptions(info, links = new Map()) {
  const out = [{ id: 'newest', label: 'Newest first' }, { id: 'oldest', label: 'Oldest first' }];
  for (const c of info) {
    if (lockedColumn(c) || links.has(c.name) || !validIdent(c.name)) continue;
    const label = c.name.replace(/_/g, ' ');
    if (c.kind === 'number') out.push({ id: `${c.name}:desc`, label: `Highest ${label}` }, { id: `${c.name}:asc`, label: `Lowest ${label}` });
    else if (c.kind === 'text') out.push({ id: `${c.name}:asc`, label: `${label.charAt(0).toUpperCase()}${label.slice(1)} A to Z` });
  }
  return out;
}
function orderFor(info, sort) {
  const col = addedColumn(info);
  if (sort === 'oldest') return col ? ` ORDER BY ${qi(col)} ASC, rowid ASC` : ' ORDER BY rowid ASC';
  const m = /^([A-Za-z_][A-Za-z0-9_]*):(asc|desc)$/.exec(String(sort || ''));
  if (m && info.some((c) => c.name === m[1])) return ` ORDER BY ${qi(m[1])} IS NULL, ${qi(m[1])} ${m[2].toUpperCase()}, rowid DESC`;
  return col ? ` ORDER BY ${qi(col)} DESC, rowid DESC` : ' ORDER BY rowid DESC';
}

// Rows for the table view: { rows: [{ __rid, ...values }], total (all rows), matching (after search and filters) }.
export function tableRows(table, state = {}, { now = new Date(), limit = 200 } = {}) {
  const info = tableInfo(table);
  const w = whereFor(table, info, state, now);
  const matching = Number(query(`SELECT COUNT(*) AS n FROM ${qi(table)}${w.sql}`, w.params)[0].n);
  const rows = query(`SELECT rowid AS "__rid", * FROM ${qi(table)}${w.sql}${orderFor(info, state.sort)} LIMIT ?`, [...w.params, Math.max(1, Math.min(1000, limit))]);
  return { rows, total: rowCount(table), matching, info };
}

// Every matching row for Export CSV (search, filters and sort as shown), with the header.
export function tableCsvRows(table, state = {}, { now = new Date() } = {}) {
  const info = tableInfo(table).filter((c) => validIdent(c.name));
  const w = whereFor(table, info, state, now);
  const rows = query(`SELECT * FROM ${qi(table)}${w.sql}${orderFor(info, state.sort)}`, w.params);
  const tags = tagColumns(table);
  const tw = timeColumns(table);
  return { header: info.map((c) => c.name), rows: rows.map((r) => info.map((c) => (tags.has(c.name) ? tagsText(r[c.name]) : tw.get(c.name) === 'weekday' ? weekdayName(r[c.name], false) : r[c.name]))) };
}

// Summary tiles over what is shown: entries, and for the first number column its average and highest.
export function tableSummary(table, state = {}, { now = new Date(), interfaces = installedInterfaces() } = {}) {
  const info = tableInfo(table);
  const w = whereFor(table, info, state, now);
  const links = linkColumns(table, interfaces);
  const tw = timeColumns(table, interfaces);
  const numCol = info.find((c) => !lockedColumn(c) && !links.has(c.name) && !tw.has(c.name) && c.kind === 'number' && validIdent(c.name));
  const tiles = [];
  const n = Number(query(`SELECT COUNT(*) AS n FROM ${qi(table)}${w.sql}`, w.params)[0].n);
  // Short labels so three tiles fit at phone width; `of` is the small second line (the period or the field).
  tiles.push({ label: 'Entries', of: state.period && state.period !== 'all' ? 'in this period' : '', value: n });
  if (numCol && n) {
    const r = query(`SELECT AVG(${qi(numCol.name)}) AS a, MAX(${qi(numCol.name)}) AS m FROM ${qi(table)}${w.sql}`, w.params)[0];
    const name = numCol.name.replace(/_/g, ' ');
    const round = (v) => (v == null ? '–' : Math.round(Number(v) * 10) / 10);
    tiles.push({ label: 'Average', of: name, value: round(r.a) }, { label: 'Top', of: name, value: round(r.m) });
  }
  return tiles;
}

// The distinct values of a text column, for the field filter (only offered when there are a few).
export function distinctValues(table, col, max = 20) {
  if (!validIdent(col)) return [];
  const rows = query(`SELECT DISTINCT CAST(${qi(col)} AS TEXT) AS v FROM ${qi(table)} ORDER BY v LIMIT ?`, [max + 1]);
  return rows.length > max ? null : rows.map((r) => (r.v == null ? '' : r.v));
}

// How full each field is: [{ name, kind, filled, total, links? }].
export function fieldStats(table, interfaces = installedInterfaces()) {
  const info = tableInfo(table);
  const total = rowCount(table);
  const parents = linkColumns(table, interfaces);
  const tags = tagColumns(table, interfaces);
  const tw = timeColumns(table, interfaces);
  return info.filter((c) => validIdent(c.name)).map((c) => ({
    name: c.name, kind: tags.has(c.name) ? 'tags' : tw.get(c.name) || c.kind, locked: lockedColumn(c), total,
    filled: Number(query(`SELECT COUNT(*) AS n FROM ${qi(table)} WHERE ${qi(c.name)} IS NOT NULL AND CAST(${qi(c.name)} AS TEXT) <> ''`)[0].n),
    links: parents.get(c.name) || null,
  }));
}

// ---------- edit and delete one entry ----------

export function getEntry(table, id) {
  return query(`SELECT rowid AS "__rid", * FROM ${qi(table)} WHERE rowid = ?`, [Number(id)])[0] || null;
}

// Save typed changes to one entry. Returns { before, values, saved } (before: the old values, for Undo), or throws the
// guard's message. The id column can never be changed (editGuard).
export function updateEntry(table, id, changes) {
  const info = tableInfo(table);
  const g = editGuard(info, changes);
  if (!g.ok) throw new Error(g.error);
  const row = getEntry(table, id);
  if (!row) throw new Error('That entry no longer exists.');
  const cols = Object.keys(g.values).filter((c) => row[c] !== g.values[c]);
  const before = Object.fromEntries(cols.map((c) => [c, row[c] === undefined ? null : row[c]]));
  if (!cols.length) return { before, values: {}, saved: Promise.resolve(true) };
  const saved = run(`UPDATE ${qi(table)} SET ${cols.map((c) => `${qi(c)} = ?`).join(', ')} WHERE rowid = ?`, [...cols.map((c) => g.values[c]), Number(id)]);
  return { before, values: Object.fromEntries(cols.map((c) => [c, g.values[c]])), saved };
}

// Undo an edit: put the old values back exactly (they were read from this row, so they need no guard beyond the id rule).
export function revertEntry(table, id, before) {
  const info = tableInfo(table);
  const cols = Object.keys(before || {}).filter((c) => info.some((x) => x.name === c && !lockedColumn(x)) && validIdent(c));
  if (!cols.length) return Promise.resolve(true);
  return run(`UPDATE ${qi(table)} SET ${cols.map((c) => `${qi(c)} = ?`).join(', ')} WHERE rowid = ?`, [...cols.map((c) => before[c]), Number(id)]);
}

// Delete one entry (never the entries that point to it). Returns the captured row in the shape restoreRows() (js/rows.js)
// takes for Undo: [{ table, id, depth, values }].
export function deleteEntry(table, id) {
  const row = getEntry(table, id);
  if (!row) throw new Error('That entry no longer exists.');
  const { __rid, ...values } = row;
  const captured = [{ table, id: Number(__rid), depth: 0, values }];
  const saved = batch((exec) => exec(`DELETE FROM ${qi(table)} WHERE rowid = ?`, [Number(__rid)]));
  return { captured, saved };
}

