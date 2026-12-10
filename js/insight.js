// "Ask your life" (spike): a fixed compare engine for questions that span two interfaces over time, such as "do I
// train harder after good sleep?". The chat model fills in a small JSON plan (tool onebase__compare); this module
// validates it strictly, builds the SQL itself and returns aggregates only.
//
// Nothing the model sends is ever SQL. The plan may only name an installed interface, one of its slots and columns
// that slot declares; those are mapped to the bound table and column names, checked against the real table, and
// quoted with qi(). Dates and limits are bound with ?. The result is at most MAX_PAIRS_OUT bucket pairs plus a few
// statistics: no rows, no row values. See docs/ask-your-life.md.
import { query as dbQuery, qi, validIdent } from './db.js';
import { DATE_KINDS, isNumeric } from './spec.js';

export const BUCKETS = ['day', 'week', 'month'];
export const COMPARE_AGGS = ['sum', 'avg', 'count', 'max', 'min'];
export const RANGE_DEFAULT = { day: 90, week: 180, month: 365 }; // enough buckets for a correlation at each size
export const RANGE_MIN = 7;
export const RANGE_MAX = 365;
export const MAX_PAIRS_OUT = 30; // most recent bucket pairs echoed to the model
export const MIN_PAIRS_R = 4; // fewer paired buckets: no correlation
export const LITTLE_DATA = 8; // fewer paired buckets: say so
export const STRENGTH = [[0.5, 'strong'], [0.3, 'moderate'], [0.1, 'weak']]; // |r| at or above; below 0.1 is 'none'
const PLAN_KEYS = ['a', 'b', 'bucket', 'lag', 'range_days'];
const SIDE_KEYS = ['interface', 'slot', 'date', 'value', 'agg'];
export const NOT_CAUSE = 'Correlation is not cause: two things moving together does not show that one makes the other happen.';

const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const round = (n, d = 4) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);

// ---------- validation: plan -> resolved plan ----------
// Resolves one side. `ifaces` are the installed interfaces whose tools are on ({ id, spec, bindings }).
function resolveSide(side, name, ifaces, excluded, q) {
  if (!isObj(side)) return { error: `${name} must be an object.` };
  const extra = Object.keys(side).filter((k) => !SIDE_KEYS.includes(k));
  if (extra.length) return { error: `Unknown key${extra.length > 1 ? 's' : ''} in ${name}: ${extra.join(', ')}.` };
  for (const k of ['interface', 'slot', 'date']) if (typeof side[k] !== 'string' || !side[k]) return { error: `${name}.${k} is required.` };
  if (!COMPARE_AGGS.includes(side.agg)) return { error: `${name}.agg must be one of: ${COMPARE_AGGS.join(', ')}.` };
  if (side.value !== undefined && side.value !== null && typeof side.value !== 'string') return { error: `${name}.value must be a column name or null.` };
  const iface = ifaces.find((i) => i.id === side.interface);
  if (!iface) return { error: `${name}.interface is not an installed interface with tools on.` };
  const need = (iface.spec.needs || []).find((n) => n.slot === side.slot);
  const bound = need && iface.bindings && Object.prototype.hasOwnProperty.call(iface.bindings, side.slot) ? iface.bindings[side.slot] : null;
  if (!need || !bound) return { error: `${name}.slot "${side.slot}" is not a bound slot of ${iface.spec.name}.` };
  if (excluded.includes(bound.table)) return { error: `${name}: that table can't be compared.` };
  const colOf = (key, what) => {
    const c = (need.columns || []).find((x) => x.key === key);
    if (!c) return { error: `${name}.${what} "${key}" is not a column of slot ${side.slot}.` };
    const real = bound.columns && Object.prototype.hasOwnProperty.call(bound.columns, key) ? bound.columns[key] : null;
    if (!validIdent(bound.table) || !validIdent(real)) return { error: `${name}.${what} "${key}" is not bound to a usable column.` };
    return { c, real };
  };
  const d = colOf(side.date, 'date');
  if (d.error) return d;
  if (!DATE_KINDS.includes(d.c.kind)) return { error: `${name}.date "${side.date}" is a ${d.c.kind} column; it must be a date or datetime column.` };
  let v = null;
  if (side.value != null) {
    v = colOf(side.value, 'value');
    if (v.error) return v;
    if (side.agg !== 'count' && !isNumeric(v.c.kind)) return { error: `${name}.value "${side.value}" is a ${v.c.kind} column; ${side.agg} needs a number column.` };
  } else if (side.agg !== 'count') return { error: `${name}.value is required unless agg is count.` };
  const real = new Set(q(`PRAGMA table_info(${qi(bound.table)})`).map((c) => c.name));
  if (!real.has(d.real) || (v && !real.has(v.real))) return { error: `${name}: a bound column is missing from table ${bound.table}.` };
  return { interface: iface.id, name: iface.spec.name, slot: side.slot, table: bound.table, date: side.date, value: side.value ?? null, agg: side.agg, dateCol: d.real, valueCol: v ? v.real : null };
}

// Strict: unknown keys, unknown interfaces, columns of the wrong kind and out-of-range numbers are all refused.
// Returns { plan } (resolved, safe to run) or { error } (a short message for the model).
export function validatePlan(plan, ifaces, { excluded = [], query = dbQuery } = {}) {
  if (!isObj(plan)) return { error: 'The plan must be an object.' };
  const extra = Object.keys(plan).filter((k) => !PLAN_KEYS.includes(k));
  if (extra.length) return { error: `Unknown key${extra.length > 1 ? 's' : ''}: ${extra.join(', ')}.` };
  if (!BUCKETS.includes(plan.bucket)) return { error: `bucket must be one of: ${BUCKETS.join(', ')}.` };
  if (plan.lag !== undefined && plan.lag !== 0 && plan.lag !== 1) return { error: 'lag must be 0 or 1.' };
  const days = plan.range_days === undefined ? RANGE_DEFAULT[plan.bucket] : plan.range_days;
  if (!Number.isInteger(days) || days < RANGE_MIN || days > RANGE_MAX) return { error: `range_days must be a whole number from ${RANGE_MIN} to ${RANGE_MAX}.` };
  const a = resolveSide(plan.a, 'a', ifaces, excluded, query);
  if (a.error) return a;
  const b = resolveSide(plan.b, 'b', ifaces, excluded, query);
  if (b.error) return b;
  return { plan: { a, b, bucket: plan.bucket, lag: plan.lag || 0, range_days: days } };
}

// ---------- buckets (dates are 'YYYY-MM-DD'; weeks start on Monday; keys: day and week 'YYYY-MM-DD', month 'YYYY-MM') ----------
const parse = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
// The first date of the bucket that holds `s`, as a full date.
export function bucketStart(s, bucket) {
  if (bucket === 'day') return s.slice(0, 10);
  if (bucket === 'month') return `${s.slice(0, 7)}-01`;
  return addDays(s, -((parse(s).getUTCDay() + 6) % 7));
}
export const bucketKey = (s, bucket) => (bucket === 'month' ? s.slice(0, 7) : bucketStart(s, bucket));
export function nextKey(key, bucket, n = 1) {
  if (bucket === 'day') return addDays(key, n);
  if (bucket === 'week') return addDays(key, 7 * n);
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const fullDate = (key) => (key.length === 7 ? `${key}-01` : key);

// SQL for one side: constants plus quoted identifiers only. The bucket expression works on the first 10 characters
// (date or datetime text); rows without a valid date are skipped.
export function seriesSql(side, bucket) {
  const d = `substr(${qi(side.table)}.${qi(side.dateCol)}, 1, 10)`;
  const key = bucket === 'day' ? d
    : bucket === 'month' ? `substr(${d}, 1, 7)`
      : `date(${d}, '-' || ((CAST(strftime('%w', ${d}) AS INTEGER) + 6) % 7) || ' days')`;
  const v = side.valueCol ? qi(side.valueCol) : null;
  const agg = side.agg === 'count' ? (v ? `COUNT(${v})` : 'COUNT(*)') : `${side.agg.toUpperCase()}(${v})`;
  return `SELECT ${key} AS k, ${agg} AS v FROM ${qi(side.table)} WHERE ${d} >= ? AND ${d} < ? AND date(${d}) = ${d} GROUP BY k ORDER BY k`;
}

// ---------- the pure maths ----------
// Rows [{k, v}] -> Map key -> number. sum and count with nothing in a bucket are 0, but only between the first and
// the last bucket with data (and never past `last`): weeks after someone stopped logging are unknown, not zero, so
// they can't invent a pattern. avg, max and min stay missing in empty buckets.
export function fillSeries(rows, agg, bucket, last) {
  const m = new Map();
  for (const r of rows) if (r.v !== null && r.v !== undefined && Number.isFinite(Number(r.v))) m.set(r.k, Number(r.v));
  if ((agg === 'sum' || agg === 'count') && m.size) {
    const keys = [...m.keys()].sort();
    const end = keys.at(-1) < last ? keys.at(-1) : last;
    for (let k = keys[0]; k <= end; k = nextKey(k, bucket)) if (!m.has(k)) m.set(k, 0);
  }
  return m;
}
// Pairs a bucket of A with the same bucket of B, or with the next bucket of B when lag is 1.
export function pairUp(A, B, bucket, lag = 0) {
  const out = [];
  for (const k of [...A.keys()].sort()) {
    const bk = lag ? nextKey(k, bucket, lag) : k;
    if (B.has(bk)) out.push({ bucket: k, a: A.get(k), b: B.get(bk) });
  }
  return out;
}
export function pearson(xs, ys) {
  const n = xs.length;
  if (n < MIN_PAIRS_R) return null;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (sxx < 1e-12 || syy < 1e-12) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}
export const strengthOf = (r) => (r === null ? null : (STRENGTH.find(([t]) => Math.abs(r) >= t) || [0, 'none'])[1]);
// Mean of b in the top half and the bottom half of buckets ranked by a (an odd middle bucket is left out).
export function halves(pairs) {
  if (pairs.length < MIN_PAIRS_R) return { high: null, low: null };
  const sorted = [...pairs].sort((p, q) => p.a - q.a || (p.bucket < q.bucket ? -1 : 1));
  const h = Math.floor(sorted.length / 2);
  const mean = (ps) => ps.reduce((s, p) => s + p.b, 0) / ps.length;
  return { high: mean(sorted.slice(-h)), low: mean(sorted.slice(0, h)) };
}
export function statsOf(pairs, bucket) {
  const n = pairs.length;
  const r = pearson(pairs.map((p) => p.a), pairs.map((p) => p.b));
  const { high, low } = halves(pairs);
  const caveats = [];
  if (n < MIN_PAIRS_R) caveats.push(`Only ${n} paired ${bucket}${n === 1 ? '' : 's'}: too few for a correlation.`);
  else if (r === null) caveats.push('One of the two series never changes, so there is no correlation to measure.');
  if (n < LITTLE_DATA) caveats.push(`Little data: only ${n} paired ${bucket}${n === 1 ? '' : 's'}, so any pattern could easily be chance.`);
  caveats.push(NOT_CAUSE);
  return {
    pairs: n, r: round(r, 3), strength: strengthOf(r), direction: r === null || Math.abs(r) < 0.1 ? null : r > 0 ? 'positive' : 'negative',
    b_mean_when_a_high: round(high), b_mean_when_a_low: round(low), caveats,
  };
}

// ---------- consent card and run ----------
const sideText = (s) => `${s.agg === 'count' && !s.value ? 'count' : `${s.agg} of ${s.value}`} in ${s.name} (${s.table}) by ${s.date}`;
// What the person sees before allowing it: built from the validated plan, never from the model's own words.
export function previewCompare(plan, ifaces, opts = {}) {
  const v = validatePlan(plan, ifaces, opts);
  if (v.error) return { error: v.error };
  const p = v.plan;
  return {
    plan: p, kind: 'read', title: `Compare ${p.a.name} with ${p.b.name} by ${p.bucket}`,
    params: [['a', sideText(p.a)], ['b', sideText(p.b)], ['bucket', p.bucket], ['lag', p.lag ? `${p.bucket} after (b is read one ${p.bucket} later)` : 'none'], ['range', `last ${p.range_days} days`]],
    lines: [`Only a ${p.bucket}ly total or average per side and a correlation are sent, no rows.`],
  };
}

export function localToday(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Runs a validated plan. The bucket that holds `today` is left out because it is not finished.
export function runCompare(plan, { today = localToday(), query = dbQuery } = {}) {
  const to = bucketStart(today, plan.bucket); // exclusive
  const from = bucketStart(addDays(today, -(plan.range_days - 1)), plan.bucket);
  const last = nextKey(bucketKey(to, plan.bucket), plan.bucket, -1);
  const series = (s) => fillSeries(query(seriesSql(s, plan.bucket), [from, to]), s.agg, plan.bucket, last);
  const pairs = pairUp(series(plan.a), series(plan.b), plan.bucket, plan.lag);
  const echo = (s) => ({ interface: s.interface, slot: s.slot, date: s.date, value: s.value, agg: s.agg });
  return {
    ok: true, a: echo(plan.a), b: echo(plan.b), bucket: plan.bucket, lag: plan.lag, window: { from, to_before: to },
    ...statsOf(pairs, plan.bucket),
    series: pairs.slice(-MAX_PAIRS_OUT).map((p) => ({ bucket: p.bucket, a: round(p.a), b: round(p.b) })),
  };
}
