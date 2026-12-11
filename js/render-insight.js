// Toolkit v2 (OneBase 0.16.0): the insight element. A sentence about two things the person logs, worked out on the device
// from their own tables with the same fixed compare as "Ask your life" (js/insight.js runCompare). No model, no network:
// the same data always gives the same words. Pure strings (plus the one query through the renderer's cq). The contract is
// docs/toolkit-v2-spec.md; the pixels are tokens in styles.css (.tk-insight).
import { esc, cq, currentNow } from './render.js';
import { runCompare, RANGE_DEFAULT, LITTLE_DATA } from './insight.js';
import { INSIGHT_MIN_PAIRS } from './toolkit.js';
import { sharedClasses } from './render-toolkit.js';
import { ymd } from './data-shapes.js';

const plural = (n, one, many) => (n === 1 ? one : many);
const unitOf = (bucket) => (bucket === 'week' ? 'week' : 'day');
const num = (v) => {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '';
  const n = Number(v);
  return String(Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
};

// The words for a compare result. stats: { pairs, r, strength, direction, b_mean_when_a_high, b_mean_when_a_low } (as
// runCompare returns it). Returns { tone: muted|accent, head, body, note }. Pure: unit tested on its own.
export function insightText({ aLabel, bLabel, bucket = 'day', lag = 0, stats }) {
  const unit = unitOf(bucket);
  const n = stats ? Number(stats.pairs) || 0 : 0;
  const A = aLabel, B = bLabel;
  if (n < INSIGHT_MIN_PAIRS) {
    const more = INSIGHT_MIN_PAIRS - n;
    return {
      tone: 'muted', state: 'few', head: 'Not enough yet',
      body: `Log ${more} more ${plural(more, unit, `${unit}s`)} of ${A} and ${B} together to see how they relate.`,
      note: `${n} of ${INSIGHT_MIN_PAIRS} ${unit}s so far.`,
    };
  }
  const little = n < LITTLE_DATA ? ' Little data so far, so it could easily be chance.' : '';
  const when = lag ? `the ${unit} after` : `the same ${unit}`;
  if (!stats.strength || stats.strength === 'none' || stats.r === null || stats.direction === null) {
    return { tone: 'muted', state: 'none', head: 'No clear link yet', body: `${A} and ${B} don't seem to move together (${n} ${unit}s compared, ${when}).`, note: `Computed on this device from your logs.${little} Correlation is not cause.` };
  }
  const hi = num(stats.b_mean_when_a_high), lo = num(stats.b_mean_when_a_low);
  const dir = stats.direction === 'positive' ? 'higher' : 'lower';
  return {
    tone: 'accent', state: 'link',
    head: `${stats.strength[0].toUpperCase()}${stats.strength.slice(1)} link`,
    body: `${lag ? `After ${unit}s with more ${A}, ${B} tends to be ${dir} the next ${unit}.` : `On ${unit}s with more ${A}, ${B} tends to be ${dir}.`}${hi !== '' && lo !== '' ? ` In the top half of ${unit}s for ${A}, ${B} averaged ${hi}; in the bottom half, ${lo}.` : ''}`,
    note: `${n} ${unit}s compared on this device.${little} Correlation is not cause.`,
  };
}

// The compare plan of an insight node over this interface's bindings; null when a slot or column is not bound.
export function insightPlan(n, h) {
  const bucket = n.bucket === 'week' ? 'week' : 'day';
  const side = (s) => {
    const table = h.table(s.of);
    const dateCol = h.col(s.of, s.date);
    const valueCol = s.col != null ? h.col(s.of, s.col) : null;
    if (!table || !dateCol || (s.col != null && !valueCol)) return null;
    return { table, dateCol, valueCol, agg: s.agg || (s.col == null ? 'count' : 'avg') };
  };
  const a = side(n.a), b = side(n.b);
  if (!a || !b) return null;
  return { a, b, bucket, lag: n.lag === 1 ? 1 : 0, range_days: Number.isInteger(n.range) ? n.range : RANGE_DEFAULT[bucket] };
}

const labelOf = (s, h) => {
  if (s.label) return s.label;
  const m = s.col != null ? h.meta(s.of, s.col) : null;
  if (m) return String(m.label || m.key).toLowerCase();
  const need = h.need(s.of);
  return String((need && need.label) || s.of).toLowerCase();
};

export function insightHtml(n, addr, env) {
  const { h, ctx } = env;
  let t;
  try {
    const plan = insightPlan(n, h);
    if (!plan) return '';
    const key = `insight:${addr}`;
    let stats = env.cache && env.cache.get(key);
    if (!stats) {
      stats = runCompare(plan, { today: ymd((ctx && ctx.now) || currentNow()), query: cq });
      if (env.cache) env.cache.set(key, stats);
    }
    t = insightText({ aLabel: labelOf(n.a, h), bLabel: labelOf(n.b, h), bucket: plan.bucket, lag: plan.lag, stats });
    // 0.18.0 polish: `empty` is optional; the builder's own words replace the default sentence while there is too little to compare.
    if (t.state === 'few' && typeof n.empty === 'string' && n.empty.trim()) t = { ...t, body: n.empty };
  } catch (e) {
    console.error(e);
    return '';
  }
  const title = n.title ? `<span class="tk-insight-title">${esc(n.title)}</span>` : '';
  const cls = sharedClasses(n, false);
  return `<div class="tk ${cls.join(' ')} tk-insight tk-insight-${t.state}" role="group" aria-label="${esc(`Insight: ${t.head}`)}">${title}<span class="tk-insight-head">${esc(t.head)}</span><p class="tk-insight-body">${esc(t.body)}</p><p class="tk-insight-note">${esc(t.note)}</p></div>`;
}
