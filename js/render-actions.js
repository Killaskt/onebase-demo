// RN-6 slice 2: the actions of the render model ({ act, args } descriptors, see render-model.js) as plain functions.
// The phone calls these when a person taps; the web keeps its own DOM handlers (js/app.js) and does not import this
// file. Nothing here touches a document, a window or storage, and nothing returns HTML.
//
// The write paths are the web's own: a form is saved by submitForm (js/render.js: the same validation, the same
// coercions, the same stamp and position rules), a flow is started and finished by startFlow and finishFlow. Only the
// view state is handled here, and it is the same state the web keeps in memory:
//   view = { stack: ['home', 'detail:12'], filters: { 'history.1': 'year', 'history.0': 'text typed' } }
// A stack entry is "screenId" or "screenId:rowId" (a detail screen opened for a row).
//
// Every function returns a plain result and never throws for a bad input a person can cause:
//   { ok: true, view, message?, rowId?, table? }  or  { ok: false, message, view }
// `view` is always the NEW view (a copy; the argument is not changed). `message` is a short plain sentence a toast can show.
//
// Rows (edit, delete, Undo) are the web's own functions too: editFields and updateRow (js/render.js), deleteImpact,
// deleteRows and restoreRows (js/rows.js). The phone shows the edit sheet itself; this file says what is in it and does
// the writes. Not here yet: edit-rule, list-share, row controls.
import { query, qi } from './db.js';
import { blockAt, screenById, homeScreenId, tabsOf, DATE_KINDS, canWrite, rowSlotsOf } from './spec.js';
import { submitForm, startFlow, finishFlow, filterPeriods, helpers, colLabel, editFields, updateRow } from './render.js';
import { deleteImpact, deleteRows, restoreRows, deleteSummary, installedInterfaces } from './rows.js';

const clone = (v) => ({ stack: Array.isArray(v && v.stack) ? [...v.stack] : [], filters: { ...((v && v.filters) || {}) } });
const fail = (view, message) => ({ ok: false, message, view });

// "screenId" or "screenId:rowId" -> { id, row }; null when it is not one.
export function parseEntry(e) {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)(?::(\d+))?$/.exec(String(e));
  return m ? { id: m[1], row: m[2] === undefined ? null : Number(m[2]) } : null;
}

// The first view of an interface: its home screen, nothing filtered.
export const initialView = (iface) => ({ stack: [homeScreenId(iface.spec)], filters: {} });

// The view with a valid stack: entries that are not screens of this spec are dropped; never empty.
export function normalizeView(iface, view) {
  const v = clone(view);
  v.stack = v.stack.filter((e) => { const p = parseEntry(e); return !!p && !!screenById(iface.spec, p.id); });
  if (!v.stack.length) v.stack = [homeScreenId(iface.spec)];
  return v;
}

// The screen on top: { id, row }, which is what screenModel(iface, id, { row, filters }) takes.
export function currentScreen(iface, view) {
  const v = normalizeView(iface, view);
  return parseEntry(v.stack[v.stack.length - 1]);
}

// The screens a person can switch between (the spec's tabs); [] when the spec has none.
export const tabScreens = (iface) => tabsOf(iface.spec);

// ---- navigation ----
// go { to } ("back" pops), open-row { to, row } pushes a detail screen for a row, and a tab switch replaces the stack.
export function goTo(iface, view, to) {
  const v = normalizeView(iface, view);
  if (to === 'back') { if (v.stack.length > 1) v.stack.pop(); return { ok: true, view: v }; }
  if (!screenById(iface.spec, to)) return fail(v, 'That screen is not available.');
  v.stack.push(to);
  return { ok: true, view: v };
}
export function openRow(iface, view, to, row) {
  const v = normalizeView(iface, view);
  if (!screenById(iface.spec, to) || !/^\d+$/.test(String(row))) return fail(v, 'That row is not available.');
  v.stack.push(`${to}:${Number(row)}`);
  return { ok: true, view: v };
}
export function openTab(iface, view, screen) {
  const v = normalizeView(iface, view);
  if (!tabsOf(iface.spec).some((t) => t.screen === screen)) return fail(v, 'That tab is not available.');
  v.stack = [screen];
  return { ok: true, view: v };
}

// ---- filter and search (the choice lives in the view only, as on the web) ----
// filter-set { block, value }: a date column takes a period of the block's list; any other column a value, '' meaning All.
export function setFilter(iface, view, ref, value) {
  const v = normalizeView(iface, view);
  const b = blockAt(iface.spec, ref);
  if (!b || b.type !== 'filter') return fail(v, 'That filter is not available.');
  const need = iface.spec.needs.find((n) => n.slot === b.slot);
  const meta = need && need.columns.find((c) => c.key === b.col);
  if (!meta) return fail(v, 'That filter is not available.');
  let val = value === undefined || value === null ? '' : String(value);
  if (DATE_KINDS.includes(meta.kind)) { if (!filterPeriods(b).includes(val)) return fail(v, 'That time range is not available.'); } else if (val === '') val = null;
  v.filters[ref] = val;
  return { ok: true, view: v };
}
// Typing in a search block; search-clear is the empty text.
export function setSearch(iface, view, ref, text) {
  const v = normalizeView(iface, view);
  const b = blockAt(iface.spec, ref);
  if (!b || b.type !== 'search') return fail(v, 'That search is not available.');
  v.filters[ref] = String(text ?? '').slice(0, 100);
  return { ok: true, view: v };
}

// ---- form ----
// The web's date and datetime fields are the browser's pickers, so submitForm never checks their text. The phone types
// them as text, so a value that is not a real date is refused here, before anything is written.
const realDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
// `cols` is [{ col, label? }]: the first one whose typed value is not a real date gives the sentence, else null.
function dateErrorIn(iface, slot, cols, data) {
  const h = helpers(iface);
  for (const f of cols) {
    const meta = h.meta(slot, f.col);
    if (!meta || (meta.kind !== 'date' && meta.kind !== 'datetime')) continue;
    const v = String(data[f.col] ?? '').trim();
    if (v === '') continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(v);
    const ok = m && realDate(Number(m[1]), Number(m[2]), Number(m[3])) && (meta.kind === 'date' ? v.length === 10 : m[4] !== undefined && Number(m[4]) < 24 && Number(m[5]) < 60);
    if (!ok) return `${f.label || colLabel(meta)} must be ${meta.kind === 'date' ? 'a date like 2025-06-18' : 'a date and time like 2025-06-18 09:30'}.`;
  }
  return null;
}
function dateError(iface, ref, data) {
  const b = blockAt(iface.spec, ref);
  return b && b.type === 'form' ? dateErrorIn(iface, b.slot, b.fields, data) : null;
}
// submit-form { block }: `values` is { column: text } as typed (booleans '1' / '0', a duration like "1:30", tags "a, b"),
// the same strings the web's form posts. On success the row is in the bound table; `then` (the form's next screen) is applied.
export function submitFormAction(iface, view, ref, values) {
  const v = normalizeView(iface, view);
  const top = parseEntry(v.stack[v.stack.length - 1]);
  const data = values || {};
  try {
    const bad = dateError(iface, ref, data);
    if (bad) return fail(v, bad);
    const { table, then } = submitForm(iface, ref, { get: (k) => (Object.prototype.hasOwnProperty.call(data, k) && data[k] !== undefined ? data[k] : null) }, { row: top ? top.row : null });
    // db.js has no portable last_insert_rowid (the web reopens the database after a save), and there is one writer: the newest rowid is ours.
    const b = blockAt(iface.spec, ref);
    const rowId = (query(`SELECT MAX(rowid) AS id FROM "${table}"`)[0] || {}).id ?? null;
    let next = v;
    if (then) { const g = goTo(iface, v, then); if (g.ok) next = g.view; }
    return { ok: true, message: `Saved to ${table}`, rowId, table, slot: b ? b.slot : null, view: next };
  } catch (err) {
    return fail(v, (err && err.message) || 'Could not save.');
  }
}

// ---- flows (a button that starts or finishes something that has a start and an end, like a workout) ----
export function flowStart(iface, view, slot) {
  const v = normalizeView(iface, view);
  try {
    const r = startFlow(iface, slot);
    const g = goTo(iface, v, r.screen);
    return { ok: true, message: r.existed ? undefined : 'Started', rowId: r.id, table: r.table, view: g.ok ? g.view : v };
  } catch (err) { return fail(v, err.message); }
}
export function flowFinish(iface, view, slot) {
  const v = normalizeView(iface, view);
  try {
    const r = finishFlow(iface, slot, {});
    if (r && r.needsConfirm) return fail(v, 'Some items are still open. Finish them first.');
    v.stack = [homeScreenId(iface.spec)];
    return { ok: true, message: r ? 'Finished' : undefined, table: r ? r.table : undefined, view: v };
  } catch (err) { return fail(v, err.message); }
}

// ---- rows: edit, delete, Undo ----
// edit-row { block, row } says what the edit sheet shows; update-row { block, row } (payload.values) saves it;
// delete-row { block, row } (payload.confirm) deletes with the web's impact check; undo (payload.captured) puts the rows
// back. The sheet and the Undo toast are the caller's; what Undo needs travels in `undo` and comes back in the payload.
// Only a list with edit: true on a slot that can be written is editable, as on the web.
const editableList = (iface, ref) => {
  const b = blockAt(iface.spec, ref);
  return b && b.type === 'list' && b.edit && iface.bindings[b.slot] && canWrite(iface.bindings[b.slot].access) ? b : null;
};
const rowId = (row) => (/^\d+$/.test(String(row)) ? Number(row) : null);

// -> { ok: true, view, sheet: { block, slot, row, table, label, canDelete, fields } }, each field the form's shape (col, label,
// kind, options, control, min, max, step, optional, whole, placeholder, value, used) with `value` the stored text.
export function editRowAction(iface, view, ref, row) {
  const v = normalizeView(iface, view);
  const b = editableList(iface, ref);
  if (!b) return fail(v, 'That row cannot be edited.');
  const m = rowId(row) === null ? null : editFields(iface, b.slot, row);
  if (!m) return fail(v, 'That row no longer exists.');
  return { ok: true, view: v, sheet: { block: ref, slot: b.slot, row: m.id, table: m.table, label: m.label, canDelete: iface.bindings[b.slot].access === 'delete', fields: m.fields.map((f) => ({ ...f, col: f.key })) } };
}
export function updateRowAction(iface, view, ref, row, values) {
  const v = normalizeView(iface, view);
  const b = editableList(iface, ref);
  if (!b) return fail(v, 'That row cannot be edited.');
  const data = values || {};
  try {
    const bad = dateErrorIn(iface, b.slot, helpers(iface).need(b.slot).columns.map((c) => ({ col: c.key, label: c.label })), data);
    if (bad) return fail(v, bad);
    const { table } = updateRow(iface, b.slot, row, { get: (k) => (Object.prototype.hasOwnProperty.call(data, k) && data[k] !== undefined ? data[k] : null) });
    return { ok: true, message: `Saved to ${table}`, table, rowId: Number(row), view: v };
  } catch (err) { return fail(v, (err && err.message) || 'Could not save.'); }
}
// Drop detail screens whose row is gone (the web's dropGoneRows).
function dropGone(iface, view) {
  const v = normalizeView(iface, view);
  for (let i = 0; i < v.stack.length; i++) {
    const p = parseEntry(v.stack[i]);
    if (!p || p.row === null) continue;
    const slots = rowSlotsOf(iface.spec, p.id).filter((sl) => iface.bindings[sl]);
    const gone = slots.length > 0 && slots.every((sl) => {
      try { return !query(`SELECT 1 AS x FROM ${qi(iface.bindings[sl].table)} WHERE rowid = ?`, [p.row]).length; } catch { return false; }
    });
    if (gone) { v.stack.length = i; break; }
  }
  if (!v.stack.length) v.stack = [homeScreenId(iface.spec)];
  return v;
}
// A row that other rows hang on (a category with spends) is never deleted unasked: the first call comes back
// { ok: false, needsConfirm: true, summary: ['12 rows in spends'] } and the caller asks again with { confirm: true }.
export function deleteRowAction(iface, view, ref, row, confirm = false) {
  const v = normalizeView(iface, view);
  const b = editableList(iface, ref);
  if (!b) return fail(v, 'That row cannot be deleted.');
  try {
    const plan = deleteImpact(b.slot, row, { iface, interfaces: installedInterfaces() });
    if (plan.blockedBy) return fail(v, plan.blockedBy);
    if (plan.total > 0 && confirm !== true) return { ...fail(v, `This also deletes ${plan.total} linked ${plan.total === 1 ? 'row' : 'rows'}.`), needsConfirm: true, summary: deleteSummary(plan) };
    const r = deleteRows(plan, { confirm: true });
    return { ok: true, message: 'Deleted', table: r.table, view: dropGone(iface, v), undo: { label: 'Deleted', captured: r.rows } };
  } catch (err) { return fail(v, (err && err.message) || 'Could not delete.'); }
}
export function undoAction(view, captured) {
  const v = clone(view);
  try { restoreRows(captured); return { ok: true, message: 'Restored', view: v }; } catch (err) { return fail(v, `Couldn\u2019t undo: ${(err && err.message) || 'unknown error'}`); }
}

// One entry point for a model descriptor ('open-tab', 'update-row', 'delete-row' and 'undo' are the phone's own: its tab bar and edit sheet). `payload` carries what the descriptor cannot: { values } for submit-form and update-row,
// { text } for a search, { confirm } for delete-row, { captured } for undo. Descriptors the phone does not handle yet come back { ok: false, unsupported: true }.
export function perform(iface, view, action, payload = {}) {
  const v = normalizeView(iface, view);
  if (!action || typeof action.act !== 'string') return { ...fail(v, 'Nothing to do.'), unsupported: true };
  const a = action.args || {};
  switch (action.act) {
    case 'submit-form': return submitFormAction(iface, v, a.block, payload.values);
    case 'filter-set': return setFilter(iface, v, a.block, a.value);
    case 'search-clear': return setSearch(iface, v, a.block, '');
    case 'search-set': return setSearch(iface, v, a.block, payload.text);
    case 'go': return goTo(iface, v, a.to);
    case 'open-row': return openRow(iface, v, a.to, a.row);
    case 'open-tab': return openTab(iface, v, a.screen);
    case 'flow-start': return flowStart(iface, v, a.slot);
    case 'flow-finish': return flowFinish(iface, v, a.slot);
    case 'edit-row': return editRowAction(iface, v, a.block, a.row);
    case 'update-row': return updateRowAction(iface, v, a.block, a.row, payload.values);
    case 'delete-row': return deleteRowAction(iface, v, a.block, a.row, payload.confirm === true);
    case 'undo': return undoAction(v, payload.captured);
    default: return { ...fail(v, 'Not on the phone yet.'), unsupported: true };
  }
}

// Whether a form can write at all (read-only bindings show the form as a note instead).
export function canSubmit(iface, ref) {
  const b = blockAt(iface.spec, ref);
  return !!(b && b.type === 'form' && iface.bindings[b.slot] && canWrite(iface.bindings[b.slot].access));
}
