// Toolkit v2 (0.14.0) value sources: resolving a VALUE to { raw, text, meta } for the renderer.
// A VALUE is a literal (number or text), a "$row.col" token (inside a template), one of today's calc objects
// (js/render.js evalCalc, unchanged), a table aggregate {agg, of, col?, where?, range?, scope?} or a trend
// {calc: "trend", agg, of, col?, period, date?, where?}. Validation lives in js/toolkit.js (re-exported here).
// SQL is always parameterised; identifiers go through h.C / h.T (qi). Every aggregate and trend is one query,
// cached per render in `cache` (the Map the renderer passes down, the same one calcs use).
import { evalCalc, calcFmt, fmt, fmtDate, calcFormat, extraConds, scopeCond, whereCond, currentNow, cq, andWhere, periodBounds, fmtDateTime, nowIso } from './render.js';
import { isAggValue, isTrendValue, isDerivedValue, trendDateCol } from './toolkit.js';
import { ratio as ratioOf, left as leftOf, nextDue, daysLeft, daysSince, project, dayNumber } from './derived.js';
import { ymd } from './data-shapes.js';

export { checkValue, isAggValue, isTrendValue, isDerivedValue, isToolkitValue, textTokens } from './toolkit.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isBlank = (v) => v === null || v === undefined || v === '';
const cleanNum = (n) => Math.round(Number(n) * 1e6) / 1e6;
const NONE = Object.freeze({ raw: null, text: '', meta: null });

// What kind of figure a calc gives (for formatting by the element that shows it).
export function calcMeta(c, h) {
  if (['sum', 'avg', 'min', 'max', 'latest'].includes(c.calc)) return (c.of && c.col && h.meta(c.of, c.col)) || null;
  if (c.calc === 'elapsed') return { kind: 'duration' };
  if (c.calc === 'trend') return { kind: 'number', format: 'percent' };
  if (c.calc === 'next_due') return { kind: 'date' };
  return { kind: 'number' };
}

// A percent change as text: "+12%", "-5%", "0%". '' for null.
export function percentChangeText(raw) {
  if (raw === null || raw === undefined || !Number.isFinite(Number(raw))) return '';
  const r = Math.round(Number(raw));
  return `${r > 0 ? '+' : ''}${r === 0 ? 0 : r}%`;
}

// The previous period's inclusive day bounds: the week before this one (Monday to Sunday), or last calendar month.
export function previousPeriodBounds(period, now = currentNow()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (period === 'week') return periodBounds('week', new Date(y, m, d - 7));
  if (period === 'month') return periodBounds('month', new Date(y, m - 1, 1));
  return null;
}

// The change in percent of this period's agg against the previous period's:
// (this - previous) / |previous| * 100; null when previous is 0 or has no rows (or this period gives no value).
// count and sum of an empty period are 0. Returns { raw, text, current, previous }. One query, cached.
export function trendValue(c, h, ctx, cache = new Map()) {
  const key = `trend:${JSON.stringify(c)}`;
  if (cache.has(key)) return cache.get(key);
  const now = ctx.now || currentNow();
  const cur = periodBounds(c.period, now);
  const prev = previousPeriodBounds(c.period, now);
  const dk = trendDateCol(c, h.need(c.of).columns);
  let out = { raw: null, text: '', current: null, previous: null };
  if (cur && prev && dk) {
    const d = `substr(${h.C(c.of, dk)}, 1, 10)`;
    const inCur = `(${d} >= ? AND ${d} <= ?)`;
    const inPrev = `(${d} >= ? AND ${d} <= ?)`;
    const val = c.agg === 'count' ? '1' : h.C(c.of, c.col);
    const fn = c.agg === 'count' ? 'COUNT' : String(c.agg).toUpperCase();
    const where = (c.where || []).map((w) => whereCond(h, c.of, w));
    const sql = `SELECT ${fn}(CASE WHEN ${inCur} THEN ${val} END) AS "cur", ${fn}(CASE WHEN ${inPrev} THEN ${val} END) AS "prev" FROM ${h.T(c.of)} WHERE (${inCur} OR ${inPrev})${where.map((w) => ` AND ${w.sql}`).join('')}`;
    const b = [cur.from, cur.to, prev.from, prev.to];
    const r = cq(sql, [...b, ...b, ...where.flatMap((w) => w.params)])[0] || {};
    const zeroIfNone = (v) => (isBlank(v) && (c.agg === 'count' || c.agg === 'sum') ? 0 : isBlank(v) ? null : Number(v));
    const current = zeroIfNone(r.cur);
    const previous = zeroIfNone(r.prev);
    const raw = current === null || previous === null || previous === 0 ? null : cleanNum(((current - previous) / Math.abs(previous)) * 100);
    out = { raw, text: percentChangeText(raw), current, previous };
  }
  cache.set(key, out);
  return out;
}

// A table aggregate over the slot: its scope, where and range, plus the screen's filter and search blocks on the same
// slot, exactly as a stats block on that screen. One query, cached. Returns { raw, text }.
export function aggValue(v, h, ctx, cache = new Map()) {
  const key = `agg:${JSON.stringify(v)}`;
  if (cache.has(key)) return cache.get(key);
  const conds = [];
  if (v.scope) { const sc = scopeCond({ type: 'stats', slot: v.of, scope: v.scope }, h, ctx); if (sc) conds.push(sc); }
  conds.push(...extraConds({ slot: v.of, where: v.where, range: v.range }, h, ctx));
  const where = andWhere(conds.map((c) => c.sql));
  const params = conds.flatMap((c) => c.params);
  let raw;
  if (v.agg === 'latest') {
    const dt = h.need(v.of).columns.find((x) => x.kind === 'datetime');
    const ord = `${dt ? `${h.C(v.of, dt.key)} DESC, ` : ''}rowid DESC`;
    const r = cq(`SELECT ${h.C(v.of, v.col)} AS "v" FROM ${h.T(v.of)} ${where} ORDER BY ${ord} LIMIT 1`, params)[0];
    raw = r ? r.v : null;
  } else {
    const expr = v.agg === 'count' ? (v.col ? `COUNT(${h.C(v.of, v.col)})` : 'COUNT(*)') : `${String(v.agg).toUpperCase()}(${h.C(v.of, v.col)})`;
    const r = cq(`SELECT ${expr} AS "v" FROM ${h.T(v.of)} ${where}`, params)[0];
    raw = r ? r.v : null;
  }
  if (raw === undefined) raw = null;
  const meta = aggMeta(v, h);
  const out = { raw, text: calcFmt(raw, meta) };
  cache.set(key, out);
  return out;
}
const aggMeta = (v, h) => (v.agg === 'count' ? { kind: 'number' } : (v.col && h.meta(v.of, v.col)) || null);

// ---- 0.15.0 derived values (js/derived.js has the maths; every one gives no value instead of NaN or Infinity) ----
const todayOf = (ctx) => ymd((ctx && ctx.now) || currentNow());
const figureMeta = (...rs) => rs.map((r) => r && r.meta).find((x) => x && x.kind === 'number' && x.format) || { kind: 'number' };

// The (day, y) points of a projection, oldest first, one query per render.
function projectionPoints(v, h, ctx, cache) {
  const key = `projpts:${JSON.stringify([v.of, v.x, v.y, v.where || null])}`;
  if (cache.has(key)) return cache.get(key);
  const conds = extraConds({ slot: v.of, where: v.where }, h, ctx);
  const x = h.C(v.of, v.x), y = h.C(v.of, v.y);
  const rows = cq(`SELECT substr(${x}, 1, 10) AS "d", ${y} AS "y" FROM ${h.T(v.of)} WHERE ${x} IS NOT NULL AND ${y} IS NOT NULL${conds.map((c) => ` AND ${c.sql}`).join('')} ORDER BY 1 ASC, rowid ASC LIMIT 2000`, conds.flatMap((c) => c.params));
  const pts = rows.map((r) => ({ day: dayNumber(r.d), y: Number(r.y) })).filter((p) => p.day !== null && Number.isFinite(p.y));
  cache.set(key, pts);
  return pts;
}

// { raw, text, meta, ...extra }. A projection also carries gap (goal - projected) and onTrack.
export function derivedValue(v, h, rc, ctx, cache = new Map()) {
  const sub = (x) => resolveValue(x, h, rc, ctx, cache);
  if (v.calc === 'ratio') {
    const a = sub(v.a), b = sub(v.b);
    const r = ratioOf(a.raw, b.raw);
    return r === null ? { raw: null, text: '', meta: { kind: 'number', format: 'percent', fraction: true } } : { raw: r, text: calcFormat(r * 100, 'percent'), meta: { kind: 'number', format: 'percent', fraction: true } };
  }
  if (v.calc === 'left') {
    const lim = sub(v.limit), used = sub(v.used);
    const r = leftOf(lim.raw, used.raw);
    const meta = figureMeta(lim, used);
    return r === null ? { raw: null, text: '', meta } : { raw: r, text: calcFmt(r, meta), meta };
  }
  if (v.calc === 'next_due') {
    const row = rc && rc[rc.length - 1];
    const d = row && row.values ? nextDue(row.values[v.from], row.values[v.every]) : null;
    return d === null ? { raw: null, text: '', meta: { kind: 'date' } } : { raw: d, text: fmtDate(d), meta: { kind: 'date' } };
  }
  if (v.calc === 'days_left') {
    const to = sub(v.to);
    const n = daysLeft(to.raw, todayOf(ctx));
    if (n === null) return { raw: null, text: '', meta: { kind: 'number' } };
    // Overdue and today read as words, drawn small beside the number (js/render-toolkit.js numberHtml): "12" + "days overdue".
    // `text` is the whole phrase for plain text (a badge, a subtitle); raw stays the signed number (sorting, tone).
    if (n <= 0) return { raw: n, text: n === 0 ? 'due today' : `${calcFmt(-n, null)} ${n === -1 ? 'day' : 'days'} overdue`, meta: { kind: 'number', phrase: true, late: n < 0, big: n === 0 ? '' : calcFmt(-n, null), cap: n === 0 ? 'due today' : n === -1 ? 'day overdue' : 'days overdue' } };
    return { raw: n, text: calcFmt(n, null), meta: { kind: 'number' } };
  }
  if (v.calc === 'days_since' || v.calc === 'ago') {
    const n = daysSince(sub(v.from).raw, todayOf(ctx));
    if (n === null) return { raw: null, text: '', meta: { kind: 'number' } };
    if (n === 0) return { raw: 0, text: 'today', meta: { kind: 'number', phrase: true, big: '', cap: 'today' } };
    if (n < 0) return { raw: n, text: `in ${calcFmt(-n, null)} ${n === -1 ? 'day' : 'days'}`, meta: { kind: 'number', phrase: true, big: calcFmt(-n, null), cap: n === -1 ? 'day to go' : 'days to go' } };
    return { raw: n, text: `${calcFmt(n, null)} ${n === 1 ? 'day' : 'days'} ago`, meta: { kind: 'number', phrase: true, big: calcFmt(n, null), cap: n === 1 ? 'day ago' : 'days ago' } };
  }
  // projection
  const meta = (v.y && h.meta(v.of, v.y)) || { kind: 'number' };
  const none = { raw: null, text: '', meta, gap: null, onTrack: null };
  const by = sub(v.by), goal = sub(v.goal);
  const byDay = dayNumber(by.raw);
  if (byDay === null) return none;
  const p = project(projectionPoints(v, h, ctx, cache), byDay, goal.raw);
  return p ? { raw: p.value, text: calcFmt(p.value, meta), meta, gap: p.gap, onTrack: p.onTrack } : none;
}

// Any VALUE -> { raw, text, meta }. text is '' when there is nothing to show. h is render.js helpers(iface); rc the
// chain of enclosing rows ({ slot, id, values }, outermost first); ctx the render context; cache the render's Map.
export function resolveValue(v, h, rc, ctx, cache = new Map()) {
  if (v === null || v === undefined || v === '') return NONE;
  if (typeof v === 'number') return Number.isFinite(v) ? { raw: v, text: calcFmt(v, null), meta: { kind: 'number' } } : NONE;
  if (typeof v === 'string') {
    if (!/^\$[A-Za-z]/.test(v)) return { raw: v, text: v, meta: { kind: 'text' } };
    if (v === '$now') { const now = nowIso(ctx.now || currentNow()); return { raw: now, text: fmtDateTime(now), meta: { kind: 'datetime' } }; }
    const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
    const row = rc && rc[rc.length - 1];
    if (!m || !row) return NONE;
    const raw = row.values ? row.values[m[1]] : undefined;
    const meta = h.meta(row.slot, m[1]) || null;
    if (isBlank(raw) && !(meta && meta.kind === 'boolean')) return { raw: null, text: '', meta };
    return { raw, text: fmt(raw, meta), meta };
  }
  if (!isObj(v)) return NONE;
  if (isTrendValue(v)) { const r = trendValue(v, h, ctx, cache); return { raw: r.raw, text: r.text, meta: { kind: 'number', format: 'percent' } }; }
  if (isAggValue(v)) { const r = aggValue(v, h, ctx, cache); return { raw: r.raw, text: r.text, meta: aggMeta(v, h) }; }
  if (isDerivedValue(v)) return derivedValue(v, h, rc, ctx, cache);
  if (v.calc !== undefined) {
    const r = evalCalc(v, h, rc || [], ctx, cache);
    if (!r) return { raw: null, text: '', meta: calcMeta(v, h) };
    return { raw: r.raw, text: r.text, meta: calcMeta(v, h), ...(r.live ? { live: r.live } : {}) };
  }
  return NONE;
}
