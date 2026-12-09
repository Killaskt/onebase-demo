// Safe delete and undo for rows. Everything here is parameterised SQL over the user's own tables;
// nothing in a spec is executed.
//
// ---------------------------------------------------------------------------------------------
// API (used by the edit sheet today and by the `action` op "delete" of section 6 later)
//
//   ctx = { iface, interfaces? }
//     iface        the acting interface: { id?, spec, bindings }  (the one the person is using)
//     interfaces   optional list of every installed interface [{ id, spec, bindings }]; when left
//                  out it is read from _ob_interfaces (see installedInterfaces()).
//
//   deleteImpact(slot, id, ctx) -> plan
//     Walks ref columns INTO the row recursively, using the bindings of EVERY installed
//     interface (a column bound as `ref` into table T, in any interface, counts), depth <= 3,
//     with a visited set of (table, rowid) so a row reached twice is counted once (diamond).
//     Reads only; never writes. Throws 'That row no longer exists.' when the row is gone.
//       plan = {
//         slot, table, id, label,        the row asked about (label = the slot's label)
//         total,                         number of CHILD rows that go with it (0 = deletes alone)
//         tables: [{ table, count, ifaces: [names of OTHER installed interfaces that bind it],
//                    slots: [slots of the acting interface bound to it] }]   children only, count > 0
//         blockedBy: string | null,      why the delete may not run (see below), else null
//         rows: [captured],              root first, then children by depth: the full rows
//       }
//       captured = { table, id, depth, values: { <every column, id included>: value } }
//     blockedBy is set when
//       - the acting interface's binding of `slot` lacks `delete` access, or
//       - any table that would lose rows is bound without `delete` access by ANY installed
//         interface (read-only or write-only). The text names that interface, e.g.
//         'Sports Stats only has read access to sets.', or
//       - rows are linked deeper than 3 levels.
//
//   deleteRows(plan, { confirm, also }) -> { table, rows: captured[], count, children, saved }
//     Deletes leaves first in ONE db batch (one transaction). Throws when plan.blockedBy is set,
//     and throws 'Deleting needs confirmation.' when plan.total > 0 unless confirm === true
//     (forced confirm: a row with children is never deleted unasked). `saved` is the save promise.
//     `also(exec)` runs more statements inside the same transaction (the import undo marks its batch undone there).
//
//   restoreRows(captured) -> { count, saved }
//     Re-inserts captured rows with their ORIGINAL ids, parents first, in ONE batch. Throws (and
//     inserts nothing) if an id is taken again.
//
//   deleteSummary(plan) -> string[]   one line per child table for the confirm sheet,
//     e.g. ['12 rows in sets', '1 row in notes · also used by PR Notes']
//
// The undo toast lives in app.js: showUndo(captured, label) shows "<label> · Undo" for ~8 s,
// and Undo calls restoreRows(). `action op: delete` should do
//     const plan = deleteImpact(slot, rowId, ctx); if (plan.blockedBy) -> show it;
//     if (plan.total > 0) -> ask for confirmation; const r = deleteRows(plan, { confirm: true });
//     showUndo(r.rows, 'Deleted');
// ---------------------------------------------------------------------------------------------
import { query, batch, qi, validIdent } from './db.js';
import { needOf, canDelete } from './spec.js';

export const MAX_CASCADE_DEPTH = 3;
const CHUNK = 400;

// Every installed interface, parsed. A row whose JSON can't be read is skipped.
export function installedInterfaces() {
  let rows = [];
  try { rows = query('SELECT id, spec, bindings FROM _ob_interfaces ORDER BY position'); } catch { return []; }
  const out = [];
  for (const r of rows) {
    try { out.push({ id: r.id, spec: JSON.parse(r.spec), bindings: JSON.parse(r.bindings) }); } catch { /* unreadable: ignore */ }
  }
  return out;
}

const nameOf = (i) => (i && i.spec && i.spec.name) || 'another interface';
const keyOf = (table, id) => `${table}\u0000${id}`;
const plural = (n, one, many) => (n === 1 ? one : many);

// Everything installed, with the acting interface (as the caller holds it) replacing its stored copy.
function everyInterface(ctx) {
  const all = (ctx.interfaces || installedInterfaces()).filter((i) => i && i.spec && i.bindings);
  const actor = ctx.iface;
  const rest = actor && actor.id != null ? all.filter((i) => i.id !== actor.id) : all.slice();
  return { list: actor ? [...rest, actor] : rest, actor };
}

// parent table -> [{ child, col, by }] and table -> [{ iface, slot, access }], from all bindings.
function graphOf(list) {
  const edges = new Map();
  const binders = new Map();
  for (const i of list) {
    const needs = Array.isArray(i.spec.needs) ? i.spec.needs : [];
    for (const n of needs) {
      const b = i.bindings[n.slot];
      if (!b || !validIdent(b.table)) continue;
      if (!binders.has(b.table)) binders.set(b.table, []);
      binders.get(b.table).push({ iface: i, slot: n.slot, access: b.access });
      for (const c of n.columns || []) {
        if (!c || c.kind !== 'ref' || !c.to) continue;
        const col = b.columns && b.columns[c.key];
        const pb = i.bindings[c.to];
        if (!col || !validIdent(col) || !pb || !validIdent(pb.table)) continue;
        if (!edges.has(pb.table)) edges.set(pb.table, []);
        const list2 = edges.get(pb.table);
        if (!list2.some((e) => e.child === b.table && e.col === col)) list2.push({ child: b.table, col, by: i });
      }
    }
  }
  return { edges, binders };
}

function captureRows(table, ids, depth) {
  const out = [];
  for (let k = 0; k < ids.length; k += CHUNK) {
    const part = ids.slice(k, k + CHUNK);
    const rows = query(`SELECT rowid AS "__rid", * FROM ${qi(table)} WHERE rowid IN (${part.map(() => '?').join(',')})`, part);
    for (const r of rows) {
      const { __rid, ...values } = r;
      out.push({ table, id: Number(__rid), depth, values });
    }
  }
  return out;
}

export function deleteImpact(slot, id, ctx) {
  const { list, actor } = everyInterface(ctx || {});
  if (!actor) throw new Error('No interface given.');
  const own = actor.bindings[slot];
  if (!own) throw new Error(`No table bound to "${slot}"`);
  const rowId = Number(id);
  if (!Number.isInteger(rowId) || rowId <= 0) throw new Error('That row no longer exists.');
  const table = own.table;
  if (!query(`SELECT 1 AS x FROM ${qi(table)} WHERE rowid = ?`, [rowId]).length) throw new Error('That row no longer exists.');

  const { edges, binders } = graphOf(list);
  const visited = new Set([keyOf(table, rowId)]);
  const rows = captureRows(table, [rowId], 0);
  let level = new Map([[table, [rowId]]]);
  let tooDeep = false;
  for (let depth = 1; level.size; depth++) {
    const next = new Map();
    for (const [pt, ids] of level) {
      for (const e of edges.get(pt) || []) {
        for (let k = 0; k < ids.length; k += CHUNK) {
          const part = ids.slice(k, k + CHUNK);
          let found = [];
          try { found = query(`SELECT rowid AS r FROM ${qi(e.child)} WHERE ${qi(e.col)} IN (${part.map(() => '?').join(',')})`, part); } catch { continue; }
          for (const f of found) {
            const key = keyOf(e.child, f.r);
            if (visited.has(key)) continue;
            visited.add(key);
            if (!next.has(e.child)) next.set(e.child, []);
            next.get(e.child).push(Number(f.r));
          }
        }
      }
    }
    if (!next.size) break;
    if (depth > MAX_CASCADE_DEPTH) { tooDeep = true; break; }
    for (const [t, ids] of next) rows.push(...captureRows(t, ids, depth));
    level = next;
  }

  const counts = new Map(); // table -> { count, depth of the first level it appears on }
  for (const r of rows) if (r.depth > 0) { const c = counts.get(r.table) || { count: 0, depth: r.depth }; c.count++; counts.set(r.table, c); }
  const tables = [...counts].sort((a, b) => a[1].depth - b[1].depth || a[0].localeCompare(b[0])).map(([t, { count }]) => {
    const here = binders.get(t) || [];
    return {
      table: t, count,
      ifaces: [...new Set(here.filter((x) => x.iface !== actor).map((x) => nameOf(x.iface)))],
      slots: here.filter((x) => x.iface === actor).map((x) => x.slot),
    };
  });

  let blockedBy = null;
  const why = (x, t) => (x.access === 'read'
    ? `${x.iface === actor ? 'This interface' : nameOf(x.iface)} only has read access to ${t}.`
    : `${x.iface === actor ? 'This interface' : nameOf(x.iface)} can't delete rows in ${t} (it has write access, not delete).`);
  if (!canDelete(own.access)) blockedBy = why({ iface: actor, access: own.access }, table);
  for (const t of tables) {
    if (blockedBy) break;
    const bad = (binders.get(t.table) || []).find((x) => !canDelete(x.access));
    if (bad) blockedBy = why(bad, t.table);
  }
  if (!blockedBy && tooDeep) blockedBy = `Rows are linked more than ${MAX_CASCADE_DEPTH} levels deep, so this can't be deleted safely.`;

  const n = needOf(actor.spec, slot);
  return { slot, table, id: rowId, label: (n && n.label) || slot, total: rows.length - 1, tables, blockedBy, rows };
}

export function deleteSummary(plan) {
  return plan.tables.map((t) => `${t.count} ${plural(t.count, 'row', 'rows')} in ${t.table}${t.ifaces.length ? ` · also used by ${t.ifaces.join(', ')}` : ''}`);
}

const okRows = (rows) => Array.isArray(rows) && rows.every((r) => r && validIdent(r.table) && Number.isInteger(r.id) && r.id > 0);

export function deleteRows(plan, opts = {}) {
  if (!plan || !okRows(plan.rows) || !plan.rows.length) throw new Error('Nothing to delete.');
  if (plan.blockedBy) throw new Error(`${plan.blockedBy} Nothing was deleted.`);
  if (plan.total > 0 && opts.confirm !== true) throw new Error('Deleting needs confirmation.');
  const saved = batch((exec) => {
    for (let i = plan.rows.length - 1; i >= 0; i--) { // leaves first
      const r = plan.rows[i];
      exec(`DELETE FROM ${qi(r.table)} WHERE rowid = ?`, [r.id]);
    }
    if (typeof opts.also === 'function') opts.also(exec);
  });
  return { table: plan.table, rows: plan.rows, count: plan.rows.length, children: plan.total, saved };
}

// The column that is an alias of rowid (INTEGER PRIMARY KEY), if the table has one.
function rowidAlias(table) {
  const pk = query(`PRAGMA table_info(${qi(table)})`).filter((c) => c.pk);
  return pk.length === 1 && String(pk[0].type).toUpperCase() === 'INTEGER' ? pk[0].name : null;
}

export function restoreRows(captured) {
  if (!okRows(captured) || !captured.length) throw new Error('Nothing to restore.');
  const ordered = captured.map((r, i) => [r, i]).sort((a, b) => (a[0].depth || 0) - (b[0].depth || 0) || a[1] - b[1]).map((x) => x[0]);
  const aliases = {};
  const saved = batch((exec) => {
    for (const r of ordered) {
      if (!(r.table in aliases)) aliases[r.table] = rowidAlias(r.table);
      const cols = Object.keys(r.values || {}).filter((c) => validIdent(c) && c !== aliases[r.table]);
      exec(`INSERT INTO ${qi(r.table)} (rowid${cols.map((c) => `, ${qi(c)}`).join('')}) VALUES (?${cols.map(() => ', ?').join('')})`, [r.id, ...cols.map((c) => r.values[c])]);
    }
  });
  return { count: ordered.length, saved };
}
