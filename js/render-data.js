// Toolkit v2 (OneBase 0.15.0): the HTML of the data-shaped pieces: matrix, board, calendar (containers that read a whole
// slot) and heatmap, sparkline (elements). Pure strings over js/data-shapes.js, plus the queries that feed them (one per
// piece, parameterised, through the renderer's own condition builders so where, range and the screen's filters and
// searches apply as they do to a list). The contract is docs/toolkit-v2-spec.md; the pixels are tokens in styles.css.
//
// Like js/render-toolkit.js this draws through an env: { h, ctx, rc, cache, child, row(node, addr, rowObj) -> html,
// prep(node, rows, slot) }. `row` draws a node for one row of a slot (a matrix cell, a board card).
import { qi } from './db.js';
import { esc, cq, extraConds, andWhere, currentNow, scopeCond, fmt } from './render.js';
import { scopeOf, nodeAt } from './spec.js';
import { parseTime, WEEKDAY_NAMES } from './times.js';
import { sharedClasses } from './render-toolkit.js';
import {
  matrixAxis, visiblePositions, axisFill, axisName, placeRows, boardColumns, neighbours, monthGrid, weekGrid, rowsByDay, heatLevel,
  heatmapGrid, bucketKeys, sparkSeries, sparkPath, ymd, parseDay, weekTitle, MONTH_NAMES,
  HEATMAP_DEFAULT_WEEKS, SPARK_BUCKETS,
} from './data-shapes.js';
import { BACKLINKS_DEFAULT, sparkRange, plainEmpty } from './toolkit.js';

const nowOf = (ctx) => ctx.now || currentNow();
const navOffset = (ctx, addr) => { const n = Number(ctx.filters && ctx.filters[`nav:${addr}`]); return Number.isInteger(n) && Math.abs(n) <= 520 ? n : 0; };
const selDay = (ctx, addr) => { const v = ctx.filters && ctx.filters[`sel:${addr}`]; return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
const dayCol = (h, slot, key) => `substr(${h.C(slot, key)}, 1, 10)`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ROW_LIMIT = 1000;

// Every row of a slot as { id, values }, with the node's where, the screen's filters and searches, and `extra` conditions.
function loadRows(slot, h, ctx, { where, extra = [], order = 'rowid ASC', limit = ROW_LIMIT } = {}) {
  const need = h.need(slot);
  const sel = ['rowid AS "__rid"', ...need.columns.map((c) => `${h.C(slot, c.key)} AS ${qi(c.key)}`)].join(', ');
  const conds = [...extraConds({ slot, where }, h, ctx), ...extra];
  const rows = cq(`SELECT ${sel} FROM ${h.T(slot)} ${andWhere(conds.map((c) => c.sql))} ORDER BY ${order} LIMIT ?`, [...conds.flatMap((c) => c.params), limit]);
  return rows.map((r) => { const { __rid, ...values } = r; return { id: Number(__rid), values }; });
}
const dayRange = (h, slot, key, from, to) => ({ sql: `(${dayCol(h, slot, key)} >= ? AND ${dayCol(h, slot, key)} <= ?)`, params: [from, to] });

// The scope of a heatmap or sparkline: open and row as on a stats block, parent for the enclosing row of a template.
function scopeConditions(n, h, ctx, rc) {
  if (!n.scope) return [];
  if (n.scope === 'parent') {
    const row = rc && rc[rc.length - 1];
    const sc = row ? scopeOf(ctx.iface.spec, { slot: n.of, scope: 'parent' }, ctx.screenId, row.slot) : null;
    return sc ? [{ sql: `${h.C(n.of, sc.ref)} = ?`, params: [row.id] }] : [{ sql: '0', params: [] }];
  }
  const c = scopeCond({ type: 'stats', slot: n.of, scope: n.scope }, h, ctx);
  return c ? [c] : [];
}

// ---------- previous / next ----------
function navBar(addr, title, unit, moved) {
  const btn = (dir, label, ch) => `<button type="button" class="tk-nav-btn" data-act="tk-nav" data-node="${esc(addr)}" data-dir="${dir}" aria-label="${esc(label)}"><span aria-hidden="true">${ch}</span></button>`;
  return `<div class="tk-nav">${btn(-1, `Previous ${unit}`, '‹')}<span class="tk-nav-title" aria-live="polite">${esc(title)}</span>${moved ? `<button type="button" class="tk-nav-now" data-act="tk-nav" data-node="${esc(addr)}" data-dir="0">${unit === 'month' ? 'This month' : 'This week'}</button>` : ''}${btn(1, `Next ${unit}`, '›')}</div>`;
}

// ---------- matrix ----------
function axesOf(n, addr, h, ctx) {
  const o = { now: nowOf(ctx), offset: navOffset(ctx, addr) };
  return { xa: matrixAxis(n.x, h.meta(n.slot, n.x.col), o), ya: matrixAxis(n.y, h.meta(n.slot, n.y.col), o) };
}

export function matrixHtml(n, addr, env) {
  const { h, ctx } = env;
  const { xa, ya } = axesOf(n, addr, h, ctx);
  const dated = [xa, ya].find((a) => a.range);
  const rows = loadRows(n.slot, h, ctx, { where: n.where, extra: dated ? [dayRange(h, n.slot, dated.col, dated.range.from, dated.range.to)] : [] });
  if (env.prep) env.prep(n.cell, rows, n.slot);
  const cells = placeRows(rows, xa, ya);
  const hi = (a, i) => (n.today === true && a.today === i ? ' tk-mx-now' : '');
  // 0.18.0: empty weekend columns and unused hours are not drawn; a toggle grid (habit ticks) keeps every day so past days can be filled in.
  const usedX = new Set(), usedY = new Set();
  for (const k of cells.keys()) { const [a, b] = k.split(',').map(Number); usedX.add(a); usedY.add(b); }
  const vo = { keepAll: n.add === 'toggle', canAdd: n.add === true };
  const xs = visiblePositions(xa, usedX, vo);
  const ys = visiblePositions(ya, usedY, vo);
  const todayShown = xa.today >= 0 || ya.today >= 0;
  const colH = xs.map((i) => `<div class="tk-mx-colh${hi(xa, i)}" role="columnheader"><span>${esc(xa.labels[i])}</span>${xa.subs[i] ? `<small>${esc(xa.subs[i])}</small>` : ''}</div>`).join('');
  const cellHtml = (xi, yi) => {
    const rs = cells.get(`${xi},${yi}`) || [];
    const name = `${axisName(xa, xi)}, ${axisName(ya, yi)}`;
    const now = n.today === true && (xa.today === xi || ya.today === yi) ? ' tk-mx-now' : '';
    const inner = rs.map((r) => env.row(n.cell, `${addr}/c`, { slot: n.slot, id: r.id, values: r.values })).join('');
    const at = `data-node="${esc(addr)}" data-x="${xi}" data-y="${yi}"`;
    if (!rs.length) {
      // A "+" only on today's column or row; elsewhere the cell is still a tap target but draws nothing (very faint when no day is today).
      if (n.add === true) {
        const isToday = xa.today === xi || ya.today === yi;
        const plus = isToday ? '+' : todayShown ? '' : '+';
        return `<button type="button" class="tk-mx-cell tk-mx-empty tk-mx-tap${now}${isToday ? '' : ' tk-mx-quiet'}" role="gridcell" data-act="matrix-add" ${at} aria-label="Add: ${esc(name)}"><span aria-hidden="true">${plus}</span></button>`;
      }
      if (n.add === 'toggle') return `<button type="button" class="tk-mx-cell tk-mx-empty tk-mx-tap${now}" role="gridcell" data-act="matrix-tap" ${at} aria-pressed="false" aria-label="${esc(name)}: not done"><span aria-hidden="true"></span></button>`;
      return `<div class="tk-mx-cell tk-mx-empty${now}" role="gridcell" aria-label="${esc(name)}"></div>`;
    }
    if (n.add === 'toggle') return `<button type="button" class="tk-mx-cell tk-mx-on tk-mx-tap${now}" role="gridcell" data-act="matrix-tap" ${at} aria-pressed="true" aria-label="${esc(name)}: done. Tap to remove">${inner}</button>`;
    return `<div class="tk-mx-cell tk-mx-on${now}" role="gridcell" aria-label="${esc(name)}">${inner}</div>`;
  };
  const body = ys.map((yi) => `<div class="tk-mx-rowh${hi(ya, yi)}" role="rowheader"><span>${esc(ya.labels[yi])}</span>${ya.subs[yi] ? `<small>${esc(ya.subs[yi])}</small>` : ''}</div>${xs.map((xi) => cellHtml(xi, yi)).join('')}`).join('');
  const nav = n.nav === true && dated ? navBar(addr, weekTitle(dated.keys), 'week', navOffset(ctx, addr) !== 0) : '';
  const empty = !rows.length && n.empty ? `<p class="empty tk-empty">${esc(plainEmpty(n.empty, false))}</p>` : '';
  return `<div class="tk ${sharedClasses(n, true).join(' ')} tk-matrix">${nav}<div class="tk-mx-scroll" tabindex="0" role="group" aria-label="Table, scrolls sideways"><div class="tk-mx-grid" role="grid" style="--mx-cols:${xs.length}${xs.length <= 5 ? ";--mx-rowh:4.5rem" : ""}"><div class="tk-mx-corner" role="presentation"></div>${colH}${body}</div></div>${empty}</div>`;
}

// What a tap on a matrix cell stands for: the slot, the column values it fixes, a readable name and the rows already there.
export function matrixCell(iface, addr, xi, yi, ctx) {
  const hit = nodeAt(iface.spec, addr);
  if (!hit || hit.node.type !== 'matrix') throw new Error('That table is no longer on this screen.');
  const n = hit.node;
  const h = { need: (s) => iface.spec.needs.find((x) => x.slot === s), meta: (s, k) => iface.spec.needs.find((x) => x.slot === s).columns.find((c) => c.key === k) };
  const o = { now: nowOf(ctx), offset: navOffset(ctx, addr) };
  const xa = matrixAxis(n.x, h.meta(n.slot, n.x.col), o);
  const ya = matrixAxis(n.y, h.meta(n.slot, n.y.col), o);
  if (!Number.isInteger(xi) || !Number.isInteger(yi) || xi < 0 || yi < 0 || xi >= xa.keys.length || yi >= ya.keys.length) throw new Error('That cell is no longer there.');
  return { node: n, slot: n.slot, fixed: { [n.x.col]: axisFill(xa, xi), [n.y.col]: axisFill(ya, yi) }, label: `${axisName(xa, xi)} · ${axisName(ya, yi)}`, xa, ya, xi, yi };
}

// The SQL condition for "this row sits at position i of this axis" (a tap on a cell finds its rows with it).
export function axisCond(h, slot, axis, i) {
  const C = h.C(slot, axis.col);
  if (axis.by === 'options') return { sql: `${C} = ?`, params: [String(axis.keys[i])] };
  if (axis.by === 'hour') return { sql: `CAST(substr(${C}, 1, 2) AS INTEGER) = ?`, params: [axis.keys[i]] };
  if (axis.kind === 'weekday') return { sql: `${C} = ?`, params: [axis.keys[i]] };
  return { sql: `substr(${C}, 1, 10) = ?`, params: [String(axis.keys[i])] };
}

// ---------- board ----------
function openAround(n, html, row, env) {
  if (typeof n.open !== 'string' || !html) return html;
  return `<button type="button" class="tk-open" data-act="open-row" data-to="${esc(n.open)}" data-row="${esc(row.id)}">${html}</button>`;
}
export function boardHtml(n, addr, env) {
  const { h, ctx } = env;
  const meta = h.meta(n.slot, n.col);
  const options = Array.isArray(meta && meta.options) ? meta.options : [];
  const order = n.sort && h.meta(n.slot, n.sort.col) ? `${h.C(n.slot, n.sort.col)} ${n.sort.dir === 'desc' ? 'DESC' : 'ASC'}, rowid ASC` : 'rowid ASC';
  const rows = loadRows(n.slot, h, ctx, { where: n.where, order, limit: n.limit || 50 });
  if (env.prep) env.prep(n.template, rows, n.slot);
  const cols = boardColumns(options, rows, n.col);
  const colHtml = cols.map((c, i) => {
    const nb = c.other ? { prev: null, next: options[0] ?? null } : neighbours(options, i);
    const cards = c.rows.map((r) => {
      const row = { slot: n.slot, id: r.id, values: r.values };
      const card = openAround(n, env.row(n.template, `${addr}/t`, row), row, env);
      const mv = n.move === true ? `<div class="tk-bmove">${nb.prev ? `<button type="button" class="tk-bmv" data-act="board-move" data-node="${esc(addr)}" data-row="${esc(r.id)}" data-to="${esc(nb.prev)}" aria-label="Move to ${esc(nb.prev)}"><span aria-hidden="true">‹</span> <span class="tk-bmv-t">${esc(nb.prev)}</span></button>` : '<span class="tk-bmv-gap"></span>'}${nb.next ? `<button type="button" class="tk-bmv tk-bmv-next" data-act="board-move" data-node="${esc(addr)}" data-row="${esc(r.id)}" data-to="${esc(nb.next)}" aria-label="Move to ${esc(nb.next)}"><span class="tk-bmv-t">${esc(nb.next)}</span> <span aria-hidden="true">›</span></button>` : '<span class="tk-bmv-gap"></span>'}</div>` : '';
      return `<div class="tk-bcard">${card}${mv}</div>`;
    }).join('');
    return `<section class="tk-bcol" aria-label="${esc(c.option)}, ${plural(c.rows.length, 'card', 'cards')}"><header class="tk-bcol-h"><span class="tk-bcol-t">${esc(c.option)}</span><span class="tk-bcol-n">${c.rows.length}</span></header><div class="tk-bcol-body">${cards || '<p class="tk-bcol-empty">Nothing here</p>'}</div></section>`;
  }).join('');
  const empty = !rows.length && n.empty ? `<p class="empty tk-empty">${esc(plainEmpty(n.empty, false))}</p>` : '';
  return `<div class="tk ${sharedClasses(n, true).join(' ')} tk-board"><div class="tk-board-cols" tabindex="0" role="group" aria-label="Board, scrolls sideways">${colHtml}</div>${empty}</div>`;
}

// ---------- calendar ----------
// The first text-like column that is not the date: a day's entry shows it when the node has no template.
function plainTitle(h, n) {
  const c = h.need(n.slot).columns.find((x) => ['text', 'choice', 'longtext'].includes(x.kind) && x.key !== n.col);
  return c ? c.key : null;
}
function plainRow(h, n, r) {
  const need = h.need(n.slot);
  const t = plainTitle(h, n);
  const tm = need.columns.find((x) => x.kind === 'time');
  const title = t && r.values[t] !== null && r.values[t] !== undefined && r.values[t] !== '' ? String(r.values[t]) : 'Entry';
  const when = tm && r.values[tm.key] ? `<span class="tk-cal-time">${esc(fmt(r.values[tm.key], tm))}</span>` : '';
  const dm = h.meta(n.slot, n.col);
  const dt = dm && dm.kind === 'datetime' && /T\d{2}:\d{2}/.test(String(r.values[n.col] ?? '')) && !tm ? `<span class="tk-cal-time">${esc(String(r.values[n.col]).slice(11, 16))}</span>` : '';
  return `<div class="tk-cal-plain">${when || dt}<span class="tk-cal-title">${esc(title)}</span></div>`;
}
export function calendarHtml(n, addr, env) {
  const { h, ctx } = env;
  const now = nowOf(ctx);
  const week = n.view === 'week';
  const off = n.nav === false ? 0 : navOffset(ctx, addr);
  const grid = week ? weekGrid(now, off) : monthGrid(now, off);
  const rows = loadRows(n.slot, h, ctx, { where: n.where, extra: [dayRange(h, n.slot, n.col, grid.from, grid.to)] });
  const byDay = rowsByDay(rows, n.col);
  const today = ymd(now);
  const inGrid = (d) => grid.cells.some((c) => c.day === d);
  let sel = selDay(ctx, addr);
  if (!sel || !inGrid(sel)) sel = inGrid(today) ? today : grid.cells.find((c) => c.inMonth).day;
  const mark = ['dot', 'count', 'heat'].includes(n.mark) ? n.mark : 'dot';
  const max = Math.max(0, ...[...byDay.values()].map((v) => v.length));
  const head = WEEKDAY_NAMES.map((d) => `<span class="tk-cal-wd" aria-hidden="true">${d.slice(0, 3)}</span>`).join('');
  const days = grid.cells.map((c) => {
    const k = (byDay.get(c.day) || []).length;
    const dn = Number(c.day.slice(8));
    const label = `${dn} ${MONTH_NAMES[Number(c.day.slice(5, 7)) - 1]}${k ? `, ${plural(k, 'entry', 'entries')}` : ''}`;
    const m = mark === 'count' ? (k ? `<span class="tk-cal-count">${k}</span>` : '') : mark === 'dot' ? (k ? '<span class="tk-cal-dot"></span>' : '') : '';
    const cls = ['tk-cal-day', c.inMonth ? '' : 'tk-cal-out', c.day === today ? 'tk-cal-today' : '', c.day === sel ? 'tk-cal-sel' : '', mark === 'heat' ? `tk-heat-${heatLevel(k, max)}` : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-act="cal-pick" data-node="${esc(addr)}" data-day="${esc(c.day)}" aria-pressed="${c.day === sel}" aria-label="${esc(label)}"><span class="tk-cal-n">${dn}</span>${m}</button>`;
  }).join('');
  const selRows = (byDay.get(sel) || []).slice();
  const tcol = h.need(n.slot).columns.find((x) => x.kind === 'time');
  if (tcol) selRows.sort((a, b) => String(parseTime(a.values[tcol.key]) ?? '99').localeCompare(String(parseTime(b.values[tcol.key]) ?? '99')));
  if (n.template && env.prep) env.prep(n.template, selRows, n.slot);
  const list = selRows.map((r) => {
    const row = { slot: n.slot, id: r.id, values: r.values };
    const inner = n.template ? env.row(n.template, `${addr}/t`, row) : plainRow(h, n, r);
    return `<div class="tk-cal-item">${openAround(n, inner, row, env)}</div>`;
  }).join('');
  const sd = parseDay(sel);
  const selTitle = `${WEEKDAY_NAMES[((sd.getDay() + 6) % 7)]} ${sd.getDate()} ${MONTH_NAMES[sd.getMonth()]}`;
  const addBtn = n.add === true ? `<button type="button" class="btn tk-act tk-cal-add" data-act="cal-add" data-node="${esc(addr)}" data-day="${esc(sel)}">Add</button>` : '';
  const title = grid.title;
  const nav = n.nav === false ? `<div class="tk-nav"><span class="tk-nav-title">${esc(title)}</span></div>` : navBar(addr, title, week ? 'week' : 'month', off !== 0);
  return `<div class="tk ${sharedClasses(n, true).join(' ')} tk-calendar tk-cal-${week ? 'week' : 'month'}">${nav}<div class="tk-cal-grid" role="group" aria-label="${esc(title)}">${head}${days}</div><div class="tk-cal-panel"><div class="tk-cal-panel-h"><span class="tk-cal-panel-t">${esc(selTitle)}</span>${addBtn}</div>${list || `<p class="empty tk-empty">${esc(n.empty ? plainEmpty(n.empty, false, 'Nothing on this day.') : 'Nothing on this day.')}</p>`}</div></div>`;
}

// ---------- heatmap ----------
export function heatmapHtml(n, addr, env) {
  const { h, ctx, rc } = env;
  const now = nowOf(ctx);
  const weeks = n.weeks || HEATMAP_DEFAULT_WEEKS;
  const base = heatmapGrid(new Map(), weeks, now);
  const v = n.value && n.value.agg ? n.value : { agg: 'count' };
  const expr = v.agg === 'count' ? 'COUNT(*)' : `${String(v.agg).toUpperCase()}(${h.C(n.of, v.col)})`;
  const conds = [...scopeConditions(n, h, ctx, rc), ...extraConds({ slot: n.of, where: n.where }, h, ctx), dayRange(h, n.of, n.col, base.from, base.to)];
  const rows = cq(`SELECT ${dayCol(h, n.of, n.col)} AS "d", ${expr} AS "v" FROM ${h.T(n.of)} ${andWhere(conds.map((c) => c.sql))} GROUP BY 1`, conds.flatMap((c) => c.params));
  const grid = heatmapGrid(new Map(rows.map((r) => [r.d, Number(r.v)])), weeks, now);
  const active = grid.weeks.flat().filter((d) => d.v > 0).length;
  const unit = v.agg === 'count' ? 'entries' : (v.col || 'value');
  const cells = grid.weeks.map((col) => col.map((d) => `<span class="tk-heat-c tk-heat-${d.level}${d.future ? ' tk-heat-future' : ''}" title="${esc(`${d.day}: ${d.v}`)}"></span>`).join('')).join('');
  const aria = `${weeks} weeks: ${active ? `${plural(active, 'day', 'days')} with ${unit}` : `no ${unit}`}`;
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-heat" role="img" aria-label="${esc(aria)}" style="--heat-weeks:${grid.weeks.length}"><div class="tk-heat-grid" aria-hidden="true">${cells}</div></div>`;
}

// ---------- sparkline ----------
const bucketSql = (h, slot, key, bucket) => {
  const d = dayCol(h, slot, key);
  if (bucket === 'week') return `date(${d}, '-' || ((CAST(strftime('%w', ${d}) AS INTEGER) + 6) % 7) || ' days')`;
  if (bucket === 'month') return `substr(${d}, 1, 7) || '-01'`;
  return d;
};
export function sparklineHtml(n, addr, env) {
  const { h, ctx, rc } = env;
  const now = nowOf(ctx);
  const bucket = ['day', 'week', 'month'].includes(n.bucket) ? n.bucket : 'day';
  const agg = n.y ? (n.agg || 'sum') : 'count';
  const keys = bucketKeys(bucket, now);
  const expr = agg === 'count' ? 'COUNT(*)' : `${agg.toUpperCase()}(${h.C(n.of, n.y)})`;
  const conds = [...scopeConditions(n, h, ctx, rc), ...extraConds({ slot: n.of, where: n.where, range: sparkRange(n) }, h, ctx), dayRange(h, n.of, n.x, keys[0], ymd(now))];
  const rows = cq(`SELECT ${bucketSql(h, n.of, n.x, bucket)} AS "b", ${expr} AS "v" FROM ${h.T(n.of)} ${andWhere(conds.map((c) => c.sql))} GROUP BY 1`, conds.flatMap((c) => c.params));
  const series = sparkSeries(new Map(rows.filter((r) => r.b && r.v !== null).map((r) => [r.b, Number(r.v)])), keys, agg);
  const p = sparkPath(series, 100, 32);
  const have = series.filter((s) => s.v !== null);
  const last = have.length ? have[have.length - 1].v : null;
  const per = bucket === 'day' ? 'days' : bucket === 'week' ? 'weeks' : 'months';
  const aria = have.length ? `Trend over the last ${SPARK_BUCKETS[bucket]} ${per}: latest ${Math.round(last * 100) / 100}, from ${Math.round(p.min * 100) / 100} to ${Math.round(p.max * 100) / 100}` : `No data in the last ${SPARK_BUCKETS[bucket]} ${per}`;
  const body = p.line
    ? `<svg class="tk-spark-svg" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="tk-spark-area" d="${p.area}"/><path class="tk-spark-line" d="${p.line}" vector-effect="non-scaling-stroke" fill="none"/></svg><span class="tk-spark-dot" style="left:${p.last.x}%;top:${(p.last.y / 32) * 100}%"></span>`
    : `<svg class="tk-spark-svg" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="tk-spark-flat" d="M3 16L97 16" vector-effect="non-scaling-stroke" fill="none"/></svg>`;
  const none = !have.length && typeof n.empty === 'string' && n.empty.trim() ? `<p class="tk-spark-empty">${esc(plainEmpty(n.empty, false))}</p>` : '';
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-spark" role="img" aria-label="${esc(aria)}">${body}</div>${none}`;
}


// ---------- backlinks ----------
// The rows of slot `of` whose ref column `ref` points at the enclosing row ("mentioned in"), newest first, `limit` of them
// (5 by default), each drawn with `template` or, without one, as one line of its first text column.
export function backlinksHtml(n, addr, env) {
  const { h, ctx, rc } = env;
  const row = rc && rc[rc.length - 1];
  if (!row) return '';
  const conds = [{ sql: `${h.C(n.of, n.ref)} = ?`, params: [row.id] }];
  const limit = Number.isInteger(n.limit) ? n.limit : BACKLINKS_DEFAULT;
  const rows = loadRows(n.of, h, ctx, { where: n.where, extra: conds, order: 'rowid DESC', limit });
  const all = [...extraConds({ slot: n.of, where: n.where }, h, ctx), ...conds];
  const total = cq(`SELECT COUNT(*) AS "c" FROM ${h.T(n.of)} ${andWhere(all.map((c) => c.sql))}`, all.flatMap((c) => c.params))[0];
  const count = total ? Number(total.c) : rows.length;
  if (!rows.length) return n.empty ? `<div class="tk ${sharedClasses(n, false).join(' ')} tk-backlinks"><p class="empty tk-empty">${esc(n.empty)}</p></div>` : '';
  if (n.template && env.prep) env.prep(n.template, rows, n.of);
  const need = h.need(n.of);
  const titleCol = (need.columns.find((c) => ['text', 'longtext'].includes(c.kind)) || need.columns.find((c) => c.kind !== 'ref') || {}).key;
  const items = rows.map((r) => {
    const body = n.template
      ? env.row(n.template, `${addr}/t`, { slot: n.of, id: r.id, values: r.values })
      : `<span class="tk-bl-line">${esc(titleCol ? fmt(r.values[titleCol], h.meta(n.of, titleCol)) : `#${r.id}`)}</span>`;
    return body ? `<li class="tk-bl-item">${body}</li>` : '';
  }).join('');
  const more = count > rows.length ? `<span class="tk-bl-more">${esc(`+${count - rows.length} more`)}</span>` : '';
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-backlinks" role="group" aria-label="${esc(`Mentioned in ${plural(count, 'place', 'places')}`)}"><p class="tk-bl-title">Mentioned in${more}</p><ul class="tk-bl-list">${items}</ul></div>`;
}
