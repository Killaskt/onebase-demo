// RN-6: the view model. Turns a block (or a toolkit node) plus the database into a plain, JSON-serializable description
// of WHAT to show: rows, labels, formatted values, numbers, chart points, and actions as { act, args } descriptors.
// Never HTML. The web renderer (js/render.js, js/render-toolkit.js) draws these models as HTML strings, byte for byte as
// before; the phone draws the same models as React Native views, so both platforms show the same data.
//
// Browser-free: no window, document, localStorage or navigator. It reads the database through ./db.js (on the phone the
// loader swaps that for mobile/src/db.js) and the formatting and condition helpers that stay in ./render.js.
//
// Blocks covered: form, stats, filter, search, chart, list, button. Toolkit nodes covered: stack, row, grid, scroller,
// section, text, number, badge, icon, ring, divider, spacer. Anything else (pager, insight, matrix, board, calendar,
// heatmap, sparkline, backlinks, collection, card, calculator, timer, progress, action, note) comes back from
// blockModel / nodeModel as { type, ref, unsupported: true } and stays on its old web path. See docs/app-like-interfaces.md
// ("Render model") for the shape of every model.
import { query } from './db.js';
import { screenById, homeScreenId, canWrite, fmtDuration, DATE_KINDS } from './spec.js';
import { fmt, fmtDate, nowIso, calcFormat, helpers, extraConds, scopeCond, andWhere, evalCalc, describeRule, listRows, resolveScope, startLabel, colLabel, fieldDesc, filterPeriods, filterSel, periodLabel } from './render.js';
import { resolveValue, percentChangeText } from './values.js';
import { allTags, parseTags } from './tags.js';
import { SPACE_STEPS, TONES, ROLES, SURFACES, ALIGNS, JUSTIFY, GRID_ASPECTS, NUMBER_SIZES, ICON_SIZES, RING_SIZES, SPACER_SIZES, isToolkitType, plainEmpty } from './toolkit.js';

const pick = (v, list, dflt = null) => (list.includes(v) ? v : dflt);
const isBlank = (v) => v === null || v === undefined || v === '';
const cleanNum = (n) => Math.round(Number(n) * 1e6) / 1e6;
const writableSlot = (iface, slot) => !!iface.bindings[slot] && canWrite(iface.bindings[slot].access);
const actionOf = (act, args = {}) => ({ act, args });

// ---- shared pure helpers (the web's render-toolkit.js re-exports these) ----

// The shared attributes every container and element can carry, cleaned to the allowed names. Defaults stay in (the
// renderer decides what a default looks like).
export function sharedOf(n) {
  const out = {};
  const put = (k, v) => { if (v) out[k] = v; };
  put('gap', pick(n.gap, SPACE_STEPS)); put('pad', pick(n.pad, SPACE_STEPS)); put('surface', pick(n.surface, SURFACES));
  put('tone', pick(n.tone, TONES)); put('align', pick(n.align, ALIGNS));
  return out;
}

// A ring's geometry from a value and a goal (numbers or null). pct is how much of the circle is drawn (0 to 100); over is
// true past the goal (drawn full, in the warn tone). No goal (or 0) draws an empty ring.
export function ringGeometry(value, goal) {
  const v = Number.isFinite(Number(value)) && !isBlank(value) ? Number(value) : 0;
  const g = Number.isFinite(Number(goal)) && !isBlank(goal) ? Number(goal) : 0;
  if (!(g > 0)) return { pct: 0, over: false, met: false, value: v, goal: g };
  const ratio = Math.max(0, v) / g;
  return { pct: Math.min(100, ratio * 100), over: v > g, met: v >= g, value: v, goal: g };
}
// A trend (percent change; better "down" makes a fall good, for spending or weight) as { dir: up|down|flat, tone: good|bad|muted, arrow, text }; null when there is no change to show.
export function trendView(raw, better = 'up') {
  if (isBlank(raw) || !Number.isFinite(Number(raw))) return null;
  const r = Math.round(Number(raw));
  const dir = r > 0 ? 'up' : r < 0 ? 'down' : 'flat';
  return { dir, tone: dir === 'flat' ? 'muted' : (dir === 'up') === (better !== 'down') ? 'good' : 'bad', arrow: dir === 'up' ? '▲' : dir === 'down' ? '▼' : '▬', text: percentChangeText(raw) };
}
// Text with line breaks as paragraphs: blank lines split paragraphs, single line breaks stay as "\n" inside one.
export function paragraphsOf(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}
// "1 days" -> "1 day": a plural unit word drops its s for exactly one. Only plain count words, so "kg" or "min" stay as they are.
const SINGULAR_UNITS = { days: 'day', weeks: 'week', hours: 'hour', months: 'month', years: 'year', reps: 'rep', sets: 'set', cups: 'cup', items: 'item', times: 'time', steps: 'step', meals: 'meal', glasses: 'glass', pages: 'page', books: 'book', plants: 'plant' };
export const unitFor = (unit, raw) => {
  if (typeof unit !== 'string') return unit;
  const n = Math.abs(Number(raw));
  return n === 1 && SINGULAR_UNITS[unit.trim().toLowerCase()] ? unit.replace(/^(\s*)(\S+)/, (m, sp, w) => sp + (w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase() ? SINGULAR_UNITS[w.toLowerCase()][0].toUpperCase() + SINGULAR_UNITS[w.toLowerCase()].slice(1) : SINGULAR_UNITS[w.toLowerCase()])) : unit;
};

// ---- values inside toolkit nodes. env = { h, ctx, rc, cache, whenOk, child, action } (see modelEnv) ----
const valueOf = (v, env) => resolveValue(v, env.h, env.rc, env.ctx, env.cache);
// "Hello $row.name, it is $now": every token replaced by its text ("" when empty). Plain text and any other "$" stay.
export function fillTokens(text, env) {
  return String(text).replace(/\$(row\.[A-Za-z_][A-Za-z0-9_]*|now\b|group\b)/g, (tok) => {
    if (tok === '$group') { const g = env.ctx && env.ctx.group; return g && !isBlank(g.value) ? String(g.value) : ''; }
    return valueOf(tok, env).text;
  });
}
// The text of a figure for a number element: its own `format` wins, else the value's column (currency, duration ...).
function figureText(res, format) {
  if (isBlank(res.raw)) return '';
  const n = Number(res.raw);
  if (format && Number.isFinite(n)) {
    if (format === 'duration') return fmtDuration(n);
    return calcFormat(format === 'percent' && res.meta && res.meta.fraction ? n * 100 : n, format); // a ratio is a fraction
  }
  return res.text;
}

// What tapping a node does: open the app that fills a slot, or (inside a template row) open a screen for the row.
export function openAction(n, env) {
  const row = env.rc && env.rc[env.rc.length - 1];
  if (n.open && typeof n.open === 'object' && !Array.isArray(n.open) && typeof n.open.app === 'string') return actionOf('open-app', { slot: n.open.app });
  if (typeof n.open !== 'string' || !row) return null;
  return actionOf('open-row', { to: n.open, row: row.id });
}

// ---- toolkit elements ----
export function textModel(n, env) {
  const paragraphs = paragraphsOf(fillTokens(n.text, env));
  if (!paragraphs.length) return null;
  return { type: 'text', shared: sharedOf(n), role: pick(n.role, ROLES, 'body'), paragraphs };
}

// number: `value` is the figure's text (null when a phrase has no figure), `unit` its unit, `trend` the change, `aria` the spoken text.
export function numberModel(n, env) {
  const res = valueOf(n.value, env);
  const phrase = !!(res.meta && res.meta.phrase && !n.format);
  const text = phrase ? res.meta.big : figureText(res, n.format);
  const unit = phrase ? res.meta.cap : unitFor(n.unit, res.raw);
  const t = n.trend != null ? trendView(valueOf(n.trend, env).raw, n.better) : null;
  const trend = t ? { ...t, aria: `${t.dir === 'up' ? 'Up' : t.dir === 'down' ? 'Down' : 'Unchanged'} ${t.text}` } : null;
  return {
    type: 'number', shared: sharedOf(n), size: pick(n.size, NUMBER_SIZES, 'md'), label: n.label || '',
    value: phrase && !text ? null : (text || '—'), unit: unit || '', unitIsCaption: phrase,
    phrase: phrase ? { late: !!res.meta.late } : null, trend,
    chars: [...String(text || '')].length,
    aria: `${n.label ? `${n.label}: ` : ''}${phrase ? res.text : `${text || 'no value'}${unit ? ` ${unit}` : ''}`}`,
  };
}

// badge: one chip, or (a tags column) one chip per tag.
export function badgeModel(n, env) {
  let items = [];
  if (n.text != null) items = [fillTokens(n.text, env)];
  else {
    const res = valueOf(n.value, env);
    if (res.meta && res.meta.kind === 'tags') items = parseTags(res.raw);
    else if (!isBlank(res.raw)) items = [res.text];
  }
  items = items.map((s) => String(s).trim()).filter(Boolean);
  return items.length ? { type: 'badge', shared: sharedOf(n), items } : null;
}
export const iconModel = (n) => ({ type: 'icon', shared: sharedOf(n), size: pick(n.size, ICON_SIZES, 'md'), emoji: n.emoji });
export const dividerModel = (n) => ({ type: 'divider', shared: sharedOf(n) });
export const spacerModel = (n) => ({ type: 'spacer', shared: sharedOf(n), size: pick(n.size, SPACER_SIZES, 'md') });

// ring: pct is the share of the circle drawn (0 to 100), state is part | met | over, `value` the text in the middle.
export function ringModel(n, env) {
  const vr = valueOf(n.value, env);
  const gr = typeof n.goal === 'number' ? { raw: n.goal, text: calcFormat(n.goal, null), meta: null } : valueOf(n.goal, env);
  const g = ringGeometry(vr.raw, gr.raw);
  const vText = isBlank(vr.raw) ? '0' : vr.text;
  const cr = n.center != null ? valueOf(n.center, env) : null; // the middle can show another figure (what is left)
  const cText = cr ? (isBlank(cr.raw) ? '0' : cr.text) : vText;
  const gText = g.goal > 0 ? (gr.text || String(cleanNum(g.goal))) : '';
  const pct = Math.round(g.pct);
  const aria = g.goal > 0
    ? `${n.label ? `${n.label}: ` : ''}${cr ? `${cText}${n.unit ? ` ${n.unit}` : ''} (${vText} of ${gText})` : `${vText} of ${gText}${n.unit ? ` ${n.unit}` : ''}`}, ${g.over ? 'over the goal' : `${pct}%`}`
    : `${n.label ? `${n.label}: ` : ''}${vText}, no goal set`;
  return {
    type: 'ring', shared: sharedOf(n), size: pick(n.size, RING_SIZES, 'md'), state: g.over ? 'over' : g.met ? 'met' : 'part',
    pct: cleanNum(g.pct), value: cText, unit: n.unit || '', label: n.label || '', long: [...cText].length > 5, aria,
  };
}

// ---- toolkit containers ----
// `drawChild(node, addr)` makes the content of one child: the web passes a function that returns HTML, modelEnv one that
// returns a model. A child with no content (a falsy result) is left out. `cell` is how a row or grid places a child.
function cellOf(c, parent) {
  if (!c || typeof c !== 'object') return null;
  if (parent === 'row' && c.width != null) return { kind: 'width', width: c.width === 'fit' ? 'fit' : Math.min(4, Math.max(1, Number(c.width) || 1)), stack: c.type === 'stack' && c.width !== 'fit' };
  if (parent === 'grid' && c.span != null && Number(c.span) > 1) return { kind: 'span', span: Math.min(4, Math.max(1, Number(c.span))) };
  return null;
}
function childrenOf(n, addr, drawChild) {
  const kids = [];
  (Array.isArray(n.children) ? n.children : []).forEach((c, i) => {
    const content = drawChild(c, `${addr}/${i}`);
    if (content) kids.push({ addr: `${addr}/${i}`, cell: cellOf(c, n.type), content });
  });
  return kids;
}

// stack, row, scroller and grid. children is [{ addr, cell, content }]; empty is the text to show when there are no children.
export function containerModel(n, addr, drawChild) {
  const children = childrenOf(n, addr, drawChild);
  const m = { type: n.type, ref: addr, shared: sharedOf(n), children, empty: n.empty ? plainEmpty(n.empty, false) : null };
  if (n.type === 'row') { m.justify = pick(n.justify, JUSTIFY); m.wrap = n.wrap === true; }
  if (n.type === 'grid') { m.columns = Math.min(4, Math.max(2, Number(n.columns) || 2)); const asp = pick(n.aspect, GRID_ASPECTS); m.aspect = asp && asp !== 'auto' ? asp : null; }
  return m;
}

// section: a titled group. `action` is what drawAction makes of the section's button (null when it has none).
export function sectionModel(n, addr, drawChild, drawAction, env) {
  const children = childrenOf(n, addr, drawChild);
  const empty = n.empty ? plainEmpty(n.empty, false) : null;
  if (!children.length && !empty) return null;
  const action = n.action && drawAction ? drawAction(n.action, `${addr}/a`) : null;
  return {
    type: 'section', ref: addr, shared: sharedOf(n), title: n.title, subtitle: n.subtitle || '', collapsible: n.collapsible === true,
    open: !(env && env.ctx && env.ctx.closed && env.ctx.closed.has(addr)), action: action || null, children, empty,
  };
}

// A button node as a descriptor: navigate to a screen, or start or finish a flow.
export function buttonModel(b, ref) {
  return {
    type: 'button', ref, label: b.label, style: b.style || 'primary',
    action: b.action ? actionOf(`flow-${b.action}`, { slot: b.slot }) : actionOf('go', { to: b.to }),
  };
}

// ---- stats ----
export function statsModel(b, ref, h, ctx) {
  const cond = scopeCond(b, h, ctx);
  const conds = [...(cond ? [cond] : []), ...extraConds(b, h, ctx)];
  const calcCache = new Map();
  const items = b.items.map((it) => {
    if (it.calc !== undefined) {
      const r = evalCalc(it, h, [], ctx, calcCache);
      return { label: it.label || String(it.calc).replace('_', ' '), value: r && r.text !== '' ? r.text : '—' };
    }
    const expr = it.agg === 'count' ? 'COUNT(*)' : `${it.agg.toUpperCase()}(${h.C(b.slot, it.col)})`;
    const v = query(`SELECT ${expr} AS v FROM ${h.T(b.slot)} ${andWhere(conds.map((c) => c.sql))}`, conds.flatMap((c) => c.params))[0].v;
    const meta = it.agg === 'count' ? { kind: 'number' } : h.meta(b.slot, it.col);
    return { label: it.label || it.agg, value: fmt(v, meta, { decimals: it.agg === 'avg' }) };
  });
  return { type: 'stats', ref, title: b.title || '', items };
}

// ---- chart ----
// A line: points [{ x, y, xLabel, yLabel }] (y a number), maxIndex the highest point. A bar chart: bars [{ label, value,
// valueLabel, pct }] (pct 2 to 100, the bar's width). kind "goal" (a goal line or projection) carries the raw rows for
// the web's old drawing; the phone shows it as a line until it has its own.
function lineModel(rows, yMeta) {
  const points = rows.map((r) => ({ x: r.x, y: Number(r.y), xLabel: fmtDate(r.x), yLabel: fmt(Number(r.y), yMeta) }));
  const ys = points.map((p) => p.y);
  return { kind: 'line', points, maxIndex: ys.indexOf(Math.max(...ys)) };
}
function barsModel(rows, yMeta, xIsDate) {
  const max = Math.max(...rows.map((r) => Number(r.v)), 0) || 1;
  const bars = rows.map((r) => ({
    label: xIsDate ? fmtDate(r.g) : r.g ?? '—', value: Number(r.v),
    valueLabel: fmt(r.v, yMeta, { decimals: !Number.isInteger(Number(r.v)) }),
    pct: Number(Math.max(2, (Number(r.v) / max) * 100).toFixed(1)),
  }));
  return { kind: 'bar', bars };
}
function chartBody(b, h, ctx) {
  const t = h.T(b.slot);
  const extra = extraConds(b, h, ctx);
  const xp = extra.flatMap((c) => c.params);
  const x = h.C(b.slot, b.x);
  const xMeta = h.meta(b.slot, b.x);
  const yMeta = b.y ? h.meta(b.slot, b.y) : { kind: 'number' };
  if (b.groupBy) {
    const g = b.groupBy === 'month' ? `substr(${x}, 1, 7)` : x;
    const agg = b.agg === 'count' ? 'COUNT(*)' : `${b.agg.toUpperCase()}(${h.C(b.slot, b.y)})`;
    const order = b.groupBy === 'month' ? '1 ASC' : '2 DESC';
    const rows = query(`SELECT ${g} AS g, ${agg} AS v FROM ${t} ${andWhere(extra.map((c) => c.sql))} GROUP BY 1 ORDER BY ${order} LIMIT 12`, xp);
    const meta = b.agg === 'count' ? { kind: 'number' } : yMeta;
    if (!rows.length) return { kind: 'empty' };
    return b.kind === 'line' && rows.length > 1 ? lineModel(rows.map((r) => ({ x: r.g, y: r.v })), meta) : barsModel(rows, meta, b.groupBy === 'month');
  }
  let rows = query(`SELECT ${x} AS x, ${h.C(b.slot, b.y)} AS y FROM ${t} WHERE ${x} IS NOT NULL AND ${h.C(b.slot, b.y)} IS NOT NULL${extra.map((c) => ` AND ${c.sql}`).join('')} ORDER BY ${x} ASC, rowid ASC`, xp);
  rows = rows.slice(-(b.limit || 30));
  if (!rows.length) return { kind: 'empty' };
  if (b.kind === 'bar') return barsModel(rows.slice(-12).map((r) => ({ g: r.x, v: r.y })), yMeta, DATE_KINDS.includes(xMeta.kind));
  if (b.goal != null || b.projection === true) return { ...lineModel(rows, yMeta), kind: 'goal', rows };
  return lineModel(rows, yMeta);
}
export function chartModel(b, ref, h, ctx) {
  const body = chartBody(b, h, ctx);
  const m = { type: 'chart', ref, title: b.title || '', ...body };
  if (body.kind === 'empty') m.emptyText = 'No data yet.';
  return m;
}

// ---- list ----
// rows: [{ id, title, subtitle, subtitleClamp, value, rank, label, open, edit }]. open and edit are { act, args } or null.
export function listModel(b, ref, iface, h, ctx) {
  const keys = [...new Set([b.cols.title, b.cols.subtitle, b.cols.value].filter(Boolean))];
  const { rows, extra } = listRows(b, h, ctx, keys);
  const m = (k) => h.meta(b.slot, k);
  const items = rows.map((r, n) => {
    const titleText = b.cols.title ? fmt(r[b.cols.title], m(b.cols.title)) : '';
    const hasSub = b.cols.subtitle && r[b.cols.subtitle] != null && r[b.cols.subtitle] !== '';
    const subMeta = hasSub ? m(b.cols.subtitle) : null;
    const clamp = !!(subMeta && subMeta.kind === 'longtext'); // a long text is a one-line preview
    const subText = hasSub ? fmt(r[b.cols.subtitle], subMeta) : null;
    return {
      id: r._rid, title: titleText,
      subtitle: hasSub ? (clamp ? String(subText).replace(/\s+/g, ' ').trim().slice(0, 200) : subText) : null, subtitleClamp: clamp,
      value: b.cols.value ? fmt(r[b.cols.value], m(b.cols.value)) : null,
      rank: b.rule ? n + 1 : null,
      label: String(titleText ?? '').replace(/\s+/g, ' ').trim(),
      open: b.open ? actionOf('open-row', { to: b.open, row: r._rid }) : null,
      edit: b.edit ? actionOf('edit-row', { block: ref, row: r._rid }) : null,
    };
  });
  return {
    type: 'list', ref, title: b.title || '', rows: items,
    empty: extra.searching ? 'No matches.' : plainEmpty(null, writableSlot(iface, b.slot)),
    reorder: typeof b.reorder === 'string' && writableSlot(iface, b.slot),
    rule: b.rule ? { text: describeRule(b, iface), action: actionOf('edit-rule', { block: ref }) } : null,
    share: b.share && iface.bindings[b.slot] ? actionOf('list-share', { block: ref }) : null,
  };
}

// ---- filter and search ----
const optionOf = (ref, value, label, on) => ({ value, label, on, action: actionOf('filter-set', { block: ref, value }) });
// A date column filters by period (a segmented control); any other column by value (chips, "All" first).
export function filterModel(b, ref, h, ctx) {
  const meta = h.meta(b.slot, b.col);
  if (DATE_KINDS.includes(meta.kind)) {
    const period = filterSel(b, ref, ctx, true);
    return { type: 'filter', ref, kind: 'period', label: colLabel(meta), ariaLabel: `Time range: ${colLabel(meta)}`, options: filterPeriods(b).map((p) => optionOf(ref, p, periodLabel(p), p === period)) };
  }
  const sel = filterSel(b, ref, ctx, false);
  // A tags column: one chip per tag used, most used first, not one per distinct cell.
  const vals = meta.kind === 'tags'
    ? allTags(query(`SELECT ${h.C(b.slot, b.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, b.col)} IS NOT NULL AND ${h.C(b.slot, b.col)} <> ''`), 'v').slice(0, 30)
    : query(`SELECT DISTINCT ${h.C(b.slot, b.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, b.col)} IS NOT NULL AND ${h.C(b.slot, b.col)} <> '' ORDER BY 1 LIMIT 30`).map((r) => String(r.v));
  if (sel !== null && !vals.includes(sel)) vals.push(sel);
  return {
    type: 'filter', ref, kind: 'value', label: colLabel(meta), ariaLabel: `Filter: ${colLabel(meta)}`, tall: meta.kind === 'tags',
    options: [optionOf(ref, '', 'All', sel === null), ...vals.map((v) => optionOf(ref, v, v, v === sel))],
  };
}
export function searchModel(b, ref, h, ctx) {
  const text = ctx.filters && typeof ctx.filters[ref] === 'string' ? ctx.filters[ref] : '';
  const labels = (b.cols || []).map((k) => { const m = h.meta(b.slot, k); return m ? colLabel(m).toLowerCase() : k; });
  const placeholder = b.placeholder || 'Search';
  return { type: 'search', ref, text, placeholder, ariaLabel: b.placeholder ? placeholder : `Search ${labels.join(', ')}`, cols: b.cols || [], clear: actionOf('search-clear', { block: ref }) };
}

// ---- form ----
// The note that replaces a form scoped to an open item or a selected row when there is none (null when the form shows).
export function formScopeNote(b, ctx) {
  if (!b.scope) return null;
  const r = resolveScope(b, ctx);
  if (r && r.ok && r.id != null) return null;
  if (r && r.ok && r.mode === 'open') { const label = startLabel(ctx.iface, r.parent); return label ? `Start one first: tap "${label}".` : 'Start one first.'; }
  return 'Open an item first.';
}
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// The value a field starts with. `prev` is the newest row's value for a log sheet (a form that logs into an open flow), else ''.
export function fieldStartValue(f, meta, logSheet, prev) {
  const hasDflt = meta.default !== undefined && meta.default !== null && meta.default !== '';
  if (meta.kind === 'boolean') return hasDflt && (meta.default === true || meta.default === 1 || meta.default === '1') ? '1' : '0';
  if (meta.kind === 'choice') {
    const p = logSheet ? prev : '';
    if (meta.options.includes(p)) return p;
    if (hasDflt && meta.options.includes(meta.default)) return String(meta.default);
    return f.optional === true ? '' : String(meta.options[0]);
  }
  if (meta.kind === 'duration') return logSheet && prev !== '' ? fmtDuration(prev) : '';
  if (Array.isArray(f.options) && f.options.length) return String(f.options[0]);
  if (meta.kind === 'date') return todayYmd();
  if (meta.kind === 'datetime') return nowIso();
  if (meta.kind === 'number') return logSheet && prev !== '' && Number.isFinite(Number(prev)) ? prev : '';
  if (logSheet && prev !== '') return prev;
  return hasDflt && meta.kind === 'text' ? String(meta.default) : '';
}
// The values already used in a free-text column (up to 30), for a field with `suggest`.
export function fieldSuggestions(h, slot, col) {
  return query(`SELECT DISTINCT ${h.C(slot, col)} AS v FROM ${h.T(slot)} WHERE ${h.C(slot, col)} IS NOT NULL ORDER BY 1 LIMIT 30`).map((r) => r.v);
}
function formField(f, b, h, logSheet, last) {
  const meta = h.meta(b.slot, f.col);
  const d = fieldDesc(f, meta);
  const prevRaw = last ? last[h.col(b.slot, f.col)] : null;
  const prev = prevRaw === null || prevRaw === undefined ? '' : String(prevRaw);
  const free = !d.options && meta.kind === 'text'; // the only kind drawn as a free text box
  return {
    col: f.col, label: d.label, kind: d.kind, whole: d.whole, required: !d.optional, optional: d.optional,
    options: d.options, control: d.control, min: d.min ?? null, max: d.max ?? null, step: d.step ?? null, placeholder: d.placeholder || '',
    value: fieldStartValue(f, meta, logSheet, prev),
    suggestions: f.suggest === true && free ? fieldSuggestions(h, b.slot, f.col) : [],
    when: f.when ? { col: f.when.col, op: f.when.op, value: f.when.value ?? null } : null,
  };
}
// The form as data: its fields (with starting values and suggestions), the submit text, and its action. A form that is
// not available right now has `blocked` (a note) and no fields.
export function formModel(b, ref, h, ctx, lastRowFor) {
  const blocked = formScopeNote(b, ctx);
  const m = { type: 'form', ref, title: b.title || '', submit: b.submit || 'Save', logSheet: b.scope === 'open', blocked, fields: [], stamp: b.stamp || [], action: actionOf('submit-form', { block: ref }) };
  if (blocked) return m;
  const need = ctx.iface && ctx.iface.spec.needs.find((n) => n.slot === b.slot);
  const addsChildFlow = !!(need && need.flow && !need.flow.screen);
  const last = m.logSheet && !addsChildFlow && lastRowFor ? lastRowFor(b, h) : null;
  m.fields = b.fields.filter((f) => h.meta(b.slot, f.col).kind !== 'ref').map((f) => formField(f, b, h, m.logSheet, last));
  return m;
}
// The newest row of the form's table, for pre-filling a log sheet.
export function lastRow(b, h) {
  try { return query(`SELECT * FROM ${h.T(b.slot)} ORDER BY rowid DESC LIMIT 1`)[0] || null; } catch { return null; }
}

// ---- dispatch ----
const unsupported = (n, ref) => ({ type: n && n.type, ref, unsupported: true });
const BLOCK_ERROR = (n, ref) => ({ type: n && n.type, ref, error: "This block can't reach its table. Check the bindings in the menu." });

// A leaf block (not a toolkit node) as a model. Types without a model come back { unsupported: true }.
export function blockModel(b, ref, iface, ctx) {
  if (!b || typeof b !== 'object') return null;
  try {
    const h = helpers(iface);
    switch (b.type) {
      case 'form': return formModel(b, ref, h, ctx, lastRow);
      case 'stats': return statsModel(b, ref, h, ctx);
      case 'filter': return filterModel(b, ref, h, ctx);
      case 'search': return searchModel(b, ref, h, ctx);
      case 'chart': return chartModel(b, ref, h, ctx);
      case 'list': return listModel(b, ref, iface, h, ctx);
      case 'button': return buttonModel(b, ref);
      default: return unsupported(b, ref);
    }
  } catch { return BLOCK_ERROR(b, ref); }
}
// A toolkit node as a model (null when it draws nothing). env.child draws children, env.action a section's button.
export function nodeModel(n, addr, env) {
  if (!n || typeof n !== 'object') return null;
  if (n.when && !env.whenOk(n.when)) return null;
  let m;
  switch (n.type) {
    case 'stack': case 'row': case 'grid': case 'scroller': { m = containerModel(n, addr, env.child); if (!m.children.length && !m.empty) m = null; break; }
    case 'section': m = sectionModel(n, addr, env.child, env.action, env); break;
    case 'text': m = textModel(n, env); break;
    case 'number': m = numberModel(n, env); break;
    case 'badge': m = badgeModel(n, env); break;
    case 'icon': m = iconModel(n); break;
    case 'ring': m = ringModel(n, env); break;
    case 'divider': m = dividerModel(n); break;
    case 'spacer': m = spacerModel(n); break;
    default: return unsupported(n, addr);
  }
  if (!m) return null;
  m.ref = addr;
  const open = openAction(n, env);
  if (open) m.open = open;
  return m;
}

// The env a screen-level node is drawn with, producing models: no enclosing row, children are screen nodes again.
export function modelEnv(iface, ctx, h = helpers(iface)) {
  const cache = new Map();
  const env = {
    h, ctx, rc: [], cache, whenOk: () => true,
    child: (c, addr) => (c && typeof c === 'object' ? (isToolkitType(c.type) ? nodeModel(c, addr, env) : blockModel(c, addr, iface, ctx)) : null),
    action: (n) => (n && n.type === 'button' ? buttonModel(n, null) : unsupported(n, null)),
  };
  return env;
}

// One screen: { id, title, header, hero, blocks: [model] } with every model carrying its ref ("home.2", "home.3/1").
// opts as for renderScreenParts: filters (view state by ref), now, closed, row.
export function screenModel(iface, screenId, opts = {}) {
  const screen = screenById(iface.spec, screenId) || screenById(iface.spec, homeScreenId(iface.spec));
  const ctx = { iface, screenId: screen.id, row: opts.row ?? null, filters: opts.filters || {}, now: opts.now || null, calc: opts.calc || null, closed: opts.closed || null };
  const env = modelEnv(iface, ctx);
  const draw = (b, ref) => env.child(b, ref);
  const heroNode = screen.header === 'hero' && screen.hero && typeof screen.hero === 'object' ? screen.hero : null;
  return {
    id: screen.id, title: screen.title || '', header: screen.header || null,
    hero: heroNode ? nodeModel(heroNode, `${screen.id}.hero`, env) : null,
    blocks: (screen.blocks || []).map((b, i) => draw(b, `${screen.id}.${i}`)).filter(Boolean),
  };
}
