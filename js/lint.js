// Soft quality checks on a spec that already validates. Returns plain-English
// problems; an empty list means nothing to improve. Used for the one repair pass.
import { screensOf, allBlocks, allNodes, canWrite, canDelete, compareVersions, FEATURES_0_5, FEATURES_0_5_1, FEATURES_0_7, FEATURES_0_14, FEATURES_0_15, FEATURES_0_16, FEATURES_0_17 } from './spec.js';
import { MIN_VERSION_COMPONENTS } from './components.js';
import { isContainerType, kidsOf, bannedWord, MIN_VERSION_TOOLKIT, MIN_VERSION_DATA, MIN_VERSION_PAGER } from './toolkit.js';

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

export function lintSpec(spec, { shapes = null, build = false, tier = null } = {}) {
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
  lintStructure(spec, screens, out, build, tier);
  lintWords(spec, out);
  return out;
}

// 0.18.0 polish: no internal words on a screen. Every displayed text (titles, labels, button text, empty text, hints, placeholders,
// captions, tab labels, column labels) is scanned for rule, slot, table, field, spec, schema, "the record" or a snake_case name.
// Ids and data (slot, col, where, values) are never read; a title that is only a column name ("title": "company") is an id.
const SHOWN_KEYS = ['title', 'subtitle', 'label', 'submit', 'empty', 'hint', 'placeholder', 'caption', 'text', 'description', 'name', 'badge'];
function lintWords(spec, out) {
  const ids = new Set();
  for (const n of spec.needs || []) { ids.add(n.slot); for (const c of n.columns || []) ids.add(c.key); }
  const seen = new Set();
  const visit = (o, key, depth) => {
    if (depth > 40 || o == null) return;
    if (Array.isArray(o)) { o.forEach((x) => visit(x, key, depth + 1)); return; }
    if (typeof o === 'string') {
      if (!SHOWN_KEYS.includes(key) || ids.has(o) || seen.has(`${key}:${o}`)) return;
      const w = bannedWord(o);
      if (w) {
        seen.add(`${key}:${o}`);
        const what = key === 'empty' ? 'empty text' : key === 'label' ? 'label' : key === 'submit' ? 'button text' : key === 'placeholder' ? 'placeholder' : key === 'hint' ? 'hint' : key === 'title' ? 'title' : key === 'text' ? 'text' : 'text';
        out.push(`The ${what} "${o.length > 60 ? `${o.slice(0, 57)}...` : o}" uses "${w}". Rewrite it in everyday words.`);
      }
      return;
    }
    if (typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'needs' && o === spec) { for (const n of v) { visit(n.label, 'label', depth + 1); for (const c of n.columns || []) visit(c.label, 'label', depth + 1); } continue; }
      if (['where', 'range', 'value', 'trend', 'set', 'cols', 'col', 'slot', 'sort', 'filter'].includes(k) && typeof v === 'object') continue;
      visit(v, k, depth + 1);
    }
  };
  visit(spec, '', 0);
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
function lintStructure(spec, screens, out, build, tier = null) {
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
      // 0.18.0 stage 3: the hint names only pieces the building model's tier may use (js/spec.js tiers).
      const how = tier === 'haiku' || tier === 'sonnet'
        ? 'a hero_number or stat_tiles for the one figure that matters, week_planner, kanban or month_calendar when rows sit on days, stages or dates, ring_set against limits, habit_grid for daily ticks, goal_chart for a goal by a date'
        : 'a hero number or stat_tiles for the one figure that matters, a matrix, board or calendar when rows sit on days, stages or time slots, rings against limits, a heatmap or sparkline for history at a glance';
      out.push(`Home "${home.id}" is the stock layout (stats, a button and a list), the same as most apps. Give it the structure this app's data has: ${how}.`);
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

// ---------- 0.18.0 stage 2: the "every app must" requirements (docs/build-instructions.md section 1) ----------
// lintRequirements(spec) returns findings { id, req, severity, message } for the requirements a spec check can see
// (2, 3, 4, 6, 7, 9, 11, 12). severity 'error' goes to the builder for a repair (js/agent.js, the same path as lint
// problems); 'warn' is kept for the report and the eval only (it is a heuristic, or a good example still trips it). Every
// shape gets every check. Pure: reads the spec, never rows. The spec is read with its components expanded (screensOf).
// requirementReport(spec) is the per-requirement view the eval uses (docs/build-instructions.md "Requirement checks").
export const REQUIREMENTS = {
  2: 'One main action, one tap from home',
  3: 'Full loop for everything it stores',
  4: 'Never lost',
  6: 'A useful first open',
  7: 'Fast entry',
  9: 'Numbers you can trust',
  11: 'Say each thing once, do each thing one way',
  12: 'What matters fits on the first screen',
};
// Severity per finding id. Warn where the check is a heuristic or where good saved apps still fail it. 0.18.0 stage 3:
// req3_edit is an error (the examples now meet it; of the saved apps only baseline-specs/habit-squares misses it, a real
// gap: its habits can't be fixed). req3_delete stays a warning: 10 of 16 gallery apps and 3 of 10 baseline specs are
// "access": "write" (they add and edit but can't delete), so as an error it would flag most good saved apps; the builder
// prompt and every example now ask for "delete", so new builds meet it without a repair.
export const REQUIREMENT_SEVERITY = {
  req2_main_action: 'error',
  req3_add: 'error', req3_add_soft: 'warn', req3_seen: 'error', req3_edit: 'error', req3_delete: 'warn',
  req4_unreachable: 'error', req4_nav: 'error',
  req6_empty: 'warn',
  req7_date_default: 'error', req7_no_date: 'warn',
  req9_unit: 'warn', req9_period: 'warn',
  req11_same_figure: 'error', req11_add_paths: 'error', req11_add_paths_grid: 'warn',
  req12_short: 'error', req12_long: 'warn',
};
const ACCESS_HINT = 'Access levels: "read" only shows rows; "write" adds and edits them (forms, edit lists, update actions); "delete" also deletes them.';
// Rough drawn heights at 390 px with a handful of realistic rows (docs/build-instructions.md "Requirement checks").
// 844 px tall phone less the status bar, the tab bar and the browser chrome: about 600 px of content per screen.
export const PHONE_SCREEN_PX = 600;
const ROWS_SEEN = 6;

const DATEISH = ['date', 'datetime'];
const isStrId = (v) => typeof v === 'string' && v !== 'back' && v.length > 0;

function reqContext(spec) {
  const screens = screensOf(spec);
  const nodes = allNodes(spec);
  const need = (slot) => spec.needs.find((n) => n.slot === slot) || null;
  const rowSlot = (x) => x.rows[x.rows.length - 1];
  // Screen-level nodes of a screen (blocks, containers, section actions, the hero; not templates).
  const level = (s) => nodes.filter((x) => x.screen === s.id && !x.inTemplate);
  // Ways to add a row of `slot`, as { screen, node, kind }.
  const adds = (slot) => nodes.filter((x) => {
    const n = x.node;
    if (n.type === 'form' && n.slot === slot) return true;
    if (n.type === 'calculator' && n.save && n.save.slot === slot) return true;
    if ((n.type === 'action') && (n.op === 'insert' || n.op === 'start') && n.target === slot) return true;
    if (n.type === 'action' && n.op === 'start' && n.copy && n.copy.to === slot) return true;
    if (n.type === 'button' && n.action === 'start' && n.slot === slot) return true;
    if ((n.type === 'matrix' || n.type === 'calendar') && n.slot === slot && n.add) return true;
    return false;
  });
  return { screens, nodes, need, rowSlot, level, adds };
}

// Where each screen leads: { from: Set(to) }, from buttons, row opens, open attributes, form "then", flow starts and tabs.
function screenEdges(spec, c) {
  const edges = new Map(c.screens.map((s) => [s.id, new Set()]));
  const via = new Map(); // to -> Set of how it is reached: 'tab', 'button', 'row', 'flow', 'then'
  const add = (from, to, how) => {
    if (!edges.has(from) || !isStrId(to)) return;
    edges.get(from).add(to);
    if (!via.has(to)) via.set(to, new Set());
    via.get(to).add(how);
  };
  for (const x of c.nodes) {
    const n = x.node;
    if (isStrId(n.to)) add(x.screen, n.to, 'button');
    if (isStrId(n.then)) add(x.screen, n.then, 'then');
    if (n.type === 'list' && isStrId(n.open)) add(x.screen, n.open, 'row');
    if (typeof n.open === 'string' && n.type !== 'list') add(x.screen, n.open, x.inTemplate || n.type === 'collection' ? 'row' : 'button');
    const startSlot = n.type === 'button' && n.action === 'start' ? n.slot : n.type === 'action' && n.op === 'start' ? n.target : null;
    const f = startSlot && c.need(startSlot) && c.need(startSlot).flow;
    if (f && f.screen) add(x.screen, f.screen, 'flow');
  }
  for (const t of Array.isArray(spec.tabs) ? spec.tabs : []) for (const s of c.screens) add(s.id, t && t.screen, 'tab');
  return { edges, via };
}

// Does anything on the screens count by column `key` of `slot` (a range, chart axis, calendar, heatmap, matrix axis, a
// day calc)? Any "col", "x", "y" or "date" string under a node whose nearest slot (or "of") is `slot`, outside sorts and list
// columns (a missing date there only sorts or shows oddly: req7_no_date, a warning).
function dateRead(spec, slot, key) {
  let hit = false;
  const go = (n, near, depth) => {
    if (hit || depth > 24 || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((v) => go(v, near, depth + 1)); return; }
    const here = typeof n.of === 'string' ? n.of : typeof n.slot === 'string' ? n.slot : near;
    if (here === slot && ['col', 'x', 'y', 'date'].some((k) => n[k] === key)) { hit = true; return; }
    for (const [k, v] of Object.entries(n)) if (!['fields', 'stamp', 'sort', 'cols'].includes(k)) go(v, here, depth + 1);
  };
  for (const s of screensOf(spec)) { go(s.hero, null, 0); go(s.blocks, null, 0); }
  return hit;
}
// A screen that is an add page: only forms (and words) at screen level.
const isFormPage = (s, c) => { const l = c.level(s).map((x) => x.node.type); return l.includes('form') && l.every((t) => ['form', 'note', 'text', 'divider', 'spacer'].includes(t) || isContainerType(t)); };

// Estimated drawn height of a node (px), with ROWS_SEEN rows where rows are shown.
function heightOf(n, spec, depth = 0) {
  if (!n || typeof n !== 'object' || depth > 12) return 0;
  const need = (slot) => spec.needs.find((x) => x.slot === slot);
  const rowsOf = (limit) => Math.min(Number.isInteger(limit) && limit > 0 ? limit : ROWS_SEEN, ROWS_SEEN);
  const kids = isContainerType(n.type) ? kidsOf(n) : [];
  switch (n.type) {
    case 'form': return 40 + 72 * ((n.fields || []).length || 1) + 56;
    case 'stats': return 24 + 84 * Math.ceil(((n.items || []).length || 1) / 3);
    case 'chart': return 260;
    case 'list': return 48 + 56 * rowsOf(n.limit);
    case 'collection': {
      const per = !n.template ? 56 : n.template.type === 'line' ? 52 : heightOf(n.template, spec, depth + 1) || 80;
      const cols = n.layout === 'grid' ? (n.columns || 2) : n.layout === 'row' || n.layout === 'scroller' ? ROWS_SEEN : 1;
      return 32 + Math.ceil(rowsOf(n.limit) / cols) * (per + 8);
    }
    case 'card': return 24 + (n.children || []).reduce((a, k) => a + Math.max(36, heightOf(k, spec, depth + 1)), 0);
    case 'line': return 52;
    case 'note': return 64;
    case 'button': case 'action': case 'toggle': case 'stepper': return 56;
    case 'filter': case 'search': return 52;
    case 'timer': return 120;
    case 'progress': return 44;
    case 'calculator': return 80 + 64 * ((n.inputs || []).length + (n.outputs || []).length);
    case 'text': return n.role === 'display' ? 56 : n.role === 'title' ? 40 : 32;
    case 'number': return n.size === 'xl' ? 110 : n.size === 'lg' ? 88 : 72;
    case 'badge': case 'icon': return 32;
    case 'ring': return n.size === 'lg' ? 180 : n.size === 'sm' ? 100 : 140;
    case 'divider': return 16;
    case 'spacer': return 24;
    case 'insight': return 150;
    case 'sparkline': return 64;
    case 'heatmap': { const w = Number.isInteger(n.weeks) ? n.weeks : 12; return 30 + 7 * (Math.min(18, Math.floor(330 / w)) + 2); }
    case 'matrix': {
      const s = need(n.slot); const ax = n.y || {};
      const c = s && s.columns.find((k) => k.key === ax.col);
      const ys = ax.by === 'hour' ? Math.max(1, (Number(ax.to) || 20) - (Number(ax.from) || 8)) : c && Array.isArray(c.options) ? c.options.length : 5;
      return 56 + 52 * ys;
    }
    case 'board': return 380;
    case 'calendar': return n.view === 'week' ? 160 : 340;
    case 'backlinks': return 32 + 28 * Math.min(n.limit || 5, 5);
    case 'section': return 44 + kids.reduce((a, k) => a + heightOf(k, spec, depth + 1) + 8, 0);
    case 'stack': return kids.reduce((a, k) => a + heightOf(k, spec, depth + 1) + 8, n.surface === 'card' ? 24 : 0);
    case 'row': return Math.max(0, ...kids.map((k) => heightOf(k, spec, depth + 1))) + (n.surface === 'card' ? 24 : 0);
    case 'grid': { const cols = n.columns || 2; let h = 0; for (let i = 0; i < kids.length; i += cols) h += Math.max(...kids.slice(i, i + cols).map((k) => heightOf(k, spec, depth + 1))) + 8; return h; }
    case 'scroller': return Math.max(0, ...kids.map((k) => heightOf(k, spec, depth + 1)));
    case 'pager': return 28 + Math.max(0, ...(Array.isArray(n.pages) ? n.pages : []).map((p) => (p && Array.isArray(p.children) ? p.children : []).reduce((a, k) => a + heightOf(k, spec, depth + 1) + 8, 0)));
    default: return 48;
  }
}
const HEADER_PX = { band: 140, hero: 200, compact: 56, none: 0 };
export function homeHeight(spec) {
  const home = screensOf(spec)[0];
  const head = home.hero ? HEADER_PX.hero : HEADER_PX[home.header] != null ? HEADER_PX[home.header] : HEADER_PX.band;
  const body = (home.blocks || []).reduce((a, b) => a + heightOf(b, spec) + 12, 0);
  return { head, body, total: head + body };
}

// A figure's identity for "the same figure twice": the value with its label, unit and look left out.
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const figureKey = (v) => (v && typeof v === 'object' ? JSON.stringify(canon(v)) : null);
const PERIOD_WORDS = /\b(today|tonight|day|days|daily|week|weekly|weeks|month|monthly|months|year|yearly|years|7|30|90|night|this|last|so far|now|current|lately)\b/i;
const UNIT_FORMATS = ['currency', 'percent', 'duration'];
const NO_UNIT_CALCS = ['streak', 'days_since', 'days_left', 'ago', 'next_due', 'ratio', 'trend', 'elapsed'];

// The figure checks (9) for one value: its unit and, for a value over a period, the period in the label.
// The words of a column's key and label ("weight_kg", "Weight (kg)" -> weight, kg): a label that names one carries the unit.
const colWords = (col) => [...new Set(`${col.key} ${col.label || ''}`.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 2))];
function figureFindings(spec, label, value, own, at, push) {
  if (!value || typeof value !== 'object') return;
  const of = value.of || own.slot;
  const s = spec.needs.find((x) => x.slot === of);
  const colKey = value.col || (value.used && value.used.col);
  const col = s && colKey ? s.columns.find((c) => c.key === colKey) : null;
  const kind = value.calc || value.agg;
  const words = String(label || '').toLowerCase();
  const hasUnit = !!own.unit || UNIT_FORMATS.includes(own.format) || (col && (UNIT_FORMATS.includes(col.format) || col.kind === 'duration' || col.unit))
    || kind === 'count' || NO_UNIT_CALCS.includes(kind) || !col
    || (col && colWords(col).some((w) => new RegExp(`\\b${w}\\b`).test(words)));
  if (!hasUnit) push('req9_unit', `${at}: the figure "${label || '(no label)'}" (${kind} of ${of}.${colKey}) has no unit. Add "unit" (kg, km, h, cups...) or a currency/percent format, so the number can be read on its own.`);
  const range = value.range || own.range;
  if (range && range.period && range.period !== 'all' && !PERIOD_WORDS.test(words) && !PERIOD_WORDS.test(String(own.title || '')) && !own.periodShown) push('req9_period', `${at}: the figure "${label || '(no label)'}" counts only ${range.period} but its label does not say so. Name the period in the label ("this ${range.period === 'today' ? 'day' : range.period.replace(/last(\d+)/, 'last $1 days')}").`);
}

export function lintRequirements(spec) {
  const out = [];
  if (!spec || !Array.isArray(spec.needs)) return out;
  const push = (id, message) => out.push({ id, req: Number(/^req(\d+)/.exec(id)[1]), severity: REQUIREMENT_SEVERITY[id] || 'warn', message });
  const c = reqContext(spec);
  const home = c.screens[0];
  if (!home) return out;
  const homeLevel = c.level(home);
  const writable = spec.needs.filter((n) => canWrite(n.access));
  const multi = Array.isArray(spec.screens);
  const { edges, via } = screenEdges(spec, c);
  const byId = (id) => c.screens.find((s) => s.id === id);
  const leadsToAdd = (id) => { const s = byId(id); return !!s && (s.present === 'sheet' || c.level(s).some((x) => x.node.type === 'form' || (x.node.type === 'action' && ['insert', 'start'].includes(x.node.op)))); };

  // 2. One main action, one tap from home.
  if (writable.length) {
    const tabAdd = (spec.tabs || []).some((t) => t && t.screen !== home.id && leadsToAdd(t.screen));
    const ok = tabAdd || homeLevel.some(({ node: n }) => n.type === 'form' || (n.type === 'calculator' && n.save)
      || ((n.type === 'button' || n.type === 'action') && (n.style === 'primary' || n.action === 'start' || ['insert', 'start'].includes(n.op) || (isStrId(n.to) && leadsToAdd(n.to))))
      || ((n.type === 'matrix' || n.type === 'calendar') && n.add))
      || c.nodes.some((x) => x.screen === home.id && x.inTemplate && (x.node.type === 'toggle' || x.node.type === 'stepper' || (x.node.type === 'action' && ['insert', 'stamp', 'update', 'finish', 'start'].includes(x.node.op))));
    if (!ok) push('req2_main_action', `Home "${home.id}" has no main action. Put the one thing people come to do (Add, Log, Start, a quick_add form) on home as a primary button or a short form, reachable in one tap.`);
  }

  // 3. Full loop for everything it stores: add, see, fix and delete each kind of entry.
  for (const n of writable) {
    const slot = n.slot;
    const addWays = c.adds(slot);
    const onRows = c.nodes.filter((x) => x.inTemplate && c.rowSlot(x) === slot);
    const toggles = c.nodes.some((x) => x.node.type === 'matrix' && x.node.slot === slot && x.node.add === 'toggle');
    const editsInPlace = onRows.some((x) => x.node.type === 'toggle' || x.node.type === 'stepper' || (x.node.type === 'action' && ['update', 'stamp', 'finish'].includes(x.node.op) && x.node.target === 'row'));
    const editList = c.nodes.some((x) => x.node.type === 'list' && x.node.slot === slot && x.node.edit === true);
    if (!addWays.length) {
      if (editsInPlace) push('req3_add_soft', `Nothing in the app adds a row of "${slot}"; it only changes rows that are already there. If this app owns that table, add a form or a quick_add for it.`);
      else push('req3_add', `Nothing in the app adds a row of "${slot}". Add a form or quick_add for it (on a sheet or on home), or make the slot "access": "read" if another app fills it.`);
    }
    const seen = c.nodes.some((x) => ['list', 'collection', 'board', 'calendar', 'matrix'].includes(x.node.type) && x.node.slot === slot)
      || c.nodes.some((x) => x.node.type === 'backlinks' && x.node.of === slot);
    if (!seen) push('req3_seen', `The rows of "${slot}" are never listed, so an entry can't be found again. Show them in a list (with "edit": true), a collection, a board or a calendar.`);
    const edit = editList || toggles || editsInPlace || c.nodes.some((x) => x.node.type === 'board' && x.node.slot === slot && x.node.move);
    if (!edit) push('req3_edit', `Entries of "${slot}" can't be fixed in the app. Add a list of "${slot}" with "edit": true (tap a row to edit it). ${ACCESS_HINT}`);
    const del = (editList && canDelete(n.access)) || toggles || onRows.some((x) => x.node.type === 'action' && x.node.op === 'delete' && x.node.target === 'row');
    if (!del) {
      const why = n.access === 'write' ? `Slot "${slot}" has "access": "write", which adds and edits but can't delete. Use "access": "delete" on it` : `Nothing deletes a row of "${slot}". Use "access": "delete" on it`;
      push('req3_delete', `${why}, and give it a list with "edit": true (its edit sheet has Delete) or a delete action on its rows. ${ACCESS_HINT}`);
    }
  }

  // 4. Never lost: every screen reachable from home; with two or more destinations, navigation always visible.
  if (multi) {
    const seen = new Set([home.id]);
    const queue = [home.id];
    while (queue.length) for (const to of edges.get(queue.shift()) || []) if (!seen.has(to) && edges.has(to)) { seen.add(to); queue.push(to); }
    for (const s of c.screens) if (!seen.has(s.id)) push('req4_unreachable', `Screen "${s.id}" can't be reached from home (no button, tab, row or form leads to it). Link it from home or a tab, or remove it.`);
    const flowScreens = new Set(spec.needs.filter((n) => n.flow && n.flow.screen).map((n) => n.flow.screen));
    const dests = c.screens.slice(1).filter((s) => seen.has(s.id) && s.present !== 'sheet' && !flowScreens.has(s.id) && !isFormPage(s, c)
      && [...(via.get(s.id) || [])].some((h) => h === 'tab' || h === 'button'));
    if (dests.length >= 2 && !(Array.isArray(spec.tabs) && spec.tabs.length)) push('req4_nav', `The app has ${dests.length + 1} places (${[home, ...dests].map((s) => s.id).join(', ')}) but no tabs, so people have to go back to home to move between them. Add "tabs" (the first is home, each with a label and an emoji icon).`);
  }

  // 6. A useful first open: what shows rows says what to do when there are none.
  for (const x of homeLevel) {
    const n = x.node;
    if (['collection', 'board'].includes(n.type) && !n.empty && c.need(n.slot) && canWrite(c.need(n.slot).access)) {
      push('req6_empty', `Home: the ${n.type} of "${n.slot}" has no "empty" text, so a first open shows the default "Nothing here yet". Add "empty" that says what to do ("No jobs yet. Tap New job to add one").`);
    }
  }

  // 7. Fast entry: a form for a table with a date fills the date (date fields default to today; "stamp" fills one left out).
  for (const x of c.nodes) {
    const f = x.node;
    if (f.type !== 'form') continue;
    const s = c.need(f.slot);
    if (!s) continue;
    const flowCols = s.flow ? [s.flow.start, s.flow.end] : [];
    // Columns a stamp or finish action fills later (a rest timer, a done time) are not the entry's date.
    const later = c.nodes.filter((y) => y.node.type === 'action' && y.node.op === 'stamp').flatMap((y) => y.node.cols || []);
    const dates = s.columns.filter((k) => DATEISH.includes(k.kind) && !flowCols.includes(k.key) && !later.includes(k.key));
    if (!dates.length) continue;
    const fields = (f.fields || []).map((k) => (k && typeof k === 'object' ? k.col : k));
    const filled = dates.filter((k) => fields.includes(k.key) || (Array.isArray(f.stamp) && f.stamp.includes(k.key)));
    if (filled.length) continue;
    if (dates.length === 1 && dateRead(spec, f.slot, dates[0].key)) push('req7_date_default', `Screen "${x.screen}": the form for "${f.slot}" leaves out "${dates[0].key}", its only date, so saved rows have no date and never show on charts or "this week". Add "${dates[0].key}" to its fields (it starts at today) or "stamp": ["${dates[0].key}"].`);
    else if (dates.length === 1) push('req7_no_date', `Screen "${x.screen}": the form for "${f.slot}" leaves out "${dates[0].key}", its only date, so saved rows have none. Add it to the fields (it starts at today) or "stamp": ["${dates[0].key}"].`);
    else push('req7_no_date', `Screen "${x.screen}": the form for "${f.slot}" fills none of its dates (${dates.map((k) => k.key).join(', ')}). Add the main one to the fields (it starts at today) or to "stamp".`);
  }

  // 9. Numbers you can trust: a unit, and the period when the figure covers one (screen level, every screen).
  for (const x of c.nodes) {
    if (x.inTemplate) continue;
    const n = x.node;
    const at = `Screen "${x.screen}"`;
    if (n.type === 'number' || n.type === 'ring') figureFindings(spec, n.label, n.value, n, at, push);
    // A stats block says its period in its title, or through a period filter for the slot on the same screen.
    const periodShown = n.type === 'stats' && c.level(byId(x.screen)).some((y) => y.node.type === 'filter' && y.node.slot === n.slot);
    if (n.type === 'stats') for (const it of n.items || []) if (it && it.agg) figureFindings(spec, it.label, { agg: it.agg, of: n.slot, col: it.col, range: n.range }, { slot: n.slot, title: n.title, periodShown }, at, push);
  }

  // 11. Say each thing once (the same figure twice on home); do each thing one way (two add paths to one table on home).
  const figs = new Map();
  for (const x of homeLevel) {
    const n = x.node;
    const list = n.type === 'number' || n.type === 'ring' ? [[n.label, n.value]] : n.type === 'stats' ? (n.items || []).filter((it) => it && it.agg).map((it) => [it.label, { agg: it.agg, of: n.slot, col: it.col, where: n.where, range: n.range }]) : [];
    for (const [label, v] of list) {
      const k = figureKey(v);
      if (!k) continue;
      if (figs.has(k)) push('req11_same_figure', `Home shows the same figure twice ("${figs.get(k) || '(no label)'}" and "${label || '(no label)'}"). Keep one, and use the space for something else.`);
      else figs.set(k, label);
    }
  }
  for (const n of writable) {
    const ways = [];
    for (const x of homeLevel) {
      const b = x.node;
      if (b.type === 'form' && b.slot === n.slot && !b.scope) ways.push('form');
      else if ((b.type === 'button' || b.type === 'action') && isStrId(b.to)) { const t = byId(b.to); if (t && c.level(t).some((y) => y.node.type === 'form' && y.node.slot === n.slot)) ways.push(`button to "${b.to}"`); }
      else if (b.type === 'action' && b.op === 'insert' && b.target === n.slot) ways.push('insert action');
      else if ((b.type === 'matrix' || b.type === 'calendar') && b.slot === n.slot && b.add) ways.push(`${b.type} add`);
    }
    const plain = ways.filter((w) => !/ add$/.test(w));
    if (plain.length >= 2) push('req11_add_paths', `Home has ${plain.length} ways to add a "${n.slot}" row (${plain.join(', ')}). Keep one.`);
    else if (ways.length >= 2) push('req11_add_paths_grid', `Home adds "${n.slot}" both by tapping the grid and by ${plain[0]}. That's fine when the grid only shows this week; otherwise keep one.`);
  }

  // 12. Home is neither half empty nor many screens long.
  const h = homeHeight(spec);
  const content = (home.blocks || []).filter((b) => b && !['divider', 'spacer'].includes(b.type));
  const tiny = (b) => ['button', 'action', 'note', 'text', 'filter', 'search', 'badge', 'icon'].includes(b.type) || (b.type === 'number' && !home.hero);
  if (!home.hero && content.length <= 1 && (!content.length || tiny(content[0]))) push('req12_short', `Home "${home.id}" holds only ${content.length ? `a ${content[0].type}` : 'its title'}, so it is half empty and answers nothing. Show the main figure or the rows that matter on home, with the main action.`);
  if (h.total > 3 * PHONE_SCREEN_PX) push('req12_long', `Home "${home.id}" is about ${Math.round(h.total / PHONE_SCREEN_PX * 10) / 10} phone screens long. Put what needs attention first and move detail to another screen or tab, so what matters fits on the first screen.`);
  return out;
}

// The builder's repair messages from the requirement checks: the errors only (warnings are reported, not repaired).
export const requirementErrors = (spec) => lintRequirements(spec).filter((f) => f.severity === 'error').map((f) => f.message);

// Per requirement: { req, title, status: 'pass' | 'fail' | 'na', findings: [{ id, severity, message }] }. 'fail' means any
// finding, error or warning (the eval scores the requirement; severity only decides what goes back for repair). 'na': the
// requirement has nothing to check in this spec (no table it writes for 2, 3 and 7; one screen for 4).
export function requirementReport(spec) {
  const found = lintRequirements(spec);
  const ok = !!spec && Array.isArray(spec.needs);
  const writes = ok && spec.needs.some((n) => canWrite(n.access));
  const forms = ok && allNodes(spec).some((x) => x.node.type === 'form');
  const na = { 2: !writes, 3: !writes, 4: !ok || !Array.isArray(spec.screens) || spec.screens.length < 2, 7: !forms };
  return Object.entries(REQUIREMENTS).map(([k, title]) => {
    const req = Number(k);
    const findings = found.filter((f) => f.req === req).map(({ id, severity, message }) => ({ id, severity, message }));
    return { req, title, status: findings.length ? 'fail' : na[req] ? 'na' : 'pass', findings };
  });
}
