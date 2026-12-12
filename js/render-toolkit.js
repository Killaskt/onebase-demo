// Toolkit v2 (OneBase 0.14.0): the HTML of the new containers (stack, row, grid, section, scroller) and elements (text,
// number, badge, icon, ring, divider, spacer). Pure strings: no DOM, no database of its own (values come from
// js/values.js through resolveValue). The contract is docs/toolkit-v2-spec.md; the pixel values live in styles.css as
// tokens (--sp-*, --t-*, tones), so this file only emits names (tk-gap-md, tk-tone-good, tk-surface-card ...).
//
// One entry point: toolkitHtml(node, addr, env). env is how the caller (js/render.js) plugs the node into either a screen
// or a template row: { h, ctx, rc, cache, child(c, addr) -> html, action(n, addr) -> html, whenOk(when) -> bool }.
// `child` draws any node that is not a toolkit node (today's blocks at screen level, cards and lines inside templates) and
// also the toolkit children of a container, so nesting works the same on both sides.
import { esc } from './render.js';
import {
  sharedOf, ringGeometry, trendView, paragraphsOf, unitFor, fillTokens, openAction, textModel, numberModel, badgeModel, iconModel, ringModel, dividerModel, spacerModel, containerModel, sectionModel,
} from './render-model.js';
import { matrixHtml, boardHtml, calendarHtml, heatmapHtml, sparklineHtml, backlinksHtml } from './render-data.js';
import { insightHtml } from './render-insight.js';
import { SPACE_STEPS, TONES, SURFACES, ALIGNS, PAGER_MAX_PAGES, isContainerType, plainEmpty } from './toolkit.js';

const pick = (v, list, dflt = null) => (list.includes(v) ? v : dflt);

// The classes every container and element can carry (shared attributes). Defaults emit nothing: the CSS has them.
// n is a node or a model's `shared` (js/render-model.js sharedOf): both carry the same attribute names.
export function sharedClasses(n, container) {
  const c = [container ? 'tk-c' : 'tk-e'];
  const gap = pick(n.gap, SPACE_STEPS); if (gap) c.push(`tk-gap-${gap}`);
  const pad = pick(n.pad, SPACE_STEPS); if (pad) c.push(`tk-pad-${pad}`);
  const surface = pick(n.surface, SURFACES); if (surface && surface !== 'plain') c.push(`tk-surface-${surface}`);
  const tone = pick(n.tone, TONES); if (tone && tone !== 'default') c.push(`tk-tone-${tone}`);
  const align = pick(n.align, ALIGNS); if (align && align !== 'stretch') c.push(`tk-align-${align}`);
  return c;
}

// ---- pure maths: the model's helpers, kept importable from here ----
export { ringGeometry, trendView, fillTokens, unitFor };
// Text with line breaks as paragraphs: blank lines split paragraphs, single line breaks stay as line breaks. Escaped.
export function paragraphsHtml(s) {
  return paragraphsOf(s).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

// ---- elements: each draws the model js/render-model.js made of the node ----
const classes = (m, container = false) => sharedClasses(m.shared, container).join(' ');

function textHtml(n, env) {
  const m = textModel(n, env);
  if (!m) return '';
  return `<div class="tk ${classes(m)} tk-text tk-role-${m.role}">${m.paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
}

function numberHtml(n, env) {
  const m = numberModel(n, env);
  const unit = m.unit ? `<span class="tk-number-unit${m.unitIsCaption ? ' tk-number-cap' : ''}">${esc(m.unit)}</span>` : '';
  const t = m.trend;
  const trendHtml = t ? `<span class="tk-trend tk-trend-${t.tone}" aria-label="${esc(t.aria)}"><span aria-hidden="true">${t.arrow}</span> ${esc(t.text)}</span>` : '';
  const label = m.label ? `<span class="tk-number-label">${esc(m.label)}</span>` : '';
  // A figure of 5 or more characters tells its tile how many it holds (--tk-chars on the number), so a grid tile can scale it (styles.css).
  const value = m.value === null ? '' : `<span class="tk-number-value">${esc(m.value)}</span>`;
  return `<div class="tk ${classes(m)} tk-number tk-size-${m.size}${m.phrase ? ` tk-phrase${m.phrase.late ? ' tk-phrase-late' : ''}` : ''}" role="group" aria-label="${esc(m.aria)}"${m.chars >= 5 ? ` style="--tk-chars:${m.chars}"` : ''}>${label}<span class="tk-number-main">${value}${unit}</span>${trendHtml}</div>`;
}

// One chip, or (a tags column) one chip per tag.
function badgeHtml(n, env) {
  const m = badgeModel(n, env);
  if (!m) return '';
  return `<span class="tk ${classes(m)} tk-badges">${m.items.map((t) => `<span class="tk-badge">${esc(t)}</span>`).join('')}</span>`;
}

function iconHtml(n) {
  const m = iconModel(n);
  return `<span class="tk ${classes(m)} tk-icon tk-icon-${m.size}" aria-hidden="true">${esc(m.emoji)}</span>`;
}

function ringHtml(n, env) {
  const m = ringModel(n, env);
  const label = m.label ? `<span class="tk-ring-label">${esc(m.label)}</span>` : '';
  const unit = m.unit ? `<small class="tk-ring-unit">${esc(m.unit)}</small>` : '';
  // r = 15.9155 makes the circumference 100, so the dash length is the percent.
  const svg = `<svg class="tk-ring-svg" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle class="tk-ring-track" cx="18" cy="18" r="15.9155" fill="none" stroke-width="3.2"/><circle class="tk-ring-arc" cx="18" cy="18" r="15.9155" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="${m.pct} 100" transform="rotate(-90 18 18)"/></svg>`;
  return `<div class="tk ${classes(m)} tk-ring tk-ring-${m.size} tk-ring-${m.state}${m.long ? ' tk-ring-long' : ''}" role="img" aria-label="${esc(m.aria)}"><span class="tk-ring-dial">${svg}<span class="tk-ring-center"><span class="tk-ring-value">${esc(m.value)}</span>${unit}</span></span>${label}</div>`;
}

function dividerHtml(n) { return `<hr class="tk ${classes(dividerModel(n))} tk-divider">`; }
function spacerHtml(n) { const m = spacerModel(n); return `<div class="tk ${classes(m)} tk-spacer tk-spacer-${m.size}" aria-hidden="true"></div>`; }

// ---- containers ----
// A child of a row or grid with width / span is wrapped in a cell that carries the placement.
function cellWrap(cell, html) {
  if (!cell) return html;
  if (cell.kind === 'width') return `<div class="tk-cell tk-w-${cell.width}${cell.stack ? ' tk-cell-stack' : ''}">${html}</div>`;
  return `<div class="tk-cell tk-span-${cell.span}">${html}</div>`;
}
const kidsHtml = (m) => m.children.map((k) => cellWrap(k.cell, k.content)).join('');

function containerHtml(n, addr, env) {
  const m = containerModel(n, addr, (c, a) => env.child(c, a));
  if (!m.children.length) return m.empty !== null ? `<p class="empty tk-empty">${esc(m.empty)}</p>` : '';
  const kids = kidsHtml(m);
  const cls = sharedClasses(m.shared, true);
  if (n.type === 'stack') return `<div class="tk ${cls.join(' ')} tk-stack">${kids}</div>`;
  if (n.type === 'row') {
    if (m.justify) cls.push(`tk-j-${m.justify}`);
    if (m.wrap) cls.push('tk-wrap');
    return `<div class="tk ${cls.join(' ')} tk-row">${kids}</div>`;
  }
  if (n.type === 'scroller') return `<div class="tk ${cls.join(' ')} tk-scroller" tabindex="0" role="group" aria-label="Scrolls sideways">${kids}</div>`;
  if (n.type === 'grid') {
    if (m.aspect) cls.push(`tk-aspect-${m.aspect}`);
    // The box is the container the narrow-screen rule asks about (a grid can't query itself).
    return `<div class="tk-gridbox"><div class="tk ${cls.join(' ')} tk-grid tk-cols-${m.columns}">${kids}</div></div>`;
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
    const kids = (Array.isArray(p.children) ? p.children : []).map((c) => { const i = at++; return env.child(c, `${addr}/${i}`); }).join('');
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
  const m = sectionModel(n, addr, (c, a) => env.child(c, a), env.action ? (a, at) => env.action(a, at) : null, env);
  if (!m) return '';
  const body = kidsHtml(m) || `<p class="empty tk-empty">${esc(m.empty)}</p>`;
  const cls = sharedClasses(m.shared, true);
  const titles = `<span class="tk-section-titles"><span class="tk-section-title" role="heading" aria-level="3">${esc(m.title)}</span>${m.subtitle ? `<span class="tk-section-sub">${esc(m.subtitle)}</span>` : ''}</span>`;
  const act = m.action || '';
  const bodyHtml = `<div class="tk-section-body tk-stack">${body}</div>`;
  if (m.collapsible) {
    return `<details class="tk ${cls.join(' ')} tk-section tk-collapsible" data-tk="${esc(addr)}"${m.open ? ' open' : ''}><summary class="tk-section-head">${titles}<span class="tk-chev" aria-hidden="true"></span></summary>${act ? `<div class="tk-section-act">${act}</div>` : ''}${bodyHtml}</details>`;
  }
  return `<section class="tk ${cls.join(' ')} tk-section"><div class="tk-section-head">${titles}${act ? `<span class="tk-section-act">${act}</span>` : ''}</div>${bodyHtml}</section>`;
}

// ---- entry point ----
// A node with `open` (inside a template row) opens that screen for the row when tapped, as list.open does.
// open: {app: slot} opens the app that fills that table (no row needed), see js/open-app.js.
function openWrap(n, html, env) {
  const a = html ? openAction(n, env) : null;
  if (!a) return html;
  if (a.act === 'open-app') return `<button type="button" class="tk-open tk-open-app" data-act="open-app" data-slot="${esc(a.args.slot)}">${html}</button>`;
  return `<button type="button" class="tk-open" data-act="open-row" data-to="${esc(a.args.to)}" data-row="${esc(a.args.row)}">${html}</button>`;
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
