// Toolkit v2 (OneBase 0.15.0): the pure maths behind the derived value sources ratio, left, next_due, days_left and
// projection (docs/toolkit-v2-spec.md, "Value sources"). No DOM, no database, no imports. Every function gives null when
// there is nothing sensible to show (an empty table, a zero divisor, a missing or impossible date) and never NaN or
// Infinity, so the renderer can print "—" instead of garbage.
//
// Dates are calendar days ("2026-02-28"), counted in UTC so daylight-saving changes never move a day.

const DAY_MS = 86400000;
const YMD = /^(\d{4})-(\d{2})-(\d{2})/;
export const NEXT_DUE_MAX_DAYS = 36500; // an interval of a century or more is a typo, not a plan

const finite = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
const cleanNum = (n) => (Math.abs(Number(n)) >= 1e15 ? Number(n) : Math.round(Number(n) * 1e6) / 1e6); // no rounding noise; big numbers stay as they are

// "2026-02-28" or "2026-02-28T09:30" -> days since 1970-01-01 (a whole number), or null when it is not a real calendar day.
export function dayNumber(s) {
  const m = YMD.exec(String(s ?? ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null; // 2026-02-30
  return Math.round(t / DAY_MS);
}
// The inverse: days since 1970-01-01 -> "YYYY-MM-DD".
export function dayString(n) {
  if (!Number.isFinite(n)) return null;
  const d = new Date(Math.round(n) * DAY_MS);
  const p = (x) => String(x).padStart(2, '0');
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

// a / b. null when either is missing or not a number, or b is 0.
export function ratio(a, b) {
  if (!finite(a) || !finite(b)) return null;
  const d = Number(b);
  if (d === 0) return null;
  const r = Number(a) / d;
  return Number.isFinite(r) ? cleanNum(r) : null;
}

// limit - used. A missing limit gives null (no budget set); a missing `used` counts as nothing used yet (0).
export function left(limit, used) {
  if (!finite(limit)) return null;
  const u = finite(used) ? Number(used) : 0;
  const r = Number(limit) - u;
  return Number.isFinite(r) ? cleanNum(r) : null;
}

// The day an interval (in whole days) after `from` ("2026-01-31" + 30 = "2026-03-02"). null without a real date, or with an
// interval that is not a whole number of days from 1 to NEXT_DUE_MAX_DAYS.
export function nextDue(from, every) {
  const d = dayNumber(from);
  if (d === null || !finite(every)) return null;
  const n = Math.round(Number(every));
  if (!(n >= 1) || n > NEXT_DUE_MAX_DAYS) return null;
  return dayString(d + n);
}

// Whole days from `today` until `to` (0 = today, negative = overdue). Both are calendar days; null when either is not one.
export function daysLeft(to, today) {
  const a = dayNumber(to), b = dayNumber(today);
  if (a === null || b === null) return null;
  return a - b;
}

// Whole days from `from` up to `today` (0 = today, 1 = yesterday, negative = a date still to come). "applied 12 days ago".
export function daysSince(from, today) {
  const n = daysLeft(today, from);
  return n === null ? null : n;
}

// A least-squares straight line through points [{ day, y }] (day = a day number). Needs 2 or more points on at least 2
// different days. -> { slope (per day), intercept, n } or null. Centred on the mean day, so large day numbers stay precise.
export function fitLine(points) {
  const pts = (points || []).filter((p) => p && Number.isFinite(p.day) && finite(p.y)).map((p) => ({ day: p.day, y: Number(p.y) }));
  if (pts.length < 2) return null;
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.day, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0, sxy = 0;
  for (const p of pts) { sxx += (p.day - mx) ** 2; sxy += (p.day - mx) * (p.y - my); }
  if (!(sxx > 0)) return null; // every point on one day: no trend to follow
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  return Number.isFinite(slope) && Number.isFinite(intercept) ? { slope, intercept, n, mean: mx } : null;
}

// Where the trend through `points` lands on day `byDay`, and the gap to `goal`. -> { value, gap, slope, n, reached } or null.
// gap = goal - value (positive: still short when the goal is above; negative: past it). `onTrack` is true when the line
// reaches the goal by then, whichever way the goal lies from the start (losing weight or saving money).
export function project(points, byDay, goal) {
  if (!Number.isFinite(byDay)) return null;
  const f = fitLine(points);
  if (!f) return null;
  const value = f.intercept + f.slope * byDay;
  if (!Number.isFinite(value)) return null;
  const out = { value: cleanNum(value), slope: f.slope, n: f.n, gap: null, onTrack: null };
  if (finite(goal)) {
    const g = Number(goal);
    out.gap = cleanNum(g - value);
    const last = (points || []).filter((p) => p && Number.isFinite(p.day) && finite(p.y)).sort((a, b) => a.day - b.day).pop();
    const startsBelow = last ? Number(last.y) <= g : f.slope >= 0;
    out.onTrack = startsBelow ? value >= g : value <= g;
  }
  return out;
}
