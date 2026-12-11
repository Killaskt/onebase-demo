// Toolkit v2 (OneBase 0.14.0): the HTML of the new containers (stack, row, grid, section, scroller) and elements (text,
// number, badge, icon, ring, divider, spacer). Pure strings: no DOM, no database of its own (values come from
// js/values.js through resolveValue). The contract is docs/toolkit-v2-spec.md; the pixel values live in styles.css as
// tokens (--sp-*, --t-*, tones), so this file only emits names (tk-gap-md, tk-tone-good, tk-surface-card ...).
//
// One entry point: toolkitHtml(node, addr, env). env is how the caller (js/render.js) plugs the node into either a screen
// or a template row: { h, ctx, rc, cache, child(c, addr) -> html, action(n, addr) -> html, whenOk(when) -> bool }.
// `child` draws any node that is not a toolkit node (today's blocks at screen level, cards and lines inside templates) and
// also the toolkit children of a container, so nesting works the same on both sides.
import { esc, fmt, calcFormat } from './render.js';
import { fmtDuration } from './spec.js';
import { resolveValue, percentChangeText } from './values.js';
import { parseTags } from './tags.js';
import { matrixHtml, boardHtml, calendarHtml, heatmapHtml, sparklineHtml, backlinksHtml } from './render-data.js';
import { insightHtml } from './render-insight.js';
import { SPACE_STEPS, TONES, ROLES, SURFACES, ALIGNS, JUSTIFY, GRID_ASPECTS, NUMBER_SIZES, ICON_SIZES, RING_SIZES, SPACER_SIZES, PAGER_MAX_PAGES, isContainerType, plainEmpty } from './toolkit.js';

const pick = (v, list, dflt = null) => (list.includes(v) ? v : dflt);
const isBlank = (v) => v === null || v === undefined || v === '';
const cleanNum = (n) => Math.round(Number(n) * 1e6) / 1e6;

// The classes every container and element can carry (shared attributes). Defaults emit nothing: the CSS has them.
export function sharedClasses(n, container) {
  const c = [container ? 'tk-c' : 'tk-e'];
  const gap = pick(n.gap, SPACE_STEPS); if (gap) c.push(`tk-gap-${gap}`);
  const pad = pick(n.pad, SPACE_STEPS); if (pad) c.push(`tk-pad-${pad}`);
  const surface = pick(n.surface, SURFACES); if (surface && surface !== 'plain') c.push(`tk-surface-${surface}`);
  const tone = pick(n.tone, TONES); if (tone && tone !== 'default') c.push(`tk-tone-${tone}`);
  const align = pick(n.align, ALIGNS); if (align && align !== 'stretch') c.push(`tk-align-${align}`);
  return c;
}

// ---- pure maths ----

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
// Text with line breaks as paragraphs: blank lines split paragraphs, single line breaks stay as line breaks. Escaped.
export function paragraphsHtml(s) {
  const paras = String(s ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paras.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

// ---- values ----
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

// ---- elements ----
function textHtml(n, env) {
  const role = pick(n.role, ROLES, 'body');
  const body = paragraphsHtml(fillTokens(n.text, env));
  if (!body) return '';
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-text tk-role-${role}">${body}</div>`;
}

// "1 days" -> "1 day": a plural unit word drops its s for exactly one. Only plain count words, so "kg" or "min" stay as they are.
const SINGULAR_UNITS = { days: 'day', weeks: 'week', hours: 'hour', months: 'month', years: 'year', reps: 'rep', sets: 'set', cups: 'cup', items: 'item', times: 'time', steps: 'step', meals: 'meal', glasses: 'glass', pages: 'page', books: 'book', plants: 'plant' };
export const unitFor = (unit, raw) => {
  if (typeof unit !== 'string') return unit;
  const n = Math.abs(Number(raw));
  return n === 1 && SINGULAR_UNITS[unit.trim().toLowerCase()] ? unit.replace(/^(\s*)(\S+)/, (m, sp, w) => sp + (w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase() ? SINGULAR_UNITS[w.toLowerCase()][0].toUpperCase() + SINGULAR_UNITS[w.toLowerCase()].slice(1) : SINGULAR_UNITS[w.toLowerCase()])) : unit;
};

function numberHtml(n, env) {
  const res = valueOf(n.value, env);
  const size = pick(n.size, NUMBER_SIZES, 'md');
  const phrase = !!(res.meta && res.meta.phrase && !n.format);
  // A phrase ("12" + "days overdue", "due today", "3 days ago") draws its words at caption size next to the number (0.18.0).
  const text = phrase ? res.meta.big : figureText(res, n.format);
  const unitText = phrase ? res.meta.cap : unitFor(n.unit, res.raw);
  const unit = unitText ? `<span class="tk-number-unit${phrase ? ' tk-number-cap' : ''}">${esc(unitText)}</span>` : '';
  const trend = n.trend != null ? trendView(valueOf(n.trend, env).raw, n.better) : null;
  const trendHtml = trend ? `<span class="tk-trend tk-trend-${trend.tone}" aria-label="${esc(`${trend.dir === 'up' ? 'Up' : trend.dir === 'down' ? 'Down' : 'Unchanged'} ${trend.text}`)}"><span aria-hidden="true">${trend.arrow}</span> ${esc(trend.text)}</span>` : '';
  const label = n.label ? `<span class="tk-number-label">${esc(n.label)}</span>` : '';
  const aria = `${n.label ? `${n.label}: ` : ''}${phrase ? res.text : `${text || 'no value'}${unitText ? ` ${unitText}` : ''}`}`;
  // A figure of 5 or more characters tells its tile how many it holds (--tk-chars on the number), so a grid tile can scale it (styles.css).
  const chars = [...String(text || '')].length;
  const value = phrase && !text ? '' : `<span class="tk-number-value">${esc(text || '—')}</span>`;
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-number tk-size-${size}${phrase ? ` tk-phrase${res.meta.late ? ' tk-phrase-late' : ''}` : ''}" role="group" aria-label="${esc(aria)}"${chars >= 5 ? ` style="--tk-chars:${chars}"` : ''}>${label}<span class="tk-number-main">${value}${unit}</span>${trendHtml}</div>`;
}

// One chip, or (a tags column) one chip per tag.
function badgeHtml(n, env) {
  let items = [];
  if (n.text != null) items = [fillTokens(n.text, env)];
  else {
    const res = valueOf(n.value, env);
    if (res.meta && res.meta.kind === 'tags') items = parseTags(res.raw);
    else if (!isBlank(res.raw)) items = [res.text];
  }
  items = items.map((s) => String(s).trim()).filter(Boolean);
  if (!items.length) return '';
  return `<span class="tk ${sharedClasses(n, false).join(' ')} tk-badges">${items.map((t) => `<span class="tk-badge">${esc(t)}</span>`).join('')}</span>`;
}

function iconHtml(n) {
  const size = pick(n.size, ICON_SIZES, 'md');
  return `<span class="tk ${sharedClasses(n, false).join(' ')} tk-icon tk-icon-${size}" aria-hidden="true">${esc(n.emoji)}</span>`;
}

function ringHtml(n, env) {
  const vr = valueOf(n.value, env);
  const gr = typeof n.goal === 'number' ? { raw: n.goal, text: calcFormat(n.goal, null), meta: null } : valueOf(n.goal, env);
  const g = ringGeometry(vr.raw, gr.raw);
  const size = pick(n.size, RING_SIZES, 'md');
  const vText = isBlank(vr.raw) ? '0' : vr.text;
  const cr = n.center != null ? valueOf(n.center, env) : null; // 0.18.0: the middle can show another figure (what is left)
  const cText = cr ? (isBlank(cr.raw) ? '0' : cr.text) : vText;
  const gText = g.goal > 0 ? (gr.text || String(cleanNum(g.goal))) : '';
  const pct = Math.round(g.pct);
  const state = g.over ? 'over' : g.met ? 'met' : 'part';
  const aria = g.goal > 0
    ? `${n.label ? `${n.label}: ` : ''}${cr ? `${cText}${n.unit ? ` ${n.unit}` : ''} (${vText} of ${gText})` : `${vText} of ${gText}${n.unit ? ` ${n.unit}` : ''}`}, ${g.over ? 'over the goal' : `${pct}%`}`
    : `${n.label ? `${n.label}: ` : ''}${vText}, no goal set`;
  const label = n.label ? `<span class="tk-ring-label">${esc(n.label)}</span>` : '';
  const unit = n.unit ? `<small class="tk-ring-unit">${esc(n.unit)}</small>` : '';
  // r = 15.9155 makes the circumference 100, so the dash length is the percent.
  const svg = `<svg class="tk-ring-svg" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle class="tk-ring-track" cx="18" cy="18" r="15.9155" fill="none" stroke-width="3.2"/><circle class="tk-ring-arc" cx="18" cy="18" r="15.9155" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${cleanNum(g.pct)} 100" transform="rotate(-90 18 18)"/></svg>`;
  return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-ring tk-ring-${size} tk-ring-${state}${[...cText].length > 5 ? ' tk-ring-long' : ''}" role="img" aria-label="${esc(aria)}"><span class="tk-ring-dial">${svg}<span class="tk-ring-center"><span class="tk-ring-value">${esc(cText)}</span>${unit}</span></span>${label}</div>`;
}

function dividerHtml(n) { return `<hr class="tk ${sharedClasses(n, false).join(' ')} tk-divider">`; }
function spacerHtml(n) { return `<div class="tk ${sharedClasses(n, false).join(' ')} tk-spacer tk-spacer-${pick(n.size, SPACER_SIZES, 'md')}" aria-hidden="true"></div>`; }

// ---- containers ----
// A child of a row or grid with width / span is wrapped in a cell that carries the placement.
function cellHtml(c, html, parent) {
  if (!html || !c || typeof c !== 'object') return html;
  if (parent === 'row' && c.width != null) return `<div class="tk-cell tk-w-${c.width === 'fit' ? 'fit' : Math.min(4, Math.max(1, Number(c.width) || 1))}${c.type === 'stack' && c.width !== 'fit' ? ' tk-cell-stack' : ''}">${html}</div>`;
  if (parent === 'grid' && c.span != null && Number(c.span) > 1) return `<div class="tk-cell tk-span-${Math.min(4, Math.max(1, Number(c.span)))}">${html}</div>`;
  return html;
}

function containerHtml(n, addr, env) {
  const kids = (Array.isArray(n.children) ? n.children : []).map((c, i) => cellHtml(c, env.child(c, `${addr}/${i}`), n.type)).join('');
  if (!kids) return n.empty ? `<p class="empty tk-empty">${esc(plainEmpty(n.empty, false))}</p>` : '';
  const cls = sharedClasses(n, true);
  if (n.type === 'stack') return `<div class="tk ${cls.join(' ')} tk-stack">${kids}</div>`;
  if (n.type === 'row') {
    const j = pick(n.justify, JUSTIFY); if (j) cls.push(`tk-j-${j}`);
    if (n.wrap === true) cls.push('tk-wrap');
    return `<div class="tk ${cls.join(' ')} tk-row">${kids}</div>`;
  }
  if (n.type === 'scroller') return `<div class="tk ${cls.join(' ')} tk-scroller" tabindex="0" role="group" aria-label="Scrolls sideways">${kids}</div>`;
  if (n.type === 'grid') {
    const cols = Math.min(4, Math.max(2, Number(n.columns) || 2));
    const asp = pick(n.aspect, GRID_ASPECTS); if (asp && asp !== 'auto') cls.push(`tk-aspect-${asp}`);
    // The box is the container the narrow-screen rule asks about (a grid can't query itself).
    return `<div class="tk-gridbox"><div class="tk ${cls.join(' ')} tk-grid tk-cols-${cols}">${kids}</div></div>`;
  }
  return '';
}

// Pager: 2 to 6 pages side by side inside the screen. The track scrolls sideways and snaps to a page (swipe, trackpad, the
// arrow keys on the focused track); the dots below are buttons that go to a page. The page the person is on lives in the view
// (filters "page:<addr>") so a redraw keeps it. Children are addressed through all pages in order (kidsOf), so a page's
// first child continues where the page before it ended.
export const pagerIndex = (ctx, addr, count) => {
  const v = Number(ctx && ctx.filters && ctx.filters[`page:${addr}`]);
  return Number.isInteger(v) && v >= 0 && v < count ? v : 0;
};
function pagerHtml(n, addr, env) {
  const pages = (Array.isArray(n.pages) ? n.pages : []).slice(0, PAGER_MAX_PAGES);
  if (!pages.length) return '';
  const cur = pagerIndex(env.ctx, addr, pages.length);
  let at = 0;
  const bodies = pages.map((p) => {
    const kids = (Array.isArray(p.children) ? p.children : []).map((c) => { const i = at++; return cellHtml(c, env.child(c, `${addr}/${i}`), 'pager'); }).join('');
    return kids;
  });
  const total = pages.length;
  const label = (p, i) => String(p.label || `Page ${i + 1}`);
  const slides = pages.map((p, i) => `<section class="tk-page" role="group" aria-roledescription="page" aria-label="${esc(`${i + 1} of ${total}: ${label(p, i)}`)}" data-page="${i}"><div class="tk-page-body tk-stack">${bodies[i]}</div></section>`).join('');
  const dots = pages.map((p, i) => `<button type="button" class="tk-dot${i === cur ? ' on' : ''}" data-act="tk-page" data-node="${esc(addr)}" data-page="${i}" aria-label="${esc(`${label(p, i)}, page ${i + 1} of ${total}`)}"${i === cur ? ' aria-current="true"' : ''}><span aria-hidden="true"></span></button>`).join('');
  const cls = sharedClasses(n, true);
  return `<div class="tk ${cls.join(' ')} tk-pager" data-pager="${esc(addr)}" role="group" aria-roledescription="carousel" aria-label="${esc(pages.map(label).join(', '))}"><div class="tk-pager-track" data-pager-track="${esc(addr)}" data-page-now="${cur}" tabindex="0" aria-label="${esc(`Pages, ${total}. Use the arrow keys to move between them.`)}">${slides}</div><div class="tk-pager-dots">${dots}</div></div>`;
}

function sectionHtml(n, addr, env) {
  const kids = (Array.isArray(n.children) ? n.children : []).map((c, i) => cellHtml(c, env.child(c, `${addr}/${i}`), 'section')).join('');
  const body = kids || (n.empty ? `<p class="empty tk-empty">${esc(plainEmpty(n.empty, false))}</p>` : '');
  if (!body) return '';
  const cls = sharedClasses(n, true);
  const titles = `<span class="tk-section-titles"><span class="tk-section-title" role="heading" aria-level="3">${esc(n.title)}</span>${n.subtitle ? `<span class="tk-section-sub">${esc(n.subtitle)}</span>` : ''}</span>`;
  const act = n.action && env.action ? env.action(n.action, `${addr}/a`) : '';
  const bodyHtml = `<div class="tk-section-body tk-stack">${body}</div>`;
  if (n.collapsible === true) {
    const open = !(env.ctx && env.ctx.closed && env.ctx.closed.has(addr));
    return `<details class="tk ${cls.join(' ')} tk-section tk-collapsible" data-tk="${esc(addr)}"${open ? ' open' : ''}><summary class="tk-section-head">${titles}<span class="tk-chev" aria-hidden="true"></span></summary>${act ? `<div class="tk-section-act">${act}</div>` : ''}${bodyHtml}</details>`;
  }
  return `<section class="tk ${cls.join(' ')} tk-section"><div class="tk-section-head">${titles}${act ? `<span class="tk-section-act">${act}</span>` : ''}</div>${bodyHtml}</section>`;
}

// ---- entry point ----
// A node with `open` (inside a template row) opens that screen for the row when tapped, as list.open does.
function openWrap(n, html, env) {
  const row = env.rc && env.rc[env.rc.length - 1];
  // open: {app: slot} opens the app that fills that table (no row needed), see js/open-app.js.
  if (html && n.open && typeof n.open === 'object' && !Array.isArray(n.open) && typeof n.open.app === 'string') return `<button type="button" class="tk-open tk-open-app" data-act="open-app" data-slot="${esc(n.open.app)}">${html}</button>`;
  if (!html || typeof n.open !== 'string' || !row) return html;
  return `<button type="button" class="tk-open" data-act="open-row" data-to="${esc(n.open)}" data-row="${esc(row.id)}">${html}</button>`;
}

export function toolkitHtml(n, addr, env) {
  if (!n || typeof n !== 'object') return '';
  if (n.when && !env.whenOk(n.when)) return '';
  let html = '';
  switch (n.type) {
    case 'stack': case 'row': case 'grid': case 'scroller': html = containerHtml(n, addr, env); break;
    case 'pager': html = pagerHtml(n, addr, env); break;
    case 'insight': html = insightHtml(n, addr, env); break;
    case 'section': html = sectionHtml(n, addr, env); break;
    case 'text': html = textHtml(n, env); break;
    case 'number': html = numberHtml(n, env); break;
    case 'badge': html = badgeHtml(n, env); break;
    case 'icon': html = iconHtml(n); break;
    case 'ring': html = ringHtml(n, env); break;
    case 'divider': html = dividerHtml(n); break;
    case 'spacer': html = spacerHtml(n); break;
    case 'matrix': html = matrixHtml(n, addr, env); break;
    case 'board': html = boardHtml(n, addr, env); break;
    case 'calendar': html = calendarHtml(n, addr, env); break;
    case 'heatmap': html = heatmapHtml(n, addr, env); break;
    case 'sparkline': html = sparklineHtml(n, addr, env); break;
    case 'backlinks': html = backlinksHtml(n, addr, env); break;
    default: return '';
  }
  return openWrap(n, html, env);
}
export { isContainerType };
