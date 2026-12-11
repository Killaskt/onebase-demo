// Turns a spec + bindings into HTML and parameterised SQL. Nothing in a spec is ever executed as code.
import { query, run, qi, batch } from './db.js';
import { screenById, homeScreenId, blockAt, screenNodes, scopeOf, needOf, screensOf, canWrite, nodeAt, isTokenLike, isChildFlow, flowParentRef, relatedRefPairs, whenHolds, fieldSettings, fmtDuration, parseDuration, useSegmented, ratingMax, FIELD_CONTROLS, COLLECTION_DEFAULT_LIMIT, COLLECTION_MAX_LIMIT, DATE_KINDS, FILTER_PERIODS, ROW_CALCS, DAY_CALCS, refsTo, walkNodes, reorderTargets, moveIds, positionPairs, likePattern, formatShareDate, shareText as buildShareText } from './spec.js';
import { timerView, elapsedSeconds } from './timers.js';
import { parseExpr, evalExpr } from './expr.js';
import { hasTagCond, parseTags, formatTags, tagsText, allTags } from './tags.js';
import { tagsFieldHtml } from './tag-input.js';
import { parseTime, fmtTime, parseWeekday, weekdayName, WEEKDAY_NAMES } from './times.js';
import { resolveValue, trendValue } from './values.js';
import { dayNumber, dayString, project } from './derived.js';
import { isAggValue, isDerivedValue, textTokens, isToolkitType, kidsOf, COPY_MAX_ROWS, COLLECTION_LAYOUTS } from './toolkit.js';
import { toolkitHtml } from './render-toolkit.js';
import { matrixCell, axisCond } from './render-data.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(v) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(v));
  if (!m) return String(v);
  const mon = MONTHS[Number(m[2]) - 1] || m[2];
  if (!m[3]) return `${mon} ${m[1]}`;
  const sameYear = Number(m[1]) === new Date().getFullYear();
  return `${mon} ${Number(m[3])}${sameYear ? '' : `, ${m[1]}`}`;
}
// Timestamps are local wall-clock ISO strings: 'YYYY-MM-DDTHH:MM'.
export function nowIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fmtDateTime(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(v));
  if (!m) return fmtDate(v);
  const h = Number(m[4]);
  const sameYear = Number(m[1]) === new Date().getFullYear();
  return `${MONTHS[Number(m[2]) - 1] || m[2]} ${Number(m[3])}${sameYear ? '' : `, ${m[1]}`}, ${h % 12 || 12}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
}
function fmtNum(v, format, decimals) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (format === 'currency') return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (Number.isInteger(n) && !decimals) return n.toLocaleString('en-US');
  return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
// A boolean shows as a check mark, or nothing.
const isTrue = (v) => v === true || v === 1 || v === '1' || (typeof v === 'string' && v.toLowerCase() === 'true');
// ★★★☆☆ for a number column with format "stars" (the column's max, 3 to 10, sets how many; default 5).
export function fmtStars(v, total) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const t = Number.isInteger(total) && total >= 3 && total <= 10 ? total : 5;
  const on = Math.max(0, Math.min(t, Math.round(n)));
  return '★'.repeat(on) + '☆'.repeat(t - on);
}
export function fmt(v, meta, opts = {}) {
  if (meta && meta.kind === 'boolean') return isTrue(v) ? '✓' : '';
  if (v === null || v === undefined || v === '') return '—';
  if (meta && meta.kind === 'tags') return tagsText(v) || '—'; // 0.14.0: the tags as plain "a, b" text
  if (meta && meta.kind === 'time') return fmtTime(v) || '—'; // 0.15.0: HH:MM
  if (meta && meta.kind === 'weekday') return weekdayName(v) || '—'; // 0.15.0: 1 to 7 as Mon to Sun
  if (meta && meta.kind === 'duration') { const d = fmtDuration(v); return d === '' ? String(v) : d; }
  if (meta && meta.kind === 'number' && meta.format === 'stars') return fmtStars(v, meta.max);
  if (meta && meta.kind === 'date') return fmtDate(v);
  if (meta && meta.kind === 'datetime') return fmtDateTime(v);
  if (meta && meta.kind === 'number') return fmtNum(v, meta.format, opts.decimals);
  return String(v);
}

// The real column name a spec column key is bound to.
function colName(h, slot, key) { return h.col(slot, key); }

export function helpers(iface) {
  const need = (slot) => iface.spec.needs.find((n) => n.slot === slot);
  const bind = (slot) => {
    const b = iface.bindings[slot];
    if (!b) throw new Error(`No table bound to "${slot}"`);
    return b;
  };
  return {
    need,
    T: (slot) => qi(bind(slot).table),
    C: (slot, key) => qi(bind(slot).columns[key]),
    meta: (slot, key) => need(slot).columns.find((c) => c.key === key),
    table: (slot) => bind(slot).table,
    col: (slot, key) => bind(slot).columns[key],
  };
}

// ---- flows: the open one is the newest row with a start and no end ----

// A child flow (section 9) is open only under the open row of its parent flow; many can be open at once, and this
// returns the newest.
export function openFlow(iface, slot, depth = 0) {
  const need = needOf(iface.spec, slot);
  const b = iface.bindings[slot];
  if (!need || !need.flow || !b) return null;
  const T = qi(b.table);
  const s = qi(b.columns[need.flow.start]);
  const e = qi(b.columns[need.flow.end]);
  let under = '';
  const params = [];
  if (isChildFlow(need)) {
    const ref = flowParentRef(iface.spec, slot);
    if (!ref || !b.columns[ref.key] || depth > 4) return null;
    const p = openFlow(iface, ref.to, depth + 1);
    if (!p) return null;
    under = ` AND ${qi(b.columns[ref.key])} = ?`;
    params.push(p.id);
  }
  const r = query(`SELECT rowid AS id, ${s} AS started FROM ${T} WHERE ${e} IS NULL AND ${s} IS NOT NULL${under} ORDER BY rowid DESC LIMIT 1`, params)[0];
  return r ? { id: r.id, started: r.started } : null;
}

// Child-flow rows still open under the open row of a top-level flow slot (all levels):
// { total, parts: [{ slot, label, count, ids }] }.
export function openChildren(iface, slot) {
  const out = { total: 0, parts: [] };
  const open = openFlow(iface, slot);
  if (!open) return out;
  const walk = (parentSlot, parentIds, depth) => {
    if (depth > 3) return;
    for (const need of iface.spec.needs) {
      if (!isChildFlow(need) || !iface.bindings[need.slot]) continue;
      const ref = flowParentRef(iface.spec, need.slot);
      if (!ref || ref.to !== parentSlot) continue;
      const b = iface.bindings[need.slot];
      const rows = query(`SELECT rowid AS id, (${qi(b.columns[need.flow.end])} IS NULL AND ${qi(b.columns[need.flow.start])} IS NOT NULL) AS open FROM ${qi(b.table)} WHERE ${qi(b.columns[ref.key])} IN (${parentIds.map(() => '?').join(', ')})`, parentIds);
      const ids = rows.filter((r) => Number(r.open) === 1).map((r) => Number(r.id));
      if (ids.length) { out.parts.push({ slot: need.slot, label: need.label || need.slot, count: ids.length, ids }); out.total += ids.length; }
      if (rows.length) walk(need.slot, rows.map((r) => Number(r.id)), depth + 1);
    }
  };
  walk(slot, [open.id], 0);
  return out;
}

// The first open flow of this interface, with what the active bar needs.
export function activeFlow(iface, now = new Date()) {
  for (const need of iface.spec.needs) {
    if (!need.flow || need.flow.screen == null) continue; // only a top-level flow drives Resume
    let f = null;
    try { f = openFlow(iface, need.slot); } catch (e) { console.error(e); }
    if (!f) continue;
    const t = new Date(String(f.started).replace(' ', 'T'));
    const minutes = Number.isNaN(t.getTime()) ? 0 : Math.max(0, Math.floor((now - t) / 60000));
    return { slot: need.slot, id: f.id, screen: need.flow.screen, started: f.started, minutes };
  }
  return null;
}

function writable(iface, slot) {
  const b = iface.bindings[slot];
  if (!b) throw new Error(`No table bound to "${slot}"`);
  if (!canWrite(b.access)) throw new Error('This interface only has read access to that table.');
  return b;
}

// Start a flow: insert a row with only its start set. If one is already open, nothing is written.
export function startFlow(iface, slot) {
  const need = needOf(iface.spec, slot);
  if (!need || !need.flow) throw new Error('Not a flow');
  if (isChildFlow(need)) throw new Error('A child flow is started with an action inside its parent.');
  const b = writable(iface, slot);
  const open = openFlow(iface, slot);
  if (open) return { id: open.id, screen: need.flow.screen, existed: true, table: b.table };
  run(`INSERT INTO ${qi(b.table)} (${qi(b.columns[need.flow.start])}) VALUES (?)`, [nowIso()]);
  // (db.export() inside run() reopens the database, so last_insert_rowid() can't be used here.)
  const id = openFlow(iface, slot).id;
  return { id, screen: need.flow.screen, existed: false, table: b.table };
}

// Finish the open flow: set its end. Returns null when none is open.
// With open child rows (section 9) nothing is written unless opts.children === true; the result is then
// { needsConfirm: true, children } so the caller can ask "N exercises are still open. Finish them too?".
// opts.children === true finishes the open children together with the parent, in one batch.
export function finishFlow(iface, slot, opts = {}) {
  const need = needOf(iface.spec, slot);
  if (!need || !need.flow) throw new Error('Not a flow');
  if (isChildFlow(need)) throw new Error('A child flow is finished from its own row.');
  const b = writable(iface, slot);
  const open = openFlow(iface, slot);
  if (!open) return null;
  const kids = openChildren(iface, slot);
  if (kids.total > 0 && opts.children !== true) return { needsConfirm: true, id: open.id, table: b.table, children: kids };
  const now = nowIso();
  for (const part of kids.parts) writable(iface, part.slot);
  if (!kids.total) {
    run(`UPDATE ${qi(b.table)} SET ${qi(b.columns[need.flow.end])} = ? WHERE rowid = ? AND ${qi(b.columns[need.flow.end])} IS NULL`, [now, open.id]);
  } else {
    batch((exec) => {
      for (const part of kids.parts) {
        const cb = iface.bindings[part.slot];
        const ce = qi(cb.columns[needOf(iface.spec, part.slot).flow.end]);
        exec(`UPDATE ${qi(cb.table)} SET ${ce} = ? WHERE rowid IN (${part.ids.map(() => '?').join(', ')}) AND ${ce} IS NULL`, [now, ...part.ids]);
      }
      exec(`UPDATE ${qi(b.table)} SET ${qi(b.columns[need.flow.end])} = ? WHERE rowid = ? AND ${qi(b.columns[need.flow.end])} IS NULL`, [now, open.id]);
    });
  }
  return kids.total ? { id: open.id, table: b.table, finishedChildren: kids.total } : { id: open.id, table: b.table };
}

// ---- scope: which parent row a block follows ----

// Resolve a block's scope for this screen. Returns { ok, ref, id, parent } (id may be null when nothing is open/selected).
function resolveScope(b, ctx) {
  if (!b.scope) return null;
  const sc = scopeOf(ctx.iface.spec, b, ctx.screenId);
  if (!sc) return { ok: false, id: null };
  const id = sc.mode === 'open' ? (openFlow(ctx.iface, sc.parent) || {}).id ?? null : (ctx.row ?? null);
  return { ok: true, ...sc, id };
}
// SQL condition (and its parameter) for a scoped list or stats block.
export function scopeCond(b, h, ctx) {
  const r = resolveScope(b, ctx);
  if (!r) return null;
  if (!r.ok) return { sql: '0', params: [] };
  return { sql: r.same ? 'rowid = ?' : `${h.C(b.slot, r.ref)} = ?`, params: [r.id] };
}
export const andWhere = (conds) => (conds.length ? `WHERE ${conds.join(' AND ')}` : '');

// ---- where, range and user filters (slice 3). Values are always bound with ?, identifiers go through qi(). ----

// "Now" for period boundaries. Tests pin it with setNow(date); null means the real clock.
let pinnedNow = null;
export function setNow(d) { pinnedNow = d ? new Date(d) : null; }
export const currentNow = () => (pinnedNow ? new Date(pinnedNow) : new Date());

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Inclusive day bounds ('YYYY-MM-DD', device-local time) of a period. Weeks run Monday to Sunday.
export function periodBounds(period, now = currentNow()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const day = (yy, mm, dd) => new Date(yy, mm, dd);
  let from, to;
  if (period === 'today') { from = to = day(y, m, d); }
  else if (period === 'week') { const off = (now.getDay() + 6) % 7; from = day(y, m, d - off); to = day(y, m, d - off + 6); }
  else if (period === 'month') { from = day(y, m, 1); to = day(y, m + 1, 0); }
  else if (period === 'year') { from = day(y, 0, 1); to = day(y, 11, 31); }
  else if (period === 'last7') { from = day(y, m, d - 6); to = day(y, m, d); }
  else if (period === 'last30') { from = day(y, m, d - 29); to = day(y, m, d); }
  else if (period === 'last90') { from = day(y, m, d - 89); to = day(y, m, d); }
  else return null;
  return { from: ymd(from), to: ymd(to) };
}
// Stored values are 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM': compare their first 10 characters (the day).
export function rangeCond(h, slot, colKey, period, now) {
  const b = periodBounds(period, now);
  if (!b) return null;
  const c = `substr(${h.C(slot, colKey)}, 1, 10)`;
  return { sql: `(${c} >= ? AND ${c} <= ?)`, params: [b.from, b.to] };
}
const SQL_OPS = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
export function whereCond(h, slot, w) {
  if (w.op === 'has') return hasTagCond(h, slot, w.col, w.value); // 0.14.0: a tags column holds this tag
  const meta = h.meta(slot, w.col);
  const op = SQL_OPS[w.op];
  const col = h.C(slot, w.col);
  // A date-only value against a date or datetime column means "that day": compare days.
  if (meta && DATE_KINDS.includes(meta.kind) && typeof w.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.value)) {
    return { sql: `substr(${col}, 1, 10) ${op} ?`, params: [w.value] };
  }
  // <> would drop NULLs; "not equal" should keep rows with no value.
  if (w.op === 'ne') return { sql: `(${col} IS NULL OR ${col} <> ?)`, params: [w.value] };
  return { sql: `${col} ${op} ?`, params: [w.value] };
}
// The user's choice for a filter block: a text value (null = All) or a period (default: the first one).
export const DEFAULT_PERIODS = ['week', 'month', 'year', 'all'];
export function filterPeriods(fb) { return Array.isArray(fb.periods) && fb.periods.length ? fb.periods : DEFAULT_PERIODS; }
function filterSel(fb, ref, ctx, isDate) {
  const v = ctx.filters ? ctx.filters[ref] : undefined;
  if (isDate) return FILTER_PERIODS.includes(v) && filterPeriods(fb).includes(v) ? v : filterPeriods(fb)[0];
  return typeof v === 'string' && v !== '' ? v : null;
}
// What is typed in a search block (trimmed). It lives in the view only, like a filter choice.
function searchText(ctx, ref) {
  const v = ctx.filters ? ctx.filters[ref] : undefined;
  return typeof v === 'string' ? v.trim().slice(0, 100) : '';
}
// All extra conditions for a stats, chart or list block: its where and range, then the filter blocks of the screen on the same slot.
export function extraConds(b, h, ctx) {
  const out = [];
  const now = ctx.now || currentNow();
  for (const w of b.where || []) out.push(whereCond(h, b.slot, w));
  if (b.range) { const c = rangeCond(h, b.slot, b.range.col, b.range.period, now); if (c) out.push(c); }
  // Filters and searches of the screen, wherever they sit (top level or inside containers, 0.14.0), by ref.
  screenNodes(ctx.iface.spec, ctx.screenId).forEach(({ ref: fref, node: fb }) => {
    if (fb && fb.type === 'search' && fb.slot === b.slot) {
      const text = searchText(ctx, fref);
      const cols = (fb.cols || []).filter((k) => h.meta(fb.slot, k));
      if (text && cols.length) {
        out.push({ sql: `(${cols.map((k) => `${h.C(fb.slot, k)} LIKE ? ESCAPE '\\'`).join(' OR ')})`, params: cols.map(() => likePattern(text)) });
        out.searching = true;
      }
      return;
    }
    if (!fb || fb.type !== 'filter' || fb.slot !== b.slot) return;
    const fm = h.meta(fb.slot, fb.col);
    if (!fm) return;
    const ref = fref;
    if (DATE_KINDS.includes(fm.kind)) {
      const p = filterSel(fb, ref, ctx, true);
      if (p !== 'all') { const c = rangeCond(h, fb.slot, fb.col, p, now); if (c) out.push(c); }
    } else {
      const v = filterSel(fb, ref, ctx, false);
      if (v !== null) out.push(fm.kind === 'tags' ? hasTagCond(h, fb.slot, fb.col, v) : { sql: `${h.C(fb.slot, fb.col)} = ?`, params: [v] });
    }
  });
  return out;
}

function startLabel(iface, slot) {
  for (const sc of screensOf(iface.spec)) {
    for (const x of sc.blocks || []) if (x && x.type === 'button' && x.action === 'start' && x.slot === slot && x.label) return x.label;
  }
  return null;
}

function colLabel(meta) {
  return meta.label || meta.key.charAt(0).toUpperCase() + meta.key.slice(1);
}

// ---- blocks ----

// The newest row of a slot, for pre-filling a logging form ("same as last set" is one tap).
// Reads the interface's own bound table; parameterised like every other query here.
function lastRowOf(b, h) {
  try {
    return query(`SELECT * FROM ${h.T(b.slot)} ORDER BY rowid DESC LIMIT 1`)[0] || null;
  } catch { return null; }
}
const fmtStep = (n) => String(Number(n));
// A yes/no field: a hidden input carries the value (0 or 1); the switch button flips it (data-act="bool-toggle").
export function switchRow(name, label, on) {
  return `<div class="row field switch-field"><span class="field-label">${esc(label)}</span><input type="hidden" name="${esc(name)}" value="${on ? 1 : 0}">
    <button type="button" class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(label)}" data-act="bool-toggle"><i></i></button></div>`;
}

// ---- field controls (phase 2a): shared by forms and the edit sheet ----
const SVG_STEP_MINUS = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg>';
const SVG_STEP_PLUS = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

// The settings of one field, from its form field (or the first form field for the column, in the edit sheet) and its column.
export function fieldDesc(f, meta, optionalDefault = false) {
  const fl = f || {};
  return {
    key: meta.key, label: fl.label || colLabel(meta), kind: meta.kind, whole: meta.whole === true,
    optional: f ? fl.optional === true : optionalDefault,
    options: meta.kind === 'choice' ? meta.options : (Array.isArray(fl.options) && fl.options.length ? fl.options : null),
    control: meta.kind === 'number' && FIELD_CONTROLS.includes(fl.control) ? fl.control : null,
    min: fl.min, max: fl.max, step: fl.step, placeholder: fl.placeholder, suggest: fl.suggest === true, dflt: meta.default,
  };
}
const roundN = (n) => Math.round(Number(n) * 1e6) / 1e6;
// A number input. Whole numbers use the numeric keypad and step 1; others the decimal keypad and any step.
// `lenient` (the edit sheet): a field step is only the stepper's increment (data-step), never a rule a stored value must fit,
// so an old value that is off the step grid can still be saved.
function numberInput(d, value, { id = '', cls = '', req = '', lenient = false } = {}) {
  const attrs = ['min', 'max'].filter((k) => d[k] != null).map((k) => `${k}="${esc(d[k])}"`).join(' ');
  const step = d.step != null && !lenient ? esc(d.step) : d.whole ? '1' : 'any';
  const dataStep = lenient && d.step != null ? ` data-step="${esc(d.step)}"` : '';
  const ph = d.placeholder || (d.optional ? 'Optional' : '');
  return `<input ${id ? `id="${esc(id)}" ` : ''}${cls ? `class="${cls}" ` : ''}type="number" inputmode="${d.whole ? 'numeric' : 'decimal'}" name="${esc(d.key)}"${value !== '' && value != null ? ` value="${esc(value)}"` : ''} ${attrs} step="${step}"${dataStep} placeholder="${esc(ph)}" ${req}>`;
}
// The - / input / + stepper of the log sheet. The buttons are data-act="step" (see app.js).
function stepperRow(d, input, id) {
  const label = esc(d.label);
  const step = d.step != null && Number(d.step) > 0 ? Number(d.step) : 1;
  return `<div class="row field step-field"><label class="field-label" for="${esc(id)}"><span class="cap">${label}</span><span class="field-sub">± ${esc(fmtStep(step))}</span></label>
          <div class="stepper"><button type="button" class="step" data-act="step" data-dir="-1" aria-label="${label} down by ${esc(fmtStep(step))}">${SVG_STEP_MINUS}</button>${input}<button type="button" class="step" data-act="step" data-dir="1" aria-label="${label} up by ${esc(fmtStep(step))}">${SVG_STEP_PLUS}</button></div></div>`;
}
// A radio group: hidden input (the value), then one button per item. Tap or arrow keys (app.js) pick one.
function radioGroup(d, id, kind, cls, itemsHtml, value) {
  return `<div class="row field choice-field"><span class="field-label" id="${esc(id)}-l">${esc(d.label)}</span>
    <div class="${cls}" role="radiogroup" aria-labelledby="${esc(id)}-l" data-radios="${kind}"><input type="hidden" name="${esc(d.key)}" value="${esc(value)}">${itemsHtml}</div></div>`;
}
// Choice column: a segmented control (up to 4 short options) or wrapping chips. Optional fields get a None item.
export function choiceRow(d, value, id) {
  const opts = d.options || [];
  let sel = String(value ?? '');
  if (!d.optional && sel === '') sel = opts[0] ?? '';
  const items = [...(d.optional ? [{ v: '', t: 'None', none: true }] : []), ...opts.map((o) => ({ v: o, t: o }))];
  const at = items.findIndex((i) => i.v === sel);
  const seg = useSegmented(opts);
  const html = items.map((i, n) => {
    const on = n === at;
    const tab = on || (at < 0 && n === 0) ? 0 : -1;
    return `<button type="button" role="radio" class="${seg ? 'seg-btn' : 'fchip'}${on ? ' on' : ''}${i.none ? ' none' : ''}" aria-checked="${on}" tabindex="${tab}" data-act="radio-pick" data-value="${esc(i.v)}">${esc(i.t)}</button>`;
  }).join('');
  return radioGroup(d, id, 'choice', seg ? 'seg choice' : 'choice choice-chips', html, sel);
}
// Rating: 1 to max stars (a number column). Tap a star to set; tap the same one again to clear (optional fields only).
export function ratingRow(d, value, id) {
  const max = ratingMax(d);
  const n = Number(value);
  const cur = Number.isInteger(n) && n >= 1 && n <= max ? n : 0;
  const html = Array.from({ length: max }, (_, k) => k + 1).map((i) => `<button type="button" role="radio" class="star${i <= cur ? ' on' : ''}" aria-checked="${i === cur}" aria-label="${i} ${i === 1 ? 'star' : 'stars'}" tabindex="${i === cur || (cur === 0 && i === 1) ? 0 : -1}" data-act="radio-pick" data-value="${i}"${d.optional ? ' data-clearable="1"' : ''}>★</button>`).join('');
  return radioGroup(d, id, 'rating', 'rating', html, cur ? String(cur) : '');
}
// Slider: a range input with its value beside it. Starts at the column default, else the middle of the range.
export function sliderRow(d, value, id) {
  const min = Number(d.min), max = Number(d.max);
  const step = d.step != null && Number(d.step) > 0 ? Number(d.step) : 1;
  let cur = value === '' || value == null ? NaN : Number(value);
  if (!Number.isFinite(cur)) cur = typeof d.dflt === 'number' ? d.dflt : Math.min(max, min + Math.round((max - min) / 2 / step) * step);
  cur = roundN(Math.max(min, Math.min(max, cur)));
  return `<div class="row field slider-field"><label class="field-label" for="${esc(id)}">${esc(d.label)}</label>
    <div class="slider"><input id="${esc(id)}" type="range" name="${esc(d.key)}" min="${esc(min)}" max="${esc(max)}" step="${esc(step)}" value="${esc(cur)}"><output class="slider-val mono" for="${esc(id)}">${esc(cur)}</output></div></div>`;
}
// Duration: typed as m:ss, h:mm:ss or minutes. Text keyboard (a numeric keypad has no colon); the placeholder is the hint.
function durationRow(d, value, req = '') {
  return `<label class="row field"><span class="field-label">${esc(d.label)}</span><input type="text" name="${esc(d.key)}" value="${esc(value)}" placeholder="${esc(d.placeholder || 'min or m:ss')}" autocomplete="off" autocapitalize="off" ${req}></label>`;
}
// A time of day (0.15.0): the phone's own time picker; the value is HH:MM.
function timeRow(d, value, req = '') {
  const v = value === '' || value == null ? '' : fmtTime(value);
  return `<label class="row field"><span class="field-label">${esc(d.label)}</span><input type="time" name="${esc(d.key)}" value="${esc(v)}" ${req}></label>`;
}
// A weekday (0.15.0): one select, Monday first; the value is 1 to 7. `pre` (1 to 7) is selected when there is no value.
function weekdayRow(d, value, req = '', pre = null) {
  const cur = parseWeekday(value) ?? (value === '' || value == null ? pre : null);
  const blank = d.optional || cur === null ? `<option value=""${cur === null ? ' selected' : ''}></option>` : '';
  return `<label class="row field"><span class="field-label">${esc(d.label)}</span><select name="${esc(d.key)}" ${req}>${blank}${WEEKDAY_NAMES.map((n, i) => `<option value="${i + 1}"${cur === i + 1 ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
}
// One field of the edit sheet, from editFields(). Uses the same controls as the forms.
export function editFieldRow(f, value) {
  const id = `ef-${f.key}`;
  const d = f;
  if (f.kind === 'boolean') return switchRow(f.key, f.label, value === '1');
  if (f.kind === 'choice') return choiceRow(d, value, id);
  if (f.kind === 'number' && f.control === 'rating') return ratingRow(d, value, id);
  if (f.kind === 'number' && f.control === 'slider') return sliderRow(d, value, id);
  if (f.kind === 'duration') return durationRow(d, value);
  if (f.kind === 'time') return timeRow(d, value);
  if (f.kind === 'weekday') return weekdayRow(d, value);
  if (f.kind === 'tags') return tagsFieldHtml({ key: f.key, label: f.label }, parseTags(value), f.used || [], id);
  if (f.kind === 'longtext') return longRow(d, value, id);
  let input;
  if (Array.isArray(f.options) && f.options.length) {
    const list = f.options.map(String);
    const all = value !== '' && !list.includes(value) ? [value, ...list] : list;
    input = `<select name="${esc(f.key)}">${f.optional || value === '' ? '<option value=""></option>' : ''}${all.map((o) => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else if (f.kind === 'date') input = `<input type="date" name="${esc(f.key)}" value="${esc(value)}">`;
  else if (f.kind === 'datetime') input = `<input type="datetime-local" name="${esc(f.key)}" value="${esc(value)}">`;
  else if (f.kind === 'number') {
    if (f.control === 'stepper') return stepperRow(d, numberInput({ ...d, optional: false, placeholder: f.placeholder || '0' }, value, { id, cls: 'step-input', lenient: true }), id);
    input = numberInput({ ...d, optional: false, placeholder: f.placeholder }, value, { lenient: true });
  } else input = `<input type="text" name="${esc(f.key)}" value="${esc(value)}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''} autocomplete="off">`;
  return `<label class="row field"><span class="field-label">${esc(f.label)}</span>${input}</label>`;
}

// Tags already used in a column, most used first (the chip input's suggestions).
function usedTags(h, slot, col) {
  try {
    return allTags(query(`SELECT ${h.C(slot, col)} AS v FROM ${h.T(slot)} WHERE ${h.C(slot, col)} IS NOT NULL AND ${h.C(slot, col)} <> ''`), 'v');
  } catch { return []; }
}
// A long text field (0.14.0): the label above a multi-line box.
export function longRow(d, value, id, req = '') {
  return `<label class="row field long-field" for="${esc(id)}"><span class="field-label">${esc(d.label)}</span><textarea id="${esc(id)}" name="${esc(d.key)}" rows="4" ${d.placeholder ? `placeholder="${esc(d.placeholder)}" ` : ''}${req}>${esc(value)}</textarea></label>`;
}

function formBlock(b, ref, h, ctx) {
  const dl = ref.replace(/[./]/g, '-');
  if (b.scope) {
    const r = resolveScope(b, ctx);
    if (!r || !r.ok || r.id == null) {
      const label = r && r.ok && r.mode === 'open' ? startLabel(ctx.iface, r.parent) : null;
      const msg = r && r.ok && r.mode === 'open' ? (label ? `Start one first: tap "${label}".` : 'Start one first.') : 'Open an item first.';
      return `<section class="block">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}<p class="note-block need-start">${esc(msg)}</p></section>`;
    }
  }
  // A form that logs into an open flow (a set in a workout) is the bottom "log" sheet: big steppers
  // for numbers and values pre-filled from the last row, so the usual path is one tap.
  const logSheet = b.scope === 'open';
  // Adding a new child-flow item (an exercise in a workout) starts blank: copying the last one would duplicate it.
  const formNeed = ctx.iface && ctx.iface.spec.needs.find((n) => n.slot === b.slot);
  const addsChildFlow = !!(formNeed && formNeed.flow && !formNeed.flow.screen);
  const last = logSheet && !addsChildFlow ? lastRowOf(b, h) : null;
  const prev = (f) => {
    if (!last) return '';
    const v = last[colName(h, b.slot, f.col)];
    return v === null || v === undefined ? '' : String(v);
  };
  // Section 13: a field with `when` shows only while another field's value matches. The first render decides from the
  // starting values; app.js then keeps it live as the person types (no re-render, so focus stays put).
  const startVal = (f) => {
    const m = h.meta(b.slot, f.col);
    const hasDflt = m.default !== undefined && m.default !== null && m.default !== '';
    if (m.kind === 'boolean') return hasDflt && (m.default === true || m.default === 1 || m.default === '1') ? '1' : '0';
    if (m.kind === 'choice') {
      const p = logSheet ? prev(f) : '';
      if (m.options.includes(p)) return p;
      if (hasDflt && m.options.includes(m.default)) return String(m.default);
      return f.optional === true ? '' : String(m.options[0]);
    }
    if (m.kind === 'duration') return logSheet && prev(f) !== '' ? fmtDuration(prev(f)) : '';
    if (Array.isArray(f.options) && f.options.length) return String(f.options[0]);
    if (m.kind === 'date') return new Date().toLocaleDateString('en-CA');
    if (m.kind === 'datetime') return nowIso();
    if (m.kind === 'number') return logSheet && prev(f) !== '' && Number.isFinite(Number(prev(f))) ? prev(f) : '';
    if (logSheet && prev(f) !== '') return prev(f);
    return hasDflt && m.kind === 'text' ? String(m.default) : '';
  };
  const withWhen = (f, html) => {
    if (!f.when) return html;
    const other = b.fields.find((x) => x.col === f.when.col);
    const om = other ? h.meta(b.slot, other.col) : null;
    const show = other ? whenHolds(f.when, startVal(other), om && om.kind) : true;
    return html.replace(/^<(label|div)/, `<$1 data-when="${esc(JSON.stringify({ col: f.when.col, op: f.when.op, value: f.when.value ?? null }))}" data-when-kind="${esc(om ? om.kind : 'text')}"${show ? '' : ' hidden'}`);
  };
  const fields = b.fields.filter((f) => h.meta(b.slot, f.col).kind !== 'ref').map((f) => withWhen(f, ((f) => {
    const meta = h.meta(b.slot, f.col);
    const label = esc(f.label || colLabel(meta));
    const name = esc(f.col);
    const req = f.optional === true ? '' : 'required';
    const d = fieldDesc(f, meta);
    const id = `f-${dl}-${name}`;
    let input;
    if (meta.kind === 'boolean') {
      return switchRow(f.col, f.label || colLabel(meta), false);
    }
    if (meta.kind === 'choice') return choiceRow(d, startVal(f), id);
    if (meta.kind === 'duration') return durationRow(d, startVal(f), req);
    if (meta.kind === 'time') return timeRow(d, startVal(f), req);
    if (meta.kind === 'weekday') return weekdayRow(d, startVal(f), req, ((new Date().getDay() + 6) % 7) + 1);
    if (meta.kind === 'tags') return tagsFieldHtml({ key: f.col, label: f.label || colLabel(meta), placeholder: f.placeholder }, [], usedTags(h, b.slot, f.col), id);
    if (meta.kind === 'longtext') return longRow(d, '', id, req);
    if (Array.isArray(f.options) && f.options.length) {
      input = `<select name="${name}">${f.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`;
    } else if (meta.kind === 'date') {
      input = `<input type="date" name="${name}" value="${new Date().toLocaleDateString('en-CA')}" ${req}>`;
    } else if (meta.kind === 'datetime') {
      input = `<input type="datetime-local" name="${name}" value="${nowIso()}" ${req}>`;
    } else if (meta.kind === 'number') {
      const pv = logSheet && prev(f) !== '' && Number.isFinite(Number(prev(f))) ? prev(f) : '';
      if (d.control === 'rating') return ratingRow(d, pv, id);
      if (d.control === 'slider') return sliderRow(d, pv, id);
      if (logSheet) return stepperRow(d, numberInput(d, pv, { id, cls: 'step-input', req }), id);
      if (d.control === 'stepper') {
        // Outside the log sheet the input must be visibly a field: show "0" as a hint, and prefill the column default,
        // else (required field) the min.
        const pre = typeof d.dflt === 'number' ? d.dflt : !d.optional && d.min != null ? d.min : '';
        return stepperRow(d, numberInput({ ...d, placeholder: d.placeholder || '0' }, pre, { id, cls: 'step-input', req }), id);
      }
      input = numberInput(d, pv, { req });
    } else {
      let list = '';
      if (f.suggest) {
        const vals = query(`SELECT DISTINCT ${h.C(b.slot, f.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, f.col)} IS NOT NULL ORDER BY 1 LIMIT 30`);
        list = `<datalist id="dl-${dl}-${name}">${vals.map((r) => `<option value="${esc(r.v)}">`).join('')}</datalist>`;
      }
      const value = logSheet && prev(f) !== '' ? ` value="${esc(prev(f))}"` : '';
      input = `<input type="text" name="${name}"${value} placeholder="${esc(f.placeholder || '')}" ${f.suggest ? `list="dl-${dl}-${name}"` : ''} autocomplete="off" ${req}>${list}`;
    }
    return `<label class="row field"><span class="field-label">${logSheet ? `<span class="cap">${label}</span>` : label}</span>${input}</label>`;
  })(f))).join('');
  if (logSheet) {
    return `<section class="block log-sheet" aria-label="${esc(b.title || 'Log')}">
    ${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}
    <form class="card form log-form" data-form="${esc(ref)}">
      ${fields}
      <div class="form-foot"><button class="btn primary wide log-submit" type="submit"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>${esc(b.submit || 'Save')}</button>
      <span class="hint">Saves to <span class="tag">${esc(h.table(b.slot))}</span></span></div>
    </form>
  </section>`;
  }
  return `<section class="block">
    ${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}
    <form class="card form" data-form="${esc(ref)}">
      ${fields}
      <div class="form-foot"><button class="btn primary" type="submit">${esc(b.submit || 'Save')}</button>
      <span class="hint">Writes to <b>${esc(h.table(b.slot))}</b></span></div>
    </form>
  </section>`;
}

function statsBlock(b, h, ctx) {
  const cond = scopeCond(b, h, ctx);
  const conds = [...(cond ? [cond] : []), ...extraConds(b, h, ctx)];
  const calcCache = new Map();
  const items = b.items.map((it) => {
    if (it.calc !== undefined) {
      const r = evalCalc(it, h, [], ctx, calcCache);
      return `<div class="stat"><div class="stat-value">${esc(r && r.text !== '' ? r.text : '—')}</div><div class="stat-label">${esc(it.label || String(it.calc).replace('_', ' '))}</div></div>`;
    }
    const expr = it.agg === 'count' ? 'COUNT(*)' : `${it.agg.toUpperCase()}(${h.C(b.slot, it.col)})`;
    const v = query(`SELECT ${expr} AS v FROM ${h.T(b.slot)} ${andWhere(conds.map((c) => c.sql))}`, conds.flatMap((c) => c.params))[0].v;
    const meta = it.agg === 'count' ? { kind: 'number' } : h.meta(b.slot, it.col);
    return `<div class="stat"><div class="stat-value">${esc(fmt(v, meta, { decimals: it.agg === 'avg' }))}</div><div class="stat-label">${esc(it.label || it.agg)}</div></div>`;
  }).join('');
  return `<section class="block">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}<div class="stats" style="--n:${b.items.length}">${items}</div></section>`;
}

function lineChart(points, yMeta) {
  const W = 320, H = 150, L = 8, R = 8, Tp = 18, B = 22;
  const ys = points.map((p) => Number(p.y));
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const X = (i) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const Y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(Number(p.y)).toFixed(1)}`).join(' ');
  const area = `${path} L${X(points.length - 1).toFixed(1)},${H - B} L${X(0).toFixed(1)},${H - B} Z`;
  const iMax = ys.indexOf(Math.max(...ys));
  const last = points.length - 1;
  const dots = points.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(Number(p.y)).toFixed(1)}" r="${i === last || i === iMax ? 3.5 : 2}" class="${i === last ? 'dot strong last' : i === iMax ? 'dot strong' : 'dot'}"/>`).join('');
  const lab = (i) => {
    const x = Math.min(Math.max(X(i), 18), W - 18);
    return `<text x="${x.toFixed(1)}" y="${(Y(ys[i]) - 8).toFixed(1)}" text-anchor="middle" class="pt-label">${esc(fmt(ys[i], yMeta))}</text>`;
  };
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Trend chart">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
    <path d="${area}" class="area"/><path d="${path}" class="line"/>${dots}
    ${lab(iMax)}${last !== iMax ? lab(last) : ''}
    <text x="${L}" y="${H - 6}" class="ax-label">${esc(fmtDate(points[0].x))}</text>
    <text x="${W - R}" y="${H - 6}" text-anchor="end" class="ax-label">${esc(fmtDate(points[last].x))}</text>
  </svg>`;
}

// 0.15.0: a line over time with a goal line and, when asked, a dashed projection of the trend to a date. The x axis is by
// date (a gap of a week is a gap), from the first point to the later of the last point and the projection date.
// points: [{ x: 'YYYY-MM-DD...', y }]; goal: number | null; proj: { day, value } | null.
export function goalChart(points, yMeta, goal, proj) {
  const W = 320, H = 170, L = 8, R = 8, Tp = 18, B = 22;
  const days = points.map((p) => dayNumber(p.x));
  const ok = days.every((d) => d !== null);
  const dayOf = (i) => (ok ? days[i] : i);
  const x0 = dayOf(0);
  let x1 = dayOf(points.length - 1);
  if (proj && ok) x1 = Math.max(x1, proj.day);
  if (!(x1 > x0)) x1 = x0 + 1;
  const ys = points.map((p) => Number(p.y));
  const all = [...ys, ...(Number.isFinite(goal) ? [goal] : []), ...(proj ? [proj.value] : [])];
  let lo = Math.min(...all), hi = Math.max(...all);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const X = (d) => L + ((d - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - B);
  const f = (n) => n.toFixed(1);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${f(X(dayOf(i)))},${f(Y(ys[i]))}`).join(' ');
  const last = points.length - 1;
  const dots = points.map((p, i) => `<circle cx="${f(X(dayOf(i)))}" cy="${f(Y(ys[i]))}" r="${i === last ? 3.5 : 2}" class="${i === last ? 'dot strong last' : 'dot'}"/>`).join('');
  const goalLine = Number.isFinite(goal) ? `<line x1="${L}" x2="${W - R}" y1="${f(Y(goal))}" y2="${f(Y(goal))}" class="goal-line"/><text x="${W - R}" y="${f(Y(goal) - 5)}" text-anchor="end" class="ax-label goal-label">Goal ${esc(fmt(goal, yMeta))}</text>` : '';
  const projLine = proj ? `<path d="M${f(X(dayOf(last)))},${f(Y(ys[last]))} L${f(X(proj.day))},${f(Y(proj.value))}" class="proj-line"/><circle cx="${f(X(proj.day))}" cy="${f(Y(proj.value))}" r="3.5" class="proj-dot"/>` : '';
  const lx = Math.min(Math.max(X(dayOf(last)), 18), W - 18);
  const lastLabel = `<text x="${f(lx)}" y="${f(Y(ys[last]) - 8)}" text-anchor="middle" class="pt-label">${esc(fmt(ys[last], yMeta))}</text>`;
  const endText = ok ? fmtDate(dayString(x1)) : fmtDate(points[last].x);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart chart-goal" role="img" aria-label="${esc(proj ? 'Trend chart with goal and projection' : 'Trend chart with goal')}">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
    ${goalLine}<path d="${path}" class="line"/>${projLine}${dots}${lastLabel}
    <text x="${L}" y="${H - 6}" class="ax-label">${esc(fmtDate(points[0].x))}</text>
    <text x="${W - R}" y="${H - 6}" text-anchor="end" class="ax-label">${esc(endText)}</text>
  </svg>`;
}

function barChart(rows, yMeta, xIsDate) {
  const max = Math.max(...rows.map((r) => Number(r.v)), 0) || 1;
  return `<div class="bars">${rows.map((r) => `<div class="bar-row">
      <span class="bar-name">${esc(xIsDate ? fmtDate(r.g) : r.g ?? '—')}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, (Number(r.v) / max) * 100).toFixed(1)}%"></span></span>
      <span class="bar-val">${esc(fmt(r.v, yMeta, { decimals: !Number.isInteger(Number(r.v)) }))}</span>
    </div>`).join('')}</div>`;
}

// The goal chart and the sentence under it ("On track: heading for 71.2 by 1 Mar, goal 70").
function goalChartBody(b, rows, yMeta, h, ctx) {
  const cache = new Map();
  const g = b.goal != null ? resolveValue(b.goal, h, [], ctx, cache) : null;
  const goal = g && g.raw !== null && g.raw !== '' && Number.isFinite(Number(g.raw)) ? Number(g.raw) : null;
  let proj = null;
  let note = '';
  if (b.projection === true) {
    const by = resolveValue(b.by, h, [], ctx, cache);
    const byDay = dayNumber(by.raw);
    const p = byDay === null ? null : project(rows.map((r) => ({ day: dayNumber(r.x), y: Number(r.y) })).filter((r) => r.day !== null), byDay, goal);
    if (p) {
      proj = { day: byDay, value: p.value };
      const when = fmtDate(dayString(byDay));
      note = `Heading for ${fmt(p.value, yMeta)} by ${when}.`;
      if (goal !== null && p.onTrack !== null) note += p.onTrack ? ` On track for the goal of ${fmt(goal, yMeta)}.` : ` ${fmt(Math.abs(p.gap), yMeta)} from the goal of ${fmt(goal, yMeta)}.`;
    } else note = 'Add a few more entries on different days to see where this is heading.';
  }
  return `${goalChart(rows, yMeta, goal, proj)}${note ? `<p class="chart-note">${esc(note)}</p>` : ''}`;
}

function chartBlock(b, h, ctx) {
  const t = h.T(b.slot);
  const extra = extraConds(b, h, ctx);
  const xp = extra.flatMap((c) => c.params);
  const x = h.C(b.slot, b.x);
  const xMeta = h.meta(b.slot, b.x);
  const yMeta = b.y ? h.meta(b.slot, b.y) : { kind: 'number' };
  let body;
  if (b.groupBy) {
    const g = b.groupBy === 'month' ? `substr(${x}, 1, 7)` : x;
    const agg = b.agg === 'count' ? 'COUNT(*)' : `${b.agg.toUpperCase()}(${h.C(b.slot, b.y)})`;
    const order = b.groupBy === 'month' ? '1 ASC' : '2 DESC';
    const rows = query(`SELECT ${g} AS g, ${agg} AS v FROM ${t} ${andWhere(extra.map((c) => c.sql))} GROUP BY 1 ORDER BY ${order} LIMIT 12`, xp);
    const meta = b.agg === 'count' ? { kind: 'number' } : yMeta;
    body = rows.length ? (b.kind === 'line' && rows.length > 1
      ? lineChart(rows.map((r) => ({ x: r.g, y: r.v })), meta)
      : barChart(rows, meta, b.groupBy === 'month')) : '<p class="empty">No data yet.</p>';
  } else {
    let rows = query(`SELECT ${x} AS x, ${h.C(b.slot, b.y)} AS y FROM ${t} WHERE ${x} IS NOT NULL AND ${h.C(b.slot, b.y)} IS NOT NULL${extra.map((c) => ` AND ${c.sql}`).join('')} ORDER BY ${x} ASC, rowid ASC`, xp);
    rows = rows.slice(-(b.limit || 30));
    if (!rows.length) body = '<p class="empty">No data yet.</p>';
    else if (b.kind === 'bar') body = barChart(rows.slice(-12).map((r) => ({ g: r.x, v: r.y })), yMeta, DATE_KINDS.includes(xMeta.kind));
    else if (b.goal != null || b.projection === true) body = goalChartBody(b, rows, yMeta, h, ctx);
    else body = lineChart(rows, yMeta);
  }
  return `<section class="block">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}<div class="card pad">${body}</div></section>`;
}

export function describeRule(b, iface) {
  const h = helpers(iface);
  const parts = [];
  if (b.sort) parts.push(sortLabel(h.meta(b.slot, b.sort.col), b.sort.dir));
  if (b.filter && b.filter.value != null) parts.push(`only ${b.filter.value}`);
  parts.push(`top ${b.limit || 5}`);
  return parts.join(' · ');
}

function sortLabel(meta, dir) {
  if (DATE_KINDS.includes(meta.kind)) return dir === 'desc' ? 'Most recent' : 'Oldest first';
  if (meta.kind === 'number') return `${dir === 'desc' ? 'Highest' : 'Lowest'} ${colLabel(meta).toLowerCase()}`;
  return `${colLabel(meta)} ${dir === 'desc' ? 'Z to A' : 'A to Z'}`;
}

// Choices offered by the "Edit ranking rule" sheet for a list block.
export function ruleOptions(iface, b) {
  const h = helpers(iface);
  const need = h.need(b.slot);
  const sorts = [];
  for (const c of need.columns) {
    if (c.kind === 'text' || c.kind === 'ref') continue;
    for (const dir of ['desc', 'asc']) sorts.push({ col: c.key, dir, label: sortLabel(c, dir) });
  }
  const filters = need.columns.filter((c) => c.kind === 'text').map((c) => ({
    col: c.key,
    label: colLabel(c),
    values: query(`SELECT DISTINCT ${h.C(b.slot, c.key)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, c.key)} IS NOT NULL ORDER BY 1`).map((r) => r.v),
  }));
  return { sorts, filters };
}

// The rows a list shows: the same conditions, order and limit for drawing the list and for sharing it as text.
// `keys` are the columns to read; `_rid` is the row id. A reorder list sorts by its order column (ties by row id, empty last).
const REORDER_LIST_LIMIT = 200;
const orderBy = (h, slot, col) => `${h.C(slot, col)} IS NULL, ${h.C(slot, col)} ASC, rowid ASC`;
function listRows(b, h, ctx, keys) {
  const sel = [...keys.map((k) => `${h.C(b.slot, k)} AS ${qi(k)}`), 'rowid AS "_rid"'].join(', ');
  const params = [];
  const conds = [];
  if (b.filter && b.filter.value != null) { conds.push(`${h.C(b.slot, b.filter.col)} = ?`); params.push(b.filter.value); }
  const cond = scopeCond(b, h, ctx);
  if (cond) { conds.push(cond.sql); params.push(...cond.params); }
  const extra = extraConds(b, h, ctx);
  for (const c of extra) { conds.push(c.sql); params.push(...c.params); }
  const where = andWhere(conds);
  const order = typeof b.reorder === 'string' ? `ORDER BY ${orderBy(h, b.slot, b.reorder)}`
    : b.sort ? `ORDER BY ${h.C(b.slot, b.sort.col)} ${b.sort.dir === 'asc' ? 'ASC' : 'DESC'}, rowid DESC` : 'ORDER BY rowid DESC';
  const limit = Number(b.limit) || (typeof b.reorder === 'string' ? REORDER_LIST_LIMIT : 5);
  return { rows: query(`SELECT ${sel} FROM ${h.T(b.slot)} ${where} ${order} LIMIT ${limit}`, params), extra };
}

const SVG_GRIP = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';
const SVG_UP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
const SVG_DOWN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const SVG_SHARE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
const plainText = (x) => String(x instanceof Raw ? x.html.replace(/<[^>]*>/g, ' ') : x ?? '').replace(/\s+/g, ' ').trim();
// A reorderable row: a grab handle (pointer drag, handled in app.js), and Move up / Move down buttons that stay visually
// hidden until they take keyboard focus, so Tab and screen readers reach them. `addr` is the list or collection address.
function reorderRow(inner, addr, id, label, index, count) {
  const name = label ? ` ${esc(label)}` : '';
  const btn = (dir, off, svg) => `<button type="button" class="rmove" data-act="row-move" data-dir="${dir}" data-coll="${esc(addr)}" data-rid="${esc(id)}" aria-label="Move${name} ${dir < 0 ? 'up' : 'down'}" ${off ? 'disabled' : ''}>${svg}</button>`;
  return `<div class="rrow" data-rid="${esc(id)}" data-rcoll="${esc(addr)}"><span class="rhandle" data-handle aria-hidden="true">${SVG_GRIP}</span><div class="rbody">${inner}</div><span class="rmoves" role="group" aria-label="Reorder${name}">${btn(-1, index === 0, SVG_UP)}${btn(1, index === count - 1, SVG_DOWN)}</span></div>`;
}
const canReorder = (iface, b) => typeof b.reorder === 'string' && !!iface.bindings[b.slot] && canWrite(iface.bindings[b.slot].access);

// The text a list's Share button hands over: a title line, then one line per row the list shows right now.
export function shareListText(iface, ref, opts = {}) {
  const b = blockAt(iface.spec, ref);
  if (!b || b.type !== 'list' || !b.share) throw new Error('That list has nothing to share.');
  const h = helpers(iface);
  const screenId = String(ref).split('.')[0];
  const ctx = { iface, screenId, row: opts.row ?? null, filters: opts.filters || {}, now: opts.now || null };
  const { line, date, title } = b.share;
  const keys = [...new Set([...String(line).matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]).filter((k) => h.meta(b.slot, k)))];
  const { rows } = listRows(b, h, ctx, keys);
  const cell = (r, k) => {
    const meta = h.meta(b.slot, k);
    const v = r[k];
    if (!meta || v === null || v === undefined || v === '') return '';
    if (meta.kind === 'date' || meta.kind === 'datetime') return formatShareDate(v, date || 'D MMM');
    return fmt(v, meta);
  };
  return { text: buildShareText({ line, title: title || null }, rows, cell), title: title || (iface.spec.name || ''), count: rows.length };
}

// A list subtitle. Long text (0.14.0) is a one-line preview: line breaks become spaces and CSS clamps it to one line.
const subtitleHtml = (text, meta) => (meta && meta.kind === 'longtext'
  ? `<span class="item-sub clamp1">${esc(String(text).replace(/\s+/g, ' ').trim().slice(0, 200))}</span>`
  : `<span class="item-sub">${esc(text)}</span>`);

function listBlock(b, ref, h, iface, open, ctx) {
  const keys = [...new Set([b.cols.title, b.cols.subtitle, b.cols.value].filter(Boolean))];
  const { rows, extra } = listRows(b, h, ctx, keys);
  const reo = canReorder(iface, b);
  const m = (k) => h.meta(b.slot, k);
  const chev = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="chev"><path d="M9 5l7 7-7 7"/></svg>';
  const inner = (r, n) => `${b.rule ? `<span class="rank">${n + 1}</span>` : ''}
      <span class="item-main"><span class="item-title">${esc(b.cols.title ? fmt(r[b.cols.title], m(b.cols.title)) : '')}</span>
      ${b.cols.subtitle && r[b.cols.subtitle] != null && r[b.cols.subtitle] !== '' ? subtitleHtml(fmt(r[b.cols.subtitle], m(b.cols.subtitle)), m(b.cols.subtitle)) : ''}</span>
      ${b.cols.value ? `<span class="item-value">${esc(fmt(r[b.cols.value], m(b.cols.value)))}</span>` : ''}`;
  const pencil = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/></svg>';
  const items = rows.map((r, n) => {
    const one = itemHtml(r, n);
    return reo ? reorderRow(one, ref, r._rid, b.cols.title ? plainText(fmt(r[b.cols.title], m(b.cols.title))) : '', n, rows.length) : one;
  }).join('');
  function itemHtml(r, n) {
    if (b.edit && b.open) {
      // Two targets: the row opens its detail, the pencil edits it.
      return `<div class="row item split"><button class="item-open" data-act="open-row" data-to="${esc(b.open)}" data-row="${esc(r._rid)}">${inner(r, n)}${chev}</button>
      <button class="item-edit" data-act="edit-row" data-block="${esc(ref)}" data-row="${esc(r._rid)}" aria-label="Edit row">${pencil}</button></div>`;
    }
    if (b.edit) return `<button class="row item tap" data-act="edit-row" data-block="${esc(ref)}" data-row="${esc(r._rid)}">${inner(r, n)}<span class="edit-hint" aria-hidden="true">${pencil}</span></button>`;
    if (b.open) return `<button class="row item tap" data-act="open-row" data-to="${esc(b.open)}" data-row="${esc(r._rid)}">${inner(r, n)}${chev}</button>`;
    return `<div class="row item">${inner(r, n)}</div>`;
  }
  const rule = b.rule ? `<button class="rule-bar" data-act="edit-rule" data-block="${esc(ref)}">
      <span class="rule-text"><span class="rule-cap">Ranking rule</span>${esc(describeRule(b, iface))}</span><span class="rule-edit">${open ? 'Done' : 'Edit ranking rule'}</span></button>` : '';
  let panel = '';
  if (b.rule && open) {
    const o = ruleOptions(iface, b);
    const cur = b.sort ? `${b.sort.col}:${b.sort.dir}` : '';
    panel = `<div class="rule-panel">
      <label class="row field"><span class="field-label">Sort by</span><select data-change="rule-sort" data-block="${esc(ref)}">${o.sorts.map((s) => `<option value="${esc(s.col)}:${s.dir}" ${cur === `${s.col}:${s.dir}` ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
      ${o.filters.map((f) => `<label class="row field"><span class="field-label">Only ${esc(f.label.toLowerCase())}</span><select data-change="rule-filter" data-col="${esc(f.col)}" data-block="${esc(ref)}"><option value="">All</option>${f.values.map((v) => `<option ${b.filter && b.filter.col === f.col && b.filter.value === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`).join('')}
      <label class="row field"><span class="field-label">Show</span><select data-change="rule-limit" data-block="${esc(ref)}">${[...new Set([3, 5, 10, Number(b.limit) || 5])].sort((x, y) => x - y).map((n) => `<option value="${n}" ${Number(b.limit) === n ? 'selected' : ''}>Top ${n}</option>`).join('')}</select></label>
    </div>`;
  }
  const share = b.share && iface.bindings[b.slot]
    ? `<button type="button" class="share-btn" data-act="list-share" data-block="${esc(ref)}" aria-label="Share${b.title ? ` ${esc(b.title)}` : ''} as text">${SVG_SHARE}<span>Share</span></button>` : '';
  const head = share ? `<div class="block-head">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : '<span></span>'}${share}</div>` : b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : '';
  const none = extra.searching ? 'No matches.' : b.rule || (b.filter && b.filter.value != null) || extra.length ? 'Nothing matches this rule.' : 'Nothing here yet.';
  return `<section class="block">${head}
    <div class="card${reo ? ' reorder' : ''}"${reo ? ` data-reorder="${esc(ref)}"` : ''}>${rule}${panel}${items || `<p class="empty">${none}</p>`}</div></section>`;
}

const PERIOD_LABEL = { today: 'Today', week: 'Week', month: 'Month', year: 'Year', last7: '7 days', last30: '30 days', last90: '90 days', all: 'All' };
export const periodLabel = (p) => PERIOD_LABEL[p] || p;

// A filter block: chips for a text column, a segmented control of periods for a date column.
function filterBlock(b, ref, h, ctx) {
  const meta = h.meta(b.slot, b.col);
  if (DATE_KINDS.includes(meta.kind)) {
    const sel = filterSel(b, ref, ctx, true);
    return `<section class="block"><div class="seg" role="group" aria-label="${esc(`Time range: ${colLabel(meta)}`)}">${filterPeriods(b).map((p) => `<button class="seg-btn ${p === sel ? 'on' : ''}" data-act="filter-set" data-block="${esc(ref)}" data-value="${esc(p)}" aria-pressed="${p === sel}">${esc(periodLabel(p))}</button>`).join('')}</div></section>`;
  }
  const sel = filterSel(b, ref, ctx, false);
  // A tags column (0.14.0): one chip per tag used, most used first, not one per distinct cell.
  const vals = meta.kind === 'tags'
    ? allTags(query(`SELECT ${h.C(b.slot, b.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, b.col)} IS NOT NULL AND ${h.C(b.slot, b.col)} <> ''`), 'v').slice(0, 30)
    : query(`SELECT DISTINCT ${h.C(b.slot, b.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, b.col)} IS NOT NULL AND ${h.C(b.slot, b.col)} <> '' ORDER BY 1 LIMIT 30`).map((r) => String(r.v));
  if (sel !== null && !vals.includes(sel)) vals.push(sel);
  const chip = (value, label, on) => `<button class="fchip ${on ? 'on' : ''}" data-act="filter-set" data-block="${esc(ref)}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
  return `<section class="block"><div class="fchips${meta.kind === 'tags' ? ' tk-tall' : ''}" data-chips="${esc(ref)}" role="group" aria-label="${esc(`Filter: ${colLabel(meta)}`)}">${chip('', 'All', sel === null)}${vals.map((v) => chip(v, v, v === sel)).join('')}</div></section>`;
}

// A search block: one text box. What is typed filters the lists, collections, stats and charts of the same slot on this
// screen (see extraConds). app.js updates those blocks in place while typing, so the box never loses focus.
const SVG_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>';
const SVG_CLEAR = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
function searchBlock(b, ref, h, ctx) {
  const text = ctx.filters && typeof ctx.filters[ref] === 'string' ? ctx.filters[ref] : '';
  const labels = (b.cols || []).map((k) => { const m = h.meta(b.slot, k); return m ? colLabel(m).toLowerCase() : k; });
  const ph = b.placeholder || 'Search';
  return `<section class="block"><div class="searchbox">${SVG_SEARCH}<input type="search" class="search-input" data-search="${esc(ref)}" name="search-${esc(ref)}" value="${esc(text)}" placeholder="${esc(ph)}" aria-label="${esc(b.placeholder ? ph : `Search ${labels.join(', ')}`)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="search-clear" data-act="search-clear" data-block="${esc(ref)}" aria-label="Clear search" ${text ? '' : 'hidden'}>${SVG_CLEAR}</button></div></section>`;
}

// A run of consecutive link buttons shares one grouped card, like an iOS settings list.
// Layout B (S2): the header's one action. The button for a primary `button` block, else null.
export function liftedAction(b) {
  if (!b || b.type !== 'button' || (b.style || 'primary') !== 'primary') return null;
  const attrs = b.action ? `data-act="flow-${esc(b.action)}" data-slot="${esc(b.slot)}"` : `data-act="go" data-to="${esc(b.to)}"`;
  return `<button class="btn look-act wide" ${attrs}>${esc(b.label)}</button>`;
}

function buttonBlock(b, group) {
  const style = b.style || 'primary';
  const attrs = b.action ? `data-act="flow-${esc(b.action)}" data-slot="${esc(b.slot)}"` : `data-act="go" data-to="${esc(b.to)}"`;
  if (style === 'link') {
    return `<button class="row action nav-link" ${attrs}><span class="nav-link-label">${esc(b.label)}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="chev"><path d="M9 5l7 7-7 7"/></svg></button>`;
  }
  return `<section class="block"><button class="btn ${style === 'primary' ? 'primary ' : ''}wide" ${attrs}>${esc(b.label)}</button></section>`;
}

// ---- section 6: collections, templates (card, line), row controls and actions ----
// Tokens: $row and $row.col (the enclosing template row), $parent (the enclosing row of the slot a ref points
// to), $open (that slot's open flow row), $now. Every query is parameterised and every identifier comes
// from bindings through qi(); nothing in a spec is executed.

// Counts the queries collections run (tests read it to check one query per nesting level).
// A test may set collectionStats.log = [] to capture each statement with its parameters.
export const collectionStats = { queries: 0, log: null };
export const cq = (sql, params) => { collectionStats.queries++; if (collectionStats.log) collectionStats.log.push({ sql, params }); return query(sql, params); };

const ymdNow = () => { const d = currentNow(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowStamp = () => nowIso(currentNow());

// The row behind an env entry { slot, id, values? }: its spec-keyed values, loaded once.
function rowValues(iface, r) {
  if (r.values) return r.values;
  const h = helpers(iface);
  const need = h.need(r.slot);
  const sel = need.columns.map((c) => `${h.C(r.slot, c.key)} AS ${qi(c.key)}`).join(', ');
  r.values = query(`SELECT ${sel} FROM ${h.T(r.slot)} WHERE rowid = ?`, [r.id])[0] || {};
  return r.values;
}

// Resolve one token. env = { iface, rows: [{ slot, id, values? }] } (outermost row first); col is the
// need column the value is for (its kind and ref target matter). undefined = unresolvable.
export function resolveToken(tok, env, col = null) {
  const rows = env.rows || [];
  const last = rows[rows.length - 1];
  if (tok === '$now') return col && col.kind === 'date' ? ymdNow() : nowStamp();
  if (tok === '$group') return env.group ? env.group.value : undefined;
  if (tok === '$row') return last && (!col || !col.to || col.to === last.slot) ? last.id : undefined;
  if (tok === '$parent') {
    if (!col || !col.to) return undefined;
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].slot === col.to) return rows[i].id;
    return undefined;
  }
  if (tok === '$open') {
    if (!col || !col.to) return undefined;
    try { const f = openFlow(env.iface, col.to); return f ? f.id : undefined; } catch { return undefined; }
  }
  const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(String(tok));
  if (m && last) { const v = rowValues(env.iface, last)[m[1]]; return v === undefined ? undefined : v; }
  return undefined;
}

// Section 13: does `when` hold for the enclosing row (the last of rc)? No row (or no when) means yes.
function whenOk(w, rc, h) {
  if (!w) return true;
  const row = rc[rc.length - 1];
  if (!row) return true;
  const meta = h.meta(row.slot, w.col);
  return whenHolds(w, row.values[w.col], meta && meta.kind);
}
// The header text of a group: its value, or "Other" for rows with none.
const groupLabel = (g) => (g.value === null || g.value === undefined || g.value === '' ? 'Other' : g.kind === 'ref' ? `#${g.value}` : String(g.value));

// Text shown by a template (title, subtitle, value, badge): plain text, $row.col or $now. Empty when there is nothing to show.
function nodeText(v, h, rc, ctx, cache, badge = false) {
  if (v == null || v === '') return '';
  if (isAggValue(v) || isDerivedValue(v)) return resolveValue(v, h, rc, ctx, cache || new Map()).text; // 0.14.0 table aggregate, 0.15.0 derived values
  if (isCalcObj(v)) {
    const r = evalCalc(v, h, rc, ctx, cache || new Map());
    if (!r || r.text === '') return '';
    if (badge) return r.text; // badges are tight: the number only (the label goes in aria-label and title)
    const num = r.live ? `<span class="ttimer-live" role="timer" aria-live="off" aria-label="Elapsed time" data-timer="up" data-from="${esc(r.live.from)}">${esc(r.text)}</span>` : esc(r.text);
    const unit = v.unit ? ` <span class="calc-unit">${esc(v.unit)}</span>` : '';
    if (!v.label) return r.live || unit ? new Raw(num + unit) : r.text;
    return new Raw(`<span class="calc-wrap"><span class="calc-num">${num}${unit}</span><small class="calc-cap">${esc(v.label)}</small></span>`);
  }
  // 0.18.0: text with tokens inside ("$row.reps reps") is filled in; with every token empty there is nothing to show.
  const inner = typeof v === 'string' ? textTokens(v) : [];
  if (inner.length && !(inner.length === 1 && inner[0].token === v)) {
    let any = false;
    const out = v.replace(/\$(?:row\.[A-Za-z_][A-Za-z0-9_]*|now\b|group\b)/g, (t) => { const r = String(nodeText(t, h, rc, ctx, cache)); if (r) any = true; return r; });
    return any ? out : '';
  }
  if (!isTokenLike(v)) return String(v);
  if (v === '$now') return fmtDateTime(nowStamp());
  if (v === '$group') return ctx && ctx.group ? groupLabel(ctx.group) : '';
  const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
  const row = rc[rc.length - 1];
  if (!m || !row) return '';
  const val = row.values[m[1]];
  if (val === null || val === undefined || val === '') return '';
  return fmt(val, h.meta(row.slot, m[1]));
}

// ---- section B1: calc values. Rollups run one parameterised query per calc for all parent rows of a level (cached by
// calc object and parent id); row derives read the enclosing row; streak and days_since are one query each. ----
class Raw { constructor(html) { this.html = html; } }
const ev = (x) => (x instanceof Raw ? x.html : esc(x));
const isCalcObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && v.calc !== undefined;
const isBlank = (v) => v === null || v === undefined || v === '';
const num2 = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const cleanNum = (n) => Math.round(Number(n) * 1e6) / 1e6;
const SUM_LIKE = ['count', 'sum', 'volume'];
// A product, difference or volume of a currency column is money too.
function moneyMeta(h, slot, cols) {
  for (const col of cols) { const m = col && h.meta(slot, col); if (m && m.format === 'currency') return { kind: 'number', format: 'currency' }; }
  return null;
}
export function calcFmt(v, meta) {
  if (isBlank(v)) return '';
  if (meta && meta.kind === 'duration') return fmtDuration(v);
  if (meta && (meta.kind !== 'number' || meta.format)) return fmt(v, meta);
  return Number.isFinite(Number(v)) ? num2(v) : String(v);
}
function calcConds(c, h, ctx) {
  const out = [];
  for (const w of c.where || []) out.push(whereCond(h, c.of, w));
  if (c.range) { const r = rangeCond(h, c.of, c.range.col, c.range.period, ctx.now || currentNow()); if (r) out.push(r); }
  return out;
}
// ids: parent row ids (rollups inside a row), or null for a rollup over the whole slot. Fills cache.get(c).map.
function rollupBatch(c, h, ctx, cache, ids, enc) {
  let ent = cache.get(c);
  if (!ent) { ent = { have: new Set(), map: new Map() }; cache.set(c, ent); }
  const want = ids === null ? ['*'] : [...new Set(ids.map(String))].filter((x) => !ent.have.has(x));
  if (!want.length) return ent.map;
  for (const x of want) ent.have.add(x);
  const refs = ids === null ? [] : refsTo(ctx.iface.spec, c.of, enc);
  if (ids !== null && refs.length !== 1) return ent.map;
  const T = h.T(c.of);
  const conds = [];
  const params = [];
  let refC = null;
  if (ids !== null) {
    refC = h.C(c.of, refs[0].key);
    conds.push(`${refC} IN (${want.map(() => '?').join(', ')})`);
    params.push(...want.map(Number));
  }
  for (const x of calcConds(c, h, ctx)) { conds.push(x.sql); params.push(...x.params); }
  const where = andWhere(conds);
  const put = (p, v) => ent.map.set(p, v === undefined ? null : v);
  if (c.calc === 'latest') {
    const dt = h.need(c.of).columns.find((x) => x.kind === 'datetime');
    const ord = `${dt ? `${h.C(c.of, dt.key)} DESC, ` : ''}rowid DESC`;
    const val = h.C(c.of, c.col);
    if (refC) for (const r of cq(`SELECT "p", "v" FROM (SELECT ${refC} AS "p", ${val} AS "v", ROW_NUMBER() OVER (PARTITION BY ${refC} ORDER BY ${ord}) AS "n" FROM ${T} ${where}) WHERE "n" = 1`, params)) put(String(r.p), r.v);
    else { const r = cq(`SELECT ${val} AS "v" FROM ${T} ${where} ORDER BY ${ord} LIMIT 1`, params)[0]; if (r) put('*', r.v); }
    return ent.map;
  }
  const expr = c.calc === 'count' ? 'COUNT(*)' : c.calc === 'volume' ? `SUM(${h.C(c.of, c.a)} * ${h.C(c.of, c.b)})` : `${c.calc.toUpperCase()}(${h.C(c.of, c.col)})`;
  if (refC) for (const r of cq(`SELECT ${refC} AS "p", ${expr} AS "v" FROM ${T} ${where} GROUP BY ${refC}`, params)) put(String(r.p), r.v);
  else { const r = cq(`SELECT ${expr} AS "v" FROM ${T} ${where}`, params)[0]; if (r) put('*', r.v); }
  return ent.map;
}
// streak and days_since: the distinct local days (stored timestamps are already local) of `col`, newest first.
function dayCalc(c, h, ctx, cache) {
  const ent = cache.get(c);
  if (ent) return ent.val;
  const col = h.C(c.of, c.col);
  const conds = [`${col} IS NOT NULL`, ...calcConds(c, h, ctx).map((x) => x.sql)];
  const params = calcConds(c, h, ctx).flatMap((x) => x.params);
  const days = cq(`SELECT DISTINCT substr(${col}, 1, 10) AS "d" FROM ${h.T(c.of)} WHERE ${conds.join(' AND ')} ORDER BY "d" DESC LIMIT 1000`, params).map((r) => String(r.d)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const now = ctx.now || currentNow();
  const day = (k) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - k));
  let val = null;
  if (c.calc === 'streak') {
    const set = new Set(days);
    let k = set.has(day(0)) ? 0 : set.has(day(1)) ? 1 : -1;
    val = 0;
    if (k >= 0) for (; set.has(day(k)); k++) val++;
  } else if (days.length) {
    const u = (d) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
    val = Math.max(0, Math.round((u(ymd(now)) - u(days[0])) / 86400000));
  }
  cache.set(c, { val });
  return val;
}
// One calc for the enclosing row chain rc: { raw, text, live? }, or null when it can't be worked out here.
export function evalCalc(c, h, rc, ctx, cache) {
  if (c.calc === 'trend') return trendValue(c, h, ctx, cache); // 0.14.0 (js/values.js)
  const row = rc[rc.length - 1];
  const now = ctx.now || currentNow();
  if (ROW_CALCS.includes(c.calc)) {
    if (!row) return null;
    const v = row.values;
    if (c.calc === 'elapsed') {
      const open = !c.to || isBlank(v[c.to]);
      const secs = elapsedSeconds(v[c.from], c.to ? v[c.to] : null, now.getTime());
      return secs === null ? { raw: null, text: '' } : { raw: secs, text: fmtDuration(secs), live: open ? { from: v[c.from] } : null };
    }
    if (isBlank(v[c.a]) || isBlank(v[c.b]) || !Number.isFinite(Number(v[c.a])) || !Number.isFinite(Number(v[c.b]))) return { raw: null, text: '' };
    const raw = cleanNum(c.calc === 'product' ? Number(v[c.a]) * Number(v[c.b]) : Number(v[c.a]) - Number(v[c.b]));
    return { raw, text: calcFmt(raw, moneyMeta(h, row.slot, [c.a, c.b])) };
  }
  if (DAY_CALCS.includes(c.calc)) {
    const raw = dayCalc(c, h, ctx, cache);
    return { raw, text: raw === null ? '' : calcFmt(raw, null) };
  }
  const map = row ? rollupBatch(c, h, ctx, cache, [row.id], row.slot) : rollupBatch(c, h, ctx, cache, null, null);
  const key = row ? String(row.id) : '*';
  const raw = map.has(key) ? map.get(key) : SUM_LIKE.includes(c.calc) ? 0 : null;
  const meta = ['sum', 'avg', 'min', 'max', 'latest'].includes(c.calc) ? h.meta(c.of, c.col) : c.calc === 'volume' ? moneyMeta(h, c.of, [c.a, c.b]) : null;
  return { raw, text: calcFmt(raw, meta) };
}
// The calc objects of a template row (its text fields, and those of card and line children, and progress values).
function calcsOf(t, out = []) {
  for (const k of ['title', 'subtitle', 'value', 'badge']) if (isCalcObj(t[k])) out.push(t[k]);
  for (const c of kidsOf(t)) {
    if (!c || c.type === 'collection') continue;
    if (c.type === 'card' || c.type === 'line') calcsOf(c, out);
    else if (c.type === 'progress') { if (isCalcObj(c.value)) out.push(c.value); }
  }
  return out;
}
// Run each rollup of a template once for all the rows of its level.
function batchCalcs(tpl, rows, slot, h, ctx, cache) {
  if (!rows.length) return;
  for (const c of calcsOf(tpl)) {
    if (ROW_CALCS.includes(c.calc) || DAY_CALCS.includes(c.calc) || c.calc === 'trend') continue;
    try { rollupBatch(c, h, ctx, cache, rows.map((r) => r.id), slot); } catch (e) { console.error(e); }
  }
}

// ---- section B2/B3: timers and progress bars ----
// Stamp columns that a countdown reads keep seconds ("2026-12-05T09:00:30"): a countdown must not lose up to a minute.
const countdownKeys = (spec) => { const s = new Set(); walkNodes(spec, (n) => { if (n.type === 'timer' && Number.isInteger(n.seconds) && n.from) s.add(n.from); }); return s; };
function timerHtml(n, addr, h, ctx, rc) {
  const row = rc[rc.length - 1];
  let from;
  if (row) from = row.values[n.from];
  else {
    const slot = n.slot || (ctx.iface.spec.needs.find((x) => x.flow && x.flow.screen === ctx.screenId) || {}).slot;
    const open = slot ? openFlow(ctx.iface, slot) : null;
    if (!open) return '';
    from = (cq(`SELECT ${h.C(slot, n.from)} AS "v" FROM ${h.T(slot)} WHERE rowid = ?`, [open.id])[0] || {}).v;
  }
  const down = Number.isInteger(n.seconds) && n.seconds > 0;
  const view = timerView({ from, seconds: down ? n.seconds : undefined, nowMs: (ctx.now || currentNow()).getTime() });
  const rows = rc.map((r) => r.id).join(',');
  return `<div class="ttimer ${down ? 'down' : 'up'} ${view.state}" role="timer" aria-live="off" aria-label="${esc(`${n.label || 'Timer'} timer`)}" data-timer="${down ? 'down' : 'up'}" data-from="${esc(isBlank(from) ? '' : from)}"${down ? ` data-seconds="${n.seconds}"` : ''} data-tid="${esc(`${addr}|${rows}`)}"${view.state === 'done' ? ' data-done="1"' : ''}>${n.label ? `<span class="ttimer-label">${esc(n.label)}</span>` : ''}<span class="ttimer-val mono">${esc(view.text)}</span></div>`;
}
function progressHtml(n, h, rc, ctx, cache) {
  const row = rc[rc.length - 1];
  const pick = (k) => { const key = String(k).replace(/^\$row\./, ''); return { v: row ? row.values[key] : undefined, meta: row ? h.meta(row.slot, key) : null }; };
  let val, vmeta = null, goal, gmeta = null;
  if (isCalcObj(n.value)) { const r = evalCalc(n.value, h, rc, ctx, cache); val = r ? r.raw : null; }
  else { const p = pick(n.value); val = p.v; vmeta = p.meta; }
  if (typeof n.goal === 'number') goal = n.goal;
  else { const p = pick(n.goal); goal = p.v; gmeta = p.meta; }
  const v = Number.isFinite(Number(val)) && !isBlank(val) ? Number(val) : 0;
  const g = Number.isFinite(Number(goal)) && !isBlank(goal) ? Number(goal) : 0;
  const show = (x, meta) => (meta && meta.kind === 'duration' ? fmtDuration(x) : num2(x));
  const text = `${show(v, vmeta)} / ${show(g, gmeta || vmeta)}`;
  const pct = g > 0 ? Math.max(0, Math.min(100, (v / g) * 100)) : 0;
  const label = n.label || 'Progress';
  return `<div class="tprog${g > 0 && v >= g ? ' met' : ''}" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${esc(cleanNum(g))}" aria-valuenow="${esc(cleanNum(Math.min(v, g)))}" aria-valuetext="${esc(text)}"><div class="tprog-head"><span class="tprog-label">${esc(label)}</span><span class="tprog-text mono">${esc(text)}</span></div><div class="tprog-track" aria-hidden="true"><span class="tprog-fill" style="width:${pct.toFixed(1)}%"></span></div></div>`;
}

// -- loading rows: one query per collection level --
// Rows sorted by a value worked out for each row (sort: {by, dir}, 0.15.0), the empty ones last, ties in row order.
// Plain `rows` are { id, values }; `limit` keeps the first rows after sorting.
const SORT_FETCH_MAX = 1000;
export function sortRowsByValue(rows, n, h, ctx, limit, cache = new Map()) {
  const mul = n.sort.dir === 'desc' ? -1 : 1;
  const blank = (k) => k === null || k === undefined || k === '' || (typeof k === 'number' && !Number.isFinite(k));
  const keyed = rows.map((r, i) => ({ r, i, k: resolveValue(n.sort.by, h, [{ slot: n.slot, id: r.id, values: r.values }], ctx, cache).raw }));
  keyed.sort((a, b) => {
    const ab = blank(a.k), bb = blank(b.k);
    if (ab || bb) return ab && bb ? a.i - b.i : ab ? 1 : -1;
    const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k) < String(b.k) ? -1 : String(a.k) > String(b.k) ? 1 : 0;
    return c === 0 ? a.i - b.i : c * mul;
  });
  return keyed.slice(0, limit).map((x) => x.r);
}
function loadCollection(n, h, ctx, parentIds, enclosing) {
  const slot = n.slot;
  const need = h.need(slot);
  const limit = Math.min(Math.max(Number(n.limit) || COLLECTION_DEFAULT_LIMIT, 1), COLLECTION_MAX_LIMIT);
  const sel = ['rowid AS "__rid"', ...need.columns.map((c) => `${h.C(slot, c.key)} AS ${qi(c.key)}`)].join(', ');
  const conds = [];
  const params = [];
  const sc = n.scope === 'parent' ? scopeOf(ctx.iface.spec, n, ctx.screenId, enclosing) : null;
  if (n.scope === 'parent' && !sc) return new Map();
  if (n.scope && n.scope !== 'parent') {
    const c = scopeCond(n, h, ctx);
    if (c) { conds.push(c.sql); params.push(...c.params); }
  }
  for (const c of extraConds(n, h, ctx)) { conds.push(c.sql); params.push(...c.params); }
  // groupBy (section 12) is the same single query, ordered by the group first.
  const gc = n.groupBy && h.meta(slot, n.groupBy) ? `${h.C(slot, n.groupBy)} ASC, ` : '';
  const byValue = !!n.sort && n.sort.by !== undefined;
  const order = byValue ? 'rowid ASC' : typeof n.reorder === 'string' && h.meta(slot, n.reorder) ? orderBy(h, slot, n.reorder) : gc + (n.sort ? `${h.C(slot, n.sort.col)} ${n.sort.dir === 'desc' ? 'DESC' : 'ASC'}, rowid ASC` : 'rowid ASC');
  const toRow = (r) => { const { __rid, __n, ...values } = r; return { id: Number(__rid), values }; };
  const out = new Map();
  if (sc) {
    const ids = [...new Set((parentIds || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
    if (!ids.length) return out;
    const refC = h.C(slot, sc.ref);
    conds.unshift(`${refC} IN (${ids.map(() => '?').join(', ')})`);
    params.unshift(...ids);
    const rows = byValue
      ? cq(`SELECT ${sel} FROM ${h.T(slot)} WHERE ${conds.join(' AND ')} ORDER BY ${refC}, rowid ASC LIMIT ?`, [...params, SORT_FETCH_MAX])
      : cq(`SELECT * FROM (SELECT ${sel}, ROW_NUMBER() OVER (PARTITION BY ${refC} ORDER BY ${order}) AS "__n" FROM ${h.T(slot)} WHERE ${conds.join(' AND ')}) WHERE "__n" <= ? ORDER BY "__n"`, [...params, limit]);
    for (const r of rows) {
      const key = String(r[sc.ref]);
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(toRow(r));
    }
    if (byValue) { const vc = new Map(); for (const [k, list] of out) out.set(k, sortRowsByValue(list, n, h, ctx, limit, vc)); }
    return out;
  }
  const rows = cq(`SELECT ${sel} FROM ${h.T(slot)} ${andWhere(conds)} ORDER BY ${order} LIMIT ?`, [...params, byValue ? SORT_FETCH_MAX : limit]);
  out.set('*', byValue ? sortRowsByValue(rows.map(toRow), n, h, ctx, limit) : rows.map(toRow));
  return out;
}
// Fetch every nested collection of a template for all rows of this level at once, then go one level down.
function prefetch(tpl, rows, slot, h, ctx, cache) {
  const found = [];
  (function walk(x) { if (!x || typeof x !== 'object') return; if (x.type === 'collection') { found.push(x); return; } kidsOf(x).forEach(walk); })(tpl);
  for (const c of found) {
    if (cache.has(c)) continue;
    const m = loadCollection(c, h, ctx, rows.map((r) => r.id), slot);
    cache.set(c, m);
    const level = [...m.values()].flat();
    batchCalcs(c.template, level, c.slot, h, ctx, cache);
    prefetch(c.template, level, c.slot, h, ctx, cache);
  }
}

// -- markup --
const SVG_MINUS = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
const SVG_PLUS = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const SVG_CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const fmtVal = (n) => String(Math.round(Number(n) * 1000) / 1000);

function addrAttrs(addr, rc) {
  const rows = rc.map((r) => r.id).join(',');
  return `data-node="${esc(addr)}" data-rows="${esc(rows)}" data-ctl="${esc(`${addr}|${rows}`)}"`;
}

function toggleHtml(n, addr, h, rc) {
  const row = rc[rc.length - 1];
  const meta = h.meta(row.slot, n.col);
  const on = isTrue(row.values[n.col]);
  const label = n.label || colLabel(meta);
  return `<button type="button" class="tcheck ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-act="row-toggle" ${addrAttrs(addr, rc)}>${SVG_CHECK}</button>`;
}
function stepperHtml(n, addr, h, rc) {
  const row = rc[rc.length - 1];
  const meta = h.meta(row.slot, n.col);
  const label = n.label || colLabel(meta);
  const step = n.step != null ? Number(n.step) : 1;
  const raw = row.values[n.col];
  const cur = raw === null || raw === undefined || raw === '' ? null : Number(raw);
  const lo = n.min != null && cur !== null && cur <= n.min;
  const hi = n.max != null && cur !== null && cur >= n.max;
  const btn = (dir, off, svg) => `<button type="button" class="step" data-act="row-step" data-dir="${dir}" ${addrAttrs(addr, rc).replace('data-ctl="', `data-ctl="${dir > 0 ? '+' : '-'}`)} aria-label="${esc(label)} ${dir > 0 ? 'up' : 'down'} by ${esc(fmtVal(step))}" ${off ? 'disabled' : ''}>${svg}</button>`;
  return `<div class="stepper compact" role="group" aria-label="${esc(label)}">${btn(-1, lo, SVG_MINUS)}<span class="step-val mono">${cur === null ? '—' : esc(fmtVal(cur))}${n.label ? `<small class="step-unit">${esc(n.label)}</small>` : ''}</span>${btn(1, hi, SVG_PLUS)}</div>`;
}
// tight (0.14.0): a section's header action, drawn as a compact button instead of a full-width one.
function actionHtml(n, addr, rc, screenLevel = false, group = null, tight = false) {
  const style = n.style || 'secondary';
  const cls = screenLevel ? `btn ${style === 'primary' ? 'primary ' : ''}${style === 'link' ? 'link-btn ' : ''}${tight ? 'tk-act' : 'wide'}` : `tact ${style}`;
  const g = group ? ` data-group="${esc(group.value ?? '')}" data-group-null="${group.value === null || group.value === undefined ? 1 : 0}"` : '';
  return `<button type="button" class="${cls}" data-op="${esc(n.op)}" data-act="row-action" ${addrAttrs(addr, rc)}${g}>${esc(n.label)}</button>`;
}

function collectionHtml(n, addr, h, ctx, rc, cache, nested) {
  if (!whenOk(n.when, rc, h)) return '';
  let m = cache.get(n);
  if (!m) {
    m = loadCollection(n, h, ctx, null, null);
    cache.set(n, m);
    const level = [...m.values()].flat();
    batchCalcs(n.template, level, n.slot, h, ctx, cache);
    prefetch(n.template, level, n.slot, h, ctx, cache);
  }
  const parent = rc[rc.length - 1];
  const rows = n.scope === 'parent' ? (parent ? m.get(String(parent.id)) : null) || [] : m.get('*') || [];
  const kind = n.template.type;
  const title = n.title ? `<h3 class="block-title">${esc(n.title)}</h3>` : '';
  if (!rows.length) return `<div class="coll ${nested ? 'nested' : ''}" data-coll="${esc(addr)}">${title}<p class="empty coll-empty">${esc(extraConds(n, h, ctx).searching ? 'No matches.' : n.empty || 'Nothing here yet.')}</p></div>`;
  const layout = COLLECTION_LAYOUTS.includes(n.layout) ? n.layout : 'stack';
  const reo = layout === 'stack' && canReorder(ctx.iface, n);
  const rowHtml = (r, i) => {
    const rcs = [...rc, { slot: n.slot, id: r.id, values: r.values }];
    const html = templateHtml(n.template, `${addr}/t`, h, ctx, rcs, cache);
    if (!reo) return html;
    const t = n.template.title != null ? plainText(nodeText(n.template.title, h, rcs, ctx, cache)) : '';
    return reorderRow(html, addr, r.id, t, i, rows.length);
  };
  if (n.groupBy) {
    // One header (or groupTemplate card) per distinct value, in the order the single query returned them.
    const gmeta = h.meta(n.slot, n.groupBy);
    const groups = [];
    const at = new Map();
    for (const r of rows) {
      const v = r.values[n.groupBy];
      const value = v === null || v === undefined || v === '' ? null : v;
      const key = value === null ? '\0' : String(value);
      if (!at.has(key)) { at.set(key, groups.length); groups.push({ value, kind: gmeta ? gmeta.kind : 'text', rows: [] }); }
      groups[at.get(key)].rows.push(r);
    }
    const body = groups.map((g) => {
      const inner = `<div class="tgroup-rows rows-${kind}">${layoutRows(g.rows.map(rowHtml).join(''), n, layout)}</div>`;
      if (n.groupTemplate) return templateHtml(n.groupTemplate, `${addr}/g`, h, { ...ctx, group: g }, rc, cache, inner);
      return `<section class="tgroup"><h4 class="tgroup-h cap">${esc(groupLabel(g))}</h4>${inner}</section>`;
    }).join('');
    return `<div class="coll coll-grouped ${nested ? 'nested' : ''}" data-coll="${esc(addr)}">${title}${body}</div>`;
  }
  return `<div class="coll ${nested ? 'nested' : ''} coll-${kind}${reo ? ' reorder' : ''}" data-coll="${esc(addr)}"${reo ? ` data-reorder="${esc(addr)}"` : ''}>${title}${layoutRows(rows.map(rowHtml).join(''), n, layout)}</div>`;
}

// collection.layout (0.14.0): rows side by side (row), in columns (grid, 2 to 4) or in one line that scrolls (scroller).
// The default, stack, adds nothing, so today's markup is unchanged.
function layoutRows(html, n, layout) {
  if (layout === 'stack') return html;
  const cols = Math.min(4, Math.max(2, Number(n.columns) || 2));
  const inner = `<div class="tk-lay tk-lay-${layout}${layout === 'grid' ? ` tk-cols-${cols}` : ''}"${layout === 'scroller' ? ' tabindex="0" role="group" aria-label="Scrolls sideways"' : ''}>${html}</div>`;
  return layout === 'grid' ? `<div class="tk-gridbox">${inner}</div>` : inner;
}

// Toolkit nodes (0.14.0) inside a template row or a standalone card: container children come back through childHtml.
function tkEnv(h, ctx, rc, cache) {
  return {
    h, ctx, rc, cache,
    whenOk: (w) => whenOk(w, rc, h),
    child: (c, addr) => childHtml(c, addr, h, ctx, rc, cache),
    action: (n, addr) => sectionActionHtml(n, addr, rc, ctx),
    ...rowHooks(h, ctx, rc, cache),
  };
}
// 0.15.0: matrix cells, board cards and calendar entries are nodes drawn once per row of a slot. `row` draws one with that
// row enclosing it; `prep` batches the calcs and nested collections its template holds, as a collection does.
function rowHooks(h, ctx, rc, cache) {
  return {
    row: (c, addr, row) => childHtml(c, addr, h, ctx, [...rc, row], cache),
    prep: (tpl, rows, slot) => { batchCalcs(tpl, rows, slot, h, ctx, cache); prefetch(tpl, rows, slot, h, ctx, cache); },
  };
}
const buttonAttrs = (b) => (b.action ? `data-act="flow-${esc(b.action)}" data-slot="${esc(b.slot)}"` : `data-act="go" data-to="${esc(b.to)}"`);
// A section's action: a button node (navigate, start or finish a flow) or an action node, drawn compact.
function sectionActionHtml(n, addr, rc, ctx) {
  if (n.type === 'button') return `<button type="button" class="btn ${(n.style || 'primary') === 'primary' ? 'primary ' : ''}tk-act" ${buttonAttrs(n)}>${esc(n.label)}</button>`;
  if (n.type === 'action') return actionHtml(n, addr, rc, rc.length === 0, ctx.group || null, true);
  return '';
}

function childHtml(c, addr, h, ctx, rc, cache) {
  if (!whenOk(c.when, rc, h)) return '';
  if (isToolkitType(c.type)) return toolkitHtml(c, addr, tkEnv(h, ctx, rc, cache));
  if (c.type === 'toggle') return toggleHtml(c, addr, h, rc);
  if (c.type === 'stepper') return stepperHtml(c, addr, h, rc);
  if (c.type === 'action') return actionHtml(c, addr, rc, false, ctx.group || null);
  if (c.type === 'timer') return timerHtml(c, addr, h, ctx, rc);
  if (c.type === 'progress') return progressHtml(c, h, rc, ctx, cache);
  if (c.type === 'collection') return collectionHtml(c, addr, h, ctx, rc, cache, true);
  return templateHtml(c, addr, h, ctx, rc, cache);
}

// A card or a line. rc is the chain of enclosing rows (empty for a standalone card). `inner` is the group's rows
// (only a groupTemplate has it); it sits between the head and the children.
function templateHtml(t, addr, h, ctx, rc, cache, inner = '') {
  if (!whenOk(t.when, rc, h)) return '';
  if (isToolkitType(t.type)) return toolkitHtml(t, addr, tkEnv(h, ctx, rc, cache)); // a collection's template may be any node (0.14.0)
  const txt = (v) => nodeText(v, h, rc, ctx, cache);
  const title = txt(t.title), sub = txt(t.subtitle), value = txt(t.value), badge = t.type === 'card' ? nodeText(t.badge, h, rc, ctx, cache, true) : '';
  const calcBadge = isCalcObj(t.badge); // a counted badge is a number, not the "settled" check mark
  // Only a date, time or yes/no badge means "settled" (check mark, quieter card); a word such as a status is a plain tag.
  const bm = typeof t.badge === 'string' && /^\$row\.(\w+)$/.exec(t.badge);
  const bmeta = bm && rc.length ? h.meta(rc[rc.length - 1].slot, bm[1]) : null;
  const tagBadge = !calcBadge && !!bmeta && !['date', 'datetime', 'boolean'].includes(bmeta.kind);
  const kids = t.children || [];
  if (t.type === 'line') {
    const ctl = kids.map((c, i) => childHtml(c, `${addr}/${i}`, h, ctx, rc, cache)).join('');
    return `<div class="tline"><span class="item-main">${title ? `<span class="item-title">${ev(title)}</span>` : ''}${sub ? `<span class="item-sub">${ev(sub)}</span>` : ''}</span>${value ? `<span class="item-value">${ev(value)}</span>` : ''}${ctl ? `<span class="tline-ctl">${ctl}</span>` : ''}</div>`;
  }
  // Consecutive actions share one row of buttons.
  const parts = [];
  kids.forEach((c, i) => {
    const html = childHtml(c, `${addr}/${i}`, h, ctx, rc, cache);
    if (!html) return; // hidden by `when`
    if (c.type === 'action' && parts.length && parts[parts.length - 1].acts) parts[parts.length - 1].html += html;
    else parts.push(c.type === 'action' ? { acts: true, html } : { html });
  });
  const body = parts.map((p) => (p.acts ? `<div class="tacts">${p.html}</div>` : p.html)).join('');
  const head = title || sub || value || badge
    ? `<header class="tcard-head"><div class="tcard-main">${title ? `<h4 class="tcard-title">${ev(title)}</h4>` : ''}${sub ? `<p class="tcard-sub">${ev(sub)}</p>` : ''}</div>${badge ? `<span class="tbadge${calcBadge ? ' calc' : tagBadge ? ' tag' : ''}"${calcBadge && t.badge.label ? ` role="img" aria-label="${esc(`${t.badge.label}: ${badge}`)}" title="${esc(`${t.badge.label}: ${badge}`)}"` : ''}>${ev(badge)}</span>` : ''}${value ? `<span class="tcard-value mono">${ev(value)}</span>` : ''}</header>`
    : '';
  return `<article class="tcard layout-${t.layout === 'row' ? 'row' : 'column'}${badge && !calcBadge && !tagBadge ? ' has-badge' : ''}">${head}${inner}${body ? `<div class="tcard-body">${body}</div>` : ''}</article>`;
}

function collectionBlock(b, ref, h, ctx) {
  return `<section class="block">${collectionHtml(b, ref, h, ctx, [], new Map(), false)}</section>`;
}
function cardBlock(b, ref, h, ctx) {
  return `<section class="block">${templateHtml(b, ref, h, ctx, [], new Map())}</section>`;
}
function timerBlock(b, ref, h, ctx) {
  const html = timerHtml(b, ref, h, ctx, []);
  return html ? `<section class="block">${html}</section>` : '';
}
function progressBlock(b, h, ctx) {
  return `<section class="block">${progressHtml(b, h, [], ctx, new Map())}</section>`;
}
function actionBlock(b, ref) {
  return `<section class="block">${actionHtml(b, ref, [], true)}</section>`;
}

// -- running controls and actions. addr + row ids come from the rendered markup; the spec is looked up again,
// the rows are checked to exist, and every write is a parameterised statement over bound identifiers. --
function resolveRowNode(iface, addr, rowIds) {
  const r = nodeAt(iface.spec, addr);
  if (!r) throw new Error('That control is no longer on this screen.');
  const ids = Array.isArray(rowIds) ? rowIds.map(Number) : String(rowIds || '').split(',').filter(Boolean).map(Number);
  if (ids.length !== r.slots.length || ids.some((x) => !validId(x))) throw new Error('That row no longer exists.');
  const h = helpers(iface);
  const rows = r.slots.map((slot, i) => ({ slot, id: ids[i] }));
  for (const row of rows) if (!query(`SELECT 1 AS x FROM ${h.T(row.slot)} WHERE rowid = ?`, [row.id]).length) throw new Error('That row no longer exists.');
  return { node: r.node, rows, h, group: r.group };
}

// Flip a boolean column of the enclosing row.
export function toggleRowCol(iface, addr, rowIds) {
  const { node, rows, h } = resolveRowNode(iface, addr, rowIds);
  if (node.type !== 'toggle') throw new Error('Not a toggle.');
  const row = rows[rows.length - 1];
  const b = writable(iface, row.slot);
  const cur = query(`SELECT ${h.C(row.slot, node.col)} AS v FROM ${h.T(row.slot)} WHERE rowid = ?`, [row.id])[0].v;
  const next = isTrue(cur) ? 0 : 1;
  run(`UPDATE ${h.T(row.slot)} SET ${h.C(row.slot, node.col)} = ? WHERE rowid = ?`, [next, row.id]);
  return { table: b.table, value: next };
}
// Nudge a number column of the enclosing row by dir * step, kept within min and max.
export function stepRowCol(iface, addr, rowIds, dir) {
  const { node, rows, h } = resolveRowNode(iface, addr, rowIds);
  if (node.type !== 'stepper') throw new Error('Not a stepper.');
  const row = rows[rows.length - 1];
  const b = writable(iface, row.slot);
  const cur = query(`SELECT ${h.C(row.slot, node.col)} AS v FROM ${h.T(row.slot)} WHERE rowid = ?`, [row.id])[0].v;
  const step = node.step != null ? Number(node.step) : 1;
  const num = cur === null || cur === undefined || cur === '' ? NaN : Number(cur);
  let v = (Number.isFinite(num) ? num : (node.min != null ? Number(node.min) : 0)) + (Number(dir) < 0 ? -step : step);
  if (node.min != null && v < node.min) v = Number(node.min);
  if (node.max != null && v > node.max) v = Number(node.max);
  v = Math.round(v * 1000) / 1000;
  if (h.meta(row.slot, node.col).whole === true) v = Math.round(v);
  if (Number.isFinite(num) && v === num) return { table: b.table, value: v, changed: false };
  run(`UPDATE ${h.T(row.slot)} SET ${h.C(row.slot, node.col)} = ? WHERE rowid = ?`, [v, row.id]);
  return { table: b.table, value: v, changed: true };
}

const lcfirst = (s) => String(s).charAt(0).toLowerCase() + String(s).slice(1);
function coerceLiteral(meta, v) {
  if (v === null || v === undefined) return null;
  if (meta.kind === 'boolean') return isTrue(v) ? 1 : 0;
  if (meta.kind === 'number') return meta.whole === true ? Math.round(Number(v)) : Number(v);
  if (meta.kind === 'tags') return formatTags(v);
  return v;
}

// Section 10: a row that holds two related refs (sets: workout and exercise, where the exercise belongs to a
// workout) must not mix them up. Refuses the write, with a message, when they disagree.
function checkRefAgreement(iface, h, slot, vals) {
  for (const p of relatedRefPairs(iface.spec, slot)) {
    const va = vals.get(p.a), vb = vals.get(p.b);
    if (va == null || vb == null) continue;
    const yslot = needOf(iface.spec, slot).columns.find((c) => c.key === p.b).to;
    const yb = iface.bindings[yslot];
    if (!yb || !yb.columns[p.via]) continue;
    const got = query(`SELECT ${qi(yb.columns[p.via])} AS v FROM ${qi(yb.table)} WHERE rowid = ?`, [vb])[0];
    if (!got || Number(got.v) !== Number(va)) throw new Error(`Couldn't add: that ${p.b} doesn't belong to that ${p.a}.`);
  }
}

// $last.col (section 11): the column of the newest row of the slot with the same parent (the same value in every
// ref column being written), else the newest row overall, else NULL. Never reads or writes a ref column.
function lastValue(h, slot, need, col, vals) {
  const conds = [];
  const params = [];
  for (const c of need.columns) if (c.kind === 'ref' && vals.get(c.key) != null) { conds.push(`${h.C(slot, c.key)} = ?`); params.push(vals.get(c.key)); }
  const pick = (cs, ps) => query(`SELECT ${h.C(slot, col)} AS v FROM ${h.T(slot)} ${andWhere(cs)} ORDER BY rowid DESC LIMIT 1`, ps);
  let r = conds.length ? pick(conds, params) : [];
  if (!r.length) r = pick([], []);
  return r.length && r[0].v !== undefined ? r[0].v : null;
}

// The values of an insert (action insert or start): `auto` first, then `set` resolved token by token.
function insertValues(iface, h, slot, set, env, auto = new Map()) {
  const need = needOf(iface.spec, slot);
  const b = writable(iface, slot);
  const vals = new Map(auto);
  const lasts = [];
  for (const [key, raw] of Object.entries(set || {})) {
    const meta = need && need.columns.find((c) => c.key === key);
    if (!meta || !b.columns[key]) throw new Error(`Column "${key}" isn't bound.`);
    if (isTokenLike(raw) && /^\$last(\.|$)/.test(raw)) { lasts.push([key, raw, meta]); continue; }
    let v;
    if (isTokenLike(raw)) {
      v = resolveToken(raw, env, meta);
      if (v === undefined || v === null) {
        if (meta.optional !== true) {
          throw new Error(raw === '$open' ? `Nothing is open to add this to. Start ${lcfirst((needOf(iface.spec, meta.to) || {}).label || 'one')} first.` : `Couldn't add: ${meta.label || colLabel(meta)} isn't available here.`);
        }
        v = null;
      }
    } else v = coerceLiteral(meta, raw);
    vals.set(key, v);
  }
  for (const [key, raw, meta] of lasts) {
    const m = /^\$last\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(raw);
    const lc = m && need.columns.find((c) => c.key === m[1]);
    if (!lc || lc.kind === 'ref' || meta.kind === 'ref' || !b.columns[lc.key]) throw new Error(`Couldn't add: ${raw} isn't available here.`);
    const got = lastValue(h, slot, need, lc.key, vals);
    // Nothing to copy yet (the first set): fall back to the column's declared default, if any.
    vals.set(key, got === null || got === undefined ? (meta.default !== undefined ? meta.default : null) : got);
  }
  checkRefAgreement(iface, h, slot, vals);
  return vals;
}
// A new row in a reorderable slot (a list or collection with `reorder`) goes to the end: max(position) + 1 within the same
// scope (the same parent row when that list is scoped, else the whole slot). `refOf(key)` gives the ref values being written.
export function nextPosition(iface, slot, refOf = () => null) {
  const t = reorderTargets(iface.spec).find((x) => x.slot === slot && iface.bindings[slot] && iface.bindings[slot].columns[x.col]);
  if (!t) return null;
  const h = helpers(iface);
  const conds = [];
  const params = [];
  const rv = t.ref ? refOf(t.ref) : null;
  if (t.ref && rv !== null && rv !== undefined && iface.bindings[slot].columns[t.ref]) { conds.push(`${h.C(slot, t.ref)} = ?`); params.push(rv); }
  const m = query(`SELECT MAX(${h.C(slot, t.col)}) AS m FROM ${h.T(slot)} ${andWhere(conds)}`, params)[0];
  const cur = m && m.m !== null && m.m !== undefined ? Number(m.m) : 0;
  return { key: t.col, value: (Number.isFinite(cur) ? Math.floor(cur) : 0) + 1 };
}
function insertRow(h, slot, vals, iface = null, exec = run) {
  if (iface) {
    const have = (k) => vals.has(k) && vals.get(k) !== null && vals.get(k) !== undefined && vals.get(k) !== '';
    const np = nextPosition(iface, slot, (k) => (vals.has(k) ? vals.get(k) : null));
    if (np && !have(np.key)) vals.set(np.key, np.value);
  }
  const keys = [...vals.keys()];
  try {
    if (keys.length) exec(`INSERT INTO ${h.T(slot)} (${keys.map((k) => h.C(slot, k)).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => vals.get(k)));
    else exec(`INSERT INTO ${h.T(slot)} DEFAULT VALUES`);
  } catch (e) {
    if (/NOT NULL/i.test(String(e && e.message))) throw new Error(`Couldn't add: a required value is missing (${String(e.message).replace(/^.*: /, '')}).`);
    throw e;
  }
}

// Put back what an update action changed (Undo): `prev` is { column: value } as the action returned it.
export function restoreRowValues(iface, slot, id, prev) {
  const h = helpers(iface);
  writable(iface, slot);
  const keys = Object.keys(prev || {}).filter((k) => h.meta(slot, k));
  if (!keys.length || !validId(id)) return;
  run(`UPDATE ${h.T(slot)} SET ${keys.map((k) => `${h.C(slot, k)} = ?`).join(', ')} WHERE rowid = ?`, [...keys.map((k) => prev[k]), Number(id)]);
}

// 0.16.0, start with copy: start the top-level flow `node.target` (a workout) and copy the rows of `copy.from` that point at
// the enclosing row (a routine's items) into `copy.to` (the workout's exercises), one new row each, all in one save. When the
// flow is already open nothing is written (no duplicate, nothing lost). Nothing in the source rows changes.
// Returns { op: 'start', slot, id, screen, table, copied, copyIds, copySlot, existed, truncated }.
function startWithCopy(iface, node, rows, h, env) {
  const last = rows[rows.length - 1];
  if (!last) throw new Error('There is no row to start from here.');
  const tneed = needOf(iface.spec, node.target);
  const tb = writable(iface, node.target);
  if (!tneed || !tneed.flow || isChildFlow(tneed)) throw new Error('That can only start a flow.');
  const base = { op: 'start', slot: node.target, table: tb.table, screen: tneed.flow.screen };
  const open = openFlow(iface, node.target);
  if (open) return { ...base, id: open.id, existed: true, copied: 0, copyIds: [], copySlot: node.copy.to, truncated: false };
  const { from, to } = node.copy;
  const fneed = needOf(iface.spec, from);
  const toNeed = needOf(iface.spec, to);
  const fb = iface.bindings[from];
  const tob = writable(iface, to);
  if (!fneed || !toNeed || !fb) throw new Error("Couldn't start: the rows to copy aren't available.");
  const fromRef = fneed.columns.find((c) => c.kind === 'ref' && c.to === last.slot);
  const toRef = toNeed.columns.find((c) => c.kind === 'ref' && c.to === node.target);
  if (!fromRef || !toRef || !fb.columns[fromRef.key] || !tob.columns[toRef.key]) throw new Error("Couldn't start: the rows to copy aren't linked here.");
  const ro = reorderTargets(iface.spec).find((t) => t.slot === from && fb.columns[t.col]);
  const order = ro ? `${h.C(from, ro.col)} IS NULL, ${h.C(from, ro.col)} ASC, rowid ASC` : 'rowid ASC';
  const cols = fneed.columns.filter((c) => c.kind !== 'ref' && fb.columns[c.key]);
  const fetched = query(`SELECT rowid AS "__rid"${cols.map((c) => `, ${h.C(from, c.key)} AS ${qi(c.key)}`).join('')} FROM ${h.T(from)} WHERE ${h.C(from, fromRef.key)} = ? ORDER BY ${order} LIMIT ?`, [last.id, COPY_MAX_ROWS + 1]);
  const truncated = fetched.length > COPY_MAX_ROWS;
  const src = fetched.slice(0, COPY_MAX_ROWS);
  const entries = Object.entries(node.copy.set || {});
  const srcCols = entries.filter(([, v]) => typeof v === 'string' && /^\$src\./.test(v));
  const rest = Object.fromEntries(entries.filter(([, v]) => !(typeof v === 'string' && /^\$src\./.test(v))));
  const flowVals = insertValues(iface, h, node.target, node.set, env, new Map([[tneed.flow.start, nowIso()]]));
  const copyIds = [];
  let flowId = null;
  batch((exec) => {
    insertRow(h, node.target, flowVals, iface, exec);
    flowId = Number(query('SELECT last_insert_rowid() AS id')[0].id);
    for (const r of src) {
      const auto = new Map([[toRef.key, flowId]]);
      if (toNeed.flow) auto.set(toNeed.flow.start, nowStamp());
      const vals = insertValues(iface, h, to, rest, env, auto);
      for (const [k, v] of srcCols) {
        const x = r[/^\$src\.(.+)$/.exec(v)[1]];
        vals.set(k, x === undefined ? null : x);
      }
      insertRow(h, to, vals, iface, exec);
      copyIds.push(Number(query('SELECT last_insert_rowid() AS id')[0].id));
    }
  });
  return { ...base, id: flowId, existed: false, copied: copyIds.length, copyIds, copySlot: to, truncated };
}

// Undo a start with copy: remove the flow row and the copies it made, and nothing else. Refuses (and changes nothing) when
// something else has been added under them since, such as sets logged in the new workout.
export function undoStartCopy(iface, r) {
  const h = helpers(iface);
  writable(iface, r.slot);
  writable(iface, r.copySlot);
  const mine = new Set(r.copyIds.map(Number));
  for (const need of iface.spec.needs) {
    const b = iface.bindings[need.slot];
    if (!b) continue;
    for (const c of need.columns) {
      if (c.kind !== 'ref' || !b.columns[c.key] || (c.to !== r.slot && c.to !== r.copySlot)) continue;
      const ids = c.to === r.slot ? [r.id] : r.copyIds;
      if (!ids.length) continue;
      const found = query(`SELECT rowid AS r FROM ${h.T(need.slot)} WHERE ${h.C(need.slot, c.key)} IN (${ids.map(() => '?').join(',')})`, ids.map(Number));
      const foreign = found.filter((x) => !(need.slot === r.copySlot && c.to === r.slot && mine.has(Number(x.r))));
      if (foreign.length) throw new Error('something was added to it since');
    }
  }
  batch((exec) => {
    if (r.copyIds.length) exec(`DELETE FROM ${h.T(r.copySlot)} WHERE rowid IN (${r.copyIds.map(() => '?').join(',')})`, r.copyIds.map(Number));
    exec(`DELETE FROM ${h.T(r.slot)} WHERE rowid = ?`, [Number(r.id)]);
  });
}

// Run an action. insert, start, stamp and finish write here; delete is only resolved (the app confirms it, then
// uses js/rows.js). Returns { op, table, ... }. Throws Errors with a message fit to show.
//   extra.group           { value } the group an action inside a groupTemplate was tapped in ($group)
//   extra.finishChildren  true: finishing a flow also finishes its open children. Without it, finishing a flow
//                         that has open children returns { op: 'finish-confirm', children } and writes nothing.
export function runNodeAction(iface, addr, rowIds, extra = {}) {
  const { node, rows, h, group } = resolveRowNode(iface, addr, rowIds);
  if (node.type !== 'action') throw new Error('Not an action.');
  const env = { iface, rows };
  if (group && extra.group) {
    const gm = h.meta(group.slot, group.groupBy);
    let value = extra.group.isNull ? null : extra.group.value;
    if (value !== null && gm && gm.kind === 'ref') {
      value = Number(value);
      if (!validId(value) || !query(`SELECT 1 AS x FROM ${h.T(gm.to)} WHERE rowid = ?`, [value]).length) throw new Error('That group no longer exists.');
    }
    env.group = { value, kind: gm ? gm.kind : 'text' };
  }
  const last = rows[rows.length - 1];
  if (node.op === 'delete') {
    if (!last) throw new Error('There is no row to delete here.');
    return { op: 'delete', slot: last.slot, id: last.id, confirm: !!node.confirm, label: node.label };
  }
  if (node.op === 'stamp') {
    if (!last) throw new Error('There is no row to stamp here.');
    const b = writable(iface, last.slot);
    const cols = (node.cols || []).filter((k) => b.columns[k]);
    if (!cols.length) throw new Error('Nothing to stamp.');
    const now = nowStamp();
    const secs = countdownKeys(iface.spec);
    const withSeconds = `${now}:${String(currentNow().getSeconds()).padStart(2, '0')}`;
    run(`UPDATE ${h.T(last.slot)} SET ${cols.map((k) => `${h.C(last.slot, k)} = ?`).join(', ')} WHERE rowid = ?`, [...cols.map((k) => (secs.has(k) ? withSeconds : now)), last.id]);
    return { op: 'stamp', table: b.table };
  }
  if (node.op === 'update') {
    // 0.15.0: set columns of the enclosing row. Returns what the columns held before, so the app can offer Undo.
    if (!last) throw new Error('There is no row to update here.');
    const b = writable(iface, last.slot);
    const vals = insertValues(iface, h, last.slot, node.set, env);
    const keys = [...vals.keys()];
    if (!keys.length) throw new Error('Nothing to update.');
    const cur = query(`SELECT ${keys.map((k) => `${h.C(last.slot, k)} AS ${qi(k)}`).join(', ')} FROM ${h.T(last.slot)} WHERE rowid = ?`, [last.id])[0];
    if (!cur) throw new Error('That row no longer exists.');
    const prev = Object.fromEntries(keys.map((k) => [k, cur[k] === undefined ? null : cur[k]]));
    const changed = keys.filter((k) => String(prev[k] ?? '') !== String(vals.get(k) ?? ''));
    if (changed.length) run(`UPDATE ${h.T(last.slot)} SET ${changed.map((k) => `${h.C(last.slot, k)} = ?`).join(', ')} WHERE rowid = ?`, [...changed.map((k) => vals.get(k)), last.id]);
    return { op: 'update', table: b.table, slot: last.slot, id: last.id, prev, changed: changed.length > 0, label: node.label };
  }
  if (node.op === 'finish') {
    if (node.target === 'row') {
      if (!last) throw new Error('There is no row to finish here.');
      const need = needOf(iface.spec, last.slot);
      const b = writable(iface, last.slot);
      if (!need || !need.flow) throw new Error('That has nothing to finish.');
      const e = h.C(last.slot, need.flow.end);
      run(`UPDATE ${h.T(last.slot)} SET ${e} = ? WHERE rowid = ? AND ${e} IS NULL`, [nowStamp(), last.id]);
      return { op: 'finish', table: b.table, slot: last.slot };
    }
    const r = finishFlow(iface, node.target, { children: extra.finishChildren === true ? true : undefined });
    if (r && r.needsConfirm) return { op: 'finish-confirm', table: r.table, slot: node.target, children: r.children };
    return { op: 'finish', table: r ? r.table : h.table(node.target), slot: node.target, none: !r };
  }
  if (node.op === 'start' && node.copy) return startWithCopy(iface, node, rows, h, env);
  if (node.op === 'start') {
    // A child flow (section 9): a new row with its start set to now and its ref set to the open parent.
    const need = needOf(iface.spec, node.target);
    const b = writable(iface, node.target);
    const ref = isChildFlow(need) ? flowParentRef(iface.spec, node.target) : null;
    if (!ref || !b.columns[ref.key]) throw new Error('That can only start inside a flow.');
    // Inside a row of the parent slot the new child goes to that row; otherwise to the open parent.
    const enclosing = [...rows].reverse().find((r) => r.slot === ref.to);
    const parentId = enclosing ? enclosing.id : (openFlow(iface, ref.to) || {}).id;
    if (parentId == null) throw new Error(`Nothing is open to add this to. Start ${lcfirst((needOf(iface.spec, ref.to) || {}).label || 'one')} first.`);
    const auto = new Map([[need.flow.start, nowStamp()], [ref.key, parentId]]);
    insertRow(h, node.target, insertValues(iface, h, node.target, node.set, env, auto), iface);
    return { op: 'start', table: b.table, slot: node.target };
  }
  if (node.op === 'insert') {
    insertRow(h, node.target, insertValues(iface, h, node.target, node.set, env), iface);
    return { op: 'insert', table: h.table(node.target), slot: node.target };
  }
  throw new Error('Unknown action.');
}

// ---- The calculator block (0.5.1): type numbers, see answers. The values live in the view (app.js) as the text typed;
// everything here is a pure function of the block and those texts. Expressions go through js/expr.js, never eval.

// 2592 -> "$2,592.00", -8 -> "-$8.00", 800 -> "800%", 1234.5 -> "1,234.5".
export function calcFormat(v, format) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const lo = format === 'currency' ? 2 : 0;
  const hi = format === 'whole' ? 0 : 2;
  let n = format === 'whole' ? Math.round(v) : v;
  const body = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: lo, maximumFractionDigits: hi });
  const neg = n < 0 && /[1-9]/.test(body);
  return `${neg ? '-' : ''}${format === 'currency' ? '$' : ''}${body}${format === 'percent' ? '%' : ''}`;
}
// The text an input shows: what was typed (raw[key]), else its default.
export function calcInputText(inp, raw) {
  if (raw && Object.hasOwn(raw, inp.key) && typeof raw[inp.key] === 'string') return raw[inp.key];
  return typeof inp.default === 'number' ? String(inp.default) : '';
}
// Input texts -> numbers (null when blank or not a number). A null-prototype env, so names like "constructor" are only ever keys.
export function calcEnv(b, raw) {
  const env = Object.create(null);
  for (const inp of b.inputs || []) {
    const t = String(calcInputText(inp, raw)).trim();
    let n = t === '' ? NaN : Number(t);
    if (Number.isFinite(n) && inp.kind === 'whole') n = Math.round(n);
    if (Number.isFinite(n) && inp.control === 'slider') n = Math.max(Number(inp.min), Math.min(Number(inp.max), n));
    env[inp.key] = Number.isFinite(n) ? n : null;
  }
  return env;
}
// Every output with its value: [{ out, value }] (value null = no answer). Earlier outputs are available by key to later ones.
export function calcCompute(b, raw) {
  const env = calcEnv(b, raw);
  const names = (b.inputs || []).map((i) => i.key);
  const res = [];
  for (const out of b.outputs || []) {
    const p = parseExpr(out.expr, names);
    const value = p.ast ? evalExpr(p.ast, env) : null;
    res.push({ out, value });
    if (out.key) { env[out.key] = value; names.push(out.key); }
  }
  return res;
}
// The results card content: big outputs first, then one line each.
export function calcResultsHtml(b, raw) {
  const rows = calcCompute(b, raw);
  const note = (o) => (o.note ? `<div class="calc-note">${esc(o.note)}</div>` : '');
  const big = rows.filter((r) => r.out.big === true).map(({ out, value }) => `<div class="calc-big"><div class="calc-big-val mono">${esc(calcFormat(value, out.format))}</div><div class="calc-big-label">${esc(out.label)}</div>${note(out)}</div>`);
  const lines = rows.filter((r) => r.out.big !== true).map(({ out, value }) => `<div class="calc-line"><span class="calc-lab">${esc(out.label)}</span><span class="calc-val mono">${esc(calcFormat(value, out.format))}</span>${note(out) ? `<span class="calc-line-note">${note(out)}</span>` : ''}</div>`);
  return big.join('') + lines.join('');
}
function calcInputRow(b, ref, inp, raw) {
  const kind = inp.kind || 'number';
  const id = `calc-${ref.replace(/\./g, '-')}-${inp.key}`;
  const text = calcInputText(inp, raw);
  const data = `data-calc="${esc(ref)}" data-key="${esc(inp.key)}"`;
  const label = `<label class="calc-label" for="${esc(id)}">${esc(inp.label)}</label>`;
  const bounds = ['min', 'max'].filter((k) => typeof inp[k] === 'number').map((k) => `${k}="${esc(inp[k])}"`).join(' ');
  if (inp.control === 'slider') {
    const n = Math.max(inp.min, Math.min(inp.max, calcEnv(b, raw)[inp.key] ?? inp.min));
    const step = typeof inp.step === 'number' ? inp.step : 1;
    return `<div class="row calc-row calc-slider">${label}<div class="slider"><input id="${esc(id)}" type="range" ${bounds} step="${esc(step)}" value="${esc(n)}" ${data}><output class="slider-val mono" for="${esc(id)}" data-prefix="${inp.kind === 'currency' ? '$' : ''}" data-suffix="${inp.kind === 'percent' ? '%' : ''}">${inp.kind === 'currency' ? '$' : ''}${esc(roundN(n))}${inp.kind === 'percent' ? '%' : ''}</output></div></div>`;
  }
  const input = `<input id="${esc(id)}" class="${inp.control === 'stepper' ? 'step-input ' : ''}calc-input" type="number" inputmode="${kind === 'whole' ? 'numeric' : 'decimal'}" step="${kind === 'whole' ? '1' : 'any'}"${inp.control === 'stepper' ? ` ${bounds} data-step="${esc(typeof inp.step === 'number' ? inp.step : 1)}"` : ''} value="${esc(text)}" placeholder="${esc(inp.placeholder || '')}" autocomplete="off" ${data}>`;
  const pre = kind === 'currency' ? '<span class="calc-affix" aria-hidden="true">$</span>' : '';
  const post = kind === 'percent' ? '<span class="calc-affix" aria-hidden="true">%</span>' : '';
  if (inp.control === 'stepper') {
    return `<div class="row calc-row calc-stepper">${label}<div class="stepper compact calc-step"><button type="button" class="step" data-act="step" data-dir="-1" aria-label="${esc(inp.label)} down">${SVG_STEP_MINUS}</button>${pre}${input}${post}<button type="button" class="step" data-act="step" data-dir="1" aria-label="${esc(inp.label)} up">${SVG_STEP_PLUS}</button></div></div>`;
  }
  return `<div class="row calc-row">${label}<span class="calc-in">${pre}${input}${post}</span></div>`;
}
function calculatorBlock(b, ref, ctx) {
  const raw = ctx.calc && ctx.calc[ref] ? ctx.calc[ref] : null;
  const head = `<div class="block-head calc-head">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}<button type="button" class="calc-reset" data-act="calc-reset" data-calc="${esc(ref)}">Reset</button></div>`;
  const save = b.save ? `<button type="button" class="btn wide calc-save" data-act="calc-save" data-calc="${esc(ref)}">${esc(b.save.label)}</button>` : '';
  return `<section class="block"><div class="calc">${head}<div class="card calc-inputs">${b.inputs.map((inp) => calcInputRow(b, ref, inp, raw)).join('')}</div><div class="card calc-results" data-calc-out="${esc(ref)}" role="group" aria-label="${esc(b.title ? `${b.title} results` : 'Results')}" aria-live="polite">${calcResultsHtml(b, raw)}</div>${save}</div></section>`;
}
// Save button: one row with the mapped values (and the stamp, if any). Throws an Error fit to show.
export function saveCalculator(iface, ref, raw) {
  const b = blockAt(iface.spec, ref);
  if (!b || b.type !== 'calculator' || !b.save) throw new Error('Nothing to save here.');
  const h = helpers(iface);
  writable(iface, b.save.slot);
  const byKey = new Map();
  for (const inp of b.inputs) byKey.set(inp.key, { label: inp.label, value: calcEnv(b, raw)[inp.key] });
  for (const { out, value } of calcCompute(b, raw)) if (out.key) byKey.set(out.key, { label: out.label, value });
  const vals = new Map();
  for (const [k, colKey] of Object.entries(b.save.cols)) {
    const r = byKey.get(k);
    if (!r || r.value === null || r.value === undefined) throw new Error(`${r ? r.label : k} has no value yet, so there is nothing to save.`);
    if (!iface.bindings[b.save.slot].columns[colKey]) throw new Error(`Column "${colKey}" isn't bound.`);
    vals.set(colKey, roundN(r.value));
  }
  if (b.save.stamp) { if (!iface.bindings[b.save.slot].columns[b.save.stamp]) throw new Error(`Column "${b.save.stamp}" isn't bound.`); vals.set(b.save.stamp, nowStamp()); }
  insertRow(h, b.save.slot, vals, iface);
  return { table: h.table(b.save.slot) };
}

// One screen block (a leaf: not a toolkit container or element) as HTML. `ref` is its address on the screen:
// "<screen>.<i>", or "<screen>.<i>/<j>" for a node inside containers (0.14.0).
function leafBlockHtml(b, ref, h, ctx, iface, opts) {
  if (b.type === 'form') return formBlock(b, ref, h, ctx);
  if (b.type === 'stats') return statsBlock(b, h, ctx);
  if (b.type === 'filter') return filterBlock(b, ref, h, ctx);
  if (b.type === 'search') return searchBlock(b, ref, h, ctx);
  if (b.type === 'calculator') return calculatorBlock(b, ref, ctx);
  if (b.type === 'chart') return chartBlock(b, h, ctx);
  if (b.type === 'list') return listBlock(b, ref, h, iface, opts.ruleOpen === ref, ctx);
  if (b.type === 'button') return buttonBlock(b);
  if (b.type === 'collection') return collectionBlock(b, ref, h, ctx);
  if (b.type === 'card') return cardBlock(b, ref, h, ctx);
  if (b.type === 'action') return actionBlock(b, ref);
  if (b.type === 'timer') return timerBlock(b, ref, h, ctx);
  if (b.type === 'progress') return progressBlock(b, h, ctx);
  if (b.type === 'note') return `<section class="block"><p class="note-block">${esc(b.text)}</p></section>`;
  return '';
}
const BLOCK_ERROR = `<section class="block"><div class="card pad"><p class="empty">This block can't reach its table. Check the bindings in the menu.</p></div></section>`;

// The screen split in two: `main` scrolls; `dock` is the logging form of an open flow, which the
// shell pins to the bottom of the screen (thumb reach). Empty when the screen has none.
// 0.14.0: `hero` is the one node of a "hero" header (the shell draws it in the band); blocks inside containers are
// addressed "<screen>.<i>/<j>" and come back in `blocks` under that ref like top-level ones.
export function renderScreenParts(iface, screenId, opts = {}) {
  const h = helpers(iface);
  const screen = screenById(iface.spec, screenId) || screenById(iface.spec, homeScreenId(iface.spec));
  const ctx = { iface, screenId: screen.id, row: opts.row ?? null, filters: opts.filters || {}, now: opts.now || null, calc: opts.calc || null, closed: opts.closed || null };
  const out = [];
  const blocks = {};
  let dock = '';
  let links = null;
  const flush = () => { if (links) { out.push(`<section class="block"><div class="card">${links.join('')}</div></section>`); links = null; } };
  // opts.tag: each block comes back tagged with its ref, so a search can redraw just the blocks it filters.
  const tag = (html, ref) => (opts.tag ? html.replace('<section class="block"', `<section class="block" data-bref="${esc(ref)}"`) : html);
  const tkTop = (b, ref) => `<section class="block"${opts.tag ? ` data-bref="${esc(ref)}"` : ''}>${b}</section>`;
  // The env for a toolkit node at screen level: no enclosing row; its children are screen nodes again.
  const screenEnv = (cache) => ({
    h, ctx, rc: [], cache,
    whenOk: () => true,
    child: (c, addr) => nested(c, addr, cache),
    action: (n, addr) => sectionActionHtml(n, addr, [], ctx),
    ...rowHooks(h, ctx, [], cache),
  });
  function nested(c, addr, cache) {
    if (!c || typeof c !== 'object') return '';
    try {
      if (isToolkitType(c.type)) return toolkitHtml(c, addr, screenEnv(cache));
      if (c.type === 'button' && c.style === 'link') return `<section class="block"><div class="card">${tag(buttonBlock(c), addr)}</div></section>`;
      const html = tag(leafBlockHtml(c, addr, h, ctx, iface, opts), addr);
      blocks[addr] = html;
      return html;
    } catch (e) {
      console.error(e);
      return BLOCK_ERROR;
    }
  }
  if (opts.only) {
    // Just these blocks (a search updates the blocks it filters in place), wherever they sit on the screen.
    for (const { ref, node } of screenNodes(iface.spec, screen.id)) {
      if (!opts.only.has(ref) || isToolkitType(node.type)) continue;
      try {
        const html = tag(leafBlockHtml(node, ref, h, ctx, iface, opts), ref);
        blocks[ref] = html;
        out.push(html);
      } catch (e) { console.error(e); out.push(BLOCK_ERROR); }
    }
    return { main: out.join(''), dock, blocks, hero: '' };
  }
  (screen.blocks || []).forEach((b, i) => {
    const ref = `${screen.id}.${i}`;
    // opts.skip: blocks drawn elsewhere (an app with a look lifts its first primary button into the header).
    if (opts.skip && opts.skip.has(ref)) return;
    const push = (html) => { const t = tag(html, ref); blocks[ref] = t; out.push(t); };
    try {
      if (b.type === 'button' && b.style === 'link') { (links ||= []).push(buttonBlock(b)); return; }
      flush();
      if (isToolkitType(b.type)) {
        const html = toolkitHtml(b, ref, screenEnv(new Map()));
        if (html) { const t = tkTop(html, ref); blocks[ref] = t; out.push(t); }
      } else if (b.type === 'form') {
        const html = formBlock(b, ref, h, ctx);
        if (!dock && b.scope === 'open' && html.includes('log-sheet')) dock = html; else push(html);
      } else {
        const html = leafBlockHtml(b, ref, h, ctx, iface, opts);
        if (html) push(html);
      }
    } catch (e) {
      console.error(e);
      out.push(BLOCK_ERROR);
    }
  });
  flush();
  const heroNode = screen.header === 'hero' && screen.hero && typeof screen.hero === 'object' ? screen.hero : null;
  let hero = '';
  if (heroNode) { try { hero = toolkitHtml(heroNode, `${screen.id}.hero`, screenEnv(new Map())); } catch (e) { console.error(e); } }
  return { main: out.join(''), dock, blocks, hero };
}

export function renderScreen(iface, screenId, opts = {}) {
  const { main, dock } = renderScreenParts(iface, screenId, opts);
  return main + dock;
}

export function renderBlocks(iface, opts = {}) {
  return renderScreen(iface, homeScreenId(iface.spec), opts);
}

// Text typed or picked in a field -> the value to store, for its column kind. `f` holds the field settings (control, min, max).
// Throws an Error with a message fit to show.
export function typedValue(v, meta, f, label) {
  if (meta.kind === 'number') {
    let n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`${label} must be a number.`);
    if (meta.whole === true) n = Math.round(n);
    const c = f && f.control;
    if (c === 'rating') { const max = ratingMax(f); if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${label} must be from 1 to ${max}.`); }
    if (c === 'slider' && (n < Number(f.min) || n > Number(f.max))) throw new Error(`${label} must be from ${f.min} to ${f.max}.`);
    return n;
  }
  if (meta.kind === 'duration') {
    const n = parseDuration(v);
    if (n === null) throw new Error(`${label} must look like mm:ss, h:mm:ss or a number of minutes.`);
    return n;
  }
  if (meta.kind === 'time') {
    const t = parseTime(v);
    if (t === null) throw new Error(`${label} must be a time like 09:30.`);
    return t;
  }
  if (meta.kind === 'weekday') {
    const n = parseWeekday(v);
    if (n === null) throw new Error(`${label} must be a weekday (Monday to Sunday).`);
    return n;
  }
  if (meta.kind === 'choice') {
    if (!Array.isArray(meta.options) || !meta.options.includes(v)) throw new Error(`${label} must be one of: ${(meta.options || []).join(', ')}.`);
    return v;
  }
  // 0.14.0: tags typed as "a, b" (or sent as a JSON array) are stored as a JSON array; long text keeps its line breaks.
  if (meta.kind === 'tags') return formatTags(parseTags(v));
  if (meta.kind === 'longtext') return String(v).replace(/\r\n?/g, '\n');
  return v;
}

// Insert a row from a form block (addressed by ref). Returns the table written to and where to go next.
// ctx.row is the id of the row the screen was opened for (scope "row"); ctx.screen is the screen id of the form.
export function submitForm(iface, ref, formData, ctx = {}) {
  const b = blockAt(iface.spec, ref);
  const h = helpers(iface);
  if (!b || b.type !== 'form') throw new Error('Not a form');
  if (!canWrite(iface.bindings[b.slot].access)) throw new Error('This interface only has read access to that table.');
  const cols = [];
  const vals = [];
  const screenId = String(ref).split('.')[0];
  let scope = null;
  if (b.scope) {
    scope = resolveScope(b, { iface, screenId, row: ctx.row ?? null });
    if (!scope || !scope.ok || scope.id == null) throw new Error(scope && scope.mode === 'open' ? 'Start one first.' : 'Open an item first.');
  }
  const fieldVal = (col) => { const v = formData.get(col); return v === null || v === undefined ? '' : String(v).trim(); };
  for (const f of b.fields) {
    const meta = h.meta(b.slot, f.col);
    if (meta.kind === 'ref') continue;
    if (f.when) { // hidden by `when`: not asked, not written (the column stays empty)
      const om = h.meta(b.slot, f.when.col);
      if (!whenHolds(f.when, fieldVal(f.when.col), om && om.kind)) continue;
    }
    if (meta.kind === 'boolean') { cols.push(h.C(b.slot, f.col)); vals.push(isTrue(String(formData.get(f.col) ?? '').trim()) ? 1 : 0); continue; }
    let v = String(formData.get(f.col) ?? '').trim();
    if (v === '') {
      if (f.optional !== true) throw new Error(`${f.label || colLabel(meta)} is required.`);
      cols.push(h.C(b.slot, f.col)); vals.push(null); // optional and left empty
      continue;
    }
    v = typedValue(v, meta, f, f.label || colLabel(meta));
    cols.push(h.C(b.slot, f.col));
    vals.push(v);
  }
  if (scope && scope.ref) { cols.push(h.C(b.slot, scope.ref)); vals.push(scope.id); }
  // 0.18.0 stamp: date or datetime columns left out of the fields are filled with now (a quick_add's only date column).
  for (const k of Array.isArray(b.stamp) ? b.stamp : []) {
    const m = h.meta(b.slot, k);
    if (!m || b.fields.some((f) => f.col === k) || cols.includes(h.C(b.slot, k))) continue;
    cols.push(h.C(b.slot, k)); vals.push(m.kind === 'date' ? ymdNow() : nowStamp());
  }
  // A form on a child flow starts the child (section 9): the start column is stamped now, unless the form asks for it.
  const need = needOf(iface.spec, b.slot);
  if (scope && scope.mode === 'open' && isChildFlow(need) && !b.fields.some((f) => f.col === need.flow.start)) { cols.push(h.C(b.slot, need.flow.start)); vals.push(nowStamp()); }
  const np = nextPosition(iface, b.slot, (k) => (scope && scope.ref === k ? scope.id : null));
  if (np && h.col(b.slot, np.key) && !cols.includes(h.C(b.slot, np.key))) { cols.push(h.C(b.slot, np.key)); vals.push(np.value); }
  run(`INSERT INTO ${h.T(b.slot)} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
  return { table: h.table(b.slot), then: b.then || null };
}

// Reorder: move one row of a reorderable list or collection (addressed like a row control: the list block ref, or the
// collection's address) to sit before or after another row of the same scope. Rewrites the positions of that scope to
// 1..n in one batch. Returns { table, moved } (moved false when nothing changed).
export function moveRow(iface, addr, rowId, where) {
  const hit = nodeAt(iface.spec, addr);
  const t = hit && reorderTargets(iface.spec).find((x) => x.node === hit.node);
  if (!t) throw new Error('That list can no longer be reordered.');
  const h = helpers(iface);
  const slot = t.slot;
  const b = writable(iface, slot);
  if (!b.columns[t.col] || (t.ref && !b.columns[t.ref])) throw new Error('That list can no longer be reordered.');
  if (!validId(rowId)) throw new Error('That row no longer exists.');
  const P = h.C(slot, t.col);
  const me = query(`SELECT rowid AS id${t.ref ? `, ${h.C(slot, t.ref)} AS r` : ''} FROM ${h.T(slot)} WHERE rowid = ?`, [Number(rowId)])[0];
  if (!me) throw new Error('That row no longer exists.');
  const conds = [];
  const params = [];
  if (t.ref) { if (me.r === null || me.r === undefined) conds.push(`${h.C(slot, t.ref)} IS NULL`); else { conds.push(`${h.C(slot, t.ref)} = ?`); params.push(me.r); } }
  const all = query(`SELECT rowid AS id, ${P} AS p FROM ${h.T(slot)} ${andWhere(conds)} ORDER BY ${orderBy(h, slot, t.col)}`, params);
  const next = moveIds(all.map((r) => r.id), rowId, { before: where && where.before, after: where && where.after });
  if (!next) {
    if (where && (where.before != null || where.after != null) && !all.some((r) => Number(r.id) === Number(where.before ?? where.after))) throw new Error('That row no longer exists.');
    return { table: b.table, moved: false };
  }
  const old = new Map(all.map((r) => [Number(r.id), r.p === null || r.p === undefined ? null : Number(r.p)]));
  const changes = positionPairs(next).filter((x) => old.get(x.id) !== x.position);
  batch((exec) => { for (const c of changes) exec(`UPDATE ${h.T(slot)} SET ${P} = ? WHERE rowid = ?`, [c.position, c.id]); });
  return { table: b.table, moved: true };
}

// ---- edit and delete rows (slice 3). Everything is addressed by slot and row id; SQL is parameterised. ----

const validId = (id) => Number.isInteger(Number(id)) && Number(id) > 0;
const slotLabel = (iface, slot) => { const n = needOf(iface.spec, slot); return (n && n.label) || slot; };

// The fields of the edit sheet: one per non-ref column of the slot, pre-filled. null when the row is gone.
export function editFields(iface, slot, id) {
  const h = helpers(iface);
  if (!validId(id)) return null;
  const row = query(`SELECT * FROM ${h.T(slot)} WHERE rowid = ?`, [Number(id)])[0];
  if (!row) return null;
  const fields = h.need(slot).columns.filter((c) => c.kind !== 'ref').map((c) => {
    const raw = row[iface.bindings[slot].columns[c.key]];
    let value = raw === null || raw === undefined ? '' : String(raw);
    if (c.kind === 'boolean') value = isTrue(raw) ? '1' : '0';
    else if (c.kind === 'date') value = value.slice(0, 10);
    else if (c.kind === 'datetime') value = value.replace(' ', 'T').slice(0, 16);
    else if (c.kind === 'duration') value = fmtDuration(raw);
    else if (c.kind === 'tags') value = tagsText(raw);
    else if (c.kind === 'time') value = fmtTime(raw);
    else if (c.kind === 'weekday') value = parseWeekday(raw) === null ? '' : String(parseWeekday(raw));
    // The first form field for this column on any screen decides how it is edited (options, control, min, max, step...).
    const ff = fieldSettings(iface.spec, slot, c.key);
    const d = fieldDesc(ff, c, true);
    return { ...d, label: ff && ff.label ? ff.label : c.label || colLabel(c), value, ...(c.kind === 'tags' ? { used: usedTags(h, slot, c.key) } : {}) };
  });
  return { slot, id: Number(id), table: h.table(slot), label: slotLabel(iface, slot), fields };
}

// Save the edit sheet: a parameterised UPDATE by id. Empty values become NULL.
export function updateRow(iface, slot, id, formData) {
  const h = helpers(iface);
  writable(iface, slot);
  const old = validId(id) ? query(`SELECT * FROM ${h.T(slot)} WHERE rowid = ?`, [Number(id)])[0] : null;
  if (!old) throw new Error('That row no longer exists.');
  const sets = [];
  const vals = [];
  for (const c of h.need(slot).columns) {
    if (c.kind === 'ref') continue;
    let v = String(formData.get(c.key) ?? '').trim();
    if (c.kind === 'boolean') v = isTrue(v) ? 1 : 0;
    else if (v === '') v = null;
    else if (c.kind === 'choice' && Array.isArray(c.options) && !c.options.includes(v)) {
      // A value that was already stored (before the options changed) can stay; anything new must be an option.
      if (!(old && String(old[iface.bindings[slot].columns[c.key]]) === v)) v = typedValue(v, c, null, c.label || colLabel(c));
    } else v = typedValue(v, c, fieldSettings(iface.spec, slot, c.key), c.label || colLabel(c));
    sets.push(`${h.C(slot, c.key)} = ?`);
    vals.push(v);
  }
  if (!sets.length) throw new Error('Nothing to change.');
  run(`UPDATE ${h.T(slot)} SET ${sets.join(', ')} WHERE rowid = ?`, [...vals, Number(id)]);
  return { table: h.table(slot) };
}

// ---- 0.15.0: the data-shaped pieces write through these ----

// A board with move: true: move one card to another option of its column (an UPDATE of that one column).
export function moveBoardCard(iface, addr, rowId, option) {
  const hit = nodeAt(iface.spec, addr);
  const n = hit && hit.node;
  if (!n || n.type !== 'board' || n.move !== true) throw new Error('That board can no longer move cards.');
  const h = helpers(iface);
  const b = writable(iface, n.slot);
  const meta = h.meta(n.slot, n.col);
  if (!meta || !Array.isArray(meta.options) || !meta.options.includes(option)) throw new Error('That column is no longer on the board.');
  if (!validId(rowId)) throw new Error('That card no longer exists.');
  const cur = query(`SELECT ${h.C(n.slot, n.col)} AS v FROM ${h.T(n.slot)} WHERE rowid = ?`, [Number(rowId)])[0];
  if (!cur) throw new Error('That card no longer exists.');
  if (cur.v === option) return { table: b.table, moved: false };
  run(`UPDATE ${h.T(n.slot)} SET ${h.C(n.slot, n.col)} = ? WHERE rowid = ?`, [option, Number(rowId)]);
  return { table: b.table, moved: true };
}

// A tap on a matrix cell with add: "toggle". An empty cell gets a row with just its x and y; a filled one returns the
// ids of its rows for the app to delete (with the usual Undo). -> { op: 'added', table } | { op: 'remove', slot, ids, label }
export function matrixTap(iface, addr, xi, yi, ctx = {}) {
  const c = matrixCell(iface, addr, xi, yi, { iface, filters: ctx.filters || {}, now: ctx.now || null, screenId: ctx.screenId });
  if (c.node.add !== 'toggle') throw new Error('That table does not toggle rows.');
  const h = helpers(iface);
  const b = writable(iface, c.slot);
  const conds = [axisCond(h, c.slot, c.xa, c.xi), axisCond(h, c.slot, c.ya, c.yi)];
  const ids = query(`SELECT rowid AS id FROM ${h.T(c.slot)} WHERE ${conds.map((x) => x.sql).join(' AND ')} ORDER BY rowid`, conds.flatMap((x) => x.params)).map((r) => Number(r.id));
  if (ids.length) return { op: 'remove', slot: c.slot, ids, label: c.label };
  const vals = new Map();
  for (const [k, v] of Object.entries(c.fixed)) vals.set(k, typedValue(String(v), h.meta(c.slot, k), null, k));
  insertRow(h, c.slot, vals, iface);
  return { op: 'added', table: b.table, label: c.label };
}

// The fields of the "add" sheet a matrix cell or a calendar day opens: every column of the slot except the ones the tap fixed.
export function addRowFields(iface, slot, fixed = {}) {
  const h = helpers(iface);
  const fields = h.need(slot).columns.filter((c) => c.kind !== 'ref' && !(c.key in fixed)).map((c) => {
    const ff = fieldSettings(iface.spec, slot, c.key);
    const d = fieldDesc(ff, c, true);
    return { ...d, label: ff && ff.label ? ff.label : c.label || colLabel(c), value: c.kind === 'boolean' ? '0' : '', ...(c.kind === 'tags' ? { used: usedTags(h, slot, c.key) } : {}) };
  });
  return { slot, label: slotLabel(iface, slot), table: h.table(slot), fields };
}
// Save the add sheet: one INSERT. The fixed values and the typed ones go through the same checks as a form.
export function addRowFromSheet(iface, slot, formData, fixed = {}) {
  const h = helpers(iface);
  writable(iface, slot);
  const vals = new Map();
  for (const c of h.need(slot).columns) {
    if (c.kind === 'ref') continue;
    const fixedHere = c.key in fixed;
    const v = fixedHere ? String(fixed[c.key]) : String(formData.get(c.key) ?? '').trim();
    if (c.kind === 'boolean') { vals.set(c.key, isTrue(v) ? 1 : 0); continue; }
    if (v === '') continue;
    vals.set(c.key, typedValue(v, c, fixedHere ? null : fieldSettings(iface.spec, slot, c.key), c.label || colLabel(c)));
  }
  insertRow(h, slot, vals, iface);
  return { table: h.table(slot) };
}

// Deleting lives in js/rows.js (deleteImpact, deleteRows, restoreRows).
