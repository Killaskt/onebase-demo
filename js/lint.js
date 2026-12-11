// Soft quality checks on a spec that already validates. Returns plain-English
// problems; an empty list means nothing to improve. Used for the one repair pass.
import { screensOf, allBlocks, allNodes, canWrite, canDelete, compareVersions, FEATURES_0_5, FEATURES_0_5_1, FEATURES_0_7, FEATURES_0_14, FEATURES_0_15, FEATURES_0_16, FEATURES_0_17 } from './spec.js';
import { MIN_VERSION_COMPONENTS } from './components.js';
import { isContainerType, kidsOf, MIN_VERSION_TOOLKIT, MIN_VERSION_DATA, MIN_VERSION_PAGER } from './toolkit.js';

const isAction = (n) => !!n && n.type === 'action';

// Every node of a block tree with the slots of the enclosing rows (outermost first) and the nearest enclosing card.
function walk(node, fn, rows = [], card = null) {
  if (!node || typeof node !== 'object') return;
  fn(node, rows, card);
  if (node.type === 'collection') {
    if (node.groupTemplate) walk(node.groupTemplate, fn, [...rows, node.slot], card);
    walk(node.template, fn, [...rows, node.slot], card);
  } else if (node.type === 'card' || node.type === 'line') {
    for (const c of node.children || []) walk(c, fn, rows, node.type === 'card' ? node : card);
  }
}

const MAX_BLOCKS = 6;

// SHAPES the agent names in its brief ("Shape: calculator"). The home/history/chart rules are only for logs and
// sessions; without a known shape (tests, imports) they apply as before.
export const SHAPES = ['calculator', 'checklist', 'collection', 'planner', 'queue', 'log', 'session', 'dashboard'];
export function shapesOf(brief) {
  const m = /shape\s*:\s*([^.\n(]*)/i.exec(String(brief || ''));
  if (!m) return null;
  const found = SHAPES.filter((x) => new RegExp(`\\b${x}`, 'i').test(m[1]));
  return found.length ? found : null;
}
// Lint messages that start with HINT are advice: sent along with a repair, but never the reason for one (js/agent.js), and
// never a reason to redo a free edit (js/edit-guard.js).
export const HINT = 'Hint: ';
export const isHint = (m) => typeof m === 'string' && m.startsWith(HINT);
// The nodes of a screen outside templates: its blocks and, through containers, pager pages and section actions,
// everything inside them (what the person sees as the screen itself).
function screenLevel(blocks) {
  const out = [];
  const go = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 16) return;
    out.push(n);
    if (isContainerType(n.type)) { kidsOf(n).forEach((c) => go(c, depth + 1)); if (n.type === 'section') go(n.action, depth + 1); }
  };
  (blocks || []).forEach((b) => go(b, 0));
  return out;
}
// Toolkit v2: a home's main action may be a primary button or action anywhere on the screen (a section's action too), a
// form, or a matrix or calendar that adds rows itself.
const mainAction = (s) => screenLevel(s.blocks).some((n) => ((n.type === 'button' || n.type === 'action') && n.style === 'primary') || n.type === 'form' || ((n.type === 'matrix' || n.type === 'calendar') && n.add));
// Rows looked back on without a list: a calendar, matrix, board, heatmap, or a collection of 20 or more.
const LOOK_BACK = ['calendar', 'matrix', 'board', 'heatmap'];
const looksBack = (spec) => allNodes(spec).some((x) => LOOK_BACK.includes(x.node.type) || (x.node.type === 'collection' && !x.inTemplate && (x.node.limit || 0) >= 20));
// Progress over time without a chart block: a sparkline, a heatmap or a heat-marked calendar.
const showsTrend = (spec) => allNodes(spec).some((x) => ['chart', 'sparkline', 'heatmap'].includes(x.node.type) || (x.node.type === 'calendar' && x.node.mark === 'heat'));

export function lintSpec(spec, { shapes = null, build = false } = {}) {
  const logShape = !shapes || shapes.includes('log') || shapes.includes('session');
  const out = [];
  if (!spec || !Array.isArray(spec.needs)) return out;
  const screens = screensOf(spec);
  const blocks = allBlocks(spec).map((x) => x.block);
  const multi = Array.isArray(spec.screens);
  const writes = spec.needs.some((n) => canWrite(n.access));
  const nodes = [];
  screens.forEach((s) => (s.blocks || []).forEach((b) => walk(b, (node, rows, card) => nodes.push({ screen: s.id, node, rows, card }))));
  const isPrimary = (b) => b && (b.type === 'button' || b.type === 'action') && b.style === 'primary';

  if (logShape && multi && writes && !(screens[0].blocks || []).some(isPrimary) && !mainAction(screens[0])) {
    out.push(`The home screen "${screens[0].id}" has no primary button. Add one for the main action (for example Start or Add).`);
  }
  if (logShape && multi && writes) {
    const history = screens.slice(1).some((s) => (s.blocks || []).some((b) => b.type === 'list' && !b.scope && (b.rule || (b.limit || 0) >= 20)));
    if (!history && !looksBack(spec)) out.push('There is no history screen. Add one with a list (rule:true, limit 50) so entries can be found again.');
  }
  const hasTime = spec.needs.some((n) => n.columns.some((c) => c.kind === 'date' || c.kind === 'datetime'));
  const hasNum = spec.needs.some((n) => n.columns.some((c) => c.kind === 'number'));
  if (logShape && multi && hasTime && hasNum && !blocks.some((b) => b.type === 'chart') && !showsTrend(spec)) {
    out.push('There is a date and a number but no chart. Add a progress screen with a chart.');
  }
  for (const s of screens) {
    const bs = s.blocks || [];
    const prim = bs.filter(isPrimary).length;
    if (prim > 1) out.push(`Screen "${s.id}" has ${prim} primary buttons. Keep one; make the others secondary or link.`);
    if (bs.length > MAX_BLOCKS) out.push(`Screen "${s.id}" has ${bs.length} blocks. Keep it to ${MAX_BLOCKS} or fewer; move detail to another screen.`);
    bs.forEach((b, i) => {
      if (b.type === 'list' && !b.sort && !b.reorder) out.push(`Screen "${s.id}", block ${i + 1}: the list has no sort.`);
    });
  }
  for (const n of spec.needs) {
    if (!n.flow) continue;
    if (!n.flow.screen) continue; // a child flow is finished from its own card (see lintCards)
    if (!blocks.some((b) => b.type === 'button' && b.action === 'finish' && b.slot === n.slot) && !nodes.some((x) => isAction(x.node) && x.node.op === 'finish' && x.node.target === n.slot)) {
      out.push(`Slot "${n.slot}" has a flow but no button with action "finish". Add a Finish button on the "${n.flow.screen}" screen.`);
    }
  }
  lintCards(spec, screens, nodes, out);
  lintMinVersion(spec, out);
  lintToolkit(spec, screens, out);
  lintNavigation(spec, screens, out);
  lintFilters(spec, screens, out);
  lintStructure(spec, screens, out, build);
  return out;
}

// Toolkit v2 PR D: the structure of the screens. `build` is set for a new interface from the builder (js/agent.js).
const SIG_SKIP = ['note', 'divider', 'spacer'];
// A screen's shape, names and settings ignored: "stats,button,list" or "grid>(number,number),section>(chart)".
export function screenShape(s) {
  const sig = (n, depth) => {
    if (!n || typeof n !== 'object') return '';
    const kids = depth < 3 && isContainerType(n.type) ? kidsOf(n).filter((c) => c && !SIG_SKIP.includes(c.type)) : [];
    return kids.length ? `${n.type}>(${kids.map((c) => sig(c, depth + 1)).join(',')})` : String(n.type);
  };
  return (s.blocks || []).filter((b) => b && !SIG_SKIP.includes(b.type)).map((b) => sig(b, 0)).join(',');
}
// The baseline look every app had (docs/toolkit-v2/baseline-score.md): figures, one button and a list, nothing else.
const STOCK = ['stats', 'list', 'collection', 'button', 'filter', 'search', 'note'];
function lintStructure(spec, screens, out, build) {
  if (!Array.isArray(spec.screens)) return;
  for (const s of screens) {
    const first = (s.blocks || [])[0];
    if (first && first.type === 'section' && Array.isArray(first.children) && first.children.length && first.children.every((c) => c && (c.type === 'button' || c.type === 'action'))) {
      out.push(`Screen "${s.id}" opens with a section that holds only buttons, so the first thing on the screen is not content. Put what the screen is for first (the figures, the grid, the list), and the buttons after it or in the section's "action".`);
    }
  }
  // Two screens drawn the same way (pages and sheets with a single form are expected to look alike).
  const seen = new Map();
  for (const s of screens) {
    if (s.present === 'sheet' || (s.blocks || []).length < 2) continue;
    const sig = screenShape(s);
    if (seen.has(sig)) out.push(`${HINT}screens "${seen.get(sig)}" and "${s.id}" have the same structure (${sig}). If they show different things, give each the layout that fits what it shows.`);
    else seen.set(sig, s.id);
  }
  if (build) {
    const home = screens[0];
    const top = (home.blocks || []).filter(Boolean);
    const stockCollection = (b) => b.type !== 'collection' || ((b.layout == null || b.layout === 'stack') && b.template && ['card', 'line'].includes(b.template.type));
    if (top.length && !home.hero && top.every((b) => STOCK.includes(b.type) && stockCollection(b)) && top.some((b) => b.type === 'stats') && top.some((b) => b.type === 'list' || b.type === 'collection')) {
      out.push(`Home "${home.id}" is the stock layout (stats, a button and a list), the same as most apps. Give it the structure this app's data has: a hero number or stat_tiles for the one figure that matters, a matrix, board or calendar when rows sit on days, stages or time slots, rings against limits, a heatmap or sparkline for history at a glance.`);
    }
  }
}

// A spec that uses a feature from a newer OneBase should say so with minVersion, so an older app shows
// "needs a newer OneBase" instead of failing. Each release lists its features in spec.js (FEATURES_0_5, ...);
// add the next release's list to this table.
const FEATURES_BY_VERSION = [['0.5.0', FEATURES_0_5], ['0.5.1', FEATURES_0_5_1], ['0.7.0', FEATURES_0_7]];
function lintMinVersion(spec, out) {
  for (const [version, features] of FEATURES_BY_VERSION) {
    const used = features.filter((f) => { try { return f.uses(spec); } catch { return false; } }).map((f) => f.name);
    if (!used.length) continue;
    const have = typeof spec.minVersion === 'string' ? compareVersions(spec.minVersion, version) : null;
    if (have === null || have < 0) out.push(`This interface uses ${used.join(', ')}, which need OneBase ${version}. Add "minVersion": "${version}" to the spec.`);
  }
}

// The spec with "minVersion" set to the newest version its pieces need ("0.17.0" for prebuilt components; "0.16.0" for the pager, start with copy, insight and
// open another app; "0.15.0" for time, weekday, matrix, board, calendar,
// heatmap or sparkline; "0.14.0" for the earlier Toolkit v2 pieces) when it has none or a lower one. Pure: returns the same
// object when nothing needs to change, else a copy. The builder (js/agent.js) applies it to every model spec before
// validating, so a missing minVersion never costs a repair; the validator itself never applies it.
export function addMinVersion(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return spec;
  const uses = (list) => list.some((f) => { try { return f.uses(spec); } catch { return false; } });
  // Newest first; the 0.5.0, 0.5.1 and 0.7.0 features (cards, calculators, agent tools) too, so lint has nothing to add.
  const versions = [[MIN_VERSION_COMPONENTS, FEATURES_0_17], [MIN_VERSION_PAGER, FEATURES_0_16], [MIN_VERSION_DATA, FEATURES_0_15], [MIN_VERSION_TOOLKIT, FEATURES_0_14], ...[...FEATURES_BY_VERSION].reverse()];
  const hit = versions.find(([, list]) => uses(list));
  const need = hit ? hit[0] : null;
  if (!need) return spec;
  const v = spec.minVersion;
  const ok = typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) && compareVersions(v, need) >= 0;
  return ok ? spec : { ...spec, minVersion: need };
}

// Every toolkit node of a node tree (containers' children, a section's action, a collection's templates), with its parent.
function tkWalk(node, fn, parent = null) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return;
  fn(node, parent);
  if (isContainerType(node.type)) {
    kidsOf(node).forEach((c) => tkWalk(c, fn, node));
    if (node.type === 'section') tkWalk(node.action, fn, node);
  } else if (node.type === 'collection') {
    tkWalk(node.groupTemplate, fn, node);
    tkWalk(node.template, fn, node);
  } else if (node.type === 'matrix') {
    tkWalk(node.cell, fn, node);
  } else if (node.type === 'board' || node.type === 'calendar' || node.type === 'backlinks') {
    tkWalk(node.template, fn, node);
  } else if (node.type === 'card' || node.type === 'line') {
    (Array.isArray(node.children) ? node.children : []).forEach((c) => tkWalk(c, fn, node));
  }
}
const SHOWS_TEXT = ['text', 'number', 'badge', 'ring'];

// Toolkit v2 (0.15.0): the data-shaped pieces that validate but do not work as an app. (Wrong column kinds, such as a
// heatmap over a non-date column, a matrix axis that is not a choice, weekday, date or time column, or a board over a
// non-choice column, are validator errors with their own repair messages.)
function lintDataNode(n, at, spec, out) {
  if (!['matrix', 'board', 'calendar', 'heatmap', 'sparkline'].includes(n.type)) return;
  const need = spec.needs.find((x) => x.slot === (n.slot || n.of));
  const kind = (key) => { const c = need && need.columns.find((x) => x.key === key); return c ? c.kind : null; };
  const writable = !!need && canWrite(need.access);
  // Is there any way to make a row of this slot: a form, an insert or start action, or this piece's own add?
  const adds = () => allNodes(spec).some((y) => (y.node.type === 'form' && y.node.slot === need.slot) || (y.node.type === 'action' && (y.node.op === 'insert' || y.node.op === 'start') && y.node.target === need.slot)
    || ((y.node.type === 'matrix' || y.node.type === 'calendar') && y.node.slot === need.slot && y.node.add));
  if (n.type === 'matrix') {
    if (writable && n.add == null) out.push(`${at}: the matrix of "${n.slot}" can write to its table but has no "add", so tapping an empty cell does nothing. Add "add": true (a form opens with that cell filled in) or "add": "toggle" (one tap adds or removes a row).`);
    const dated = [n.x, n.y].some((a) => a && a.by === 'weekday' && ['date', 'datetime'].includes(kind(a.col)));
    if (dated && n.nav !== true) out.push(`${at}: the matrix shows only the current week, so other weeks can't be reached. Add "nav": true for previous and next week.`);
  } else if (n.type === 'board') {
    if (writable && n.move !== true) out.push(`${at}: the board of "${n.slot}" has no "move": true, so a card can't change column. Add it (it shows move buttons on each card).`);
    if (writable && !adds()) out.push(`${at}: nothing lets the person add a card to "${n.slot}". Add a form for "${n.slot}" on a screen, or an insert action.`);
  } else if (n.type === 'calendar') {
    if (writable && n.add !== true && !adds()) out.push(`${at}: nothing lets the person add an entry to "${n.slot}". Add "add": true to the calendar, or a form.`);
  }
}

// 0.15.0 stage 2: update actions, backlinks, goal charts.
function lintStage2Node(n, at, spec, out) {
  if (n.type === 'chart' && n.projection === true && Number.isInteger(n.limit) && n.limit < 5) out.push(`${at}: the projection chart fits its line through only the last ${n.limit} points, which is too few to show a trend. Use a limit of 5 or more (the default is 30).`);
  if (n.type === 'backlinks' && n.limit > 10) out.push(`${at}: backlinks shows ${n.limit} rows in every row of the list, which makes the list very long. Use a limit of 10 or fewer.`);
}

// 0.16.0: pager, insight, start with copy, open another app.
function lintPieceC(n, at, spec, out, parent) {
  if (n.type === 'pager') {
    if (parent && parent.type === 'pager') out.push(`${at}: a pager inside a pager scrolls sideways within a sideways scroll, which is hard to use. Put the inner pages in a scroller, or flatten them.`);
    (Array.isArray(n.pages) ? n.pages : []).forEach((p, i) => {
      const k = p && Array.isArray(p.children) ? p.children.length : 0;
      if (k > 6) out.push(`${at}: pager page ${i + 1} ("${(p && p.label) || ''}") holds ${k} nodes. Keep pages short, 6 or fewer: a long page hides content people cannot see is there.`);
    });
  }
  if (n.type === 'insight' && (n.bucket || 'day') === 'day' && Number.isInteger(n.range) && n.range < 14) out.push(`${at}: the insight looks at only the last ${n.range} days, so it will say "log more days" for a long while. Use 30 days or more (the default is 90).`);
  if (n.open && typeof n.open === 'object' && typeof n.open.app === 'string') {
    const need = spec.needs.find((x) => x.slot === n.open.app);
    if (need && canWrite(need.access)) out.push(`${at}: open {"app": "${n.open.app}"} is on a slot this app writes to, so it opens the other app that fills that table. Use it on a read-only slot, so the tile leads to the app that owns the data.`);
  }
  if (n.type === 'action' && n.op === 'start' && n.copy && typeof n.copy === 'object') {
    const from = spec.needs.find((x) => x.slot === n.copy.from);
    const filled = from && allNodes(spec).some((y) => (y.node.type === 'form' && y.node.slot === from.slot) || (y.node.type === 'action' && y.node.op === 'insert' && y.node.target === from.slot) || ((y.node.type === 'matrix' || y.node.type === 'calendar') && y.node.slot === from.slot && y.node.add));
    if (from && canWrite(from.access) && !filled) out.push(`${at}: start with copy copies the rows of "${from.slot}", but nothing in this interface lets the person add them (no form or insert action for it), so the copy would always be empty.`);
  }
}

// Toolkit v2 (0.14.0) shape problems that validate but look wrong.
function lintToolkit(spec, screens, out) {
  screens.forEach((s, si) => {
    const roots = [...(s.blocks || []), ...(s.hero ? [s.hero] : [])];
    let heroes = 0;
    let hasTitleText = false;
    for (const root of roots) {
      const isHero = root === s.hero;
      tkWalk(root, (n, parent) => {
        const at = `Screen "${s.id}"`;
        lintPieceC(n, at, spec, out, parent);
        if (isHero && (n.type === 'number' || n.type === 'ring')) heroes += 1;
        if (n.type === 'text' && (n.role === 'display' || n.role === 'title')) hasTitleText = true;
        if (n.type === 'grid' && Array.isArray(n.children) && n.children.length === 1) out.push(`${at}: a grid has one child. Use a stack, or add the other tiles to the grid.`);
        if (n.type === 'row' && Array.isArray(n.children) && n.children.filter((c) => c && SHOWS_TEXT.includes(c.type)).length > 3) out.push(`${at}: a row has more than 3 children that show text, which gets cramped on a phone. Use a grid (2 or 3 columns), or split the row into two rows.`);
        if (n.type === 'ring' && n.goal == null) out.push(`${at}: a ring has no goal, so it cannot show progress. Add "goal", or use a number instead.`);
        lintDataNode(n, at, spec, out);
        lintStage2Node(n, at, spec, out);
        if (n.type === 'section' && !(Array.isArray(n.children) && n.children.length)) out.push(`${at}: section "${n.title || ''}" has no children (only its action). Put the content inside the section, or remove it.`);
      });
    }
    // A hero is one big figure; a container with several numbers or rings there is a dashboard, not a hero.
    if (heroes > 1) out.push(`Screen "${s.id}" has more than one hero node (${heroes} numbers or rings in the hero). Keep one big number as the hero, and put the rest in the screen's blocks.`);
    // 0.15.0: a sheet is a short form or a few controls over the screen below; a long one scrolls inside a small window.
    if (s.present === 'sheet' && (s.blocks || []).length > 8) out.push(`Screen "${s.id}" is a sheet with ${s.blocks.length} blocks. A sheet is a short form or a few controls: keep it to 8 blocks or fewer, or make it a normal screen (remove "present").`);
    if (si === 0 && s.header === 'none' && !hasTitleText) out.push(`The home screen "${s.id}" has header "none" but no text with role "display" or "title", so it has no title. Add a text with role "title", or use another header.`);
  });
}

const isHistoryList = (b) => b.type === 'list' && !b.scope && (b.rule || (b.limit || 0) >= 20);

// Three or more destinations reachable only through link buttons on home want a tab bar.
function lintNavigation(spec, screens, out) {
  if (!Array.isArray(spec.screens) || (spec.tabs || []).length) return;
  const homeId = screens[0].id;
  const viaLink = new Set();
  for (const b of screens[0].blocks || []) {
    if (b.type === 'button' && b.to && b.to !== 'back' && b.to !== homeId && b.style !== 'primary') viaLink.add(b.to);
  }
  const other = new Set();
  screens.forEach((s, i) => (s.blocks || []).forEach((b) => {
    if (b.type === 'form' && b.then) other.add(b.then);
    if (b.type === 'list' && b.open) other.add(b.open);
    if (b.type === 'button' && b.to && !(i === 0 && viaLink.has(b.to))) other.add(b.to);
  }));
  for (const n of spec.needs) if (n.flow && n.flow.screen) other.add(n.flow.screen);
  const only = [...viaLink].filter((id) => !other.has(id) && screens.some((s) => s.id === id));
  if (only.length >= 3) {
    out.push(`Home reaches ${only.length} screens (${only.join(', ')}) only through link buttons. Add "tabs" (2 to 5, the first is home, each with a label and an emoji icon) and remove those link buttons.`);
  }
}

const filterable = (spec, slot) => {
  const n = spec.needs.find((x) => x.slot === slot);
  return !!n && n.columns.some((c) => c.kind === 'text' || c.kind === 'date' || c.kind === 'datetime');
};

function lintFilters(spec, screens, out) {
  if (!Array.isArray(spec.screens)) return;
  const writable = new Set(spec.needs.filter((n) => canWrite(n.access)).map((n) => n.slot));
  screens.forEach((s, si) => {
    const bs = s.blocks || [];
    const filters = bs.filter((b) => b.type === 'filter');
    for (const f of filters) {
      if (!bs.some((b) => ['stats', 'chart', 'list'].includes(b.type) && b.slot === f.slot)) {
        out.push(`Screen "${s.id}" has a filter on "${f.slot}" but no stats, chart or list for that slot. Add one or remove the filter.`);
      }
    }
    for (const f of bs.filter((b) => b.type === 'search')) {
      if (!bs.some((b) => ['stats', 'chart', 'list', 'collection'].includes(b.type) && b.slot === f.slot)) {
        out.push(`Screen "${s.id}" has a search on "${f.slot}" but no stats, chart, list or collection for that slot. Add one or remove the search.`);
      }
    }
    bs.forEach((b, i) => {
      if (b.type !== 'list') return;
      if (si > 0 && isHistoryList(b) && filterable(spec, b.slot) && !filters.some((f) => f.slot === b.slot) && !b.reorder && !bs.some((x) => x.type === 'search' && x.slot === b.slot)) {
        out.push(`Screen "${s.id}", block ${i + 1}: the history list has no filter. Add a "filter" block for slot "${b.slot}" (a text column for chips, or a date column with periods).`);
      }
      if (writable.has(b.slot) && (b.scope || isHistoryList(b)) && !b.edit) {
        out.push(`Screen "${s.id}", block ${i + 1}: the list of "${b.slot}" has no "edit": true, so mistakes cannot be fixed. Add it.`);
      }
    });
  });
}

// Slice 4b: cards, child flows and delete access.
function lintCards(spec, screens, nodes, out) {
  if (!Array.isArray(spec.screens)) return;
  const slot = (name) => spec.needs.find((n) => n.slot === name);
  const refTargets = (n) => n.columns.filter((c) => c.kind === 'ref' && c.to).map((c) => c.to);

  // 1. A logging app with an open flow shows its children as a collection on the flow screen.
  for (const n of spec.needs) {
    if (!n.flow || !n.flow.screen) continue;
    const kids = spec.needs.filter((k) => k.slot !== n.slot && refTargets(k).includes(n.slot));
    if (!kids.length) continue;
    const fs = screens.find((s) => s.id === n.flow.screen);
    if (!fs) continue;
    const has = (fs.blocks || []).some((b) => b.type === 'collection' && kids.some((k) => k.slot === b.slot));
    if (!has) {
      out.push(`Screen "${n.flow.screen}" is the flow screen of "${n.slot}" but does not show its children (${kids.map((k) => k.slot).join(', ')}) as a collection of cards. Use a collection (scope "open") with a card template, with the parts as a nested collection of lines, instead of a flat list.`);
    }
  }

  // 2. A child flow needs a finish or stamp control inside its own card.
  for (const n of spec.needs) {
    if (!n.flow || n.flow.screen) continue;
    const ok = nodes.some((x) => isAction(x.node) && ((x.node.op === 'finish' && (x.node.target === n.slot || (x.node.target === 'row' && x.rows[x.rows.length - 1] === n.slot)))
      || (x.node.op === 'stamp' && x.node.target === 'row' && x.rows[x.rows.length - 1] === n.slot && (x.node.cols || []).includes(n.flow.end))));
    if (!ok) out.push(`Child flow "${n.slot}" has no way to finish a row. Add an action with op "finish" and target "row" (a Done button) inside its card template, hidden with "when" once "${n.flow.end}" is set.`);
  }

  // 3. A collection that changes rows needs a way to add rows: an insert or start action, or a form, on the same screen.
  const changes = (node) => { let r = false; walk(node, (x) => { if (x.type === 'toggle' || x.type === 'stepper' || isAction(x)) r = true; }); return r; };
  for (const x of nodes) {
    if (x.node.type !== 'collection' || !slot(x.node.slot) || !canWrite(slot(x.node.slot).access)) continue;
    if (!changes(x.node.template) && !(x.node.groupTemplate && changes(x.node.groupTemplate))) continue;
    const adds = nodes.some((y) => y.screen === x.screen && ((y.node.type === 'form' && y.node.slot === x.node.slot)
      || (isAction(y.node) && (y.node.op === 'insert' || y.node.op === 'start') && y.node.target === x.node.slot)));
    // A button (or tab) on this screen that opens a screen with a form for the slot counts too.
    const formScreens = new Set(nodes.filter((y) => y.node.type === 'form' && y.node.slot === x.node.slot).map((y) => y.screen));
    const here = screens.find((s) => s.id === x.screen);
    const viaNav = (here && (here.blocks || []).some((b) => b.type === 'button' && formScreens.has(b.to)))
      || (x.screen === (screens[0] && screens[0].id) && Array.isArray(spec.tabs) && spec.tabs.some((t) => formScreens.has(t.screen)));
    if (!adds && !viaNav) out.push(`Screen "${x.screen}": the collection of "${x.node.slot}" has controls but no way to add a row. Add an action with op "insert" (or "start") for "${x.node.slot}", or a form.`);
  }

  // 4. No two primary actions on one card.
  for (const x of nodes) {
    if (x.node.type !== 'card') continue;
    const prim = (x.node.children || []).filter((c) => isAction(c) && c.style === 'primary').length;
    if (prim > 1) out.push(`Screen "${x.screen}": a card has ${prim} primary actions. Keep one; make the others secondary or link.`);
  }

  // 5. Delete paths need delete access, and delete access is only asked for when something deletes.
  const deletes = new Set();
  const reach = (name) => { // deleting a row of `name` also deletes the rows that point to it
    if (deletes.has(name)) return;
    deletes.add(name);
    for (const k of spec.needs) if (k.slot !== name && refTargets(k).includes(name)) reach(k.slot);
  };
  for (const x of nodes) {
    if (isAction(x.node) && x.node.op === 'delete' && x.node.target === 'row') {
      const name = x.rows[x.rows.length - 1];
      if (slot(name) && !canDelete(slot(name).access)) out.push(`Screen "${x.screen}": a delete action on "${name}" needs "access": "delete" on slot "${name}".`);
      if (name) reach(name);
    }
    if (x.node.type === 'list' && x.node.edit && slot(x.node.slot) && canDelete(slot(x.node.slot).access)) reach(x.node.slot);
  }
  for (const n of spec.needs) {
    if (!canDelete(n.access)) {
      // A delete that cascades into this slot needs delete here too.
      if (deletes.has(n.slot) && n.access !== 'read') {
        const parent = spec.needs.find((p) => p.slot !== n.slot && canDelete(p.access) && refTargets(n).includes(p.slot) && deletes.has(p.slot));
        if (parent) out.push(`Slot "${n.slot}" is deleted along with "${parent.slot}" so it needs "access": "delete" too.`);
      }
      continue;
    }
    if (!deletes.has(n.slot)) out.push(`Slot "${n.slot}" asks for "delete" access but nothing deletes its rows (no delete action, no edit list on it or its parents). Use "write", or add a Remove action.`);
  }
}
