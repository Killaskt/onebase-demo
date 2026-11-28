// Turns a spec + bindings into HTML and parameterised SQL. Nothing in a spec is ever executed as code.
import { query, run, qi } from './db.js';
import { screenById, homeScreenId, blockAt, scopeOf, needOf, screensOf, DATE_KINDS } from './spec.js';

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
  const fields = b.fields.filter((f) => h.meta(b.slot, f.col).kind !== 'ref').map((f) => {
    const meta = h.meta(b.slot, f.col);
    const label = esc(f.label || colLabel(meta));
    const name = esc(f.col);
    let input;
    if (Array.isArray(f.options) && f.options.length) {
      input = `<select name="${name}">${f.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`;
    } else if (meta.kind === 'date') {
      input = `<input type="date" name="${name}" value="${new Date().toLocaleDateString('en-CA')}" required>`;
    } else if (meta.kind === 'datetime') {
      input = `<input type="datetime-local" name="${name}" value="${nowIso()}" required>`;
    } else if (meta.kind === 'number') {
      const attrs = ['min', 'max', 'step'].filter((k) => f[k] != null).map((k) => `${k}="${esc(f[k])}"`).join(' ');
      input = `<input type="number" inputmode="decimal" name="${name}" ${attrs} ${f.step == null ? 'step="any"' : ''} placeholder="${esc(f.placeholder || '')}" required>`;
    } else {
      let list = '';
      if (f.suggest) {
        const vals = query(`SELECT DISTINCT ${h.C(b.slot, f.col)} AS v FROM ${h.T(b.slot)} WHERE ${h.C(b.slot, f.col)} IS NOT NULL ORDER BY 1 LIMIT 30`);
        list = `<datalist id="dl-${dl}-${name}">${vals.map((r) => `<option value="${esc(r.v)}">`).join('')}</datalist>`;
      }
      input = `<input type="text" name="${name}" placeholder="${esc(f.placeholder || '')}" ${f.suggest ? `list="dl-${dl}-${name}"` : ''} autocomplete="off" required>${list}`;
    }
    return `<label class="row field"><span class="field-label">${label}</span>${input}</label>`;
  }).join('');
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
  const items = b.items.map((it) => {
    const expr = it.agg === 'count' ? 'COUNT(*)' : `${it.agg.toUpperCase()}(${h.C(b.slot, it.col)})`;
    const v = query(`SELECT ${expr} AS v FROM ${h.T(b.slot)} ${andWhere(cond ? [cond.sql] : [])}`, cond ? cond.params : [])[0].v;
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
  const dots = points.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(Number(p.y)).toFixed(1)}" r="${i === last || i === iMax ? 3.5 : 2}" class="${i === last || i === iMax ? 'dot strong' : 'dot'}"/>`).join('');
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

function chartBlock(b, h) {
  const t = h.T(b.slot);
  const x = h.C(b.slot, b.x);
  const xMeta = h.meta(b.slot, b.x);
  const yMeta = b.y ? h.meta(b.slot, b.y) : { kind: 'number' };
  let body;
  if (b.groupBy) {
    const g = b.groupBy === 'month' ? `substr(${x}, 1, 7)` : x;
    const agg = b.agg === 'count' ? 'COUNT(*)' : `${b.agg.toUpperCase()}(${h.C(b.slot, b.y)})`;
    const order = b.groupBy === 'month' ? '1 ASC' : '2 DESC';
    const rows = query(`SELECT ${g} AS g, ${agg} AS v FROM ${t} GROUP BY 1 ORDER BY ${order} LIMIT 12`);
    const meta = b.agg === 'count' ? { kind: 'number' } : yMeta;
    body = rows.length ? (b.kind === 'line' && rows.length > 1
      ? lineChart(rows.map((r) => ({ x: r.g, y: r.v })), meta)
      : barChart(rows, meta, b.groupBy === 'month')) : '<p class="empty">No data yet.</p>';
  } else {
    let rows = query(`SELECT ${x} AS x, ${h.C(b.slot, b.y)} AS y FROM ${t} WHERE ${x} IS NOT NULL AND ${h.C(b.slot, b.y)} IS NOT NULL ORDER BY ${x} ASC, rowid ASC`);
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
  const sel = keys.map((k) => `${h.C(b.slot, k)} AS ${qi(k)}`).concat(b.open ? ['rowid AS "_rid"'] : []).join(', ');
  const params = [];
  const conds = [];
  if (b.filter && b.filter.value != null) { conds.push(`${h.C(b.slot, b.filter.col)} = ?`); params.push(b.filter.value); }
  const cond = scopeCond(b, h, ctx);
  if (cond) { conds.push(cond.sql); params.push(...cond.params); }
  const where = andWhere(conds);
  const order = b.sort ? `ORDER BY ${h.C(b.slot, b.sort.col)} ${b.sort.dir === 'asc' ? 'ASC' : 'DESC'}, rowid DESC` : 'ORDER BY rowid DESC';
  const rows = query(`SELECT ${sel} FROM ${h.T(b.slot)} ${where} ${order} LIMIT ${Number(b.limit) || 5}`, params);
  const m = (k) => h.meta(b.slot, k);
  const chev = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="chev"><path d="M9 5l7 7-7 7"/></svg>';
  const items = rows.map((r, n) => `<${b.open ? `button class="row item tap" data-act="open-row" data-to="${esc(b.open)}" data-row="${esc(r._rid)}"` : 'div class="row item"'}>
      ${b.rule ? `<span class="rank">${n + 1}</span>` : ''}
      <span class="item-main"><span class="item-title">${esc(b.cols.title ? fmt(r[b.cols.title], m(b.cols.title)) : '')}</span>
      ${b.cols.subtitle && r[b.cols.subtitle] != null && r[b.cols.subtitle] !== '' ? `<span class="item-sub">${esc(fmt(r[b.cols.subtitle], m(b.cols.subtitle)))}</span>` : ''}</span>
      ${b.cols.value ? `<span class="item-value">${esc(fmt(r[b.cols.value], m(b.cols.value)))}</span>` : ''}
      ${b.open ? chev : ''}
    </${b.open ? 'button' : 'div'}>`).join('');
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
    <div class="card">${rule}${panel}${items || `<p class="empty">${b.rule || (b.filter && b.filter.value != null) ? 'Nothing matches this rule.' : 'Nothing here yet.'}</p>`}</div></section>`;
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

export function renderScreen(iface, screenId, opts = {}) {
  const h = helpers(iface);
  const screen = screenById(iface.spec, screenId) || screenById(iface.spec, homeScreenId(iface.spec));
  const ctx = { iface, screenId: screen.id, row: opts.row ?? null };
  const out = [];
  let links = null;
  const flush = () => { if (links) { out.push(`<section class="block"><div class="card">${links.join('')}</div></section>`); links = null; } };
  (screen.blocks || []).forEach((b, i) => {
    const ref = `${screen.id}.${i}`;
    try {
      if (b.type === 'button' && b.style === 'link') { (links ||= []).push(buttonBlock(b)); return; }
      flush();
      if (b.type === 'form') out.push(formBlock(b, ref, h, ctx));
      else if (b.type === 'stats') out.push(statsBlock(b, h, ctx));
      else if (b.type === 'chart') out.push(chartBlock(b, h));
      else if (b.type === 'list') out.push(listBlock(b, ref, h, iface, opts.ruleOpen === ref, ctx));
      else if (b.type === 'button') out.push(buttonBlock(b));
      else if (b.type === 'note') out.push(`<section class="block"><p class="note-block">${esc(b.text)}</p></section>`);
    } catch (e) {
      console.error(e);
      out.push(`<section class="block"><div class="card pad"><p class="empty">This block can't reach its table. Check the bindings in the menu.</p></div></section>`);
    }
  });
  flush();
  return out.join('');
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
    if (v === '') throw new Error(`${f.label || colLabel(meta)} is required.`);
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
