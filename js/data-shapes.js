// Toolkit v2 (0.15.0) data-shaped pieces, the pure part: which row lands in which matrix cell, board column or calendar
// day, the heatmap's grid of days and the sparkline's points. No DOM and no database: callers pass rows in and get plain
// objects out (js/render-data.js turns them into HTML; tests/unit/data-shapes.test.mjs pins the maths). Days are device
// local, 'YYYY-MM-DD', weeks run Monday to Sunday like the rest of OneBase.
import { timeHour, WEEKDAY_SHORT, WEEKDAY_NAMES, weekdayOfDay } from './times.js';

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayPart = (v) => (v === null || v === undefined ? '' : String(v).slice(0, 10));
const cleanInt = (v, dflt = 0) => { const n = Number(v); return Number.isInteger(n) ? n : dflt; };

// The seven days (Monday first) of the week `offset` weeks from the one holding `now`.
export function weekDays(now, offset = 0) {
  const off = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - off + 7 * cleanInt(offset));
  return Array.from({ length: 7 }, (_, i) => ymd(addDays(monday, i)));
}
// "Mon 15 – Sun 21 Jun" for a list of seven days.
export function weekTitle(days) {
  const a = parseDay(days[0]); const b = parseDay(days[days.length - 1]);
  const mon = (d) => d.toLocaleDateString('en-GB', { month: 'short' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${mon(b)}` : `${a.getDate()} ${mon(a)} – ${b.getDate()} ${mon(b)}`;
}

// ---------- matrix axes ----------
// def: { col, by: options | weekday | hour, from?, to? }; meta: { kind, options? } of the column; o: { now, offset }.
// -> { by, col, kind, keys, labels, subs, today: index|-1, nav: bool, from, to }. keys are what a row's value is compared with.
export const HOUR_MAX_ROWS = 12;
export function matrixAxis(def, meta, o = {}) {
  const now = o.now || new Date();
  const kind = meta ? meta.kind : 'text';
  if (def.by === 'options') {
    const opts = Array.isArray(meta && meta.options) ? meta.options.map(String) : [];
    return { by: 'options', col: def.col, kind, keys: opts, labels: opts, subs: opts.map(() => ''), today: -1, nav: false, range: null };
  }
  if (def.by === 'weekday') {
    if (kind === 'weekday') {
      return { by: 'weekday', col: def.col, kind, keys: [1, 2, 3, 4, 5, 6, 7], labels: WEEKDAY_SHORT.slice(), subs: [1, 2, 3, 4, 5, 6, 7].map(() => ''), today: (now.getDay() + 6) % 7, nav: false, range: null };
    }
    const days = weekDays(now, o.offset || 0);
    const t = ymd(now);
    return { by: 'weekday', col: def.col, kind, keys: days, labels: WEEKDAY_SHORT.slice(), subs: days.map((d) => String(Number(d.slice(8)))), today: days.indexOf(t), nav: true, range: { from: days[0], to: days[6] } };
  }
  // hour
  const from = Math.max(0, Math.min(23, cleanInt(def.from, 8)));
  const to = Math.max(from, Math.min(23, cleanInt(def.to, from + 9)));
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { by: 'hour', col: def.col, kind, keys: hours, labels: hours.map((h) => `${pad(h)}:00`), subs: hours.map(() => ''), today: -1, nav: false, range: null, from, to };
}
// The index of the axis position a stored value falls on, or -1.
export function axisIndex(axis, raw) {
  if (raw === null || raw === undefined || raw === '') return -1;
  if (axis.by === 'options') return axis.keys.indexOf(String(raw));
  if (axis.by === 'hour') { const h = timeHour(raw); return h === null || h < axis.from || h > axis.to ? -1 : h - axis.from; }
  if (axis.kind === 'weekday') { const n = Number(raw); return Number.isInteger(n) && n >= 1 && n <= 7 ? n - 1 : -1; }
  return axis.keys.indexOf(dayPart(raw));
}
// What a tapped empty cell pre-fills in the column of this axis (a string the form field takes).
export function axisFill(axis, i) {
  const k = axis.keys[i];
  if (axis.by === 'options') return String(k);
  if (axis.by === 'hour') return `${pad(k)}:00`;
  if (axis.kind === 'weekday') return String(k);
  return axis.kind === 'datetime' ? `${k}T09:00` : String(k);
}
// A readable name for one position ("Wed 17", "Lunch", "09:00").
export function axisName(axis, i) {
  if (axis.by === 'weekday' && axis.kind !== 'weekday') { const wd = weekdayOfDay(axis.keys[i]); return `${WEEKDAY_NAMES[wd - 1]} ${Number(String(axis.keys[i]).slice(8))}`; }
  if (axis.by === 'weekday') return WEEKDAY_NAMES[i];
  return axis.labels[i];
}
// Which positions of an axis to draw (0.18.0), as indexes into axis.keys. `used` is the set of positions that hold rows.
//  - a seven-day axis drops Saturday and Sunday when no row sits on them (unless today is that day or `keepAll`),
//  - an hour axis shrinks to the hours that hold rows (plus the next hour when `canAdd`, so one more can be added),
//  - everything else is drawn whole. An hour axis with no rows at all is drawn whole too.
export function visiblePositions(axis, used, o = {}) {
  const all = axis.keys.map((_, i) => i);
  if (o.keepAll) return all;
  if (axis.by === 'weekday' && axis.keys.length === 7) return all.filter((i) => i < 5 || used.has(i) || axis.today === i);
  if (axis.by === 'hour' && used.size) {
    const lo = Math.min(...used);
    const hi = Math.min(all.length - 1, Math.max(...used) + (o.canAdd ? 1 : 0));
    return all.filter((i) => i >= lo && i <= hi);
  }
  return all;
}
// Rows (each { id, values }) placed in the cells of two axes: Map "xi,yi" -> rows, in the order given. Rows off the grid are dropped.
export function placeRows(rows, xAxis, yAxis) {
  const cells = new Map();
  for (const r of rows) {
    const xi = axisIndex(xAxis, r.values[xAxis.col]);
    const yi = axisIndex(yAxis, r.values[yAxis.col]);
    if (xi < 0 || yi < 0) continue;
    const k = `${xi},${yi}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(r);
  }
  return cells;
}
// The most columns and rows a matrix may have.
export const MATRIX_MAX_COLS = 7;
export const MATRIX_MAX_ROWS = 12;

// ---------- board ----------
// The columns of a board: one per option, in the option order, plus "Other" for rows whose value is empty or not an option.
export function boardColumns(options, rows, col) {
  const opts = options.map(String);
  const cols = opts.map((o) => ({ option: o, rows: [], other: false }));
  const other = { option: 'Other', rows: [], other: true };
  for (const r of rows) {
    const v = r.values[col];
    const i = v === null || v === undefined ? -1 : opts.indexOf(String(v));
    (i < 0 ? other : cols[i]).rows.push(r);
  }
  return other.rows.length ? [...cols, other] : cols;
}
// The option a card moves to from option `i`: previous / next, or null at the ends.
export const neighbours = (options, i) => ({ prev: i > 0 ? options[i - 1] : null, next: i >= 0 && i < options.length - 1 ? options[i + 1] : null });

// ---------- calendar ----------
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The month `offset` months from the one holding `now`, as whole weeks (Monday first): { title, year, month, cells: [{ day, inMonth }], from, to }.
export function monthGrid(now, offset = 0) {
  const base = new Date(now.getFullYear(), now.getMonth() + cleanInt(offset), 1);
  const lead = (base.getDay() + 6) % 7;
  const dim = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((lead + dim) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => { const d = addDays(base, i - lead); return { day: ymd(d), inMonth: d.getMonth() === base.getMonth() }; });
  return { title: `${MONTH_NAMES[base.getMonth()]} ${base.getFullYear()}`, year: base.getFullYear(), month: base.getMonth(), cells, from: cells[0].day, to: cells[cells.length - 1].day };
}
// The seven days of the week `offset` weeks away, in the same shape.
export function weekGrid(now, offset = 0) {
  const days = weekDays(now, offset);
  return { title: weekTitle(days), cells: days.map((day) => ({ day, inMonth: true })), from: days[0], to: days[6] };
}
// Rows grouped by day (the first 10 characters of the date column).
export function rowsByDay(rows, col) {
  const m = new Map();
  for (const r of rows) {
    const d = dayPart(r.values[col]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if (!m.has(d)) m.set(d, []);
    m.get(d).push(r);
  }
  return m;
}
// Heat 0 to 4 of a day with `n` rows when the busiest day has `max`.
export const heatLevel = (n, max) => (!(n > 0) || !(max > 0) ? 0 : Math.min(4, Math.max(1, Math.ceil((n / max) * 4))));

// ---------- heatmap ----------
export const HEATMAP_MIN_WEEKS = 4;
export const HEATMAP_MAX_WEEKS = 26;
export const HEATMAP_DEFAULT_WEEKS = 12;
// A GitHub-style grid: `weeks` columns of seven days (Monday on top), the last column holding today's week.
// values: Map day -> number (a missing day is 0 and drawn empty). -> { weeks: [[{ day, v, level, future }]], max, from, to, total }
export function heatmapGrid(values, weeks, now) {
  const w = Math.max(HEATMAP_MIN_WEEKS, Math.min(HEATMAP_MAX_WEEKS, cleanInt(weeks, HEATMAP_DEFAULT_WEEKS)));
  const today = ymd(now);
  const lastMonday = weekDays(now, 0)[0];
  const first = addDays(parseDay(lastMonday), -7 * (w - 1));
  let max = 0;
  let total = 0;
  const cols = [];
  for (let c = 0; c < w; c++) {
    const col = [];
    for (let r = 0; r < 7; r++) {
      const day = ymd(addDays(first, c * 7 + r));
      const v = Number(values.get(day));
      const future = day > today;
      const n = !future && Number.isFinite(v) && v > 0 ? v : 0;
      if (n > max) max = n;
      total += n;
      col.push({ day, v: n, level: 0, future });
    }
    cols.push(col);
  }
  for (const col of cols) for (const d of col) d.level = heatLevel(d.v, max);
  return { weeks: cols, max, from: ymd(first), to: cols[w - 1][6].day, total };
}

// ---------- sparkline ----------
export const SPARK_BUCKETS = { day: 30, week: 12, month: 12 };
// The bucket key a day falls in: the day itself, the Monday of its week, or the first of its month.
export function bucketKey(day, bucket) {
  const d = parseDay(day);
  if (!d) return null;
  if (bucket === 'week') return ymd(addDays(d, -((d.getDay() + 6) % 7)));
  if (bucket === 'month') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  return ymd(d);
}
// The bucket keys ending with the one holding `now`, oldest first.
export function bucketKeys(bucket, now, n = SPARK_BUCKETS[bucket] || 30) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    if (bucket === 'week') out.push(ymd(addDays(parseDay(weekDays(now, 0)[0]), -7 * i)));
    else if (bucket === 'month') out.push(ymd(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    else out.push(ymd(addDays(now, -i)));
  }
  return out;
}
// Points for the series: values is Map bucketKey -> number. count and sum treat an empty bucket as 0; avg, min and max skip it.
export function sparkSeries(values, keys, agg) {
  const zero = agg === 'count' || agg === 'sum';
  return keys.map((k, i) => { const v = Number(values.get(k)); return { i, key: k, v: values.has(k) && Number.isFinite(v) ? v : zero ? 0 : null }; });
}
// The SVG path of a series in a w x h box (a little padding so the line and the last dot are not clipped).
// -> { line, area, last: { x, y }|null, min, max, points } ; empty strings when fewer than two points have a value.
export function sparkPath(series, w = 100, h = 32, padPx = 3) {
  const have = series.filter((p) => p.v !== null);
  if (have.length < 2) return { line: '', area: '', last: have.length ? { x: w / 2, y: h / 2 } : null, min: have[0] ? have[0].v : null, max: have[0] ? have[0].v : null, points: have.length };
  const lo = Math.min(...have.map((p) => p.v));
  const hi = Math.max(...have.map((p) => p.v));
  const span = hi - lo;
  const n = series.length;
  const x = (i) => padPx + (n === 1 ? 0 : (i / (n - 1)) * (w - 2 * padPx));
  const y = (v) => (span === 0 ? h / 2 : h - padPx - ((v - lo) / span) * (h - 2 * padPx));
  const r2 = (v) => Math.round(v * 100) / 100;
  const pts = have.map((p) => ({ x: r2(x(p.i)), y: r2(y(p.v)) }));
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('');
  const area = `${line}L${pts[pts.length - 1].x} ${h}L${pts[0].x} ${h}Z`;
  return { line, area, last: pts[pts.length - 1], min: lo, max: hi, points: have.length };
}
