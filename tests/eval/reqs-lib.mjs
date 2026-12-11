// Per-requirement scoring of a built app against the 12 "every app must" rules (docs/build-instructions.md section 1).
// Pure: no browser, no fs. Spec checks read the expanded spec (prebuilt components already turned into base pieces, as the
// renderer sees them); screen checks read the measurements tests/eval/shots.mjs took in a 390 px page with realistic rows.
// Used by tests/eval/score.mjs (a table per run) and tests/eval/compare.mjs (runs side by side).
//
// Each requirement of each app gets { status, detail }: 'pass', 'fail', 'judge' (a person or model judge reads the
// screenshot), 'na' (the rule does not apply, e.g. no table is written) or 'skip' (needs the screen measurements, which
// were not taken). Pass rates count pass and fail only.
import { screensOf, allNodes as specNodes, canWrite, canDelete } from '../../js/spec.js';

export const REQUIREMENTS = [
  { n: 1, short: 'Answer first', how: 'judge', rule: 'The home screen answers the main question at a glance, from the person\'s own data.' },
  { n: 2, short: 'Main action, one tap', how: 'spec + screen', rule: 'One obvious main action, one tap from home, on the first screen.' },
  { n: 3, short: 'Full loop', how: 'spec', rule: 'Every written table can be added to, edited and deleted in the app.' },
  { n: 4, short: 'Never lost', how: 'spec + screen', rule: 'Every screen is reachable; with 2+ destinations the tab bar is visible.' },
  { n: 5, short: 'Confirm and undo', how: 'judge', rule: 'Every action confirms and mistakes can be undone (built into the renderer).' },
  { n: 6, short: 'Useful first open', how: 'screen', rule: 'With no rows, home says what to do and still offers the main action.' },
  { n: 7, short: 'Fast entry', how: 'spec', rule: 'Entry forms start with today\'s date (a date column left out of a form saves a row with no date).' },
  { n: 8, short: 'Readable on a phone', how: 'screen', rule: 'At 390 px: nothing scrolls sideways, no text cut off or squeezed, every control 44 px.' },
  { n: 9, short: 'Numbers you can trust', how: 'spec', rule: 'Every figure carries a unit and a period (matching the data is left to the judge).' },
  { n: 10, short: 'Honest about limits', how: 'judge', rule: 'It says what it cannot do yet (the builder\'s gaps list).' },
  { n: 11, short: 'No duplicates', how: 'spec', rule: 'No figure label twice on home, and no two ways to add to one table on home.' },
  { n: 12, short: 'Home length', how: 'screen', rule: 'With rows, home is between 0.8 and 3 screens tall.' },
];
export const STATUSES = ['pass', 'fail', 'judge', 'na', 'skip'];
export const HOME_MIN = 0.8;
export const HOME_MAX = 3;
export const TAP_MIN = 44;
// 0.18.0 polish: a cell of a dense grid (matrix, habit grid, calendar: 7 or more cells on a row) may be narrower than 44 px, as long
// as each cell is at least 32 px both ways. The grid has to fit 390 px without sideways scroll, so 44 px cells cannot exist there;
// the row keeps a larger tap path through its label and the screen's add control. Everything else must still be 44 px.
export const DENSE_GRID_COLS = 7;
export const DENSE_CELL_MIN = 32;
export const isDenseGridCell = (t) => Number(t.gridCols) >= DENSE_GRID_COLS && Math.min(t.width, t.height) >= DENSE_CELL_MIN;
const R = (status, detail = '') => ({ status, detail });

// ---- walking the spec ----

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const need = (spec, slot) => (spec.needs || []).find((n) => n.slot === slot) || null;
const column = (spec, slot, key) => { const n = need(spec, slot); return n ? (n.columns || []).find((c) => c.key === key) || null : null; };
const writtenNeeds = (spec) => (spec.needs || []).filter((n) => canWrite(n.access));

// The slot a node works on: its own, or (inside a row template, for a "row" target) the row's.
const slotOf = (x) => {
  const n = x.node;
  if (typeof n.slot === 'string') return n.slot;
  if (typeof n.of === 'string') return n.of;
  if (typeof n.target === 'string' && n.target !== 'row') return n.target;
  return x.rows && x.rows.length ? x.rows[x.rows.length - 1] : null;
};

// Where rows are added, edited and deleted: [{ slot, how, x }] each.
export function entryPaths(spec, nodes = specNodes(spec)) {
  const adds = [];
  const edits = [];
  const deletes = [];
  for (const x of nodes) {
    const n = x.node;
    const slot = slotOf(x);
    if (n.type === 'form' && typeof n.slot === 'string') adds.push({ slot: n.slot, how: 'form', x });
    else if (n.type === 'action' && n.op === 'insert' && typeof n.target === 'string') adds.push({ slot: n.target, how: 'insert action', x });
    else if (n.type === 'action' && n.op === 'start' && typeof n.target === 'string') adds.push({ slot: n.target, how: 'start action', x });
    else if (n.type === 'button' && n.action === 'start' && typeof n.slot === 'string') adds.push({ slot: n.slot, how: 'start button', x });
    else if ((n.type === 'matrix' || n.type === 'calendar') && n.add && typeof n.slot === 'string') {
      adds.push({ slot: n.slot, how: `${n.type} add`, x });
      if (n.add === 'toggle') { edits.push({ slot: n.slot, how: `${n.type} toggle`, x }); deletes.push({ slot: n.slot, how: `${n.type} toggle`, x }); }
    } else if (isObj(n.save) && typeof n.save.slot === 'string' && (n.type === 'calculator' || n.type === 'timer')) adds.push({ slot: n.save.slot, how: `${n.type} save`, x });
    if (n.type === 'list' && n.edit && typeof n.slot === 'string') { edits.push({ slot: n.slot, how: 'list edit', x }); deletes.push({ slot: n.slot, how: 'list edit sheet', x }); }
    if (n.type === 'action' && n.target === 'row' && slot) {
      if (['update', 'stamp', 'finish'].includes(n.op)) edits.push({ slot, how: `${n.op} action`, x });
      if (n.op === 'delete') deletes.push({ slot, how: 'delete action', x });
    }
    if ((n.type === 'toggle' || n.type === 'stepper') && x.inTemplate && slot) edits.push({ slot, how: n.type, x });
    if (n.type === 'board' && typeof n.slot === 'string') edits.push({ slot: n.slot, how: 'board move', x });
  }
  return { adds, edits, deletes };
}

// ---- 3 Full loop ----

export function checkFullLoop(spec) {
  const written = writtenNeeds(spec);
  if (!written.length) return R('na', 'no table is written (read-only app)');
  const { adds, edits, deletes } = entryPaths(spec);
  const missing = [];
  for (const n of written) {
    const has = (list) => list.some((p) => p.slot === n.slot);
    if (!has(adds)) missing.push(`${n.slot}: no way to add`);
    if (!has(edits)) missing.push(`${n.slot}: no way to edit`);
    if (!has(deletes)) missing.push(`${n.slot}: no way to delete`);
    else if (!canDelete(n.access)) missing.push(`${n.slot}: delete is offered but access is "${n.access}"`);
  }
  return missing.length ? R('fail', missing.slice(0, 6).join('; ')) : R('pass', `${written.length} written table${written.length === 1 ? '' : 's'}, each with add, edit and delete`);
}

// ---- 2 Main action (spec part) and 11 duplicates ----

const homeOf = (spec) => screensOf(spec)[0];
const screenIds = (spec) => new Set(screensOf(spec).map((s) => s.id));

// The screens (ids) that hold a way to add rows.
const entryScreens = (spec, nodes, adds = entryPaths(spec, nodes).adds) => new Set(adds.map((a) => a.x.screen));

// What a button or action does when tapped, in terms of adding rows: 'direct' (an insert/start/stamp op), 'entry' (it
// opens a screen with a form), or null.
function leadsToEntry(spec, n, entryIds) {
  if (n.type === 'action' && ['insert', 'start', 'stamp', 'finish', 'update'].includes(n.op)) return 'direct';
  if (n.type === 'button' && (n.action === 'start' || n.action === 'finish')) return 'direct';
  if (typeof n.to === 'string' && entryIds.has(n.to)) return 'entry';
  return null;
}

export function checkMainAction(spec) {
  const nodes = specNodes(spec);
  const home = homeOf(spec);
  const homeNodes = nodes.filter((x) => x.screen === home.id && !x.inTemplate);
  const written = writtenNeeds(spec);
  const { adds } = entryPaths(spec, nodes);
  const entryIds = entryScreens(spec, nodes, adds);
  if (!written.length) {
    const opens = homeNodes.some((x) => isObj(x.node.open));
    return opens ? R('pass', 'read-only: tiles open the apps they read') : R('na', 'read-only app with nothing to open');
  }
  const inline = homeNodes.find((x) => adds.some((a) => a.x === x));
  const primaries = homeNodes.filter((x) => (x.node.type === 'button' || x.node.type === 'action') && x.node.style === 'primary');
  const working = primaries.map((x) => ({ x, kind: leadsToEntry(spec, x.node, entryIds) })).find((p) => p.kind);
  if (working) return R('pass', `primary "${working.x.node.label || working.x.node.op}" ${working.kind === 'entry' ? `opens the "${working.x.node.to}" entry screen` : 'acts in one tap'}`);
  if (inline) return R('pass', `home has the entry itself (${inline.node.type}${inline.node.submit ? ` "${inline.node.submit}"` : ''})`);
  const other = homeNodes.find((x) => (x.node.type === 'button' || x.node.type === 'action') && leadsToEntry(spec, x.node, entryIds));
  if (other) return R('fail', `the way to add ("${other.node.label}") is a ${other.node.style || 'plain'} button, not the primary one`);
  if (primaries.length) return R('fail', `the primary button "${primaries[0].node.label || ''}" does not lead to an entry form`);
  return R('fail', 'no primary action on home, and no entry form there');
}

// Entry points on home per table: forms, matrix adds, primary buttons into an entry screen and so on.
export function homeEntryPoints(spec) {
  const nodes = specNodes(spec);
  const home = homeOf(spec);
  const { adds } = entryPaths(spec, nodes);
  const byScreen = new Map();
  for (const a of adds) byScreen.set(a.x.screen, [...(byScreen.get(a.x.screen) || []), a.slot]);
  const found = [];
  for (const x of nodes.filter((y) => y.screen === home.id && !y.inTemplate)) {
    const direct = adds.find((a) => a.x === x);
    if (direct) { found.push({ slot: direct.slot, how: direct.how, label: x.node.submit || x.node.label || x.node.type }); continue; }
    const n = x.node;
    if ((n.type === 'button' || n.type === 'action') && typeof n.to === 'string' && byScreen.has(n.to) && n.to !== home.id) {
      for (const slot of new Set(byScreen.get(n.to))) found.push({ slot, how: 'button', label: n.label || n.to });
    }
  }
  return found;
}

// The figures on home outside templates: [{ label, data }]; `data` names where the number comes from (the same text for
// the same number), or '' when it is a ring or a literal.
const dataKey = (v) => (isObj(v) && (v.of || v.calc) ? JSON.stringify([v.agg || v.calc, v.of, v.col, v.where || null, v.range || null, v.by || null]) : '');
export function homeFigures(spec) {
  const home = homeOf(spec);
  const out = [];
  for (const x of specNodes(spec).filter((y) => y.screen === home.id && !y.inTemplate)) {
    const n = x.node;
    if ((n.type === 'number' || n.type === 'ring') && typeof n.label === 'string') out.push({ label: n.label, data: n.type === 'number' ? dataKey(n.value) : '' });
    if (n.type === 'stats') for (const it of n.items || []) if (it && typeof it.label === 'string') out.push({ label: it.label, data: dataKey({ agg: it.agg, calc: it.calc, of: n.slot, col: it.col, where: it.where || n.where, range: n.range }) });
  }
  return out;
}

export function checkDuplicates(spec) {
  const problems = [];
  const figs = homeFigures(spec);
  // The same label over the same data, or the same data under two labels ("Now" and "Current weight"). The same label
  // over different data (two cards that each say "This week") reads fine under their own headings.
  const byLabel = new Map();
  const byData = new Map();
  for (const f of figs) {
    const k = `${norm(f.label)}|${f.data}`;
    if (norm(f.label)) byLabel.set(k, [...(byLabel.get(k) || []), f.label]);
    if (f.data) byData.set(f.data, [...(byData.get(f.data) || []), f.label]);
  }
  for (const ls of byLabel.values()) if (ls.length > 1) problems.push(`"${ls[0]}" is on home ${ls.length} times`);
  for (const ls of byData.values()) if (new Set(ls.map(norm)).size > 1) problems.push(`the same figure is shown twice as ${[...new Set(ls)].map((l) => `"${l}"`).join(' and ')}`);
  const bySlot = new Map();
  for (const e of homeEntryPoints(spec)) bySlot.set(e.slot, [...(bySlot.get(e.slot) || []), e]);
  for (const [slot, es] of bySlot) if (es.length > 1) problems.push(`two ways to add to ${slot} on home (${es.map((e) => `${e.how} "${e.label}"`).join(' and ')})`);
  return problems.length ? R('fail', problems.join('; ')) : R('pass', 'no repeated figure, one way in per table');
}

// ---- 4 Never lost ----

// Screen ids a screen's nodes lead to.
function linksOf(spec) {
  const ids = screenIds(spec);
  const out = new Map();
  for (const x of specNodes(spec)) {
    const n = x.node;
    const targets = [n.to, n.then, typeof n.open === 'string' ? n.open : null, typeof n.rowOpen === 'string' ? n.rowOpen : null].filter((t) => typeof t === 'string' && ids.has(t));
    if (targets.length) out.set(x.screen, [...(out.get(x.screen) || []), ...targets]);
  }
  return out;
}

export function reachableScreens(spec) {
  const screens = screensOf(spec);
  const home = screens[0].id;
  const links = linksOf(spec);
  const tabs = tabScreens(spec);
  const flows = (spec.needs || []).map((n) => n.flow && n.flow.screen).filter((s) => typeof s === 'string');
  const seen = new Set([home]);
  const queue = [home];
  const reachFrom = (id) => { if (!seen.has(id)) { seen.add(id); queue.push(id); } };
  tabs.forEach(reachFrom);
  flows.forEach((s) => { if (screens.some((x) => x.id === s)) reachFrom(s); });
  while (queue.length) for (const t of links.get(queue.shift()) || []) reachFrom(t);
  return seen;
}

export const tabScreens = (spec) => (Array.isArray(spec.tabs) ? spec.tabs.filter((t) => t && typeof t.screen === 'string').map((t) => t.screen) : []);

// Top-level destinations: home plus screens that are neither sheets, entry forms nor the detail page of a row.
export function destinations(spec) {
  const screens = screensOf(spec);
  const rowOpened = new Set();
  for (const x of specNodes(spec)) {
    if (typeof x.node.open === 'string') rowOpened.add(x.node.open);
    if (typeof x.node.rowOpen === 'string') rowOpened.add(x.node.rowOpen);
  }
  const rowScoped = new Set(specNodes(spec).filter((x) => x.node.scope === 'row').map((x) => x.screen));
  // A page that is only an entry form (one or two blocks, one a form) is a step, not a place to go.
  const entryOnly = (s) => (s.blocks || []).length <= 2 && (s.blocks || []).some((b) => b.type === 'form');
  return screens.filter((s, i) => i === 0 || (s.present !== 'sheet' && !rowOpened.has(s.id) && !rowScoped.has(s.id) && !entryOnly(s))).map((s) => s.id);
}

export function checkNeverLost(spec) {
  const screens = screensOf(spec);
  const reach = reachableScreens(spec);
  const lost = screens.filter((s) => !reach.has(s.id)).map((s) => s.id);
  const dest = destinations(spec);
  const tabs = tabScreens(spec).filter((t) => screens.some((s) => s.id === t));
  const problems = [];
  if (lost.length) problems.push(`not reachable from home: ${lost.join(', ')}`);
  if (dest.length >= 2 && tabs.length < 2) problems.push(`${dest.length} destinations (${dest.join(', ')}) but ${tabs.length ? 'one tab' : 'no tab bar'}`);
  return problems.length ? R('fail', problems.join('; ')) : R('pass', dest.length >= 2 ? `${tabs.length} tabs, every screen reachable` : 'one destination, every screen reachable');
}

// ---- 7 Fast entry ----

// Date columns an action stamps later ("Followed up" sets followed_up_at): never typed in an entry form.
export function stampedColumns(spec) {
  const out = new Set();
  for (const x of specNodes(spec)) {
    const n = x.node;
    if (n.type !== 'action' || !Array.isArray(n.cols)) continue;
    const slot = slotOf(x);
    for (const c of n.cols) if (slot) out.add(`${slot}.${c}`);
  }
  return out;
}

// Only the row's own date counts: the first date or datetime column of the table. A later one (followed_up_at, rest_at)
// is usually filled by an action or left for later, so leaving it out of the entry form is not a missing default.
export function checkFastEntry(spec) {
  const problems = [];
  const stamped = stampedColumns(spec);
  let forms = 0;
  for (const x of specNodes(spec)) {
    const n = x.node;
    if (n.type !== 'form' || typeof n.slot !== 'string') continue;
    const nd = need(spec, n.slot);
    if (!nd || !canWrite(nd.access)) continue;
    forms++;
    const fields = new Set((n.fields || []).map((f) => (typeof f === 'string' ? f : f && f.col)));
    const filled = new Set([nd.flow && nd.flow.start, nd.flow && nd.flow.end].filter(Boolean));
    const own = (nd.columns || []).find((c) => ['date', 'datetime'].includes(c.kind));
    if (own && !filled.has(own.key) && !stamped.has(`${n.slot}.${own.key}`) && !fields.has(own.key)) {
      problems.push(`${n.slot}.${own.key} is not in the "${n.submit || n.title || 'entry'}" form, so rows are saved with no ${own.kind}`);
    }
  }
  if (!forms) return R('na', 'no entry form');
  return problems.length ? R('fail', [...new Set(problems)].slice(0, 4).join('; ')) : R('pass', `${forms} form${forms === 1 ? '' : 's'}, the row's date starts as today`);
}

// ---- 9 Numbers you can trust ----

const PERIOD_WORDS = /(today|tonight|yesterday|week|month|year|daily|weekly|monthly|last|this|so far|total|all[- ]time|ever|overall|since|ago|streak|now|current|latest|lowest|highest|best|worst|per|\/|next|left|to go|remaining|avg|average|\bday\b)/i;
const UNIT_WORDS = /(\bkg\b|\blbs?\b|\bhours?\b|\bhrs?\b|\bh\b|\bmin(ute)?s?\b|\bcups?\b|\bdays?\b|\bweeks?\b|\bnights?\b|\breps?\b|\bsets?\b|\bkm\b|\bmiles?\b|\bsteps?\b|\bkcal\b|\bcal\b|\btimes\b|[$£€%]|\bper\b|\bago\b)/i;
const UNIT_FORMATS = ['currency', 'percent', 'duration', 'stars', 'whole'];
const SELF_UNIT_CALCS = ['streak', 'days_since', 'days_left', 'elapsed'];

// One figure: { label, unit, period } judged from the node and the column it reads.
export function figureProblems({ label, value, unit, format, trend, period, title, rowSlot }, spec) {
  const v = isObj(value) ? value : null;
  const colRef = v && v.of ? [v.of, v.col] : typeof value === 'string' && /^\$row\.(\w+)/.test(value) && rowSlot ? [rowSlot, /^\$row\.(\w+)/.exec(value)[1]] : null;
  const meta = colRef ? column(spec, colRef[0], colRef[1]) : null;
  const text = `${label || ''} ${title || ''} ${(meta && meta.label) || ''}`;
  const problems = [];
  const hasUnit = !!unit || UNIT_FORMATS.includes(format) || !!(meta && (UNIT_FORMATS.includes(meta.format) || meta.unit || meta.kind === 'duration'))
    || (v && v.agg === 'count' && !!label) || (v && SELF_UNIT_CALCS.includes(v.calc)) || (v && v.calc === 'trend') || UNIT_WORDS.test(String(label || ''));
  if (!hasUnit) problems.push('no unit');
  const hasPeriod = !!(v && (v.range || v.period)) || !!trend || !!period || (v && (v.agg === 'latest' || v.agg === 'count' || (v.calc && v.calc !== 'sum' && v.calc !== 'avg')))
    || !v || PERIOD_WORDS.test(text);
  if (!hasPeriod) problems.push('no period');
  return problems;
}

export function checkFigures(spec) {
  const bad = [];
  let figures = 0;
  for (const x of specNodes(spec)) {
    const n = x.node;
    const rowSlot = x.rows && x.rows.length ? x.rows[x.rows.length - 1] : null;
    if (n.type === 'number') {
      figures++;
      const ps = figureProblems({ label: n.label, value: n.value, unit: n.unit, format: n.format, trend: n.trend, period: n.period, rowSlot }, spec);
      if (ps.length) bad.push(`${x.screen}: "${n.label || (isObj(n.value) ? `${n.value.agg || n.value.calc} ${n.value.col || ''}` : String(n.value))}" has ${ps.join(' and ')}`);
    } else if (n.type === 'stats') {
      for (const it of n.items || []) {
        if (!it) continue;
        figures++;
        const nd = need(spec, n.slot);
        const meta = nd && it.col ? (nd.columns || []).find((c) => c.key === it.col) : null;
        const value = { agg: it.agg, calc: it.calc, of: n.slot, col: it.col, range: n.range, where: it.where || n.where };
        const ps = figureProblems({ label: it.label, value, unit: it.unit, format: it.format || (meta && meta.format), title: n.title }, spec);
        if (ps.length) bad.push(`${x.screen}: "${it.label}" has ${ps.join(' and ')}`);
      }
    }
  }
  if (!figures) return R('na', 'no figures');
  return bad.length ? R('fail', `${bad.length} of ${figures} figures: ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? '; ...' : ''}`) : R('pass', `${figures} figure${figures === 1 ? '' : 's'}, each with a unit and a period`);
}

// ---- screen checks (measurements from shots.mjs) ----

const SKIP = R('skip', 'needs --shots (screen measurements)');
const GRIDS = ['matrix', 'calendar', 'heatmap', 'board', 'sparkline', 'chart', 'insight'];
const DATA_BLOCKS = ['list', 'collection', 'chart', 'board', 'matrix', 'calendar', 'heatmap', 'sparkline', 'insight', 'timeline'];
export const HINT_WORDS = /\b(add|tap|log|start|create|plan|new|first|use|press|try|record|track|save|enter|set|choose|pick|write)\b/i;

const controlsOf = (m) => [...(m.primaries || []), ...(m.submits || []), ...(m.taps || [])];

// 2: the main action is on the first screen. `spec` is the spec result of requirement 2.
export function checkMainActionOnScreen(specResult, shot) {
  if (!shot || !shot.screens || !shot.screens[0]) return specResult;
  if (specResult.status !== 'pass' || /read-only/.test(specResult.detail)) return specResult;
  const m = shot.screens[0].m;
  const cs = controlsOf(m);
  if (!cs.length) return R('pass', `${specResult.detail} (no control found to measure)`);
  const first = cs.reduce((a, b) => (a.y <= b.y ? a : b));
  const bottom = first.y + (first.h || 0);
  if (bottom > m.innerH) return R('fail', `${specResult.detail}; but it sits at ${Math.round(first.y)}px, below the first screen (${m.innerH}px)`);
  return R('pass', `${specResult.detail}; at ${Math.round(first.y)}px`);
}

// 4: the tab bar can be seen on home when there are two or more destinations.
export function checkNavOnScreen(specResult, spec, shot) {
  if (!shot || !shot.screens || !shot.screens[0] || specResult.status !== 'pass') return specResult;
  const expect = tabScreens(spec).length >= 2;
  const m = shot.screens[0].m;
  if (expect && (m.tabs || []).length < 2) return R('fail', 'the spec has tabs but the tab bar was not visible on home');
  return specResult;
}

// 6: first open. Needs the empty-home measurement.
export function checkFirstOpen(spec, shot) {
  if (!shot || !shot.empty) return SKIP;
  const m = shot.empty.m;
  const home = homeOf(spec);
  const written = writtenNeeds(spec).length > 0;
  const homeNodes = specNodes(spec).filter((x) => x.screen === home.id);
  const dataTypes = [...new Set(homeNodes.map((x) => x.node.type).filter((t) => DATA_BLOCKS.includes(t)))];
  const texts = [...new Set(m.empties || [])];
  const hints = texts.filter((t) => HINT_WORDS.test(t));
  const action = controlsOf(m).some((c) => c.y + (c.h || 0) <= m.innerH + 200);
  if (written && !controlsOf(m).length) return R('fail', 'no main action on the empty home');
  if (!dataTypes.length) return R('pass', written ? `nothing to fill; main action ${action ? 'visible' : 'present'}` : 'nothing to fill');
  if (!texts.length) {
    return dataTypes.every((t) => GRIDS.includes(t)) ? R('judge', `${dataTypes.join(', ')} draw their own empty state; look at the first-open shot`) : R('fail', `empty home shows no text for ${dataTypes.join(', ')}`);
  }
  if (!hints.length) return R('fail', `empty text says nothing to do: ${texts.slice(0, 3).map((t) => `"${t}"`).join(', ')}`);
  return R('pass', `${hints.length} of ${texts.length} empty texts say what to do ("${hints[0]}")`);
}

// 8: phone legibility across every screen shot.
export function checkPhone(shot) {
  if (!shot || !shot.screens || !shot.screens.length) return SKIP;
  const all = [...shot.screens, ...(shot.empty ? [shot.empty] : [])];
  const sideways = all.filter((s) => (s.m.sideways || []).length);
  const cut = all.flatMap((s) => (s.m.cut || []).filter((c) => !c.intended && (c.kind === 'spills' || c.ratio < 0.8)).map((c) => ({ ...c, screen: s.name })));
  const squeezed = all.flatMap((s) => (s.m.squeezed || []).map((q) => ({ ...q, screen: s.name })));
  const under = all.flatMap((s) => (s.m.small || []).filter((t) => Math.min(t.width, t.height) < TAP_MIN).map((t) => ({ ...t, screen: s.name })));
  const small = under.filter((t) => !isDenseGridCell(t));
  const dense = under.length - small.length;
  const parts = [];
  if (sideways.length) parts.push(`${sideways.length} screen${sideways.length === 1 ? '' : 's'} scroll sideways (${sideways[0].name}: ${sideways[0].m.sideways[0]})`);
  if (cut.length) parts.push(`${cut.length} cut-off text${cut.length === 1 ? '' : 's'} (e.g. "${cut[0].text}" ${cut[0].kind === 'spills' ? 'spills out' : `${Math.round(cut[0].ratio * 100)}% shown`})`);
  if (squeezed.length) parts.push(`${squeezed.length} text${squeezed.length === 1 ? '' : 's'} squeezed to ${squeezed[0].width}px ("${squeezed[0].text}")`);
  if (small.length) {
    const groups = new Map();
    for (const t of small) { const k = `"${t.label}" ${t.width}x${t.height}`; groups.set(k, (groups.get(k) || 0) + 1); }
    const top = [...groups].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, n]) => `${k}${n > 1 ? ` x${n}` : ''}`);
    parts.push(`${small.length} control${small.length === 1 ? '' : 's'} under ${TAP_MIN}px (${top.join(', ')})`);
  }
  return parts.length ? R('fail', parts.join('; ')) : R('pass', `${all.length} screens: no sideways scroll, cut-off text or small control${dense ? ` (${dense} dense grid cell${dense === 1 ? '' : 's'}, 32 px or more, exempt)` : ''}`);
}

// 12: home height with rows.
export function homeScreens(shot) {
  const m = shot && shot.screens && shot.screens[0] && shot.screens[0].m;
  if (!m || !m.innerH) return null;
  return Math.round((Math.max(m.contentH || 0, 0) / m.innerH) * 100) / 100;
}
export function checkHomeLength(shot) {
  const h = homeScreens(shot);
  if (h == null) return SKIP;
  if (h < HOME_MIN) return R('fail', `home is ${h} screens tall (under ${HOME_MIN}): nearly empty with rows`);
  if (h > HOME_MAX) return R('fail', `home is ${h} screens tall (over ${HOME_MAX}): too much to scroll`);
  return R('pass', `home is ${h} screens tall`);
}

// ---- one app, and a run ----

// reqs for one built app. spec: the valid spec; shot: the shots.mjs result for it (or null); extra: { slug, gaps }.
export function scoreApp(spec, { shot = null, slug = '', gaps = [] } = {}) {
  const safe = (fn, ...a) => { try { return fn(...a); } catch (e) { return R('skip', `check failed to run: ${e.message}`); } };
  const home = shot && shot.screens && shot.screens[0] ? shot.screens[0].file : null;
  const empty = shot && shot.empty ? shot.empty.file : null;
  const rel = (f) => (f ? `shots/${slug}/${f.split(/[\\/]/).pop()}` : '');
  const out = {};
  out[1] = R('judge', home ? `does home answer the prompt? ${rel(home)}` : 'screenshot needed (run with --shots)');
  out[2] = safe(checkMainActionOnScreen, safe(checkMainAction, spec), shot);
  out[3] = safe(checkFullLoop, spec);
  out[4] = safe(checkNavOnScreen, safe(checkNeverLost, spec), spec, shot);
  out[5] = R('judge', 'renderer confirms and undoes; read the toast and undo on a delete or an edit');
  out[6] = safe(checkFirstOpen, spec, shot);
  out[7] = safe(checkFastEntry, spec);
  out[8] = safe(checkPhone, shot);
  out[9] = safe(checkFigures, spec);
  out[10] = R('judge', gaps.length ? `builder reported ${gaps.length} gap${gaps.length === 1 ? '' : 's'}: ${gaps.slice(0, 2).join(' / ')}` : 'no gaps reported; does the app claim more than it does?');
  out[11] = safe(checkDuplicates, spec);
  out[12] = safe(checkHomeLength, shot);
  if (empty) out[6].shot = rel(empty);
  return out;
}

// rows: [{ slug, valid, reqs }] -> { perReq: { n: { pass, fail, judge, na, skip, rate } }, perApp: { slug: { pass, fail, rate } }, valid, apps }
export function summarizeReqs(rows) {
  const scored = rows.filter((r) => r.valid && r.reqs);
  const perReq = {};
  for (const { n } of REQUIREMENTS) {
    const t = { pass: 0, fail: 0, judge: 0, na: 0, skip: 0 };
    for (const r of scored) t[(r.reqs[n] && r.reqs[n].status) || 'skip']++;
    perReq[n] = { ...t, rate: t.pass + t.fail ? t.pass / (t.pass + t.fail) : null };
  }
  const perApp = {};
  for (const r of scored) {
    const t = { pass: 0, fail: 0 };
    for (const { n } of REQUIREMENTS) { const s = r.reqs[n] && r.reqs[n].status; if (s === 'pass' || s === 'fail') t[s]++; }
    perApp[r.slug] = { ...t, rate: t.pass + t.fail ? t.pass / (t.pass + t.fail) : null };
  }
  const all = Object.values(perApp).reduce((a, b) => ({ pass: a.pass + b.pass, fail: a.fail + b.fail }), { pass: 0, fail: 0 });
  return { perReq, perApp, valid: scored.length, apps: rows.length, overall: all.pass + all.fail ? all.pass / (all.pass + all.fail) : null };
}

export const pct = (r) => (r == null ? 'n/a' : `${Math.round(r * 100)}%`);

// ---- markdown ----

const MARK = { pass: 'pass', fail: 'FAIL', judge: 'judge', na: 'n/a', skip: 'skip' };
const cell = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

// The per-requirement report for a run: summary, the app x requirement matrix, what failed, what is left to a judge.
export function renderReqsMarkdown(rows, { label = 'run', dir = '', date = new Date().toISOString().slice(0, 10), today = '', source = {} } = {}) {
  const sum = summarizeReqs(rows);
  const out = [`# Requirements: ${label}`, '', `Date: ${date}${today ? `. Shots taken as of ${today}` : ''}${dir ? `. Run folder: \`${dir}\`` : ''}. Rules: \`docs/build-instructions.md\` section 1.`, ''];
  out.push(`${sum.valid} of ${sum.apps} apps are valid and scored. Overall automatic pass rate ${pct(sum.overall)} (pass / (pass + fail), judge and n/a left out).`, '');
  out.push('## Pass rate per requirement', '', '| # | Requirement | Checked | Pass | Fail | Judge | n/a | Skipped | Pass rate |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const q of REQUIREMENTS) {
    const t = sum.perReq[q.n];
    out.push(`| ${q.n} | ${q.short} | ${q.how} | ${t.pass} | ${t.fail} | ${t.judge} | ${t.na} | ${t.skip} | ${pct(t.rate)} |`);
  }
  out.push('', '## Per app', '', `| App | ${REQUIREMENTS.map((q) => q.n).join(' | ')} | Pass rate |`, `| --- | ${REQUIREMENTS.map(() => '---').join(' | ')} | --- |`);
  for (const r of rows) {
    if (!r.valid || !r.reqs) { out.push(`| ${cell(r.slug)} | ${REQUIREMENTS.map(() => '-').join(' | ')} | ${r.status === 'failed' ? 'no app (build failed)' : 'invalid'} |`); continue; }
    out.push(`| ${cell(r.slug)} | ${REQUIREMENTS.map((q) => MARK[(r.reqs[q.n] || {}).status || 'skip']).join(' | ')} | ${pct(sum.perApp[r.slug].rate)} (${sum.perApp[r.slug].pass}/${sum.perApp[r.slug].pass + sum.perApp[r.slug].fail}) |`);
  }
  out.push('', 'Legend: pass, FAIL, judge (a person or model judge reads the screenshot), n/a (does not apply), skip (needs --shots).', '', '## What failed', '');
  for (const r of rows.filter((x) => x.valid && x.reqs)) {
    const fails = REQUIREMENTS.filter((q) => (r.reqs[q.n] || {}).status === 'fail');
    out.push(`### ${r.slug}`, '');
    if (!fails.length) out.push('- no automatic failure');
    for (const q of fails) out.push(`- ${q.n} ${q.short}: ${cell(r.reqs[q.n].detail)}`);
    if (source[r.slug]) out.push(`- rows: ${source[r.slug]}`);
    out.push('');
  }
  out.push('## Left to a judge', '', 'Requirements 1, 5 and 10 are judged by reading the shot (and, for 6, the first-open shot when the grid draws its own empty state).', '', '| App | Requirement | Look at |', '| --- | --- | --- |');
  for (const r of rows.filter((x) => x.valid && x.reqs)) for (const q of REQUIREMENTS) if ((r.reqs[q.n] || {}).status === 'judge') out.push(`| ${cell(r.slug)} | ${q.n} ${q.short} | ${cell(r.reqs[q.n].detail)} |`);
  out.push('');
  return `${out.join('\n')}\n`;
}

// ---- comparing runs ----

// One saved run's numbers: { valid, apps, perReq: { n: rate|null }, perApp: { slug: rate }, counts: { n: {pass, fail} } }.
export function runNumbers(rows) {
  const sum = summarizeReqs(rows);
  return {
    valid: sum.valid, apps: sum.apps, overall: sum.overall,
    perReq: Object.fromEntries(Object.entries(sum.perReq).map(([n, t]) => [n, t.rate])),
    counts: Object.fromEntries(Object.entries(sum.perReq).map(([n, t]) => [n, { pass: t.pass, fail: t.fail }])),
    perApp: Object.fromEntries(Object.entries(sum.perApp).map(([s, t]) => [s, t.rate])),
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// groups: [{ name, runs: [runNumbers] }] -> per group { name, runs, valid (mean), validRange, perReq: { n: { mean, min, max, n } }, overall, perApp }
export function groupStats(groups) {
  return groups.map((g) => {
    const runs = g.runs;
    const spread = (vals) => { const v = vals.filter((x) => x != null); return { mean: mean(v), min: v.length ? Math.min(...v) : null, max: v.length ? Math.max(...v) : null, n: v.length }; };
    const perReq = {};
    for (const { n } of REQUIREMENTS) perReq[n] = spread(runs.map((r) => r.perReq[n]));
    const slugs = [...new Set(runs.flatMap((r) => Object.keys(r.perApp)))];
    return {
      name: g.name, runs: runs.length,
      valid: mean(runs.map((r) => r.valid)), apps: mean(runs.map((r) => r.apps)), validRange: [Math.min(...runs.map((r) => r.valid)), Math.max(...runs.map((r) => r.valid))],
      overall: spread(runs.map((r) => r.overall)), perReq,
      perApp: Object.fromEntries(slugs.map((s) => [s, spread(runs.map((r) => (s in r.perApp ? r.perApp[s] : null)))])),
    };
  });
}

const fmtSpread = (s, runs) => {
  if (s.mean == null) return 'n/a';
  if (runs < 2) return pct(s.mean);
  return `${pct(s.mean)} (${pct(s.min)}-${pct(s.max)})`;
};
const fmtNum = (x) => (Math.round(x * 10) / 10).toString();

// Side-by-side markdown for 2 or more groups. A group with several runs shows the mean and the (min-max) spread; a gap
// between groups smaller than the biggest spread is marked "~" (within run-to-run noise).
export function renderComparison(groups, { title = 'Run comparison' } = {}) {
  const gs = groupStats(groups);
  const out = [`# ${title}`, '', `${gs.length} run groups: ${gs.map((g) => `${g.name}${g.runs > 1 ? ` (${g.runs} runs)` : ''}`).join(', ')}. Pass rate = pass / (pass + fail) over the valid apps; judge and n/a are left out. ${gs.some((g) => g.runs > 1) ? 'Repeated runs show the mean and (min-max).' : ''}`.trim(), ''];
  const head = `| # | Requirement | ${gs.map((g) => g.name).join(' | ')} |${gs.length === 2 ? ' Change |' : ''}`;
  out.push(head, `| --- | --- | ${gs.map(() => '---').join(' | ')} |${gs.length === 2 ? ' --- |' : ''}`);
  const valid = `| | Valid apps | ${gs.map((g) => `${g.runs > 1 ? `${fmtNum(g.valid)} (${g.validRange[0]}-${g.validRange[1]})` : fmtNum(g.valid)} of ${fmtNum(g.apps)}`).join(' | ')} |${gs.length === 2 ? ' |' : ''}`;
  out.push(valid);
  const change = (a, b) => {
    if (a.mean == null || b.mean == null) return '';
    const d = Math.round((b.mean - a.mean) * 100);
    const noise = Math.max(a.max - a.min, b.max - b.min) * 100;
    return `${d > 0 ? '+' : ''}${d} pts${Math.abs(d) <= noise && noise > 0 ? ' ~' : ''}`;
  };
  for (const q of REQUIREMENTS) {
    const row = gs.map((g) => (g.perReq[q.n].n ? fmtSpread(g.perReq[q.n], g.runs) : 'judge'));
    out.push(`| ${q.n} | ${q.short} | ${row.join(' | ')} |${gs.length === 2 ? ` ${gs[0].perReq[q.n].n && gs[1].perReq[q.n].n ? change(gs[0].perReq[q.n], gs[1].perReq[q.n]) : ''} |` : ''}`);
  }
  out.push(`| | **All automatic checks** | ${gs.map((g) => fmtSpread(g.overall, g.runs)).join(' | ')} |${gs.length === 2 ? ` ${change(gs[0].overall, gs[1].overall)} |` : ''}`);
  const slugs = [...new Set(gs.flatMap((g) => Object.keys(g.perApp)))];
  out.push('', '## Per app (share of automatic checks passed)', '', `| App | ${gs.map((g) => g.name).join(' | ')} |`, `| --- | ${gs.map(() => '---').join(' | ')} |`);
  for (const s of slugs) out.push(`| ${s} | ${gs.map((g) => (g.perApp[s] && g.perApp[s].n ? fmtSpread(g.perApp[s], g.runs) : '-')).join(' | ')} |`);
  out.push('', gs.some((g) => g.runs > 1) ? '`~` marks a change no bigger than the run-to-run spread: treat it as no result.' : 'One run per group: no spread is known, so small differences may be noise. Repeat each run 2 to 3 times before judging a change.', '');
  return `${out.join('\n')}\n`;
}
