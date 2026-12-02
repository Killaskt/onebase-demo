// Turns a spec + bindings into HTML and parameterised SQL. Nothing in a spec is ever executed as code.
import { query, run, batch, qi } from './db.js';
import { screenById, homeScreenId, blockAt, scopeOf, needOf, screensOf, DATE_KINDS, FILTER_PERIODS } from './spec.js';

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
function fmt(v, meta, opts = {}) {
  if (v === null || v === undefined || v === '') return '—';
  if (meta && meta.kind === 'date') return fmtDate(v);
  if (meta && meta.kind === 'datetime') return fmtDateTime(v);
  if (meta && meta.kind === 'number') return fmtNum(v, meta.format, opts.decimals);
  return String(v);
}

// The real column name a spec column key is bound to.
function colName(h, slot, key) { return h.col(slot, key); }

function helpers(iface) {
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

export function openFlow(iface, slot) {
  const need = needOf(iface.spec, slot);
  const b = iface.bindings[slot];
  if (!need || !need.flow || !b) return null;
  const T = qi(b.table);
  const s = qi(b.columns[need.flow.start]);
  const e = qi(b.columns[need.flow.end]);
  const r = query(`SELECT rowid AS id, ${s} AS started FROM ${T} WHERE ${e} IS NULL AND ${s} IS NOT NULL ORDER BY rowid DESC LIMIT 1`)[0];
  return r ? { id: r.id, started: r.started } : null;
}

// The first open flow of this interface, with what the active bar needs.
export function activeFlow(iface, now = new Date()) {
  for (const need of iface.spec.needs) {
    if (!need.flow) continue;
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
  if (b.access !== 'write') throw new Error('This interface only has read access to that table.');
  return b;
}

// Start a flow: insert a row with only its start set. If one is already open, nothing is written.
export function startFlow(iface, slot) {
  const need = needOf(iface.spec, slot);
  if (!need || !need.flow) throw new Error('Not a flow');
  const b = writable(iface, slot);
  const open = openFlow(iface, slot);
  if (open) return { id: open.id, screen: need.flow.screen, existed: true, table: b.table };
  run(`INSERT INTO ${qi(b.table)} (${qi(b.columns[need.flow.start])}) VALUES (?)`, [nowIso()]);
  // (db.export() inside run() reopens the database, so last_insert_rowid() can't be used here.)
  const id = openFlow(iface, slot).id;
  return { id, screen: need.flow.screen, existed: false, table: b.table };
}

// Finish the open flow: set its end. Nothing else is touched. Returns null when none is open.
export function finishFlow(iface, slot) {
  const need = needOf(iface.spec, slot);
  if (!need || !need.flow) throw new Error('Not a flow');
  const b = writable(iface, slot);
  const open = openFlow(iface, slot);
  if (!open) return null;
  run(`UPDATE ${qi(b.table)} SET ${qi(b.columns[need.flow.end])} = ? WHERE rowid = ? AND ${qi(b.columns[need.flow.end])} IS NULL`, [nowIso(), open.id]);
  return { id: open.id, table: b.table };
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
function scopeCond(b, h, ctx) {
  const r = resolveScope(b, ctx);
  if (!r) return null;
  if (!r.ok) return { sql: '0', params: [] };
  return { sql: r.same ? 'rowid = ?' : `${h.C(b.slot, r.ref)} = ?`, params: [r.id] };
}
const andWhere = (conds) => (conds.length ? `WHERE ${conds.join(' AND ')}` : '');

// ---- where, range and user filters (slice 3). Values are always bound with ?, identifiers go through qi(). ----

// "Now" for period boundaries. Tests pin it with setNow(date); null means the real clock.
let pinnedNow = null;
export function setNow(d) { pinnedNow = d ? new Date(d) : null; }
const currentNow = () => (pinnedNow ? new Date(pinnedNow) : new Date());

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
function rangeCond(h, slot, colKey, period, now) {
  const b = periodBounds(period, now);
  if (!b) return null;
  const c = `substr(${h.C(slot, colKey)}, 1, 10)`;
  return { sql: `(${c} >= ? AND ${c} <= ?)`, params: [b.from, b.to] };
}
const SQL_OPS = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
function whereCond(h, slot, w) {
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
// All extra conditions for a stats, chart or list block: its where and range, then the filter blocks of the screen on the same slot.
function extraConds(b, h, ctx) {
  const out = [];
  const now = ctx.now || currentNow();
  for (const w of b.where || []) out.push(whereCond(h, b.slot, w));
  if (b.range) { const c = rangeCond(h, b.slot, b.range.col, b.range.period, now); if (c) out.push(c); }
  const screen = screenById(ctx.iface.spec, ctx.screenId);
  ((screen && screen.blocks) || []).forEach((fb, i) => {
    if (!fb || fb.type !== 'filter' || fb.slot !== b.slot) return;
    const fm = h.meta(fb.slot, fb.col);
    if (!fm) return;
    const ref = `${screen.id}.${i}`;
    if (DATE_KINDS.includes(fm.kind)) {
      const p = filterSel(fb, ref, ctx, true);
      if (p !== 'all') { const c = rangeCond(h, fb.slot, fb.col, p, now); if (c) out.push(c); }
    } else {
      const v = filterSel(fb, ref, ctx, false);
      if (v !== null) out.push({ sql: `${h.C(fb.slot, fb.col)} = ?`, params: [v] });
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

function formBlock(b, ref, h, ctx) {
  const dl = ref.replace(/\./g, '-');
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
  const last = logSheet ? lastRowOf(b, h) : null;
  const prev = (f) => {
    if (!last) return '';
    const v = last[colName(h, b.slot, f.col)];
    return v === null || v === undefined ? '' : String(v);
  };
  const fields = b.fields.filter((f) => h.meta(b.slot, f.col).kind !== 'ref').map((f) => {
    const meta = h.meta(b.slot, f.col);
    const label = esc(f.label || colLabel(meta));
    const name = esc(f.col);
    const req = f.optional === true ? '' : 'required';
    let input;
    if (Array.isArray(f.options) && f.options.length) {
      input = `<select name="${name}">${f.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`;
    } else if (meta.kind === 'date') {
      input = `<input type="date" name="${name}" value="${new Date().toLocaleDateString('en-CA')}" ${req}>`;
    } else if (meta.kind === 'datetime') {
      input = `<input type="datetime-local" name="${name}" value="${nowIso()}" ${req}>`;
    } else if (meta.kind === 'number') {
      const attrs = ['min', 'max', 'step'].filter((k) => f[k] != null).map((k) => `${k}="${esc(f[k])}"`).join(' ');
      const value = logSheet && prev(f) !== '' && Number.isFinite(Number(prev(f))) ? ` value="${esc(prev(f))}"` : '';
      input = `<input type="number" inputmode="decimal" name="${name}"${value} ${attrs} ${f.step == null ? 'step="any"' : ''} placeholder="${esc(f.placeholder || (f.optional === true ? 'Optional' : ''))}" ${req}>`;
      if (logSheet) {
        const id = `f-${dl}-${name}`;
        const step = f.step != null && Number(f.step) > 0 ? Number(f.step) : 1;
        input = input.replace('<input ', `<input id="${id}" class="step-input" `);
        return `<div class="row field step-field"><label class="field-label" for="${id}"><span class="cap">${label}</span><span class="field-sub">± ${esc(fmtStep(step))}</span></label>
          <div class="stepper"><button type="button" class="step" data-act="step" data-dir="-1" aria-label="${label} down by ${esc(fmtStep(step))}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg></button>${input}<button type="button" class="step" data-act="step" data-dir="1" aria-label="${label} up by ${esc(fmtStep(step))}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></div></div>`;
      }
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
  }).join('');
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
  const items = b.items.map((it) => {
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

function barChart(rows, yMeta, xIsDate) {
  const max = Math.max(...rows.map((r) => Number(r.v)), 0) || 1;
  return `<div class="bars">${rows.map((r) => `<div class="bar-row">
      <span class="bar-name">${esc(xIsDate ? fmtDate(r.g) : r.g ?? '—')}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, (Number(r.v) / max) * 100).toFixed(1)}%"></span></span>
      <span class="bar-val">${esc(fmt(r.v, yMeta, { decimals: !Number.isInteger(Number(r.v)) }))}</span>
    </div>`).join('')}</div>`;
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

function listBlock(b, ref, h, iface, open, ctx) {
  const keys = [...new Set([b.cols.title, b.cols.subtitle, b.cols.value].filter(Boolean))];
  const sel = keys.map((k) => `${h.C(b.slot, k)} AS ${qi(k)}`).concat(b.open || b.edit ? ['rowid AS "_rid"'] : []).join(', ');
  const params = [];
  const conds = [];
  if (b.filter && b.filter.value != null) { conds.push(`${h.C(b.slot, b.filter.col)} = ?`); params.push(b.filter.value); }
  const cond = scopeCond(b, h, ctx);
  if (cond) { conds.push(cond.sql); params.push(...cond.params); }
  const extra = extraConds(b, h, ctx);
  for (const c of extra) { conds.push(c.sql); params.push(...c.params); }
  const where = andWhere(conds);
  const order = b.sort ? `ORDER BY ${h.C(b.slot, b.sort.col)} ${b.sort.dir === 'asc' ? 'ASC' : 'DESC'}, rowid DESC` : 'ORDER BY rowid DESC';
  const rows = query(`SELECT ${sel} FROM ${h.T(b.slot)} ${where} ${order} LIMIT ${Number(b.limit) || 5}`, params);
  const m = (k) => h.meta(b.slot, k);
  const chev = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="chev"><path d="M9 5l7 7-7 7"/></svg>';
  const inner = (r, n) => `${b.rule ? `<span class="rank">${n + 1}</span>` : ''}
      <span class="item-main"><span class="item-title">${esc(b.cols.title ? fmt(r[b.cols.title], m(b.cols.title)) : '')}</span>
      ${b.cols.subtitle && r[b.cols.subtitle] != null && r[b.cols.subtitle] !== '' ? `<span class="item-sub">${esc(fmt(r[b.cols.subtitle], m(b.cols.subtitle)))}</span>` : ''}</span>
      ${b.cols.value ? `<span class="item-value">${esc(fmt(r[b.cols.value], m(b.cols.value)))}</span>` : ''}`;
  const pencil = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/></svg>';
  const items = rows.map((r, n) => {
    if (b.edit && b.open) {
      // Two targets: the row opens its detail, the pencil edits it.
      return `<div class="row item split"><button class="item-open" data-act="open-row" data-to="${esc(b.open)}" data-row="${esc(r._rid)}">${inner(r, n)}${chev}</button>
      <button class="item-edit" data-act="edit-row" data-block="${esc(ref)}" data-row="${esc(r._rid)}" aria-label="Edit row">${pencil}</button></div>`;
    }
    if (b.edit) return `<button class="row item tap" data-act="edit-row" data-block="${esc(ref)}" data-row="${esc(r._rid)}">${inner(r, n)}<span class="edit-hint" aria-hidden="true">${pencil}</span></button>`;
    if (b.open) return `<button class="row item tap" data-act="open-row" data-to="${esc(b.open)}" data-row="${esc(r._rid)}">${inner(r, n)}${chev}</button>`;
    return `<div class="row item">${inner(r, n)}</div>`;
  }).join('');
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
  return `<section class="block">${b.title ? `<h3 class="block-title">${esc(b.title)}</h3>` : ''}
    <div class="card">${rule}${panel}${items || `<p class="empty">${b.rule || (b.filter && b.filter.value != null) || extra.length ? 'Nothing matches this rule.' : 'Nothing here yet.'}</p>`}</div></section>`;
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
  const vals = query(`SELECT DISTINCT ${h.C(b.slot, b.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, b.col)} IS NOT NULL AND ${h.C(b.slot, b.col)} <> '' ORDER BY 1 LIMIT 30`).map((r) => String(r.v));
  if (sel !== null && !vals.includes(sel)) vals.push(sel);
  const chip = (value, label, on) => `<button class="fchip ${on ? 'on' : ''}" data-act="filter-set" data-block="${esc(ref)}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
  return `<section class="block"><div class="fchips" data-chips="${esc(ref)}" role="group" aria-label="${esc(`Filter: ${colLabel(meta)}`)}">${chip('', 'All', sel === null)}${vals.map((v) => chip(v, v, v === sel)).join('')}</div></section>`;
}

// A run of consecutive link buttons shares one grouped card, like an iOS settings list.
function buttonBlock(b, group) {
  const style = b.style || 'primary';
  const attrs = b.action ? `data-act="flow-${esc(b.action)}" data-slot="${esc(b.slot)}"` : `data-act="go" data-to="${esc(b.to)}"`;
  if (style === 'link') {
    return `<button class="row action nav-link" ${attrs}><span class="nav-link-label">${esc(b.label)}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="chev"><path d="M9 5l7 7-7 7"/></svg></button>`;
  }
  return `<section class="block"><button class="btn ${style === 'primary' ? 'primary ' : ''}wide" ${attrs}>${esc(b.label)}</button></section>`;
}

// The screen split in two: `main` scrolls; `dock` is the logging form of an open flow, which the
// shell pins to the bottom of the screen (thumb reach). Empty when the screen has none.
export function renderScreenParts(iface, screenId, opts = {}) {
  const h = helpers(iface);
  const screen = screenById(iface.spec, screenId) || screenById(iface.spec, homeScreenId(iface.spec));
  const ctx = { iface, screenId: screen.id, row: opts.row ?? null, filters: opts.filters || {}, now: opts.now || null };
  const out = [];
  let dock = '';
  let links = null;
  const flush = () => { if (links) { out.push(`<section class="block"><div class="card">${links.join('')}</div></section>`); links = null; } };
  (screen.blocks || []).forEach((b, i) => {
    const ref = `${screen.id}.${i}`;
    try {
      if (b.type === 'button' && b.style === 'link') { (links ||= []).push(buttonBlock(b)); return; }
      flush();
      if (b.type === 'form') {
        const html = formBlock(b, ref, h, ctx);
        if (!dock && b.scope === 'open' && html.includes('log-sheet')) dock = html; else out.push(html);
      } else if (b.type === 'stats') out.push(statsBlock(b, h, ctx));
      else if (b.type === 'filter') out.push(filterBlock(b, ref, h, ctx));
      else if (b.type === 'chart') out.push(chartBlock(b, h, ctx));
      else if (b.type === 'list') out.push(listBlock(b, ref, h, iface, opts.ruleOpen === ref, ctx));
      else if (b.type === 'button') out.push(buttonBlock(b));
      else if (b.type === 'note') out.push(`<section class="block"><p class="note-block">${esc(b.text)}</p></section>`);
    } catch (e) {
      console.error(e);
      out.push(`<section class="block"><div class="card pad"><p class="empty">This block can't reach its table. Check the bindings in the menu.</p></div></section>`);
    }
  });
  flush();
  return { main: out.join(''), dock };
}

export function renderScreen(iface, screenId, opts = {}) {
  const { main, dock } = renderScreenParts(iface, screenId, opts);
  return main + dock;
}

export function renderBlocks(iface, opts = {}) {
  return renderScreen(iface, homeScreenId(iface.spec), opts);
}

// Insert a row from a form block (addressed by ref). Returns the table written to and where to go next.
// ctx.row is the id of the row the screen was opened for (scope "row"); ctx.screen is the screen id of the form.
export function submitForm(iface, ref, formData, ctx = {}) {
  const b = blockAt(iface.spec, ref);
  const h = helpers(iface);
  if (!b || b.type !== 'form') throw new Error('Not a form');
  if (iface.bindings[b.slot].access !== 'write') throw new Error('This interface only has read access to that table.');
  const cols = [];
  const vals = [];
  const screenId = String(ref).split('.')[0];
  let scope = null;
  if (b.scope) {
    scope = resolveScope(b, { iface, screenId, row: ctx.row ?? null });
    if (!scope || !scope.ok || scope.id == null) throw new Error(scope && scope.mode === 'open' ? 'Start one first.' : 'Open an item first.');
  }
  for (const f of b.fields) {
    const meta = h.meta(b.slot, f.col);
    if (meta.kind === 'ref') continue;
    let v = String(formData.get(f.col) ?? '').trim();
    if (v === '') {
      if (f.optional !== true) throw new Error(`${f.label || colLabel(meta)} is required.`);
      cols.push(h.C(b.slot, f.col)); vals.push(null); // optional and left empty
      continue;
    }
    if (meta.kind === 'number') {
      v = Number(v);
      if (!Number.isFinite(v)) throw new Error(`${f.label || colLabel(meta)} must be a number.`);
    }
    cols.push(h.C(b.slot, f.col));
    vals.push(v);
  }
  if (scope && scope.ref) { cols.push(h.C(b.slot, scope.ref)); vals.push(scope.id); }
  run(`INSERT INTO ${h.T(b.slot)} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
  return { table: h.table(b.slot), then: b.then || null };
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
    if (c.kind === 'date') value = value.slice(0, 10);
    else if (c.kind === 'datetime') value = value.replace(' ', 'T').slice(0, 16);
    return { key: c.key, label: c.label || colLabel(c), kind: c.kind, value };
  });
  return { slot, id: Number(id), table: h.table(slot), label: slotLabel(iface, slot), fields };
}

// Save the edit sheet: a parameterised UPDATE by id. Empty values become NULL.
export function updateRow(iface, slot, id, formData) {
  const h = helpers(iface);
  writable(iface, slot);
  if (!validId(id) || !query(`SELECT 1 AS x FROM ${h.T(slot)} WHERE rowid = ?`, [Number(id)]).length) throw new Error('That row no longer exists.');
  const sets = [];
  const vals = [];
  for (const c of h.need(slot).columns) {
    if (c.kind === 'ref') continue;
    let v = String(formData.get(c.key) ?? '').trim();
    if (v === '') v = null;
    else if (c.kind === 'number') {
      v = Number(v);
      if (!Number.isFinite(v)) throw new Error(`${c.label || colLabel(c)} must be a number.`);
    }
    sets.push(`${h.C(slot, c.key)} = ?`);
    vals.push(v);
  }
  if (!sets.length) throw new Error('Nothing to change.');
  run(`UPDATE ${h.T(slot)} SET ${sets.join(', ')} WHERE rowid = ?`, [...vals, Number(id)]);
  return { table: h.table(slot) };
}

// Rows of other slots of this interface that point at this row (their ref column = id). Only these go with it.
export function deleteImpact(iface, slot, id) {
  const linked = [];
  for (const n of iface.spec.needs) {
    if (n.slot === slot) continue;
    const b = iface.bindings[n.slot];
    if (!b) continue;
    for (const c of n.columns) {
      if (c.kind !== 'ref' || c.to !== slot || !b.columns[c.key]) continue;
      const count = query(`SELECT COUNT(*) AS n FROM ${qi(b.table)} WHERE ${qi(b.columns[c.key])} = ?`, [Number(id)])[0].n;
      linked.push({ slot: n.slot, table: b.table, label: n.label || n.slot, col: c.key, count, writable: b.access === 'write' });
    }
  }
  return { linked, total: linked.reduce((t, l) => t + l.count, 0), blocked: linked.some((l) => l.count > 0 && !l.writable) };
}

// Delete a row and the rows linked to it, in one transaction. Only runs with confirm: true (the sheet's confirmed Delete).
export function deleteRow(iface, slot, id, opts = {}) {
  if (opts.confirm !== true) throw new Error('Deleting needs confirmation.');
  const h = helpers(iface);
  writable(iface, slot);
  if (!validId(id) || !query(`SELECT 1 AS x FROM ${h.T(slot)} WHERE rowid = ?`, [Number(id)]).length) throw new Error('That row no longer exists.');
  const impact = deleteImpact(iface, slot, id);
  if (impact.blocked) throw new Error('This also deletes rows this interface can only read, so nothing was deleted.');
  batch((exec) => {
    for (const l of impact.linked) if (l.count) exec(`DELETE FROM ${qi(l.table)} WHERE ${qi(iface.bindings[l.slot].columns[l.col])} = ?`, [Number(id)]);
    exec(`DELETE FROM ${h.T(slot)} WHERE rowid = ?`, [Number(id)]);
  });
  return { table: h.table(slot), linked: impact.linked.filter((l) => l.count) };
}
