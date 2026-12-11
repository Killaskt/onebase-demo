// The declarative interface spec: what is allowed in it, and how its data
// needs are matched against the user's tables.
import { columns, userTables, validIdent } from './db.js';
import { VERSION } from './version.js';
import { parseExpr } from './expr.js';
import { validateLook } from './look.js';
import { MIN_VERSION_COMPONENTS, hasComponents, componentErrors, expandComponents, expandedList, COMPONENT_TYPES } from './components.js';
import { MIN_VERSION_TOOLKIT, MIN_VERSION_DATA, MIN_VERSION_PAGER, kidsOf, TOOLKIT_TYPES, ELEMENT_TYPES, DATA_ELEMENT_TYPES, HEADERS, COLLECTION_LAYOUTS, SPACE_STEPS, GRID_MIN_COLUMNS, GRID_MAX_COLUMNS, MAX_NODES_PER_SCREEN_V2, isToolkitType, isContainerType, isAggValue, isTrendValue, isDerivedValue, nodeValues, checkToolkitNode, checkValue, checkDateValue, textTokens, SHARED_ATTRS } from './toolkit.js';

// The column kinds before Toolkit v2 (tool params keep exactly these).
const MATRIX_LIKE = ['matrix', 'board', 'calendar']; // data-shaped containers: whole-table pieces, never inside a template
const KINDS_0_13 = ['date', 'datetime', 'number', 'text', 'ref', 'boolean', 'choice', 'duration'];
// Toolkit v2 (0.14.0): "tags" (a JSON array of labels in a text column, js/tags.js) and "longtext" (notes, line breaks kept).
export const KINDS_0_14 = [...KINDS_0_13, 'tags', 'longtext'];
// Toolkit v2 (0.15.0): "time" (HH:MM text, js/times.js) and "weekday" (1 to 7, Monday first).
export const KINDS = [...KINDS_0_14, 'time', 'weekday'];
// Phase 2a (0.5.0) section A: form field controls, choice limits, durations.
export const MIN_VERSION_2A = '0.5.0';
export const FIELD_CONTROLS = ['stepper', 'rating', 'slider'];
export const CHOICE_MIN = 2;
export const CHOICE_MAX = 12;
export const CHOICE_MAX_LEN = 40;
export const SEGMENT_MAX_OPTIONS = 4;
export const SEGMENT_MAX_LEN = 12;
export const RATING_DEFAULT_MAX = 5;
// A column kind that behaves like text (choice) or like a number (duration, in seconds) for queries and conditions.
export const isTextish = (kind) => kind === 'text' || kind === 'choice';
export const isNumeric = (kind) => kind === 'number' || kind === 'duration';
// A choice column is drawn as a segmented control (true) or as wrapping chips (false).
export const useSegmented = (options) => Array.isArray(options) && options.length <= SEGMENT_MAX_OPTIONS && options.every((o) => [...String(o)].length <= SEGMENT_MAX_LEN);
// The most stars a rating field shows: its `max` (3 to 10), else 5.
export const ratingMax = (f) => (f && Number.isInteger(f.max) && f.max >= 3 && f.max <= 10 ? f.max : RATING_DEFAULT_MAX);

// ---- durations: stored as whole seconds, typed as m:ss, h:mm:ss or plain minutes ----
// "1:30" -> 90, "1:02:03" -> 3723, "90" -> 5400 (minutes). null when it can't be read.
export function parseDuration(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) { const n = Math.round(Number(t) * 60); return Number.isSafeInteger(n) ? n : null; }
  let m = /^(\d{1,6}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{1,5}):([0-5]\d):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return null;
}
// 90 -> "1:30", 3723 -> "1:02:03". Not a number: ''.
export function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined || seconds === '') return '';
  const n = Math.round(Number(seconds));
  if (!Number.isFinite(n)) return '';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const h = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), sec = a % 60;
  const p = (x) => String(x).padStart(2, '0');
  return h > 0 ? `${sign}${h}:${p(m)}:${p(sec)}` : `${sign}${m}:${p(sec)}`;
}

// ---- spec features that need OneBase 0.5.0 (lint adds a soft note when minVersion is missing) ----
// Each predicate takes a validated spec and says whether it uses that feature. Later sections add theirs here.
export const FEATURES_0_5 = [
  { name: 'whole numbers', uses: (spec) => needColumns(spec).some((c) => c.whole === true) },
  { name: 'choice columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'choice') },
  { name: 'duration columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'duration') },
  { name: 'star formatting', uses: (spec) => needColumns(spec).some((c) => c.format === 'stars') },
  { name: 'field controls', uses: (spec) => formFields(spec).some((f) => f && FIELD_CONTROLS.includes(f.control)) },
  { name: 'calc values', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (['title', 'subtitle', 'value', 'badge'].some((k) => isCalcObj(n[k])) || (n.type === 'stats' && Array.isArray(n.items) && n.items.some((i) => i && i.calc !== undefined)) || (n.type === 'progress' && isCalcObj(n.value))) r = true; }); return r; } },
  { name: 'timers', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (n.type === 'timer') r = true; }); return r; } },
  { name: 'progress bars', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (n.type === 'progress') r = true; }); return r; } },
  { name: 'reorder', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if ((n.type === 'list' || n.type === 'collection') && n.reorder != null) r = true; }); return r; } },
  { name: 'search blocks', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (n.type === 'search') r = true; }); return r; } },
  { name: 'share as text', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (n.type === 'list' && n.share != null) r = true; }); return r; } },
];
// Features that need OneBase 0.14.0 (Toolkit v2). Unlike the soft notes above, the validator refuses a spec that uses
// one without "minVersion": "0.14.0" (an older app would otherwise fail on it without saying why).
const anyNode = (spec, pred) => { let r = false; walkNodes(spec, (n) => { if (!r && pred(n)) r = true; }); return r; };
const whereHas = (w) => Array.isArray(w) && w.some((x) => x && x.op === 'has');
export const FEATURES_0_14 = [
  { name: 'containers', uses: (spec) => anyNode(spec, (n) => isContainerType(n.type)) },
  { name: 'elements', uses: (spec) => anyNode(spec, (n) => ELEMENT_TYPES.includes(n.type)) },
  { name: 'collection layouts', uses: (spec) => anyNode(spec, (n) => n.type === 'collection' && (n.layout != null || n.columns != null || n.gap != null || (!!n.template && typeof n.template === 'object' && isToolkitType(n.template.type)))) },
  { name: 'table aggregates', uses: (spec) => anyNode(spec, (n) => nodeValues(n).some(isAggValue)) },
  { name: 'trend', uses: (spec) => anyNode(spec, (n) => nodeValues(n).some(isTrendValue)) },
  { name: 'where has', uses: (spec) => anyNode(spec, (n) => whereHas(n.where) || nodeValues(n).some((v) => whereHas(v.where))) },
  { name: 'screen headers', uses: (spec) => Array.isArray(spec && spec.screens) && spec.screens.some((s) => s && typeof s === 'object' && (s.header != null || s.hero != null)) },
  { name: 'tags columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'tags') },
  { name: 'long text columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'longtext') },
];
// Features that need OneBase 0.15.0 (Toolkit v2, data-shaped pieces). Like the 0.14 ones, the validator refuses a spec that
// uses one without "minVersion": "0.15.0" or later.
export const FEATURES_0_15 = [
  { name: 'time columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'time') },
  { name: 'weekday columns', uses: (spec) => needColumns(spec).some((c) => c.kind === 'weekday') },
  { name: 'matrix', uses: (spec) => anyNode(spec, (n) => n.type === 'matrix') },
  { name: 'board', uses: (spec) => anyNode(spec, (n) => n.type === 'board') },
  { name: 'calendar', uses: (spec) => anyNode(spec, (n) => n.type === 'calendar') },
  { name: 'heatmap', uses: (spec) => anyNode(spec, (n) => n.type === 'heatmap') },
  { name: 'sparkline', uses: (spec) => anyNode(spec, (n) => n.type === 'sparkline') },
  { name: 'update actions', uses: (spec) => anyNode(spec, (n) => n.type === 'action' && n.op === 'update') },
  { name: 'backlinks', uses: (spec) => anyNode(spec, (n) => n.type === 'backlinks') },
  { name: 'sheet screens', uses: (spec) => Array.isArray(spec && spec.screens) && spec.screens.some((s) => s && typeof s === 'object' && s.present != null) },
  { name: 'goal and projection charts', uses: (spec) => anyNode(spec, (n) => n.type === 'chart' && (n.goal != null || n.projection != null || n.by != null)) },
  { name: 'derived values', uses: (spec) => anyNode(spec, (n) => nodeValues(n).some(isDerivedValue) || (n.type === 'collection' && n.sort != null && typeof n.sort === 'object' && n.sort.by !== undefined)) },
];
// Features that need OneBase 0.16.0 (Toolkit v2, PR C): the pager, start with copy, insight and open another app. The
// validator refuses a spec that uses one without "minVersion": "0.16.0" or later.
export const FEATURES_0_16 = [
  { name: 'pager', uses: (spec) => anyNode(spec, (n) => n.type === 'pager') },
  { name: 'start with copy', uses: (spec) => anyNode(spec, (n) => n.type === 'action' && n.op === 'start' && n.copy != null) },
  { name: 'insight', uses: (spec) => anyNode(spec, (n) => n.type === 'insight') },
  { name: 'open another app', uses: (spec) => anyNode(spec, (n) => !!n.open && typeof n.open === 'object' && !Array.isArray(n.open)) },
];
// Features that need OneBase 0.17.0 (Toolkit v2, PR D): prebuilt components (js/components.js). The validator refuses a
// spec that uses one without "minVersion": "0.17.0" or later. Checked on the stored spec (expansion removes them).
export const FEATURES_0_17 = [
  { name: 'components', uses: (spec) => hasComponents(spec) },
];
export const isComponentSpec = (spec) => !!spec && isVersion(spec.minVersion) && compareVersions(spec.minVersion, MIN_VERSION_COMPONENTS) >= 0;
export const isPagerSpec = (spec) => !!spec && isVersion(spec.minVersion) && compareVersions(spec.minVersion, MIN_VERSION_PAGER) >= 0;
export const isDataSpec = (spec) => !!spec && isVersion(spec.minVersion) && compareVersions(spec.minVersion, MIN_VERSION_DATA) >= 0;
// Does this spec ask for OneBase 0.14.0 or later?
export const isToolkitSpec = (spec) => !!spec && isVersion(spec.minVersion) && compareVersions(spec.minVersion, MIN_VERSION_TOOLKIT) >= 0;
// Features that need OneBase 0.7.0: agent tools (the in-app agent chat).
export const FEATURES_0_7 = [
  { name: 'agent tools', uses: (spec) => Array.isArray(spec && spec.tools) && spec.tools.length > 0 },
];
// Features that need OneBase 0.5.1 (lint: FEATURES_BY_VERSION in js/lint.js lists [version, features] pairs).
export const FEATURES_0_5_1 = [
  { name: 'calculator blocks', uses: (spec) => { let r = false; walkNodes(spec, (n) => { if (n.type === 'calculator') r = true; }); return r; } },
];
function needColumns(spec) { return (spec && Array.isArray(spec.needs) ? spec.needs : []).flatMap((n) => (n && Array.isArray(n.columns) ? n.columns : [])).filter((c) => c && typeof c === 'object'); }
// Forms sit at screen level: in a screen's blocks or (0.14.0) in containers there.
const formsOf = (spec) => allNodes(spec).filter((x) => !x.inTemplate && x.node.type === 'form').map((x) => x.node);
function formFields(spec) {
  const out = [];
  for (const b of formsOf(spec)) if (Array.isArray(b.fields)) out.push(...b.fields);
  return out;
}
// The first form field (on any screen) that edits `key` of `slot`: the edit sheet uses its settings. null when none.
export function fieldSettings(spec, slot, key) {
  for (const b of formsOf(spec)) {
    if (b.slot === slot && Array.isArray(b.fields)) { const f = b.fields.find((x) => x && x.col === key); if (f) return f; }
  }
  return null;
}
// Need access levels. 'write' adds and changes rows; 'delete' adds, changes and deletes (it includes write).
export const ACCESS_LEVELS = ['read', 'write', 'delete'];
const ACCESS_RANK = { read: 0, write: 1, delete: 2 };
export const accessRank = (a) => (a in ACCESS_RANK ? ACCESS_RANK[a] : -1);
export const canWrite = (access) => accessRank(access) >= 1;
export const canDelete = (access) => access === 'delete';
// Does a binding with access `have` cover a need that asks for `want`?
export const accessCovers = (have, want) => accessRank(have) >= accessRank(want) && accessRank(want) >= 0;

// ---- versions: a spec may say which OneBase it needs ("minVersion": "0.4.0") ----
const SEMVER = /^(\d{1,4})\.(\d{1,5})\.(\d{1,6})$/;
export const isVersion = (v) => typeof v === 'string' && SEMVER.test(v);
// -1, 0 or 1; null when either is not a plain 0.x.y style version.
export function compareVersions(a, b) {
  const x = SEMVER.exec(String(a));
  const y = SEMVER.exec(String(b));
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
// Can this OneBase (js/version.js) run a spec with this minVersion?
export const versionOk = (minVersion) => minVersion == null || (isVersion(minVersion) && compareVersions(minVersion, VERSION) <= 0);

// Why a stored spec can't be opened by this build. null means it can.
//   { kind: 'newer' }   its minVersion is above VERSION
//   { kind: 'invalid' } it fails validation (for example it uses a kind or block this build doesn't know)
// The caller shows the "needs a newer OneBase" screen for both and never rewrites the spec.
export function openProblem(spec) {
  if (spec && typeof spec === 'object' && spec.minVersion != null) {
    if (!isVersion(spec.minVersion)) return { kind: 'invalid', errors: ['minVersion must look like 0.4.0.'] };
    if (compareVersions(spec.minVersion, VERSION) > 0) return { kind: 'newer', errors: [`Needs OneBase ${spec.minVersion} or newer.`] };
  }
  const errors = validateSpec(spec);
  return errors.length ? { kind: 'invalid', errors } : null;
}
export const FLOW_ACTIONS = ['start', 'finish'];
export const SCOPES = ['open', 'row'];
export const SCOPED_BLOCKS = ['form', 'list', 'stats'];
export const DATE_KINDS = ['date', 'datetime'];
export const AGGS = ['avg', 'max', 'min', 'sum', 'count'];
export const BLOCK_TYPES = ['form', 'stats', 'chart', 'list', 'note', 'button', 'filter'];
// Slice 3: where-conditions, time ranges, user filters and the bottom tab bar.
export const WHERE_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'];
export const PERIODS = ['today', 'week', 'month', 'year', 'last7', 'last30', 'last90'];
export const FILTER_PERIODS = [...PERIODS, 'all'];
export const MAX_WHERE = 3;
export const MAX_FILTERS_PER_SCREEN = 2;
export const MIN_TABS = 2;
export const MAX_TABS = 5;
export const BUTTON_STYLES = ['primary', 'secondary', 'link'];
export const MAX_SCREENS = 8;
export const MAX_BLOCKS_PER_SCREEN = 8;
// Slice 4 (0.4.0) section 6: collections, templates (card, line), row controls and actions.
// Only screen-level blocks count toward MAX_BLOCKS_PER_SCREEN; these caps cover everything nested.
export const SCREEN_NODE_TYPES = [...BLOCK_TYPES, 'collection', 'card', 'action', 'timer', 'progress'];
// Phase 2a (0.5.0) section C adds the `search` block. It is kept out of the lists above so their old error messages stay the same.

// Phase 2a (0.5.0) section B: calc values, timers, progress bars.
export const CALCS = ['count', 'sum', 'avg', 'min', 'max', 'latest', 'volume', 'product', 'diff', 'elapsed', 'streak', 'days_since'];
export const ROLLUP_CALCS = ['count', 'sum', 'avg', 'min', 'max', 'latest', 'volume'];
export const ROW_CALCS = ['product', 'diff', 'elapsed'];
export const DAY_CALCS = ['streak', 'days_since'];
export const TIMER_MAX_SECONDS = 86400;
export const TIMER_LABEL_MAX = 40;
export const CALC_LABEL_MAX = 16;
export const CALC_UNIT_MAX = 8;
// A section's header action (0.14.0) is a node too.
const sectionAction = (n) => (n.type === 'section' && n.action && typeof n.action === 'object' && !Array.isArray(n.action) ? n.action : null);
// Every node of a spec (screen heroes, blocks, templates, group templates, children, section actions), depth first.
export function walkNodes(spec, fn) {
  const go = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 16) return;
    fn(n);
    if (n.template) go(n.template, depth + 1);
    if (n.type === 'matrix' && n.cell) go(n.cell, depth + 1);
    if (n.groupTemplate) go(n.groupTemplate, depth + 1);
    if (sectionAction(n)) go(n.action, depth + 1);
    for (const c of kidsOf(n)) go(c, depth + 1);
  };
  for (const sc of screensOf(spec)) {
    if (sc && sc.hero) go(sc.hero, 0);
    for (const b of (sc && sc.blocks) || []) go(b, 0);
  }
}
// Every node with where it sits: { screen, addr, node, rows, inTemplate }. `addr` is what nodeAt reads ("home.0/1/t/2",
// "home.hero"); `rows` are the slots of the enclosing template rows (outermost first); `inTemplate` is true inside a
// card, a line or a collection template (where screen blocks such as forms and lists can't go).
export function allNodes(spec) {
  const out = [];
  const go = (n, screen, addr, rows, inTemplate, depth) => {
    if (!n || typeof n !== 'object' || Array.isArray(n) || depth > 16) return;
    out.push({ screen, addr, node: n, rows, inTemplate });
    if (n.type === 'collection') {
      if (n.template) go(n.template, screen, `${addr}/t`, [...rows, n.slot], true, depth + 1);
      if (n.groupTemplate) go(n.groupTemplate, screen, `${addr}/g`, rows, true, depth + 1);
      return;
    }
    // 0.15.0: a matrix draws its `cell` (/c) and a board or calendar its `template` (/t) once per row of the slot.
    if (n.type === 'matrix' || n.type === 'board' || n.type === 'calendar') {
      const t = n.type === 'matrix' ? n.cell : n.template;
      if (t) go(t, screen, `${addr}/${n.type === 'matrix' ? 'c' : 't'}`, [...rows, n.slot], true, depth + 1);
      return;
    }
    if (n.type === 'backlinks') { // 0.15.0: drawn once per row of slot `of`
      if (n.template) go(n.template, screen, `${addr}/t`, [...rows, n.of], true, depth + 1);
      return;
    }
    const tpl = inTemplate || n.type === 'card' || n.type === 'line';
    if (sectionAction(n)) go(n.action, screen, `${addr}/a`, rows, tpl, depth + 1);
    kidsOf(n).forEach((c, i) => go(c, screen, `${addr}/${i}`, rows, tpl, depth + 1));
  };
  for (const sc of screensOf(spec)) {
    if (!sc || typeof sc !== 'object') continue;
    if (sc.hero) go(sc.hero, sc.id, `${sc.id}.hero`, [], false, 0);
    (Array.isArray(sc.blocks) ? sc.blocks : []).forEach((b, i) => go(b, sc.id, `${sc.id}.${i}`, [], false, 0));
  }
  return out;
}
const isCalcObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && v.calc !== undefined;
// The ref columns of slot `of` that point at `enclosing`. A rollup calc needs exactly one.
export function refsTo(spec, of, enclosing) {
  const need = needOf(spec, of);
  return need && Array.isArray(need.columns) ? need.columns.filter((c) => c && c.kind === 'ref' && c.to === enclosing) : [];
}
export const PRESENTS = ['page', 'sheet']; // 0.15.0: how a screen opens (a sheet slides up over the screen it was opened from)
export const ACTION_OPS = ['insert', 'delete', 'stamp', 'finish', 'start', 'update'];
// Slice 4 (0.4.1) phase 1b: tokens $last.col and $group, groupBy on collections, minimal `when`.
export const WHEN_OPS = ['empty', 'notEmpty', 'eq'];
export const MIN_VERSION_1B = '0.4.1';
export const CARD_LAYOUTS = ['column', 'row'];
export const COLLECTION_SCOPES = ['open', 'row', 'parent'];
export const SET_REF_TOKENS = ['$parent', '$open', '$row'];
export const MAX_NEST_DEPTH = 3; // templates (card or line) inside templates
export const MAX_CARD_CHILDREN = 6;
export const MAX_LINE_CHILDREN = 3;
export const MAX_NODES_PER_SCREEN = 60;
export const COLLECTION_DEFAULT_LIMIT = 20;
export const COLLECTION_MAX_LIMIT = 50;
// A string that starts like a token ("$row.reps", "$now") is one; any other string is plain text.
export const isTokenLike = (v) => typeof v === 'string' && /^\$[A-Za-z]/.test(v);
// Every node of a block tree, the block itself included (collections count their template, templates their children).
export function countNodes(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 16) return 1;
  let n = 1;
  if (node.template) n += countNodes(node.template, depth + 1);
  if (node.type === 'matrix' && node.cell) n += countNodes(node.cell, depth + 1);
  if (node.groupTemplate) n += countNodes(node.groupTemplate, depth + 1);
  if (sectionAction(node)) n += countNodes(node.action, depth + 1);
  for (const c of kidsOf(node)) n += countNodes(c, depth + 1);
  return n;
}
// Address of a nested node: "<screen>.<block>" (or "<screen>.hero", 0.14.0) then "/t" into a collection's template,
// "/g" into its groupTemplate, "/<i>" into a child of a card, line or container, or "/a" into a section's action.
// Returns the node and the slots of the rows enclosing it (one per collection passed through "/t"), plus `group`:
// the collection whose groupTemplate the address passes through, or null.
export function nodeAt(spec, addr) {
  const [head, ...rest] = String(addr).split('/');
  const hero = /^([A-Za-z_][A-Za-z0-9_]*)\.hero$/.exec(head);
  let node = hero ? ((screenById(spec, hero[1]) || {}).hero || null) : blockAt(spec, head);
  if (!node || typeof node !== 'object') return null;
  const slots = [];
  let group = null;
  for (const seg of rest) {
    if ((node.type === 'collection' || node.type === 'board' || node.type === 'calendar') && seg === 't' && node.template) { slots.push(node.slot); node = node.template; }
    else if (node.type === 'backlinks' && seg === 't' && node.template) { slots.push(node.of); node = node.template; }
    else if (node.type === 'matrix' && seg === 'c' && node.cell) { slots.push(node.slot); node = node.cell; }
    else if (node.type === 'collection' && seg === 'g' && node.groupTemplate && node.groupBy) { group = node; node = node.groupTemplate; }
    else if (seg === 'a' && sectionAction(node)) node = node.action;
    else if ((node.type === 'card' || node.type === 'line' || isContainerType(node.type)) && /^\d+$/.test(seg) && kidsOf(node)[Number(seg)]) node = kidsOf(node)[Number(seg)];
    else return null;
  }
  return { node, slots, group };
}

// ---- section 13: the minimal `when` ({ col, op: empty | notEmpty | eq, value }) ----
const isEmptyVal = (v) => v === null || v === undefined || v === '';
// Does `when` hold for the value `v` of its column? `kind` is the column's kind (number, boolean and text compare by value).
export function whenHolds(when, v, kind) {
  if (!when || typeof when !== 'object') return true;
  if (when.op === 'empty') return isEmptyVal(v);
  if (when.op === 'notEmpty') return !isEmptyVal(v);
  if (when.op === 'eq') {
    if (isEmptyVal(v)) return false;
    if (kind === 'boolean') { const t = v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true'; return t === (when.value === 1 || when.value === true || when.value === '1'); }
    if (kind === 'number') return Number(v) === Number(when.value);
    return String(v) === String(when.value);
  }
  return true;
}

// ---- screens (shared contract: validator, renderer, app shell and agent all use these) ----
// A spec has either top-level `blocks` (v1: one screen) or `screens` (v2), never both.
// screens: [{ id, title, blocks }]; the first screen is home. 'back' is not a valid screen id.
// A block is addressed by a ref string "<screenId>.<index>", e.g. "home.0".
// 0.17.0: prebuilt components (js/components.js) are expanded here, so everything that reads screens sees base pieces;
// the stored spec keeps the component.
export function screensOf(spec) {
  if (spec && Array.isArray(spec.screens)) return expandedList(spec, spec.screens, 'screens');
  return [{ id: 'home', title: (spec && spec.name) || '', blocks: (spec && expandedList(spec, spec.blocks, 'blocks')) || [] }];
}
export const homeScreenId = (spec) => screensOf(spec)[0].id;
export const screenById = (spec, id) => screensOf(spec).find((s) => s.id === id) || null;
// Every block with its screen and ref, in order.
export function allBlocks(spec) {
  return screensOf(spec).flatMap((s) => (s.blocks || []).map((block, index) => ({ screen: s.id, index, ref: `${s.id}.${index}`, block })));
}
// A screen block by ref: "<screen>.<index>", or (0.14.0) "<screen>.<index>/<i>/<j>" for a node inside containers at screen
// level (a form, filter, search or list in a stack, row, grid, section or scroller). Refs never enter a template.
export function blockAt(spec, ref) {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\.(\d+)((?:\/\d+)*)$/.exec(String(ref));
  if (!m) return null;
  const s = screenById(spec, m[1]);
  let node = (s && s.blocks && s.blocks[Number(m[2])]) || null;
  if (!m[3]) return node;
  for (const seg of m[3].slice(1).split('/')) {
    if (!node || typeof node !== 'object' || !isContainerType(node.type)) return null;
    node = kidsOf(node)[Number(seg)] || null;
  }
  return node && typeof node === 'object' ? node : null;
}
// Every screen-level node of a screen with its ref, in drawing order: the top-level blocks and, through containers only,
// everything inside them (never into a template). The ref is what blockAt reads and what data-* attributes carry.
export function screenNodes(spec, screenId) {
  const out = [];
  const s = screenById(spec, screenId);
  const go = (n, ref, depth) => {
    if (!n || typeof n !== 'object' || Array.isArray(n) || depth > 16) return;
    out.push({ ref, node: n });
    if (isContainerType(n.type)) kidsOf(n).forEach((c, i) => go(c, `${ref}/${i}`, depth + 1));
  };
  ((s && s.blocks) || []).forEach((b, i) => go(b, `${s.id}.${i}`, 0));
  return out;
}

// The bottom tab bar of a v2 spec: [{ screen, label, icon? }]. [] when there is none.
export function tabsOf(spec) {
  if (!spec || !Array.isArray(spec.screens) || !Array.isArray(spec.tabs)) return [];
  return spec.tabs.filter((t) => t && typeof t === 'object' && typeof t.screen === 'string' && screenById(spec, t.screen));
}

// ---- flows, refs and scope (slice 2) ----
// A child flow has `screen: null`: it lives inside a parent flow (the slot has a ref to a slot with a flow).
export const isChildFlow = (need) => !!(need && need.flow && typeof need.flow === 'object' && need.flow.screen == null);
export const needOf = (spec, slot) => (spec && Array.isArray(spec.needs) ? spec.needs.find((n) => n && n.slot === slot) : null) || null;
// Slots whose rows open the given screen when tapped: lists with `open` (in a screen's blocks or its containers), and
// (0.14.0) elements and containers with `open` inside a collection template, which open it for the enclosing row.
export function rowSlotsOf(spec, screenId) {
  const out = [];
  for (const { node, rows, inTemplate } of allNodes(spec)) {
    if (node.open !== screenId) continue;
    const slot = (node.type === 'list' || node.type === 'board' || node.type === 'calendar') && !inTemplate ? node.slot : isToolkitType(node.type) && rows.length ? rows[rows.length - 1] : null;
    if (slot != null && !out.includes(slot)) out.push(slot);
  }
  return out;
}
// The ref column through which a child flow slot hangs under its parent flow (the one into a top-level flow if there are two).
export function flowParentRef(spec, slot) {
  const need = needOf(spec, slot);
  if (!need || !Array.isArray(need.columns)) return null;
  const refs = need.columns.filter((c) => c && c.kind === 'ref' && c.to && needOf(spec, c.to) && needOf(spec, c.to).flow);
  return refs.find((c) => !isChildFlow(needOf(spec, c.to))) || refs[0] || null;
}
// Section 10: pairs of ref columns of one slot where b's target holds a ref (`via`) to a's target: [{ a, b, via }].
// (sets: workout -> workouts and exercise -> exercises, with exercises.workout -> workouts.)
export function relatedRefPairs(spec, slot) {
  const need = needOf(spec, slot);
  if (!need || !Array.isArray(need.columns)) return [];
  const refs = need.columns.filter((c) => c && c.kind === 'ref' && c.to && needOf(spec, c.to));
  const out = [];
  for (const a of refs) for (const b of refs) {
    if (a === b) continue;
    const via = (needOf(spec, b.to).columns || []).find((c) => c && c.kind === 'ref' && c.to === a.to);
    if (via) out.push({ a: a.key, b: b.key, via: via.key });
  }
  return out;
}

// ---- Phase 2a (0.5.0) section C: reorder, search, share as text. Pure helpers (the renderer and the tests share them). ----
export const SHARE_DATE_FORMATS = ['YYYY-MM-DD', 'D MMM', 'D MMM YYYY', 'ddd D MMM', 'dddd D MMMM'];
export const SHARE_LINE_MAX = 200;
export const SHARE_TITLE_MAX = 60;
export const SEARCH_COLS_MAX = 4;
export const SEARCH_PLACEHOLDER_MAX = 60;
// Phase 2a (0.5.1): the `calculator` screen block (type numbers, see answers). Kept out of BLOCK_TYPES like `search`.
export const CALC_KEY_RE = /^[a-z][a-z0-9_]{0,23}$/;
export const CALC_INPUT_KINDS = ['number', 'currency', 'percent', 'whole'];
export const CALC_CONTROLS = ['field', 'stepper', 'slider'];
export const CALC_FORMATS = ['number', 'currency', 'percent', 'whole'];
export const CALC_MAX_INPUTS = 8;
export const CALC_MAX_OUTPUTS = 8;
export const CALC_MAX_BIG = 2;
export const CALC_MAX_PER_SCREEN = 2;
export const CALC_TITLE_MAX = 40;
export const CALC_LABEL_LEN = 40;
export const CALC_PLACEHOLDER_MAX = 30;
export const CALC_NOTE_MAX = 80;
export const CALC_SAVE_COLS_MAX = 8;
// Every input and output key of a calculator block, in order.
export const calculatorKeys = (b) => [...(b.inputs || []), ...(b.outputs || [])].map((x) => x && x.key).filter((k) => typeof k === 'string');
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// The `{key}` placeholders of a share line, in order.
export const sharePlaceholders = (line) => [...String(line).matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
// A stored 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' in one of the closed share formats; the raw text when it isn't a date.
export function formatShareDate(v, fmt = 'D MMM') {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (!m) return String(v);
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return String(v);
  const mon = MONTH_NAMES[mo - 1], day = DAY_NAMES[dt.getDay()];
  switch (fmt) {
    case 'YYYY-MM-DD': return `${m[1]}-${m[2]}-${m[3]}`;
    case 'D MMM YYYY': return `${d} ${mon.slice(0, 3)} ${y}`;
    case 'ddd D MMM': return `${day.slice(0, 3)} ${d} ${mon.slice(0, 3)}`;
    case 'dddd D MMMM': return `${day} ${d} ${mon}`;
    default: return `${d} ${mon.slice(0, 3)}`;
  }
}
// One line of share text: every {key} becomes cell(key) (an empty value becomes nothing) and runs of spaces collapse.
export function shareLine(line, cell) {
  return String(line).replace(/\{([^{}]*)\}/g, (_, k) => { const v = cell(k); return v === null || v === undefined ? '' : String(v); }).replace(/[ \t]+/g, ' ').trim();
}
// The text to share: a title line (when there is one), then one line per row. `cell(row, key)` formats a value.
export function shareText(share, rows, cell) {
  const lines = rows.map((r) => shareLine(share.line, (k) => cell(r, k)));
  return [share.title ? String(share.title) : null, ...lines].filter((x) => x !== null).join('\n');
}
// LIKE needs % _ and \ escaped (the query says ESCAPE '\'); the value is always bound, never spliced.
export const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&');
export const likePattern = (text) => `%${escapeLike(text)}%`;
// Reorder: `ids` is the current order of every row in the scope. Returns the new order after moving `id` to sit
// before `before` or after `after` (ids of rows in the same list), or null when nothing would change or the ids are unknown.
export function moveIds(ids, id, { before, after } = {}) {
  const list = ids.map(Number);
  const from = list.indexOf(Number(id));
  if (from < 0) return null;
  const rest = list.filter((x) => x !== Number(id));
  let at;
  if (before != null) { at = rest.indexOf(Number(before)); if (at < 0) return null; }
  else if (after != null) { at = rest.indexOf(Number(after)); if (at < 0) return null; at += 1; }
  else return null;
  rest.splice(at, 0, Number(id));
  return rest.every((x, i) => x === list[i]) ? null : rest;
}
// Move the row at index `from` to index `to` (both in 0..n-1): the new order of ids.
export function reorderIds(ids, from, to) {
  const out = ids.slice();
  if (!(from >= 0 && from < out.length && to >= 0 && to < out.length)) return out;
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
// Positions are rewritten contiguously: 1..n in the new order.
export const positionPairs = (ids) => ids.map((id, i) => ({ id, position: i + 1 }));
// Every list or collection with `reorder`: { slot, col, ref, node, screenId, enclosing }. `ref` is the ref column that scopes the order
// (the same parent), or null when the order spans the whole slot.
export function reorderTargets(spec) {
  const out = [];
  const go = (n, screenId, enclosing, depth) => {
    if (!n || typeof n !== 'object' || depth > 16) return;
    if ((n.type === 'list' || n.type === 'collection') && typeof n.reorder === 'string') {
      const sc = n.scope ? scopeOf(spec, n, screenId, enclosing) : null;
      out.push({ slot: n.slot, col: n.reorder, ref: sc && sc.ref ? sc.ref : null, node: n, screenId, enclosing });
    }
    const enc = n.type === 'collection' ? n.slot : enclosing;
    if (n.template) go(n.template, screenId, enc, depth + 1);
    if (n.groupTemplate) go(n.groupTemplate, screenId, enc, depth + 1);
    for (const c of kidsOf(n)) go(c, screenId, enc, depth + 1);
  };
  for (const sc of screensOf(spec)) for (const b of (sc && sc.blocks) || []) go(b, sc && sc.id, null, 0);
  return out;
}
// What a scoped block follows. null when the scope can't be resolved.
//  { mode: 'open', ref, parent }   ref column of the block's slot -> parent slot (a flow slot): its open flow
//  { mode: 'row', ref, parent }    ref column -> the slot of the row this screen was opened for
//  { mode: 'row', same: true, parent }  the block's own slot is the row's slot: that one row
//  { mode: 'parent', ref, parent }  (collections only) ref column -> `enclosing`, the slot of the template row around the block
export function scopeOf(spec, b, screenId, enclosing = null) {
  if (!b || !b.scope) return null;
  const need = needOf(spec, b.slot);
  if (!need || !Array.isArray(need.columns)) return null;
  const refs = need.columns.filter((c) => c && c.kind === 'ref' && c.to);
  if (b.scope === 'parent') {
    const r = enclosing ? refs.find((c) => c.to === enclosing) : null;
    return r ? { mode: 'parent', ref: r.key, parent: enclosing } : null;
  }
  if (b.scope === 'open') {
    // Two refs (section 10): prefer the one into a top-level flow, so "open" follows the workout, not an exercise.
    const flowRefs = refs.filter((c) => { const t = needOf(spec, c.to); return t && t.flow; });
    const r = flowRefs.find((c) => !isChildFlow(needOf(spec, c.to))) || flowRefs[0];
    return r ? { mode: 'open', ref: r.key, parent: r.to } : null;
  }
  if (b.scope === 'row') {
    const slots = rowSlotsOf(spec, screenId);
    if (b.type !== 'form' && slots.includes(b.slot)) return { mode: 'row', same: true, parent: b.slot };
    const r = refs.find((c) => slots.includes(c.to));
    return r ? { mode: 'row', ref: r.key, parent: r.to } : null;
  }
  return null;
}
// Can a column of kind `have` (in a table) stand in for a need of kind `want`?
export function kindsFit(want, have) {
  if (want === have) return true;
  if (DATE_KINDS.includes(want) && DATE_KINDS.includes(have)) return true;
  if (want === 'choice') return have === 'text'; // a choice is stored as plain text
  // 0.14.0: tags (a JSON array, read tolerantly) and long text are stored in text columns, so an existing text column
  // can be bound to them; a text need can also read a long text column.
  if (want === 'tags' || want === 'longtext') return have === 'text';
  if (want === 'text' && have === 'longtext') return true;
  if (want === 'time') return have === 'text'; // 0.15.0: HH:MM text
  if (want === 'weekday') return have === 'number'; // 0.15.0: 1 to 7
  if (want === 'duration') return have === 'number'; // a duration is stored as whole seconds
  return want === 'ref' && have === 'number'; // a boolean fits only a boolean column
}

// Returns a list of problems. Empty list means the spec is safe to render.
// 0.17.0: a spec with prebuilt components is checked in two steps: the components' own parameters (with their own
// messages, js/components.js), then the expanded spec. A problem the expansion still has is reported where the component
// sits, so a repair never asks about nodes the model did not write.
// 0.18.0: toolkit tiers by model (docs/build-instructions.md section 2). A fresh build or edit from a model is validated
// with its tier; out-of-tier pieces are an error with a repair hint naming the allowed ones. Without a tier (saved apps,
// the renderer, imports, own-key Opus) every piece stays allowed. Original blocks and the older card pieces (collection,
// card, line, toggle, stepper, action, timer, progress, search, calculator) and the prebuilt components are in every tier.
export const TIERS = ['haiku', 'sonnet', 'opus'];
export const SIMPLE_PIECES = ['stack', 'row', 'grid', 'section', 'scroller', 'text', 'number', 'badge', 'icon', 'ring', 'divider', 'spacer'];
export const ADVANCED_PIECES = ['pager', 'insight', 'matrix', 'board', 'calendar', 'heatmap', 'sparkline', 'backlinks'];
const TIER_LABEL = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' };
// The piece types a tier may not use.
export const tierRefuses = (tier) => (tier === 'haiku' ? [...SIMPLE_PIECES, ...ADVANCED_PIECES] : tier === 'sonnet' ? ADVANCED_PIECES : []);
// Every node type in a spec as written (components NOT expanded: a habit_grid is a component, not the matrix it draws).
export function pieceTypes(spec) {
  const out = new Map(); // type -> first place
  const go = (n, at, depth) => {
    if (!n || typeof n !== 'object' || depth > 24) return;
    if (Array.isArray(n)) { n.forEach((x, i) => go(x, at, depth + 1)); return; }
    if (typeof n.type === 'string' && !out.has(n.type)) out.set(n.type, at);
    for (const k of ['children', 'template', 'groupTemplate', 'cell']) go(n[k], at, depth + 1);
    if (n.action && typeof n.action === 'object') go(n.action, at, depth + 1);
    if (Array.isArray(n.pages)) n.pages.forEach((p) => go(p && p.children, at, depth + 1));
  };
  const screens = spec && Array.isArray(spec.screens) ? spec.screens : spec && Array.isArray(spec.blocks) ? [{ id: null, blocks: spec.blocks }] : [];
  for (const sc of screens) {
    if (!sc || typeof sc !== 'object') continue;
    const label = sc.id ? `Screen "${sc.id}"` : 'Block';
    if (sc.hero) go(sc.hero, `${label}, hero`, 0);
    (Array.isArray(sc.blocks) ? sc.blocks : []).forEach((b, i) => go(b, sc.id ? `${label}, block ${i + 1}` : `Block ${i + 1}`, 0));
  }
  return out;
}
// Out-of-tier pieces as repair messages. `keep`: types an edit may keep because the app already had them.
export function tierErrors(spec, tier, keep = []) {
  const refused = tierRefuses(tier);
  if (!refused.length) return [];
  const kept = new Set(keep instanceof Set ? [...keep] : keep);
  const allowed = [`the original blocks (${[...BLOCK_TYPES, 'search', 'calculator'].join(', ')})`, `collection, card, line, toggle, stepper, action, timer, progress`,
    `the prebuilt components (${COMPONENT_TYPES.join(', ')})`, ...(tier === 'sonnet' ? [`the simple pieces (${SIMPLE_PIECES.join(', ')})`] : [])];
  const errs = [];
  for (const [type, at] of pieceTypes(spec)) {
    if (!refused.includes(type) || kept.has(type)) continue;
    errs.push(`${at}: "${type}" is not in the toolkit for ${TIER_LABEL[tier]}. Use only ${allowed.join('; ')}.${tier === 'haiku' && SIMPLE_PIECES.includes(type) ? ' For one big figure use hero_number; for tiles stat_tiles; for a short add form quick_add.' : ''}`);
  }
  return errs;
}

export function validateSpec(spec, { tier = null, keep = [] } = {}) {
  const errs = validateSpecAll(spec);
  return tier && TIERS.includes(tier) ? [...errs, ...tierErrors(spec, tier, keep)] : errs;
}
function validateSpecAll(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !hasComponents(spec)) return validateBase(spec);
  const errs = componentErrors(spec);
  if (!isComponentSpec(spec)) errs.push(`This interface uses components, which need OneBase ${MIN_VERSION_COMPONENTS}. Add "minVersion": "${MIN_VERSION_COMPONENTS}" to the spec.`);
  const sites = componentSites(spec);
  for (const e of validateBase(expandComponents(spec))) {
    if (errs.includes(e)) continue;
    const site = sites.find((x) => e.startsWith(`${x.at}:`) || e.startsWith(`${x.at} ›`));
    const rest = e.slice(site ? site.at.length : 0).replace(/^:\s*/, '').replace(/^ › child (\d+)/, site && site.type === 'stat_tiles' ? 'item $1' : 'inside it, child $1').replace(/^ › /, 'inside it, ');
    errs.push(site ? `${site.at} (${site.type}): ${rest} Check the ${site.type} parameters.` : e);
  }
  return [...new Set(errs)];
}
// Where each component sits, as the validator names the place ("Screen \"home\", block 2 › child 1").
function componentSites(spec) {
  const out = [];
  const visit = (n, at, depth) => {
    if (!n || typeof n !== 'object' || Array.isArray(n) || depth > 16) return;
    if (COMPONENT_TYPES.includes(n.type)) { out.push({ at, type: n.type }); return; }
    if (n.type === 'pager') (Array.isArray(n.pages) ? n.pages : []).forEach((p, pi) => (p && Array.isArray(p.children) ? p.children : []).forEach((c, i) => visit(c, `${at} › page ${pi + 1} › child ${i + 1}`, depth + 1)));
    else if (isContainerType(n.type)) (Array.isArray(n.children) ? n.children : []).forEach((c, i) => visit(c, `${at} › child ${i + 1}`, depth + 1));
  };
  if (Array.isArray(spec.screens)) {
    for (const sc of spec.screens) {
      if (!sc || typeof sc !== 'object') continue;
      const label = sc.id ? `Screen "${sc.id}"` : 'Screen';
      if (sc.hero && COMPONENT_TYPES.includes(sc.hero.type)) out.push({ at: `${label}, hero`, type: sc.hero.type });
      (Array.isArray(sc.blocks) ? sc.blocks : []).forEach((b, i) => visit(b, `${label}, block ${i + 1}`, 0));
    }
  } else (Array.isArray(spec.blocks) ? spec.blocks : []).forEach((b, i) => visit(b, `Block ${i + 1}`, 0));
  return out;
}
function validateBase(spec) {
  const errs = [];
  const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['Spec must be a JSON object.'];
  if (!isStr(spec.name)) errs.push('name is required.');
  if (spec.minVersion != null) {
    if (!isVersion(spec.minVersion)) errs.push('minVersion must look like 0.4.0.');
    else if (compareVersions(spec.minVersion, VERSION) > 0) errs.push(`This interface needs OneBase ${spec.minVersion} or newer (this is ${VERSION}).`);
  }
  // A spec with no data (a pure calculator) may have an empty needs list; every block that names a slot still has to find it.
  if (!Array.isArray(spec.needs)) errs.push('needs must be a list of table slots ([] when nothing is stored).');
  const hasBlocks = spec.blocks !== undefined && spec.blocks !== null;
  const hasScreens = spec.screens !== undefined && spec.screens !== null;
  if (hasBlocks && hasScreens) errs.push('Use either blocks or screens, not both.');
  else if (hasScreens) {
    if (!Array.isArray(spec.screens) || spec.screens.length === 0) errs.push('screens must list at least one screen.');
    else if (spec.screens.length > MAX_SCREENS) errs.push(`At most ${MAX_SCREENS} screens are allowed.`);
  } else if (!Array.isArray(spec.blocks) || spec.blocks.length === 0) errs.push('blocks must list at least one block.');
  // The app look (S2): five closed choices, never CSS. Older builds ignore the key and draw the plain look.
  errs.push(...validateLook(spec.look));
  if (errs.length) return errs;

  const slots = {};
  for (const n of spec.needs) {
    if (!n || !validIdent(n.slot)) { errs.push('Each need requires a slot name (letters, digits, underscore).'); continue; }
    if (slots[n.slot]) errs.push(`Duplicate slot "${n.slot}".`);
    if (!ACCESS_LEVELS.includes(n.access)) errs.push(`Slot "${n.slot}": access must be "read", "write" or "delete".`);
    if (!Array.isArray(n.columns) || n.columns.length === 0) { errs.push(`Slot "${n.slot}": columns are required.`); continue; }
    const cols = {};
    const seenKeys = new Set();
    for (const c of n.columns) {
      if (!c || !validIdent(c.key)) { errs.push(`Slot "${n.slot}": each column needs a key.`); continue; }
      if (c.key.toLowerCase() === 'id') errs.push(`Slot "${n.slot}": "id" is reserved.`);
      if (!KINDS.includes(c.kind)) errs.push(`Slot "${n.slot}", column "${c.key}": kind must be date, datetime, number, text, boolean, choice, duration or ref (from OneBase 0.14.0 also tags or longtext, from 0.15.0 also time or weekday).`);
      if (c.whole != null && typeof c.whole !== 'boolean') errs.push(`Slot "${n.slot}", column "${c.key}": whole must be true or false.`);
      else if (c.whole === true && c.kind !== 'number') errs.push(`Slot "${n.slot}", column "${c.key}": whole only applies to a number column.`);
      if (c.kind === 'choice') {
        const o = c.options;
        if (!Array.isArray(o) || o.length < CHOICE_MIN || o.length > CHOICE_MAX) errs.push(`Slot "${n.slot}", column "${c.key}": a choice column needs ${CHOICE_MIN} to ${CHOICE_MAX} options.`);
        else if (!o.every((x) => typeof x === 'string' && x.trim().length > 0 && [...x].length <= CHOICE_MAX_LEN)) errs.push(`Slot "${n.slot}", column "${c.key}": each choice option must be text of 1 to ${CHOICE_MAX_LEN} characters.`);
        else if (new Set(o).size !== o.length) errs.push(`Slot "${n.slot}", column "${c.key}": choice options must be unique.`);
      }
      if (c.format === 'stars') {
        if (c.kind !== 'number') errs.push(`Slot "${n.slot}", column "${c.key}": format "stars" needs a number column.`);
        if (c.max != null && !(Number.isInteger(c.max) && c.max >= 3 && c.max <= 10)) errs.push(`Slot "${n.slot}", column "${c.key}": max must be a whole number from 3 to 10 (the number of stars).`);
      }
      if (c.optional != null && typeof c.optional !== 'boolean') errs.push(`Slot "${n.slot}", column "${c.key}": optional must be true or false.`);
      // default: a plain value used when "$last" has nothing to copy (0.4.1). Number, text or boolean (0/1) only.
      if (c.default !== undefined) {
        const okDefault = c.kind === 'number' || c.kind === 'duration' ? typeof c.default === 'number' && Number.isFinite(c.default)
          : c.kind === 'text' || c.kind === 'longtext' ? typeof c.default === 'string' && c.default.length <= 200
          : c.kind === 'choice' ? Array.isArray(c.options) && c.options.includes(c.default)
          : c.kind === 'boolean' ? c.default === 0 || c.default === 1
          : false;
        if (!okDefault) errs.push(`Slot "${n.slot}", column "${c.key}": default must be a plain ${c.kind === 'boolean' ? '0 or 1' : c.kind} value (number, text or boolean columns only).`);
      }
      // SQLite column names are case-insensitive, so "miles" and "Miles" collide.
      const lower = c.key.toLowerCase();
      if (seenKeys.has(lower)) errs.push(`Slot "${n.slot}": duplicate column "${c.key}".`);
      seenKeys.add(lower);
      cols[c.key] = c;
    }
    slots[n.slot] = { need: n, cols };
  }

  // refs: `to` is another slot.
  for (const sl of Object.values(slots)) {
    for (const c of Object.values(sl.cols)) {
      if (c.kind !== 'ref') continue;
      if (!validIdent(c.to) || !slots[c.to]) errs.push(`Slot "${sl.need.slot}", column "${c.key}": ref "to" must name another slot of this interface.`);
      else if (c.to === sl.need.slot) errs.push(`Slot "${sl.need.slot}", column "${c.key}": a ref can't point to its own slot.`);
    }
  }

  const v2 = hasScreens;
  // Screen ids, checked before blocks so button/form targets can be resolved.
  const screenIds = new Set();
  if (v2) {
    for (const sc of spec.screens) {
      if (!sc || typeof sc !== 'object') { errs.push('Each screen must be an object.'); continue; }
      if (!validIdent(sc.id)) errs.push('Each screen needs an id (letters, digits, underscore).');
      else if (sc.id === 'back') errs.push('Screen id "back" is reserved.');
      else if (screenIds.has(sc.id)) errs.push(`Duplicate screen id "${sc.id}".`);
      else screenIds.add(sc.id);
    }
  }
  const targets = new Set();
  // flow: start and end are datetime columns, screen exists. The flow screen is reachable through start and the active bar.
  for (const sl of Object.values(slots)) {
    const f = sl.need.flow;
    if (f == null) continue;
    const at = `Slot "${sl.need.slot}": flow`;
    if (typeof f !== 'object' || Array.isArray(f)) { errs.push(`${at} must be an object with start, end and screen.`); continue; }
    for (const k of ['start', 'end']) {
      const c = sl.cols[f[k]];
      if (!c) errs.push(`${at}.${k} "${f[k]}" is not a column of this slot.`);
      else if (c.kind !== 'datetime') errs.push(`${at}.${k} "${f[k]}" must be a datetime column.`);
    }
    if (f.start && f.start === f.end) errs.push(`${at}.start and end must be different columns.`);
    if (f.screen == null) {
      // Section 9: a child flow has no screen of its own; it needs a ref to a slot that has a flow.
      const parentFlow = Object.values(sl.cols).some((c) => c.kind === 'ref' && slots[c.to] && slots[c.to].need.flow);
      if (!parentFlow) errs.push(`${at}.screen goes to unknown screen "${f.screen}" (only a child flow, whose slot has a ref to a slot with a flow, may have screen null).`);
    } else if (typeof f.screen === 'string' && screenIds.has(f.screen)) targets.add(f.screen);
    else errs.push(`${at}.screen goes to unknown screen "${f.screen}".`);
  }
  const target = (at, what, to) => {
    if (to === 'back') return;
    if (!v2) { errs.push(`${at}: ${what} must be "back" in a single-screen interface.`); return; }
    if (typeof to === 'string' && screenIds.has(to)) { targets.add(to); return; }
    errs.push(`${at}: ${what} goes to unknown screen "${to}".`);
  };

  // `also`: kinds that are accepted without being named in the message (0.5.0 kinds that act like a listed one).
  const colFn = (s, slot, at) => (key, kinds, what, also = []) => {
    const c = s.cols[key];
    if (!c) { errs.push(`${at}: ${what} "${key}" is not a column of slot "${slot}".`); return null; }
    if (kinds && !kinds.includes(c.kind) && !also.includes(c.kind)) errs.push(`${at}: ${what} "${key}" must be ${kinds.join(' or ')}.`);
    return c;
  };
  // where and range: shared by lists, stats, charts and collections.
  const checkWhereRange = (b, at, col) => {
    if (b.where != null) {
      if (!Array.isArray(b.where) || b.where.length > MAX_WHERE) errs.push(`${at}: where must list up to ${MAX_WHERE} conditions.`);
      else {
        for (const w of b.where) {
          if (!w || typeof w !== 'object') { errs.push(`${at}: each where condition needs col, op and value.`); continue; }
          const wc = col(w.col, null, 'where column');
          // 0.14.0: "has" picks rows whose tags column holds one tag.
          if (w.op === 'has') {
            if (wc && wc.kind !== 'tags') errs.push(`${at}: where op "has" only applies to a tags column, "${w.col}" is ${wc.kind}.`);
            if (!(typeof w.value === 'string' && w.value.trim().length > 0)) errs.push(`${at}: where "has" needs one tag as its value, like "work".`);
            continue;
          }
          if (!WHERE_OPS.includes(w.op)) errs.push(`${at}: where op must be one of ${WHERE_OPS.join(', ')}${wc && wc.kind === 'tags' ? ' (has for a tags column)' : ''}.`);
          const numVal = typeof w.value === 'number' && Number.isFinite(w.value);
          if (!numVal && typeof w.value !== 'string') errs.push(`${at}: where value must be a string or a number.`);
          if (!wc) continue;
          if (wc.kind === 'tags') { if (WHERE_OPS.includes(w.op)) errs.push(`${at}: where column "${w.col}" is a tags column; use op "has" with one tag.`); continue; }
          if (wc.kind === 'ref') errs.push(`${at}: where column "${w.col}" is a ref column.`);
          if (wc.kind === 'boolean') {
            if (!['eq', 'ne'].includes(w.op)) errs.push(`${at}: where op "${w.op}" doesn't apply to boolean column "${w.col}" (use eq or ne with 0 or 1).`);
            if (!(w.value === 0 || w.value === 1)) errs.push(`${at}: where value for boolean column "${w.col}" must be 0 or 1.`);
            continue;
          }
          if (['gt', 'gte', 'lt', 'lte'].includes(w.op) && (isTextish(wc.kind) || wc.kind === 'longtext')) errs.push(`${at}: where op "${w.op}" needs a number, date or datetime column.`);
          if (isNumeric(wc.kind) && !numVal && typeof w.value === 'string') errs.push(`${at}: where value for ${wc.kind} column "${w.col}" must be a number.`);
          if (wc.kind === 'weekday' && !(numVal && Number.isInteger(w.value) && w.value >= 1 && w.value <= 7)) errs.push(`${at}: where value for weekday column "${w.col}" must be a number from 1 (Monday) to 7 (Sunday).`);
          if (wc.kind === 'time' && !(typeof w.value === 'string' && /^\d{2}:\d{2}$/.test(w.value))) errs.push(`${at}: where value for time column "${w.col}" must look like 09:30.`);
          if (DATE_KINDS.includes(wc.kind) && typeof w.value === 'string' && !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/.test(w.value)) errs.push(`${at}: where value for date column "${w.col}" must look like 2026-11-28.`);
          if (DATE_KINDS.includes(wc.kind) && numVal) errs.push(`${at}: where value for date column "${w.col}" must look like 2026-11-28.`);
        }
      }
    }
    if (b.range != null) {
      if (typeof b.range !== 'object' || Array.isArray(b.range)) errs.push(`${at}: range needs col and period.`);
      else {
        col(b.range.col, ['date', 'datetime'], 'range column');
        if (!PERIODS.includes(b.range.period)) errs.push(`${at}: range period must be one of ${PERIODS.join(', ')}.`);
      }
    }
  };

  // ---- section 6: collections, templates, row controls and actions ----
  // env: { screenId, rows: [slots of the enclosing rows, outermost first], tdepth: templates around this node, level }
  const CHILD_TYPES = { card: ['collection', 'card', 'line', 'toggle', 'stepper', 'action'], line: ['toggle', 'stepper', 'action'] };
  const CHILD_ALSO = { card: ['timer', 'progress'], line: ['timer'] }; // 0.5.0 (kept out of the message list so older wording still matches)
  // A calc value (0.5.0 section B1): rollups over child rows, row derives, streak and days_since.
  const checkCalc = (c, what, at, env, o = {}) => {
    const w = `${at}: ${what} calc`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errs.push(`${w} must be an object.`); return; }
    if (c.calc === 'trend' && !o.stats) { errs.push(...checkValue(c, env, tk, at, what)); return; } // 0.14.0 (js/toolkit.js)
    if (!CALCS.includes(c.calc)) { errs.push(`${w} must be one of ${CALCS.join(', ')}${o.stats ? '' : ' (from OneBase 0.14.0 also trend)'}.`); return; }
    if (o.stats && !DAY_CALCS.includes(c.calc)) { errs.push(`${at}: a stats item calc must be streak or days_since (use agg for the rest).`); return; }
    if (!o.stats && c.label != null && !(typeof c.label === 'string' && c.label.length >= 1 && [...c.label].length <= CALC_LABEL_MAX)) errs.push(`${w}: label must be text of 1 to ${CALC_LABEL_MAX} characters.`);
    if (c.unit != null && !(typeof c.unit === 'string' && c.unit.length >= 1 && [...c.unit].length <= CALC_UNIT_MAX)) errs.push(`${w}: unit must be text of 1 to ${CALC_UNIT_MAX} characters.`);
    let nested = false;
    for (const k of ['of', 'col', 'a', 'b', 'from', 'to']) {
      if (c[k] == null) continue;
      if (typeof c[k] === 'object') { errs.push(`${w}: a calc can't be nested inside a calc ("${k}").`); nested = true; }
      else if (typeof c[k] !== 'string') { errs.push(`${w}: "${k}" must be a column or slot name.`); nested = true; }
    }
    if (nested) return;
    const NUM = ['number']; const NUM_ALSO = ['duration'];
    if (ROW_CALCS.includes(c.calc)) {
      const rs = env.rows.length ? slots[env.rows[env.rows.length - 1]] : null;
      if (!rs) { errs.push(`${w} "${c.calc}" needs an enclosing row: put it inside a collection template.`); return; }
      const col = colFn(rs, rs.need.slot, w);
      if (c.calc === 'elapsed') {
        col(c.from, DATE_KINDS, 'from');
        if (c.to != null) col(c.to, DATE_KINDS, 'to');
      } else {
        col(c.a, NUM, 'a', NUM_ALSO);
        col(c.b, NUM, 'b', NUM_ALSO);
      }
      return;
    }
    const os = typeof c.of === 'string' ? slots[c.of] : null;
    if (!os) { errs.push(`${w} "${c.calc}": "of" must name a slot of this interface (got "${c.of}").`); return; }
    const col = colFn(os, c.of, w);
    if (DAY_CALCS.includes(c.calc)) col(c.col, DATE_KINDS, 'col');
    else {
      if (c.calc === 'volume') { col(c.a, NUM, 'a', NUM_ALSO); col(c.b, NUM, 'b', NUM_ALSO); }
      else if (c.calc === 'latest') { const lc = col(c.col, null, 'col'); if (lc && lc.kind === 'ref') errs.push(`${w}: "latest" can't read ref column "${c.col}".`); }
      else if (c.calc !== 'count') col(c.col, NUM, 'col', NUM_ALSO);
      // A rollup inside a row reads that row's children: exactly one ref column of `of` points at the enclosing slot.
      if (env.rows.length) {
        const enc = env.rows[env.rows.length - 1];
        const n = Object.values(os.cols).filter((x) => x.kind === 'ref' && x.to === enc).length;
        if (n !== 1) errs.push(`${w} "${c.calc}": slot "${c.of}" needs exactly one ref column pointing at the enclosing row's slot "${enc}" (it has ${n}).`);
      }
    }
    checkWhereRange({ where: c.where, range: c.range }, w, col);
  };
  const checkText = (v, what, at, env) => {
    if (v == null) return;
    if (isAggValue(v) || isDerivedValue(v)) { errs.push(...checkValue(v, env, tk, at, what)); return; } // 0.14.0 table aggregate, 0.15.0 derived values
    if (isCalcObj(v)) { checkCalc(v, what, at, env); return; }
    if (typeof v !== 'string') { errs.push(`${at}: ${what} must be text or a token.`); return; }
    if (v.length > 80) errs.push(`${at}: ${what} is too long (80 characters at most).`);
    // 0.18.0: text with a token inside ("$row.reps reps", "Day $row.day") is interpolation: each token is checked on its own.
    const inner = textTokens(v);
    if (inner.length && !(inner.length === 1 && inner[0].token === v)) { for (const t of inner) checkText(t.token, what, at, env); return; }
    if (!isTokenLike(v)) return;
    if (v === '$now') return;
    if (v === '$group') { if (!env.group) errs.push(`${at}: ${what} "$group" only works inside a groupTemplate.`); return; }
    const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
    if (!m) { errs.push(`${at}: ${what} "${v}" isn't a known token (use $row.column or $now).`); return; }
    const rs = env.rows.length ? slots[env.rows[env.rows.length - 1]] : null;
    if (!rs) { errs.push(`${at}: ${what} "${v}" needs a row: put it inside a collection template.`); return; }
    const c = rs.cols[m[1]];
    if (!c) errs.push(`${at}: ${what} "${v}": "${m[1]}" is not a column of slot "${rs.need.slot}".`);
    else if (c.kind === 'ref') errs.push(`${at}: ${what} "${v}" is a ref column; show a text or number column instead.`);
  };
  // One value of an action's `set`, for column `c` of the target slot.
  const checkSetValue = (at, key, c, v, env, ts) => {
    const tok = isTokenLike(v);
    if (c.kind === 'ref') {
      if (v === '$group' && env.group && env.group.col.kind === 'ref' && env.group.col.to === c.to) return;
      if (!tok || !SET_REF_TOKENS.includes(v)) { errs.push(`${at}: ref column "${key}" accepts only ${SET_REF_TOKENS.join(', ')}, never a literal.`); return; }
      if (v === '$parent' && !env.rows.includes(c.to)) errs.push(`${at}: "${key}": $parent needs an enclosing row of slot "${c.to}" (put the action inside a collection of "${c.to}").`);
      if (v === '$row' && env.rows[env.rows.length - 1] !== c.to) errs.push(`${at}: "${key}": $row must be a row of slot "${c.to}".`);
      if (v === '$open' && !(slots[c.to] && slots[c.to].need.flow)) errs.push(`${at}: "${key}": $open needs slot "${c.to}" to have a flow.`);
      return;
    }
    if (tok) {
      if (v === '$group') {
        if (!env.group) errs.push(`${at}: "${key}": $group only works inside a groupTemplate.`);
        else if (env.group.col.kind === 'ref' || !isTextish(c.kind)) errs.push(`${at}: "${key}": $group (a ${env.group.col.kind} value) only fits a text column.`);
        return;
      }
      const lm = /^\$last\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
      if (lm || v === '$last') {
        const lc = lm && ts ? ts.cols[lm[1]] : null;
        if (!lm) errs.push(`${at}: "${key}": $last needs a column, like $last.weight.`);
        else if (!lc) errs.push(`${at}: "${key}": "${lm[1]}" is not a column of slot "${ts ? ts.need.slot : '?'}" ($last reads the same slot you insert into).`);
        else if (lc.kind === 'ref') errs.push(`${at}: "${key}": $last never reads a ref column ("${lm[1]}").`);
        else if (!(lc.kind === c.kind || (DATE_KINDS.includes(c.kind) && DATE_KINDS.includes(lc.kind)))) errs.push(`${at}: "${key}": "${v}" is not the same kind of value as "${key}".`);
        return;
      }
      if (v === '$now') { if (!DATE_KINDS.includes(c.kind)) errs.push(`${at}: "${key}": $now only fits a date or datetime column.`); return; }
      const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
      const rs = m && env.rows.length ? slots[env.rows[env.rows.length - 1]] : null;
      if (!m) errs.push(`${at}: "${key}": "${v}" isn't a known token (use $row.column or $now).`);
      else if (!rs) errs.push(`${at}: "${key}": "${v}" needs an enclosing row.`);
      else if (!rs.cols[m[1]]) errs.push(`${at}: "${key}": "${m[1]}" is not a column of slot "${rs.need.slot}".`);
      else if (rs.cols[m[1]].kind === 'ref' || !(rs.cols[m[1]].kind === c.kind || (DATE_KINDS.includes(c.kind) && DATE_KINDS.includes(rs.cols[m[1]].kind)))) errs.push(`${at}: "${key}": "${v}" is not the same kind of value as "${key}".`);
      return;
    }
    if (v === null) return;
    const bad = (what) => errs.push(`${at}: "${key}" must be ${what}.`);
    if (isNumeric(c.kind)) { if (!(typeof v === 'number' && Number.isFinite(v))) bad('a number'); }
    else if (c.kind === 'choice') { if (!(typeof v === 'string' && Array.isArray(c.options) && c.options.includes(v))) bad(`one of its options (${(c.options || []).join(', ')})`); }
    else if (c.kind === 'boolean') { if (!(v === 0 || v === 1 || v === true || v === false)) bad('0 or 1'); }
    else if (c.kind === 'date') { if (!(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) bad('a date like 2026-11-28 or $now'); }
    else if (c.kind === 'datetime') { if (!(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(v))) bad('a datetime or $now'); }
    else if (c.kind === 'tags') { if (!(Array.isArray(v) && v.length <= 20 && v.every((x) => typeof x === 'string' && x.trim().length > 0 && [...x].length <= 40))) bad('a list of tags, like ["work"]'); }
    else if (!(typeof v === 'string' && v.length <= 500)) bad('text');
  };
  const rowSlotOf = (env, at, what) => {
    if (!env.rows.length) { errs.push(`${at}: ${what} needs an enclosing row: put it inside a collection template.`); return null; }
    return slots[env.rows[env.rows.length - 1]] || null;
  };
  // Section 10: two refs on one row where one target points at the other ("sets": workout -> workouts, exercise -> exercises, and
  // exercises.workout -> workouts). From minVersion 0.4.1 an action that inserts such a row must fill both. (A spec without
  // minVersion 0.4.1 keeps its 0.4.0 meaning; the renderer still refuses a write whose two refs disagree.)
  const needs1b = spec.minVersion != null && isVersion(spec.minVersion) && compareVersions(spec.minVersion, MIN_VERSION_1B) >= 0;
  const relatedRefs = (s) => {
    const refs = Object.values(s.cols).filter((c) => c.kind === 'ref' && slots[c.to]);
    const out = [];
    for (const a of refs) for (const b of refs) {
      if (a === b) continue;
      if (Object.values(slots[b.to].cols).some((c) => c.kind === 'ref' && c.to === a.to)) out.push({ a: a.key, b: b.key });
    }
    return out;
  };
  const checkRefPairs = (at, s, keys) => {
    if (!needs1b) return;
    for (const p of relatedRefs(s)) {
      for (const k of [p.a, p.b]) if (!keys.includes(k)) errs.push(`${at}: slot "${s.need.slot}" has two related refs ("${p.a}" and "${p.b}"); set both (${k} is missing).`);
    }
  };
  // 0.16.0: {op: "start", target: flowSlot, set?, copy: {from, to, set}}. Inside a row of a template slot (a routine) it
  // starts the top-level flow (a workout) and copies that row's children (`from`: rows with a ref to it) into `to` (rows
  // with a ref to the new flow). In copy.set a value is a literal, "$src.col" (the copied row's column), "$last.col" or "$now".
  const compatKinds = (src, dst) => src.kind === dst.kind ? (src.kind !== 'choice' || (Array.isArray(src.options) && Array.isArray(dst.options) && src.options.every((o) => dst.options.includes(o))))
    : (isNumeric(src.kind) && isNumeric(dst.kind)) || (DATE_KINDS.includes(src.kind) && DATE_KINDS.includes(dst.kind)) || (dst.kind === 'text' && isTextish(src.kind));
  const checkStartCopy = (n, at, env, s) => {
    const c = n.copy;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errs.push(`${at}: copy must be {"from": slot, "to": slot, "set": {column: "$src.column"}}.`); return; }
    const extra = Object.keys(c).filter((k) => !['from', 'to', 'set'].includes(k));
    if (extra.length) errs.push(`${at}: copy has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes from, to, set).`);
    const rs = rowSlotOf(env, at, 'start with copy');
    const f = s.need.flow;
    if (!f) { errs.push(`${at}: start with copy needs a flow slot to start (a workout, a session); "${n.target}" has no flow.`); return; }
    if (f.screen == null) { errs.push(`${at}: start with copy starts a top-level flow; "${n.target}" is a child flow (start it without copy).`); return; }
    if (!canWrite(s.need.access)) errs.push(`${at}: start needs write access on slot "${n.target}".`);
    if (n.set != null && (typeof n.set !== 'object' || Array.isArray(n.set))) { errs.push(`${at}: set must be an object of column values.`); return; }
    for (const [k, v] of Object.entries(n.set || {})) {
      if (!s.cols[k]) errs.push(`${at}: set "${k}" is not a column of slot "${n.target}".`);
      else if (k === f.start || k === f.end) errs.push(`${at}: start fills "${k}" itself; leave it out of set.`);
      else checkSetValue(at, k, s.cols[k], v, env, s);
    }
    const from = typeof c.from === 'string' ? slots[c.from] : null;
    const to = typeof c.to === 'string' ? slots[c.to] : null;
    if (!from) errs.push(`${at}: copy from "${c.from}" is not a slot of this interface (the rows to copy, such as the items of a routine).`);
    if (!to) errs.push(`${at}: copy to "${c.to}" is not a slot of this interface (where the copies go, such as the exercises of a workout).`);
    if (!from || !to) return;
    if (from === to) errs.push(`${at}: copy from and to are the same slot ("${c.from}"); copy into a different slot.`);
    const fromRefs = rs ? Object.values(from.cols).filter((x) => x.kind === 'ref' && x.to === rs.need.slot) : [];
    if (rs && fromRefs.length !== 1) errs.push(`${at}: copy from "${c.from}" needs exactly one ref column pointing to "${rs.need.slot}" (the row the action sits in); it has ${fromRefs.length}.`);
    const toRefs = Object.values(to.cols).filter((x) => x.kind === 'ref' && x.to === n.target);
    if (toRefs.length !== 1) errs.push(`${at}: copy to "${c.to}" needs exactly one ref column pointing to "${n.target}" (the flow being started); it has ${toRefs.length}.`);
    if (!canWrite(to.need.access)) errs.push(`${at}: copy to needs write access on slot "${c.to}".`);
    if (c.set == null || typeof c.set !== 'object' || Array.isArray(c.set) || !Object.keys(c.set).length) { errs.push(`${at}: copy.set needs at least one column, like {"name": "$src.name"}.`); return; }
    const parent = toRefs.length === 1 ? toRefs[0].key : null;
    for (const [k, v] of Object.entries(c.set)) {
      const dc = to.cols[k];
      if (!dc) { errs.push(`${at}: copy.set "${k}" is not a column of slot "${c.to}".`); continue; }
      if (k === parent) { errs.push(`${at}: copy fills "${k}" itself (it points at the new ${n.target} row); leave it out of copy.set.`); continue; }
      if (to.need.flow && (k === to.need.flow.start || k === to.need.flow.end)) { errs.push(`${at}: copy fills "${k}" itself; leave it out of copy.set.`); continue; }
      const sm = typeof v === 'string' ? /^\$src\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v) : null;
      if (typeof v === 'string' && /^\$src(\.|$)/.test(v) && !sm) { errs.push(`${at}: copy.set "${k}": "${v}" isn't a known token (use $src.column).`); continue; }
      if (sm) {
        const sc = from.cols[sm[1]];
        if (!sc) errs.push(`${at}: copy.set "${k}": "${sm[1]}" is not a column of slot "${c.from}".`);
        else if (sc.kind === 'ref' || dc.kind === 'ref') errs.push(`${at}: copy.set "${k}": a copy never carries a link ("${dc.kind === 'ref' ? k : sm[1]}" is a ref column).`);
        else if (!compatKinds(sc, dc)) errs.push(`${at}: copy.set "${k}": "$src.${sm[1]}" (${sc.kind}) is not the same kind of value as "${k}" (${dc.kind}).`);
      } else if (typeof v === 'string' && /^\$row(\.|$)/.test(v)) errs.push(`${at}: copy.set "${k}": $row is not available while copying; use $src.column for the copied row.`);
      else checkSetValue(at, k, dc, v, env, to);
    }
    checkRefPairs(at, to, [...Object.keys(c.set), ...(parent ? [parent] : [])]);
  };
  // Section 13: when = { col, op: empty | notEmpty | eq, value } on a column of the enclosing row.
  const checkWhen = (w, at, env) => {
    if (w == null) return;
    if (typeof w !== 'object' || Array.isArray(w)) { errs.push(`${at}: when needs col and op.`); return; }
    if (!WHEN_OPS.includes(w.op)) errs.push(`${at}: when op must be one of ${WHEN_OPS.join(', ')}.`);
    const rs = env.rows.length ? slots[env.rows[env.rows.length - 1]] : null;
    if (!rs) { errs.push(`${at}: when needs an enclosing row: put it inside a collection template.`); return; }
    const c = rs.cols[w.col];
    if (!c) { errs.push(`${at}: when column "${w.col}" is not a column of slot "${rs.need.slot}".`); return; }
    if (w.op === 'eq') {
      if (c.kind === 'ref') errs.push(`${at}: when "eq" doesn't apply to ref column "${w.col}".`);
      else if (c.kind === 'tags') errs.push(`${at}: when "eq" doesn't apply to tags column "${w.col}" (use empty or notEmpty).`);
      else if (c.kind === 'boolean') { if (!(w.value === 0 || w.value === 1)) errs.push(`${at}: when value for boolean column "${w.col}" must be 0 or 1.`); }
      else if (isNumeric(c.kind)) { if (!(typeof w.value === 'number' && Number.isFinite(w.value))) errs.push(`${at}: when value for number column "${w.col}" must be a number.`); }
      else if (typeof w.value !== 'string') errs.push(`${at}: when value must be text.`);
    }
  };
  // reorder (0.5.0): a number column of the slot holds the order; the slot needs write access.
  const checkReorder = (n, s, at) => {
    const c = typeof n.reorder === 'string' ? s.cols[n.reorder] : null;
    if (!c) errs.push(`${at}: reorder "${n.reorder}" is not a column of slot "${n.slot}".`);
    else if (c.kind !== 'number') errs.push(`${at}: reorder column "${n.reorder}" must be a number column, it is ${c.kind}.`);
    if (!canWrite(s.need.access)) errs.push(`${at}: reorder needs write access on slot "${n.slot}".`);
    if (n.sort != null) errs.push(`${at}: reorder replaces sort (rows sort by "${n.reorder}"); remove sort.`);
    if (n.groupBy != null) errs.push(`${at}: reorder doesn't combine with groupBy.`);
    if (n.rule != null && n.rule !== false) errs.push(`${at}: reorder doesn't combine with a ranking rule.`);
  };
  const checkNode = (n, at, env) => {
    if (!n || typeof n !== 'object' || Array.isArray(n)) { errs.push(`${at}: must be an object with a type.`); return; }
    if (env.level > 16) { errs.push(`${at}: nested too deeply.`); return; }
    const t = n.type;
    // 0.14.0: containers and elements (js/toolkit.js). Their children come back here through tk.checkChild.
    if (isToolkitType(t)) { errs.push(...checkToolkitNode(n, at, env, tk)); return; }
    if (env.parent) env = { ...env, parent: null }; // width / span belong to this node, not to its children
    checkWhen(n.when, at, env);
    // 0.18.0: a template node takes only its own keys (a "where" on a card is ignored when drawn: it belongs on the collection).
    if (NODE_KEYS[t]) {
      const extra = Object.keys(n).filter((k) => k !== 'type' && !NODE_KEYS[t].includes(k) && !SHARED_ATTRS.includes(k));
      if (extra.length) errs.push(`${at}: a ${t} has no ${extra.map((k) => `"${k}"`).join(', ')}${extra.includes('where') && t !== 'collection' ? ' (where goes on the collection, not on its template)' : ''}; it takes ${NODE_KEYS[t].join(', ')}.`);
    }
    if (t !== 'collection' && (n.groupBy != null || n.groupTemplate != null)) errs.push(`${at}: groupBy and groupTemplate only apply to a collection.`);
    if (t === 'collection') {
      const s = slots[n.slot];
      if (!s) { errs.push(`${at}: collection has unknown slot "${n.slot}".`); return; }
      const col = colFn(s, n.slot, at);
      if (n.title != null && typeof n.title !== 'string') errs.push(`${at}: title must be text.`);
      if (n.scope != null) {
        if (!COLLECTION_SCOPES.includes(n.scope)) errs.push(`${at}: collection scope must be open, row or parent.`);
        else if (n.scope === 'parent') {
          const enc = env.rows[env.rows.length - 1];
          if (!enc) errs.push(`${at}: scope "parent" needs an enclosing card or line row (nest the collection inside a collection template).`);
          else if (!scopeOf(spec, n, env.screenId, enc)) errs.push(`${at}: scope "parent" needs a ref column in slot "${n.slot}" that points to the enclosing row's slot "${enc}".`);
        } else if (env.rows.length) errs.push(`${at}: scope "${n.scope}" isn't available inside a template row (use "parent").`);
        else if (!scopeOf(spec, n, env.screenId)) {
          errs.push(n.scope === 'open'
            ? `${at}: scope "open" needs a ref column in slot "${n.slot}" that points to a slot with a flow.`
            : `${at}: scope "row" needs a screen opened by a list (open), and slot "${n.slot}" must be that list's slot or have a ref column pointing to it.`);
        }
      }
      checkWhereRange(n, at, col);
      if (n.sort != null) {
        if (typeof n.sort !== 'object' || Array.isArray(n.sort)) errs.push(`${at}: sort needs col and dir (or by and dir).`);
        else if (n.sort.by !== undefined) {
          // 0.15.0: sort by a value worked out for each row (next_due, days_left, a ratio, a "$row.column" token).
          const sv = n.sort.by;
          if (n.sort.col !== undefined) errs.push(`${at}: sort takes col or by, not both.`);
          const xk = Object.keys(n.sort).filter((k) => !['by', 'dir'].includes(k));
          if (xk.length && n.sort.col === undefined) errs.push(`${at}: sort has no ${xk.map((k) => `"${k}"`).join(', ')} (it takes by and dir).`);
          if (!['asc', 'desc'].includes(n.sort.dir)) errs.push(`${at}: sort.dir must be asc or desc.`);
          if (n.groupBy != null) errs.push(`${at}: sort by a value doesn't combine with groupBy.`);
          if (!(isDerivedValue(sv) || (typeof sv === 'string' && /^\$row\.[A-Za-z_]/.test(sv)))) errs.push(`${at}: sort.by must be a "$row.column" token or a derived value (next_due, days_left, ratio, left), worked out for each row.`);
          else errs.push(...checkValue(sv, { ...env, rows: [...env.rows, n.slot], tdepth: env.tdepth + 1 }, tk, at, 'sort by'));
        } else {
          col(n.sort.col, null, 'sort column');
          if (!['asc', 'desc'].includes(n.sort.dir)) errs.push(`${at}: sort.dir must be asc or desc.`);
        }
      }
      if (n.limit != null && !(Number.isInteger(n.limit) && n.limit > 0 && n.limit <= COLLECTION_MAX_LIMIT)) errs.push(`${at}: limit must be 1-${COLLECTION_MAX_LIMIT}.`);
      if (n.reorder != null) checkReorder(n, s, at);
      if (n.empty != null && !(typeof n.empty === 'string' && n.empty.length <= 120)) errs.push(`${at}: empty must be short text.`);
      // 0.14.0: how the rows are laid out (stack is today's), and the gap between them.
      if (n.layout != null && !COLLECTION_LAYOUTS.includes(n.layout)) errs.push(`${at}: collection layout must be one of ${COLLECTION_LAYOUTS.join(', ')}.`);
      if (n.columns != null) {
        if (n.layout !== 'grid') errs.push(`${at}: columns only applies to a collection with layout "grid".`);
        else if (!(Number.isInteger(n.columns) && n.columns >= GRID_MIN_COLUMNS && n.columns <= GRID_MAX_COLUMNS)) errs.push(`${at}: columns must be ${GRID_MIN_COLUMNS}, 3 or ${GRID_MAX_COLUMNS}.`);
      }
      if (n.gap != null && !SPACE_STEPS.includes(n.gap)) errs.push(`${at}: gap must be one of ${SPACE_STEPS.join(', ')}.`);
      let gcol = null;
      if (n.groupBy != null) {
        gcol = typeof n.groupBy === 'string' ? s.cols[n.groupBy] : null;
        if (!gcol) errs.push(`${at}: groupBy "${n.groupBy}" is not a column of slot "${n.slot}".`);
        else if (!['text', 'choice', 'ref'].includes(gcol.kind)) errs.push(`${at}: groupBy column "${n.groupBy}" must be a text or ref column.`);
      }
      if (n.groupTemplate != null) {
        if (n.groupBy == null) errs.push(`${at}: groupTemplate needs groupBy.`);
        else if (!n.groupTemplate || typeof n.groupTemplate !== 'object' || n.groupTemplate.type !== 'card') errs.push(`${at}: groupTemplate must be a card.`);
      }
      const tt = n.template && typeof n.template === 'object' ? n.template.type : undefined;
      if (!['card', 'line'].includes(tt) && !isToolkitType(tt)) { errs.push(`${at}: a collection needs a template that is a card or a line (from OneBase 0.14.0 also an element or a container).`); return; }
      if (isToolkitType(tt)) {
        // An element or container as the template is one template level, like a card.
        if (env.tdepth + 1 > MAX_NEST_DEPTH) errs.push(`${at} › template: templates are nested more than ${MAX_NEST_DEPTH} levels deep.`);
        else checkNode(n.template, `${at} › template`, { ...env, rows: [...env.rows, n.slot], tdepth: env.tdepth + 1, level: env.level + 1 });
      } else checkNode(n.template, `${at} › template`, { ...env, rows: [...env.rows, n.slot], level: env.level + 1 });
      if (gcol && n.groupTemplate && n.groupTemplate.type === 'card') checkNode(n.groupTemplate, `${at} › groupTemplate`, { ...env, group: { slot: n.slot, col: gcol }, level: env.level + 1 });
      return;
    }
    if (t === 'card' || t === 'line') {
      if (env.tdepth + 1 > MAX_NEST_DEPTH) { errs.push(`${at}: templates are nested more than ${MAX_NEST_DEPTH} levels deep.`); return; }
      for (const k of t === 'card' ? ['title', 'subtitle', 'value', 'badge'] : ['title', 'subtitle', 'value']) checkText(n[k], k, at, env);
      if (t === 'line' && n.badge != null) errs.push(`${at}: a line has no badge (use a card).`);
      if (t === 'line' && n.layout != null) errs.push(`${at}: layout only applies to a card.`);
      if (t === 'card' && n.layout != null && !CARD_LAYOUTS.includes(n.layout)) errs.push(`${at}: card layout must be column or row.`);
      if (n.children != null && !Array.isArray(n.children)) { errs.push(`${at}: children must be a list.`); return; }
      const kids = n.children || [];
      const max = t === 'card' ? MAX_CARD_CHILDREN : MAX_LINE_CHILDREN;
      if (kids.length > max) errs.push(`${at}: a ${t} holds at most ${max} children${t === 'line' ? ' (controls and actions only), counting ones hidden by when. For different controls per kind, make the template a card holding one line per kind, each line with its own when' : ''}.`);
      kids.forEach((c, i) => {
        const cat = `${at} › child ${i + 1}`;
        // 0.14.0: a card also holds any element or container; a line also holds elements.
        if (c && typeof c === 'object' && MATRIX_LIKE.includes(c.type)) { errs.push(`${cat}: a ${c.type} draws a whole table, so it can't sit inside a collection template or card. Put it on the screen, in a stack, section or grid.`); return; }
        const tkOk = c && typeof c === 'object' && (t === 'card' ? isToolkitType(c.type) && !MATRIX_LIKE.includes(c.type) : ELEMENT_TYPES.includes(c.type) || DATA_ELEMENT_TYPES.includes(c.type));
        if (c && typeof c === 'object' && !CHILD_TYPES[t].includes(c.type) && !CHILD_ALSO[t].includes(c.type) && !tkOk) { errs.push(`${cat}: a ${t} can hold ${CHILD_TYPES[t].join(', ')}, not "${c.type}" (also ${CHILD_ALSO[t].join(', ')}; from OneBase 0.14.0 also ${t === 'card' ? 'any element or container' : 'elements'}).`); return; }
        checkNode(c, cat, { ...env, tdepth: env.tdepth + 1, level: env.level + 1 });
      });
      return;
    }
    if (t === 'timer' || t === 'progress') {
      // The row it reads: the enclosing template row, else (a timer on a flow screen) the open flow row.
      const flowRow = () => {
        if (env.rows.length) return slots[env.rows[env.rows.length - 1]] || null;
        if (n.slot != null) {
          const ns = typeof n.slot === 'string' ? slots[n.slot] : null;
          if (!ns) errs.push(`${at}: ${t} slot "${n.slot}" is not a slot of this interface.`);
          else if (!ns.need.flow) errs.push(`${at}: ${t} slot "${n.slot}" has no flow.`);
          return ns && ns.need.flow ? ns : null;
        }
        const hit = Object.values(slots).find((x) => x.need.flow && x.need.flow.screen === env.screenId);
        if (!hit) errs.push(`${at}: a ${t} outside a collection template needs the open flow row: put it on the screen of a flow, or name its flow slot with "slot".`);
        return hit || null;
      };
      if (n.label != null && !(typeof n.label === 'string' && n.label.length <= TIMER_LABEL_MAX)) errs.push(`${at}: label must be short text (${TIMER_LABEL_MAX} characters at most).`);
      if (t === 'timer') {
        const rs = flowRow();
        if (n.from == null || typeof n.from !== 'string') errs.push(`${at}: a timer needs "from": a datetime column.`);
        else if (rs) {
          const c = rs.cols[n.from];
          if (!c) errs.push(`${at}: timer from "${n.from}" is not a column of slot "${rs.need.slot}".`);
          else if (c.kind !== 'datetime') errs.push(`${at}: timer from "${n.from}" must be a datetime column.`);
        }
        if (n.seconds != null && !(Number.isInteger(n.seconds) && n.seconds >= 1 && n.seconds <= TIMER_MAX_SECONDS)) errs.push(`${at}: seconds must be a whole number from 1 to ${TIMER_MAX_SECONDS}.`);
        return;
      }
      const rs = env.rows.length ? slots[env.rows[env.rows.length - 1]] : null;
      const numCol = (key, what) => {
        const k = typeof key === 'string' ? key.replace(/^\$row\./, '') : key;
        if (!rs) { errs.push(`${at}: progress ${what} "${key}" is a column and needs an enclosing row (use a calc, or put the progress inside a collection template).`); return; }
        const c = rs.cols[k];
        if (!c) errs.push(`${at}: progress ${what} "${key}" is not a column of slot "${rs.need.slot}".`);
        else if (!isNumeric(c.kind)) errs.push(`${at}: progress ${what} "${key}" must be a number column.`);
      };
      if (n.value == null) errs.push(`${at}: progress needs a value (a number column or a calc).`);
      else if (isCalcObj(n.value)) checkCalc(n.value, 'value', at, env);
      else if (typeof n.value === 'string') numCol(n.value, 'value');
      else errs.push(`${at}: progress value must be a column or a calc.`);
      if (n.goal == null) errs.push(`${at}: progress needs a goal (a number or a number column).`);
      else if (typeof n.goal === 'number') { if (!(Number.isFinite(n.goal) && n.goal > 0)) errs.push(`${at}: progress goal must be a number above 0.`); }
      else if (typeof n.goal === 'string') numCol(n.goal, 'goal');
      else errs.push(`${at}: progress goal must be a number or a column.`);
      return;
    }
    if (t === 'toggle' || t === 'stepper') {
      const rs = rowSlotOf(env, at, t);
      if (n.label != null && typeof n.label !== 'string') errs.push(`${at}: label must be text.`);
      if (!rs) return;
      const c = rs.cols[n.col];
      if (!c) errs.push(`${at}: "${n.col}" is not a column of slot "${rs.need.slot}".`);
      else if (t === 'toggle' && c.kind !== 'boolean') errs.push(`${at}: a toggle needs a boolean column, "${n.col}" is ${c.kind}.`);
      else if (t === 'stepper' && c.kind !== 'number') errs.push(`${at}: a stepper needs a number column, "${n.col}" is ${c.kind}.`);
      if (!canWrite(rs.need.access)) errs.push(`${at}: a ${t} needs write access on slot "${rs.need.slot}".`);
      if (t === 'stepper') {
        const num = (v) => typeof v === 'number' && Number.isFinite(v);
        if (n.step != null && !(num(n.step) && n.step > 0)) errs.push(`${at}: step must be a number above 0.`);
        for (const k of ['min', 'max']) if (n[k] != null && !num(n[k])) errs.push(`${at}: ${k} must be a number.`);
        if (num(n.min) && num(n.max) && n.min > n.max) errs.push(`${at}: min is above max.`);
      }
      return;
    }
    if (t === 'action') {
      if (!isStr(n.label) || n.label.length > 40) errs.push(`${at}: action needs a short label.`);
      if (!ACTION_OPS.includes(n.op)) { errs.push(`${at}: action op must be one of ${ACTION_OPS.join(', ')}.`); return; }
      if (n.style != null && !BUTTON_STYLES.includes(n.style)) errs.push(`${at}: action style must be one of ${BUTTON_STYLES.join(', ')}.`);
      // A short question ("Remove this item?") is read as true: models often write the wording they want.
      if (n.confirm != null && typeof n.confirm !== 'boolean' && !(isStr(n.confirm) && n.confirm.length <= 80)) errs.push(`${at}: confirm must be true or false.`);
      if (n.op === 'insert') {
        const s = typeof n.target === 'string' ? slots[n.target] : null;
        if (!s) { errs.push(`${at}: insert target "${n.target}" is not a slot of this interface.`); return; }
        if (!canWrite(s.need.access)) errs.push(`${at}: insert needs write access on slot "${n.target}".`);
        if (n.set != null && (typeof n.set !== 'object' || Array.isArray(n.set))) { errs.push(`${at}: set must be an object of column values.`); return; }
        for (const [k, v] of Object.entries(n.set || {})) {
          if (!s.cols[k]) errs.push(`${at}: set "${k}" is not a column of slot "${n.target}".`);
          else checkSetValue(at, k, s.cols[k], v, env, s);
        }
        checkRefPairs(at, s, Object.keys(n.set || {}));
        return;
      }
      if (n.op === 'start') {
        const s = typeof n.target === 'string' ? slots[n.target] : null;
        if (!s) { errs.push(`${at}: start target "${n.target}" is not a slot of this interface.`); return; }
        if (n.copy != null) { checkStartCopy(n, at, env, s); return; }
        const f = s.need.flow;
        if (!f || f.screen != null) { errs.push(`${at}: start needs a child flow slot (a flow with screen null); "${n.target}" is not one. Use a button to start a top-level flow.`); return; }
        if (!canWrite(s.need.access)) errs.push(`${at}: start needs write access on slot "${n.target}".`);
        const parentRef = Object.values(s.cols).find((c) => c.kind === 'ref' && slots[c.to] && slots[c.to].need.flow);
        if (n.set != null && (typeof n.set !== 'object' || Array.isArray(n.set))) { errs.push(`${at}: set must be an object of column values.`); return; }
        for (const [k, v] of Object.entries(n.set || {})) {
          if (!s.cols[k]) errs.push(`${at}: set "${k}" is not a column of slot "${n.target}".`);
          else if (k === f.start || k === f.end || (parentRef && k === parentRef.key)) errs.push(`${at}: start fills "${k}" itself; leave it out of set.`);
          else checkSetValue(at, k, s.cols[k], v, env, s);
        }
        checkRefPairs(at, s, [...Object.keys(n.set || {}), ...(parentRef ? [parentRef.key] : [])]);
        return;
      }
      if (n.op === 'finish' && n.target !== 'row') {
        const fs = typeof n.target === 'string' ? slots[n.target] : null;
        if (!fs) errs.push(`${at}: finish target must be "row" or a slot with a flow, "${n.target}" is unknown.`);
        else {
          if (!fs.need.flow) errs.push(`${at}: slot "${n.target}" has no flow to finish.`);
          else if (fs.need.flow.screen == null) errs.push(`${at}: "${n.target}" is a child flow; finish it with target "row" inside its card.`);
          if (!canWrite(fs.need.access)) errs.push(`${at}: finish needs write access on slot "${n.target}".`);
        }
        return;
      }
      if (n.target !== 'row') { errs.push(`${at}: ${n.op} target must be "row".`); return; }
      const rs = rowSlotOf(env, at, `${n.op} of "row"`);
      if (!rs) return;
      if (n.op === 'delete' && !canDelete(rs.need.access)) errs.push(`${at}: delete needs delete access on slot "${rs.need.slot}".`);
      if (n.op === 'update') {
        if (!canWrite(rs.need.access)) errs.push(`${at}: update needs write access on slot "${rs.need.slot}".`);
        if (!n.set || typeof n.set !== 'object' || Array.isArray(n.set) || !Object.keys(n.set).length) errs.push(`${at}: update needs set: an object of the columns to change, like {"stage": "Interview"}.`);
        else {
          for (const [k, v] of Object.entries(n.set)) {
            const c = rs.cols[k];
            if (!c) errs.push(`${at}: set "${k}" is not a column of slot "${rs.need.slot}".`);
            else if (c.kind === 'ref') errs.push(`${at}: update never changes a link ("${k}" is a ref column).`);
            else if (typeof v === 'string' && /^\$last(\.|$)/.test(v)) errs.push(`${at}: "${k}": $last only works when adding a row, not in update.`);
            else checkSetValue(at, k, c, v, env, rs);
          }
          if (rs.need.flow && [rs.need.flow.start, rs.need.flow.end].some((k) => k in n.set)) errs.push(`${at}: update never changes the start or end of a flow (use finish).`);
        }
        return;
      }
      if (n.op === 'finish') {
        if (!rs.need.flow) errs.push(`${at}: slot "${rs.need.slot}" has no flow to finish.`);
        if (!canWrite(rs.need.access)) errs.push(`${at}: finish needs write access on slot "${rs.need.slot}".`);
      }
      if (n.op === 'stamp') {
        if (!canWrite(rs.need.access)) errs.push(`${at}: stamp needs write access on slot "${rs.need.slot}".`);
        if (!Array.isArray(n.cols) || n.cols.length < 1 || n.cols.length > 3) errs.push(`${at}: stamp needs cols: one to three datetime columns.`);
        else for (const k of n.cols) {
          const c = rs.cols[k];
          if (!c) errs.push(`${at}: stamp column "${k}" is not a column of slot "${rs.need.slot}".`);
          else if (c.kind !== 'datetime') errs.push(`${at}: stamp column "${k}" must be a datetime column.`);
        }
      }
      return;
    }
    errs.push(`${at}: type must be one of collection, card, line, toggle, stepper, action, timer, progress here.`);
  };


  // ---- 0.14.0: hooks into this validator for js/toolkit.js (each returns the errors it found instead of keeping them) ----
  const capture = (fn) => { const n = errs.length; fn(); return errs.splice(n); };
  const inTemplate = (env) => env.rows.length > 0 || env.tdepth > 0;
  const tk = {
    slots,
    checkChild: (c, at, env) => capture(() => (inTemplate(env) ? checkNode(c, at, env) : checkBlock(c, at, env.screenId, env))),
    checkWhen: (w, at, env) => capture(() => checkWhen(w, at, env)),
    checkCalc: (c, what, at, env) => capture(() => checkCalc(c, what, at, env)),
    checkWhereRange: (b, at, slot) => capture(() => checkWhereRange(b, at, colFn(slots[slot], slot, at))),
    scopeError: (slot, scope, env) => (scopeOf(spec, { type: 'stats', slot, scope }, env.screenId) ? null : scope === 'open'
      ? `scope "open" needs a ref column in slot "${slot}" that points to a slot with a flow.`
      : `scope "row" needs a screen opened by a list (open), and slot "${slot}" must be that list's slot or have a ref column pointing to it.`),
    openTarget: (to, at) => {
      if (!v2) return [`${at}: open needs screens (a multi-screen interface).`];
      if (typeof to === 'string' && screenIds.has(to)) { targets.add(to); return []; }
      return [`${at}: open goes to unknown screen "${to}".`];
    },
  };

  // The calculator block (0.5.1): inputs, outputs made of expressions, an optional save into a slot.
  const checkCalculator = (b, at) => {
    const c = `${at}: calculator`;
    const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
    const shortText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
    if (b.title != null && !(typeof b.title === 'string' && b.title.length <= CALC_TITLE_MAX)) errs.push(`${c} title must be short text (${CALC_TITLE_MAX} characters at most).`);
    const keys = new Set();
    const keyOk = (k, what) => {
      if (typeof k !== 'string' || !CALC_KEY_RE.test(k)) { errs.push(`${c} ${what}: key must be lowercase letters, digits and underscores, starting with a letter (24 characters at most), like "buy_price".`); return false; }
      if (keys.has(k)) { errs.push(`${c} ${what}: key "${k}" is used twice; every input and output key must be different.`); return false; }
      keys.add(k);
      return true;
    };
    if (!Array.isArray(b.inputs) || b.inputs.length < 1 || b.inputs.length > CALC_MAX_INPUTS) errs.push(`${c} needs inputs: a list of 1 to ${CALC_MAX_INPUTS} inputs.`);
    else b.inputs.forEach((inp, i) => {
      const w = `input ${i + 1}`;
      if (!inp || typeof inp !== 'object' || Array.isArray(inp)) { errs.push(`${c} ${w} must be an object with key, label and kind.`); return; }
      keyOk(inp.key, w);
      if (!shortText(inp.label, CALC_LABEL_LEN)) errs.push(`${c} ${w} ("${inp.key}") needs a label of ${CALC_LABEL_LEN} characters at most.`);
      if (inp.kind != null && !CALC_INPUT_KINDS.includes(inp.kind)) errs.push(`${c} ${w} ("${inp.key}"): kind must be one of ${CALC_INPUT_KINDS.join(', ')}.`);
      for (const k of ['default', 'min', 'max', 'step']) if (inp[k] != null && !isNum(inp[k])) errs.push(`${c} ${w} ("${inp.key}"): ${k} must be a number.`);
      if (isNum(inp.step) && inp.step <= 0) errs.push(`${c} ${w} ("${inp.key}"): step must be above 0.`);
      if (isNum(inp.min) && isNum(inp.max) && inp.min > inp.max) errs.push(`${c} ${w} ("${inp.key}"): min must not be above max.`);
      if (isNum(inp.default) && ((isNum(inp.min) && inp.default < inp.min) || (isNum(inp.max) && inp.default > inp.max))) errs.push(`${c} ${w} ("${inp.key}"): default must be between min and max.`);
      if (inp.placeholder != null && !(typeof inp.placeholder === 'string' && inp.placeholder.length <= CALC_PLACEHOLDER_MAX)) errs.push(`${c} ${w} ("${inp.key}"): placeholder must be short text (${CALC_PLACEHOLDER_MAX} characters at most).`);
      if (inp.control != null && !CALC_CONTROLS.includes(inp.control)) errs.push(`${c} ${w} ("${inp.key}"): control must be one of ${CALC_CONTROLS.join(', ')}.`);
      else if (inp.control === 'slider' && !(isNum(inp.min) && isNum(inp.max))) errs.push(`${c} ${w} ("${inp.key}"): a slider needs min and max.`);
    });
    if (!Array.isArray(b.outputs) || b.outputs.length < 1 || b.outputs.length > CALC_MAX_OUTPUTS) errs.push(`${c} needs outputs: a list of 1 to ${CALC_MAX_OUTPUTS} outputs.`);
    else {
      const names = new Set(keys); // inputs, then each earlier output
      let big = 0;
      b.outputs.forEach((out, i) => {
        const w = `output ${i + 1}`;
        if (!out || typeof out !== 'object' || Array.isArray(out)) { errs.push(`${c} ${w} must be an object with label and expr.`); return; }
        const own = out.key != null ? out.key : null;
        if (own !== null) keyOk(own, w);
        if (!shortText(out.label, CALC_LABEL_LEN)) errs.push(`${c} ${w}${own ? ` ("${own}")` : ''} needs a label of ${CALC_LABEL_LEN} characters at most.`);
        if (out.format != null && !CALC_FORMATS.includes(out.format)) errs.push(`${c} ${w}${own ? ` ("${own}")` : ''}: format must be one of ${CALC_FORMATS.join(', ')}.`);
        if (out.big != null && typeof out.big !== 'boolean') errs.push(`${c} ${w}: big must be true or false.`);
        if (out.big === true && ++big > CALC_MAX_BIG) errs.push(`${c}: at most ${CALC_MAX_BIG} outputs can be big.`);
        if (out.note != null && !(typeof out.note === 'string' && out.note.length <= CALC_NOTE_MAX)) errs.push(`${c} ${w}: note must be short text (${CALC_NOTE_MAX} characters at most).`);
        if (typeof out.expr !== 'string' || out.expr.trim() === '') errs.push(`${c} ${w}${own ? ` ("${own}")` : ''} needs expr, like "price * qty".`);
        else {
          const r = parseExpr(out.expr, names);
          if (r.error) errs.push(`${c} ${w}${own ? ` ("${own}")` : ''} expr "${out.expr.length > 40 ? `${out.expr.slice(0, 40)}...` : out.expr}": ${r.error}. An expression may use only input keys and the keys of earlier outputs.`);
        }
        if (own !== null && typeof own === 'string') names.add(own);
      });
    }
    if (b.save != null) {
      const sv = b.save;
      if (!sv || typeof sv !== 'object' || Array.isArray(sv)) { errs.push(`${c} save must be an object with slot, label and cols.`); return; }
      const s = slots[sv.slot];
      if (!s) errs.push(`${c} save: unknown slot "${sv.slot}".`);
      else if (!canWrite(s.need.access)) errs.push(`${c} save: slot "${sv.slot}" needs write access (set its access to "write" in needs).`);
      if (!shortText(sv.label, CALC_LABEL_LEN)) errs.push(`${c} save needs a label (the button text, ${CALC_LABEL_LEN} characters at most).`);
      const entries = sv.cols && typeof sv.cols === 'object' && !Array.isArray(sv.cols) ? Object.entries(sv.cols) : null;
      if (!entries || entries.length < 1 || entries.length > CALC_SAVE_COLS_MAX) errs.push(`${c} save cols must map 1 to ${CALC_SAVE_COLS_MAX} input or output keys to number columns, like {"worth": "worth"}.`);
      else {
        const targets = new Set();
        for (const [k, colKey] of entries) {
          if (!keys.has(k)) errs.push(`${c} save cols: "${k}" is not an input or output key of this calculator (use one of: ${[...keys].join(', ')}).`);
          if (targets.has(colKey)) errs.push(`${c} save cols: column "${colKey}" is used twice.`);
          targets.add(colKey);
          if (s) {
            const sc = s.cols[colKey];
            if (!sc) errs.push(`${c} save cols: "${colKey}" is not a column of slot "${sv.slot}".`);
            else if (sc.kind !== 'number') errs.push(`${c} save cols: column "${colKey}" must be a number column, it is ${sc.kind}.`);
          }
        }
      }
      if (sv.stamp != null) {
        const sc = s && s.cols[sv.stamp];
        if (s && !sc) errs.push(`${c} save stamp: "${sv.stamp}" is not a column of slot "${sv.slot}".`);
        else if (sc && sc.kind !== 'datetime') errs.push(`${c} save stamp: column "${sv.stamp}" must be a datetime column.`);
        else if (sc && sv.cols && Object.values(sv.cols).includes(sv.stamp)) errs.push(`${c} save stamp: column "${sv.stamp}" is also in cols.`);
      }
    }
  };

  // A screen-level node: in a screen's blocks, or (0.14.0) in a container there (env carries the container depth).
  const checkBlock = (b, at, screenId, env = { screenId, rows: [], tdepth: 0, level: 0 }) => {
    if (b && b.type === 'calculator') { checkCalculator(b, at); return; }
    if (b && ['line', 'toggle', 'stepper'].includes(b.type)) { errs.push(`${at}: ${b.type} only works inside a card or a collection template.`); return; }
    if (b && (['collection', 'card', 'action', 'timer', 'progress'].includes(b.type) || isToolkitType(b.type))) { checkNode(b, at, env); return; }
    if (!b || !(BLOCK_TYPES.includes(b.type) || b.type === 'search')) { errs.push(`${at}: type must be one of ${SCREEN_NODE_TYPES.join(', ')}, search. From OneBase 0.14.0 also ${TOOLKIT_TYPES.join(', ')}.`); return; }
    if (b.when != null) errs.push(`${at}: when needs an enclosing row (it works inside card and collection templates, and on form fields).`);
    if (b.scope != null && !SCOPED_BLOCKS.includes(b.type)) errs.push(`${at}: scope only applies to form, list or stats.`);
    if (b.open != null && b.type !== 'list') errs.push(`${at}: open only applies to a list.`);
    if (b.edit != null && b.type !== 'list') errs.push(`${at}: edit only applies to a list.`);
    if ((b.where != null || b.range != null) && !['stats', 'chart', 'list'].includes(b.type)) errs.push(`${at}: where and range only apply to stats, chart or list.`);
    if (b.type === 'note') { if (!isStr(b.text)) errs.push(`${at}: note needs text.`); return; }
    if (b.type === 'button') {
      if (!isStr(b.label)) errs.push(`${at}: button needs a label.`);
      if (b.action != null) {
        if (b.to != null) errs.push(`${at}: a button has either "to" or "action", not both.`);
        if (!FLOW_ACTIONS.includes(b.action)) errs.push(`${at}: button action must be one of ${FLOW_ACTIONS.join(', ')}.`);
        const fs = slots[b.slot];
        if (!fs) errs.push(`${at}: button action needs a slot with a flow, "${b.slot}" is unknown.`);
        else {
          if (!fs.need.flow) errs.push(`${at}: slot "${b.slot}" has no flow to ${b.action}.`);
          else if (fs.need.flow.screen == null) errs.push(`${at}: slot "${b.slot}" is a child flow; use an action (start / finish) instead of a button.`);
          if (!canWrite(fs.need.access)) errs.push(`${at}: a button action needs write access on slot "${b.slot}".`);
        }
      } else target(at, 'button "to"', b.to);
      if (b.style != null && !BUTTON_STYLES.includes(b.style)) errs.push(`${at}: button style must be one of ${BUTTON_STYLES.join(', ')}.`);
      return;
    }
    const s = slots[b.slot];
    if (!s) { errs.push(`${at}: unknown slot "${b.slot}".`); return; }
    const col = colFn(s, b.slot, at);
    if (b.scope != null && SCOPED_BLOCKS.includes(b.type)) {
      if (!SCOPES.includes(b.scope)) errs.push(`${at}: scope must be open or row.`);
      else if (!scopeOf(spec, b, screenId)) {
        errs.push(b.scope === 'open'
          ? `${at}: scope "open" needs a ref column in slot "${b.slot}" that points to a slot with a flow.`
          : `${at}: scope "row" needs a screen opened by a list (open), and slot "${b.slot}" must${b.type === 'form' ? ' have a ref column pointing to that list\'s slot' : ' be that list\'s slot or have a ref column pointing to it'}.`);
      }
    }
    if (b.type === 'filter') {
      const fc = col(b.col, ['text', 'date', 'datetime'], 'filter column', ['choice', 'tags']);
      if (b.periods != null) {
        if (fc && !DATE_KINDS.includes(fc.kind)) errs.push(`${at}: periods only apply to a date or datetime filter column.`);
        else if (!Array.isArray(b.periods) || b.periods.length < 2 || b.periods.length > 5) errs.push(`${at}: periods must list 2 to 5 periods.`);
        else if (!b.periods.every((p) => FILTER_PERIODS.includes(p))) errs.push(`${at}: periods must be from ${FILTER_PERIODS.join(', ')}.`);
        else if (new Set(b.periods).size !== b.periods.length) errs.push(`${at}: periods must not repeat.`);
      }
      return;
    }
    if (b.type === 'search') {
      if (!Array.isArray(b.cols) || b.cols.length < 1 || b.cols.length > SEARCH_COLS_MAX) errs.push(`${at}: search cols must list 1 to ${SEARCH_COLS_MAX} text columns.`);
      else {
        if (new Set(b.cols).size !== b.cols.length) errs.push(`${at}: search cols must not repeat.`);
        for (const k of b.cols) col(k, ['text'], 'search column', ['choice', 'longtext', 'tags']);
      }
      if (b.placeholder != null && !(typeof b.placeholder === 'string' && b.placeholder.length <= SEARCH_PLACEHOLDER_MAX)) errs.push(`${at}: placeholder must be short text (${SEARCH_PLACEHOLDER_MAX} characters at most).`);
      return;
    }
    checkWhereRange(b, at, col);
    // A field `control` (0.5.0): stepper, rating or slider, all on a number column.
    const checkControl = (f, fc, at) => {
      const where = `${at}: field "${f.col}"`;
      if (!FIELD_CONTROLS.includes(f.control)) { errs.push(`${where}: control must be one of ${FIELD_CONTROLS.join(', ')}.`); return; }
      if (!fc) return;
      if (fc.kind !== 'number') { errs.push(`${where}: a ${f.control} needs a number column, "${f.col}" is ${fc.kind}.`); return; }
      if (Array.isArray(f.options) && f.options.length) errs.push(`${where}: a ${f.control} can't also have options.`);
      const num = (v) => typeof v === 'number' && Number.isFinite(v);
      for (const k of ['min', 'max']) if (f[k] != null && !num(f[k])) errs.push(`${where}: ${k} must be a number.`);
      if (f.step != null && !(num(f.step) && f.step > 0)) errs.push(`${where}: step must be a number above 0.`);
      if (num(f.min) && num(f.max) && f.min > f.max) errs.push(`${where}: min is above max.`);
      if (fc.whole === true && f.step != null && num(f.step) && !Number.isInteger(f.step)) errs.push(`${where}: step must be a whole number for a whole-number column.`);
      if (f.control === 'rating' && f.max != null && !(Number.isInteger(f.max) && f.max >= 3 && f.max <= 10)) errs.push(`${where}: a rating's max must be a whole number from 3 to 10.`);
      if (f.control === 'slider') {
        if (!num(f.min) || !num(f.max)) errs.push(`${where}: a slider needs min and max.`);
        else if (f.min === f.max) errs.push(`${where}: a slider's min and max must differ.`);
      }
    };
    if (b.type === 'form') {
      if (!canWrite(s.need.access)) errs.push(`${at}: a form needs write access on slot "${b.slot}".`);
      if (b.then != null) target(at, 'form "then"', b.then);
      if (!Array.isArray(b.fields) || !b.fields.length) { errs.push(`${at}: form needs fields.`); return; }
      // 0.18.0: columns written with now when the row is saved (a quick_add leaves out the slot's only date column this way).
      if (b.stamp != null) {
        if (!Array.isArray(b.stamp) || b.stamp.length > 3) errs.push(`${at}: stamp must be a list of 1 to 3 date or datetime columns.`);
        else for (const k of b.stamp) {
          const sc = col(k, DATE_KINDS, 'stamp column');
          if (sc && b.fields.some((f) => f && f.col === k)) errs.push(`${at}: stamp column "${k}" is already a field of this form.`);
        }
      }
      for (const f of b.fields) {
        if (!f) { errs.push(`${at}: empty field.`); continue; }
        const fc = col(f.col, null, 'field');
        if (fc && fc.kind === 'ref') errs.push(`${at}: field "${f.col}" is a ref column; it is filled in by scope, never typed.`);
        if (f.options && !Array.isArray(f.options)) errs.push(`${at}: options must be a list.`);
        if (fc && fc.kind === 'choice' && f.options != null) errs.push(`${at}: field "${f.col}" is a choice column; its options belong on the column, not on the field.`);
        if (f.control != null) checkControl(f, fc, at);
        if (f.optional != null && typeof f.optional !== 'boolean') errs.push(`${at}: field "optional" must be true or false.`);
        if (f.when != null) {
          const w = f.when;
          if (typeof w !== 'object' || Array.isArray(w)) errs.push(`${at}: field "${f.col}": when needs col and op.`);
          else {
            if (!WHEN_OPS.includes(w.op)) errs.push(`${at}: field "${f.col}": when op must be one of ${WHEN_OPS.join(', ')}.`);
            const other = b.fields.find((x) => x && x !== f && x.col === w.col);
            if (w.col === f.col) errs.push(`${at}: field "${f.col}": when can't look at itself.`);
            else if (!other) errs.push(`${at}: field "${f.col}": when column "${w.col}" must be another field of this form.`);
            else if (w.op === 'eq' && !(typeof w.value === 'string' || (typeof w.value === 'number' && Number.isFinite(w.value)))) errs.push(`${at}: field "${f.col}": when value must be text or a number.`);
          }
        }
      }
    }
    if (b.type === 'stats') {
      if (!Array.isArray(b.items) || !b.items.length) { errs.push(`${at}: stats needs items.`); return; }
      for (const it of b.items) {
        // 0.18.0: an item takes only its own keys. A "where" or "range" on one item was silently ignored (they belong on the block).
        if (isPlainObj(it) && (it.calc === undefined || DAY_CALCS.includes(it.calc))) {
          const allowed = it.calc !== undefined ? STATS_CALC_ITEM_KEYS : STATS_AGG_ITEM_KEYS;
          const extra = Object.keys(it).filter((k) => !allowed.includes(k));
          if (extra.length) errs.push(`${at}: a stats item has no ${extra.map((k) => `"${k}"`).join(', ')}${['where', 'range', 'scope'].some((k) => extra.includes(k)) ? ' (where, range and scope go on the stats block, not on one item; for a second filter make another stats block)' : ''}; it takes ${allowed.join(', ')}.`);
        }
        if (it && it.calc !== undefined) {
          if (it.agg != null) errs.push(`${at}: a stats item has either agg or calc, not both.`);
          checkCalc(it, 'item', at, { rows: [] }, { stats: true });
          continue;
        }
        if (!it || !AGGS.includes(it.agg)) { errs.push(`${at}: agg must be one of ${AGGS.join(', ')}.`); continue; }
        if (it.agg !== 'count') col(it.col, ['number'], 'stat column', ['duration']);
      }
    }
    if (b.type === 'chart') {
      if (!['line', 'bar'].includes(b.kind)) errs.push(`${at}: chart kind must be line or bar.`);
      if (b.agg && !AGGS.includes(b.agg)) errs.push(`${at}: agg must be one of ${AGGS.join(', ')}.`);
      // The renderer plots y-less charts only as grouped counts; otherwise y is required.
      const yOptional = !!b.groupBy && b.agg === 'count';
      if (b.y) col(b.y, ['number'], 'y', ['duration']);
      else if (!yOptional) errs.push(`${at}: chart needs a y number column.`);
      const xc = col(b.x, ['date', 'datetime', 'text'], 'x', ['choice']);
      if (b.groupBy && !['value', 'month'].includes(b.groupBy)) errs.push(`${at}: groupBy must be "value" or "month".`);
      if (b.groupBy === 'month' && xc && !DATE_KINDS.includes(xc.kind)) errs.push(`${at}: groupBy month needs a date x column.`);
      if (b.groupBy && !b.agg) errs.push(`${at}: a grouped chart needs agg.`);
      if (xc && isTextish(xc.kind) && !b.groupBy) errs.push(`${at}: a text x column needs groupBy "value".`);
      // 0.15.0: a goal line, and a dashed projection of the trend to a date.
      if (b.goal != null || b.projection != null || b.by != null) {
        const genv = { screenId, rows: [], tdepth: 0, level: 0 };
        if (b.kind !== 'line' || b.groupBy) errs.push(`${at}: goal and projection draw on a line chart that isn't grouped (kind "line", no groupBy).`);
        if (b.goal != null) errs.push(...checkValue(b.goal, genv, tk, at, 'goal', { numeric: true }));
        if (b.projection != null && b.projection !== true) errs.push(`${at}: projection must be true.`);
        if (b.projection === true) {
          if (b.goal == null) errs.push(`${at}: a projection needs a goal to aim at.`);
          if (b.by == null) errs.push(`${at}: a projection needs "by", the date to project to (like "2027-03-01").`);
          else errs.push(...checkDateValue(b.by, genv, tk, at, 'by'));
          if (xc && !DATE_KINDS.includes(xc.kind)) errs.push(`${at}: a projection needs a date x column.`);
        } else if (b.by != null) errs.push(`${at}: by only applies with "projection": true.`);
      }
    }
    if (b.type === 'list') {
      if (!b.cols || typeof b.cols !== 'object') { errs.push(`${at}: list needs cols.`); return; }
      if (!b.cols.title && !b.cols.value) errs.push(`${at}: list needs a title or value column.`);
      for (const k of ['title', 'subtitle', 'value']) if (b.cols[k]) col(b.cols[k], null, `cols.${k}`);
      if (b.sort) {
        col(b.sort.col, null, 'sort column');
        if (!['asc', 'desc'].includes(b.sort.dir)) errs.push(`${at}: sort.dir must be asc or desc.`);
      }
      if (b.filter) col(b.filter.col, null, 'filter column');
      if (b.edit != null) {
        if (b.edit !== true) errs.push(`${at}: edit must be true.`);
        else if (!canWrite(s.need.access)) errs.push(`${at}: an editable list needs write access on slot "${b.slot}".`);
      }
      if (b.open != null) {
        if (!v2) errs.push(`${at}: list "open" needs screens (a multi-screen interface).`);
        else if (typeof b.open === 'string' && screenIds.has(b.open)) targets.add(b.open);
        else errs.push(`${at}: list "open" goes to unknown screen "${b.open}".`);
      }
      if (b.limit != null && !(Number.isInteger(b.limit) && b.limit > 0 && b.limit <= 200)) errs.push(`${at}: limit must be 1-200.`);
      if (b.reorder != null) checkReorder(b, s, at);
      if (b.share != null) {
        const sh = b.share;
        if (!sh || typeof sh !== 'object' || Array.isArray(sh)) errs.push(`${at}: share needs line (and optionally date and title).`);
        else {
          if (!isStr(sh.line)) errs.push(`${at}: share needs a line such as "{date} · {minutes} min".`);
          else if (sh.line.length > SHARE_LINE_MAX) errs.push(`${at}: share line is longer than ${SHARE_LINE_MAX} characters.`);
          else {
            const ph = sharePlaceholders(sh.line);
            if (!ph.length) errs.push(`${at}: share line needs at least one {column} placeholder.`);
            for (const k of ph) {
              const pc = s.cols[k];
              if (!pc) errs.push(`${at}: share line placeholder {${k}} is not a column of slot "${b.slot}".`);
              else if (pc.kind === 'ref') errs.push(`${at}: share line placeholder {${k}} is a ref column; it holds an id, not text.`);
            }
            if (/[{}]/.test(sh.line.replace(/\{[^{}]*\}/g, ''))) errs.push(`${at}: share line has a stray { or }.`);
          }
          if (sh.date != null && !SHARE_DATE_FORMATS.includes(sh.date)) errs.push(`${at}: share date must be one of ${SHARE_DATE_FORMATS.join(', ')}.`);
          if (sh.title != null && !(typeof sh.title === 'string' && sh.title.length <= SHARE_TITLE_MAX)) errs.push(`${at}: share title must be short text (${SHARE_TITLE_MAX} characters at most).`);
        }
      }
    }
  };

  if (spec.tabs != null) {
    const tabs = spec.tabs;
    if (!v2) errs.push('tabs need screens (a multi-screen interface).');
    else if (!Array.isArray(tabs) || tabs.length < MIN_TABS || tabs.length > MAX_TABS) errs.push(`tabs must list ${MIN_TABS} to ${MAX_TABS} tabs.`);
    else {
      const seen = new Set();
      tabs.forEach((t, i) => {
        const at = `Tab ${i + 1}`;
        if (!t || typeof t !== 'object' || Array.isArray(t)) { errs.push(`${at} must be an object with screen and label.`); return; }
        if (typeof t.screen !== 'string' || !screenIds.has(t.screen)) errs.push(`${at} goes to unknown screen "${t.screen}".`);
        else if (seen.has(t.screen)) errs.push(`${at}: screen "${t.screen}" is already a tab.`);
        else { seen.add(t.screen); targets.add(t.screen); }
        if (!isStr(t.label)) errs.push(`${at} needs a label.`);
        if (t.icon != null && !(typeof t.icon === 'string' && t.icon.length > 0 && [...t.icon].length <= 8)) errs.push(`${at}: icon must be a short emoji or symbol.`);
      });
      if (tabs[0] && typeof tabs[0] === 'object' && tabs[0].screen !== spec.screens[0].id) errs.push(`The first tab must be the home screen "${spec.screens[0].id}".`);
    }
  }

  // 0.14.0 specs may hold 100 nodes per screen; older ones keep 60. Screen-level blocks inside containers count toward
  // the per-screen filter, search and calculator limits.
  const toolkitSpec = isToolkitSpec(spec);
  const nodeLimit = toolkitSpec ? MAX_NODES_PER_SCREEN_V2 : MAX_NODES_PER_SCREEN;
  const levelTypes = (blocks) => { const out = []; const go = (n) => { if (!n || typeof n !== 'object' || out.length > 999) return; out.push(n.type); if (isContainerType(n.type)) kidsOf(n).forEach(go); }; blocks.forEach(go); return out; };
  if (v2) {
    spec.screens.forEach((sc) => {
      if (!sc || typeof sc !== 'object') return;
      const label = sc.id ? `Screen "${sc.id}"` : 'Screen';
      if (!isStr(sc.title)) errs.push(`${label}: title is required.`);
      if (!Array.isArray(sc.blocks) || sc.blocks.length === 0) { errs.push(`${label}: blocks must list at least one block.`); return; }
      if (sc.blocks.length > MAX_BLOCKS_PER_SCREEN) errs.push(`${label}: at most ${MAX_BLOCKS_PER_SCREEN} blocks per screen.`);
      sc.blocks.forEach((b, i) => checkBlock(b, `${label}, block ${i + 1}`, sc.id));
      // 0.14.0: the header style, and the one node a "hero" header shows in its band.
      if (sc.header != null && !HEADERS.includes(sc.header)) errs.push(`${label}: header must be one of ${HEADERS.join(', ')}.`);
      if (sc.present != null) {
        if (!PRESENTS.includes(sc.present)) errs.push(`${label}: present must be one of ${PRESENTS.join(', ')}.`);
        else if (sc.present === 'sheet') {
          if (sc.id === spec.screens[0].id) errs.push(`${label}: the home screen can't be a sheet.`);
          if (Array.isArray(spec.tabs) && spec.tabs.some((t) => t && t.screen === sc.id)) errs.push(`${label}: a tab can't be a sheet.`);
          if (spec.needs.some((nd) => nd && nd.flow && nd.flow.screen === sc.id)) errs.push(`${label}: a flow's screen can't be a sheet.`);
          if (sc.header != null || sc.hero != null) errs.push(`${label}: a sheet draws its own title, so it takes no header or hero.`);
        }
      }
      if (sc.header === 'hero' && sc.hero == null) errs.push(`${label}: header "hero" needs a hero node (usually a number).`);
      if (sc.hero != null) {
        if (sc.header !== 'hero') errs.push(`${label}: hero needs "header": "hero".`);
        if (!sc.hero || typeof sc.hero !== 'object' || Array.isArray(sc.hero) || !isToolkitType(sc.hero.type)) errs.push(`${label}: hero must be an element or a container (usually a number), not "${sc.hero && typeof sc.hero === 'object' ? sc.hero.type : sc.hero}".`);
        else checkNode(sc.hero, `${label}, hero`, { screenId: sc.id, rows: [], tdepth: 0, level: 0 });
      }
      const heroNodes = sc.hero && typeof sc.hero === 'object' ? countNodes(sc.hero) : 0;
      if (sc.blocks.reduce((n, b) => n + countNodes(b), 0) + heroNodes > nodeLimit) errs.push(`${label}: at most ${nodeLimit} blocks and nested items per screen.`);
      const types = levelTypes(sc.blocks);
      if (types.filter((t) => t === 'filter').length > MAX_FILTERS_PER_SCREEN) errs.push(`${label}: at most ${MAX_FILTERS_PER_SCREEN} filter blocks per screen.`);
      if (types.filter((t) => t === 'search').length > MAX_FILTERS_PER_SCREEN) errs.push(`${label}: at most ${MAX_FILTERS_PER_SCREEN} search blocks per screen.`);
      if (types.filter((t) => t === 'calculator').length > CALC_MAX_PER_SCREEN) errs.push(`${label}: at most ${CALC_MAX_PER_SCREEN} calculator blocks per screen.`);
    });
    for (const id of screenIds) {
      if (id !== spec.screens[0].id && !targets.has(id)) errs.push(`Screen "${id}" can't be reached: add a button or form "then" that goes to it.`);
    }
  } else {
    spec.blocks.forEach((b, i) => checkBlock(b, `Block ${i + 1}`, 'home'));
    if (spec.blocks.reduce((n, b) => n + countNodes(b), 0) > nodeLimit) errs.push(`At most ${nodeLimit} blocks and nested items per screen.`);
    const types = levelTypes(spec.blocks);
    if (types.filter((t) => t === 'filter').length > MAX_FILTERS_PER_SCREEN) errs.push(`At most ${MAX_FILTERS_PER_SCREEN} filter blocks per screen.`);
    if (types.filter((t) => t === 'search').length > MAX_FILTERS_PER_SCREEN) errs.push(`At most ${MAX_FILTERS_PER_SCREEN} search blocks per screen.`);
    if (types.filter((t) => t === 'calculator').length > CALC_MAX_PER_SCREEN) errs.push(`At most ${CALC_MAX_PER_SCREEN} calculator blocks per screen.`);
  }
  if (spec.tools !== undefined) errs.push(...validateTools(spec, slots, v2 ? screenIds : new Set(['home'])));
  // 0.14.0 pieces need "minVersion": "0.14.0" or later, so an older OneBase says "needs a newer OneBase" instead of failing.
  if (!toolkitSpec) {
    const used = FEATURES_0_14.filter((f) => { try { return f.uses(spec); } catch { return false; } }).map((f) => f.name);
    if (used.length) errs.push(`This interface uses ${used.join(', ')}, which need OneBase ${MIN_VERSION_TOOLKIT}. Add "minVersion": "${MIN_VERSION_TOOLKIT}" to the spec.`);
  }
  // 0.15.0 pieces (time and weekday columns, matrix, board, calendar, heatmap, sparkline) need "minVersion": "0.15.0".
  if (!isDataSpec(spec)) {
    const used = FEATURES_0_15.filter((f) => { try { return f.uses(spec); } catch { return false; } }).map((f) => f.name);
    if (used.length) errs.push(`This interface uses ${used.join(', ')}, which need OneBase ${MIN_VERSION_DATA}. Add "minVersion": "${MIN_VERSION_DATA}" to the spec.`);
  }
  // 0.16.0 pieces (pager, start with copy, insight, open another app) need "minVersion": "0.16.0".
  if (!isPagerSpec(spec)) {
    const used = FEATURES_0_16.filter((f) => { try { return f.uses(spec); } catch { return false; } }).map((f) => f.name);
    if (used.length) errs.push(`This interface uses ${used.join(', ')}, which need OneBase ${MIN_VERSION_PAGER}. Add "minVersion": "${MIN_VERSION_PAGER}" to the spec.`);
  }
  return errs;
}

// ---------- agent tools (0.7.0): a compact, declarative list per spec ----------
// Each tool is data in the spec's own vocabulary, never code or JSON Schema. The app derives the JSON Schema it
// sends to the model at call time (js/tools.js). Nothing here runs: js/tools.js compiles each op to the renderer's
// parameterised SQL.
export const TOOL_OPS = ['query', 'aggregate', 'insert', 'update', 'delete', 'navigate'];
export const TOOL_OP_ACCESS = { query: 'read', aggregate: 'read', insert: 'write', update: 'write', delete: 'delete' };
export const MAX_TOOLS = 12;
export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const TOOL_DESC_MAX = 120;
export const TOOL_ROWS_MAX = 25;
export const TOOL_RETURNS_MAX = 6;
export const TOOL_PARAMS_MAX = 8;
export const TOOL_TEXT_MAX = 200; // longest text a tool param accepts (maxLength in the derived schema)
// The keys of the older template nodes (0.18.0): anything else is rejected with the allowed list (shared toolkit attributes
// such as when, open and width are always fine).
const NODE_KEYS = {
  collection: ['slot', 'scope', 'sort', 'where', 'range', 'limit', 'empty', 'layout', 'columns', 'groupBy', 'groupTemplate', 'template', 'title', 'reorder'],
  card: ['title', 'subtitle', 'value', 'badge', 'layout', 'children'],
  line: ['title', 'subtitle', 'value', 'children'],
  toggle: ['col', 'label'],
  stepper: ['col', 'step', 'min', 'max', 'label'],
  action: ['label', 'op', 'target', 'set', 'cols', 'copy', 'style', 'confirm'],
  timer: ['from', 'seconds', 'label', 'slot'],
  progress: ['label', 'value', 'goal', 'slot'],
};
// The keys of one stats item (0.18.0): an aggregate {label, agg, col} or a day calc {label, calc, of, col, where, unit}.
const STATS_AGG_ITEM_KEYS = ['label', 'agg', 'col'];
const STATS_CALC_ITEM_KEYS = ['label', 'calc', 'of', 'col', 'where', 'unit'];
const TOOL_KEYS = ['name', 'description', 'op', 'slot', 'scope', 'params', 'where', 'returns', 'sort', 'limit', 'rows', 'agg', 'col', 'range', 'set', 'screen'];
const TOOL_PARAM_KEYS = ['kind', 'options', 'min', 'max', 'whole', 'optional', 'label'];
const TOOL_PARAM_KINDS = KINDS_0_13.filter((k) => k !== 'ref'); // a ref is never a param: scope fills it
const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function validateTools(spec, slots, screenIds) {
  const errs = [];
  const tools = spec.tools;
  if (!Array.isArray(tools)) return ['tools must be a list.'];
  if (tools.length > MAX_TOOLS) errs.push(`At most ${MAX_TOOLS} tools are allowed.`);
  const names = new Set();
  tools.slice(0, MAX_TOOLS).forEach((t, i) => {
    const at = `Tool ${i + 1}`;
    if (!isPlainObj(t)) { errs.push(`${at} must be an object.`); return; }
    const extra = Object.keys(t).filter((k) => !TOOL_KEYS.includes(k));
    if (extra.length) errs.push(`${at}: unknown key${extra.length > 1 ? 's' : ''} ${extra.map((k) => `"${k}"`).join(', ')} (tools use the spec vocabulary, not JSON Schema).`);
    if (typeof t.name !== 'string' || !TOOL_NAME_RE.test(t.name)) errs.push(`${at}: name must be lower case letters, digits and _ (1 to 32, starting with a letter).`);
    else if (names.has(t.name)) errs.push(`${at}: duplicate tool name "${t.name}".`);
    else names.add(t.name);
    const label = typeof t.name === 'string' ? `Tool "${t.name}"` : at;
    if (typeof t.description !== 'string' || !t.description.trim()) errs.push(`${label}: description is required.`);
    else if ([...t.description].length > TOOL_DESC_MAX) errs.push(`${label}: description is longer than ${TOOL_DESC_MAX} characters.`);
    else if (/[\r\n]/.test(t.description) || /https?:|www\.|:\/\//i.test(t.description)) errs.push(`${label}: description must be one line with no links.`);
    if (!TOOL_OPS.includes(t.op)) { errs.push(`${label}: op must be one of ${TOOL_OPS.join(', ')}.`); return; }
    if (t.op === 'navigate') {
      if (typeof t.screen !== 'string' || !screenIds.has(t.screen)) errs.push(`${label}: screen "${t.screen}" is not a screen of this interface.`);
      for (const k of ['slot', 'params', 'where', 'returns', 'sort', 'limit', 'rows', 'agg', 'col', 'range', 'set', 'scope']) if (t[k] !== undefined) errs.push(`${label}: a navigate tool takes only name, description and screen.`);
      return;
    }
    if (t.screen !== undefined) errs.push(`${label}: screen only applies to a navigate tool.`);
    const sl = slots[t.slot];
    if (!sl) { errs.push(`${label}: slot "${t.slot}" is not a need of this interface.`); return; }
    const want = TOOL_OP_ACCESS[t.op];
    if (!accessCovers(sl.need.access, want)) errs.push(`${label}: op "${t.op}" needs ${want} access, but slot "${t.slot}" asks for ${sl.need.access}.`);
    const colOf = (k) => (typeof k === 'string' ? sl.cols[k] : undefined);

    // params: the existing column-kind objects, never JSON Schema
    const params = t.params === undefined ? {} : t.params;
    if (!isPlainObj(params)) errs.push(`${label}: params must be an object of name: {kind, ...}.`);
    else {
      const keys = Object.keys(params);
      if (keys.length > TOOL_PARAMS_MAX) errs.push(`${label}: at most ${TOOL_PARAMS_MAX} params.`);
      for (const k of keys) {
        const p = params[k];
        const pat = `${label}, param "${k}"`;
        if (!TOOL_NAME_RE.test(k)) errs.push(`${pat}: name must be lower case letters, digits and _.`);
        if (!isPlainObj(p)) { errs.push(`${pat} must be an object such as {"kind": "number"}.`); continue; }
        const bad = Object.keys(p).filter((x) => !TOOL_PARAM_KEYS.includes(x));
        if (bad.length) errs.push(`${pat}: unknown key${bad.length > 1 ? 's' : ''} ${bad.map((x) => `"${x}"`).join(', ')}.`);
        if (!TOOL_PARAM_KINDS.includes(p.kind)) errs.push(`${pat}: kind must be one of ${TOOL_PARAM_KINDS.join(', ')} (never ref).`);
        if (p.kind === 'choice') {
          const o = p.options;
          if (!Array.isArray(o) || o.length < CHOICE_MIN || o.length > CHOICE_MAX || !o.every((x) => typeof x === 'string' && x.trim() && [...x].length <= CHOICE_MAX_LEN) || new Set(o).size !== o.length) errs.push(`${pat}: a choice param needs ${CHOICE_MIN} to ${CHOICE_MAX} unique options of 1 to ${CHOICE_MAX_LEN} characters.`);
        } else if (p.options !== undefined) errs.push(`${pat}: options only apply to a choice param.`);
        for (const b of ['min', 'max']) if (p[b] !== undefined && !(typeof p[b] === 'number' && Number.isFinite(p[b]) && ['number', 'duration'].includes(p.kind))) errs.push(`${pat}: ${b} must be a number on a number or duration param.`);
        if (typeof p.min === 'number' && typeof p.max === 'number' && p.min > p.max) errs.push(`${pat}: min is above max.`);
        if (p.whole !== undefined && !(typeof p.whole === 'boolean' && p.kind === 'number')) errs.push(`${pat}: whole must be true or false on a number param.`);
        if (p.optional !== undefined && typeof p.optional !== 'boolean') errs.push(`${pat}: optional must be true or false.`);
        if (p.label !== undefined && !(typeof p.label === 'string' && p.label.length <= 40)) errs.push(`${pat}: label must be short text.`);
      }
    }
    const pnames = isPlainObj(params) ? params : {};

    // where: at most 3, WHERE_OPS, a param in place of a literal value (or a plain literal)
    if (t.where !== undefined) {
      if (!Array.isArray(t.where) || t.where.length > MAX_WHERE) errs.push(`${label}: where must list at most ${MAX_WHERE} conditions.`);
      else t.where.forEach((w, j) => {
        const wat = `${label}, where ${j + 1}`;
        if (!isPlainObj(w)) { errs.push(`${wat} must be an object.`); return; }
        const bad = Object.keys(w).filter((x) => !['col', 'op', 'param', 'value'].includes(x));
        if (bad.length) errs.push(`${wat}: unknown key ${bad.map((x) => `"${x}"`).join(', ')}.`);
        const c = colOf(w.col);
        if (!c) errs.push(`${wat}: "${w.col}" is not a column of slot "${t.slot}".`);
        if (!WHERE_OPS.includes(w.op)) errs.push(`${wat}: op must be one of ${WHERE_OPS.join(', ')}.`);
        const hasP = w.param !== undefined;
        const hasV = w.value !== undefined;
        if (hasP === hasV) errs.push(`${wat}: give either param or value.`);
        if (hasP && !pnames[w.param]) errs.push(`${wat}: param "${w.param}" is not in params.`);
        if (hasV && !['string', 'number', 'boolean'].includes(typeof w.value)) errs.push(`${wat}: value must be text, a number or true/false.`);
      });
    }
    const rangeCol = (r) => (typeof r === 'string' ? Object.values(sl.cols).find((c) => DATE_KINDS.includes(c.kind)) : colOf(r && r.col));
    if (t.range !== undefined) {
      const period = typeof t.range === 'string' ? t.range : isPlainObj(t.range) ? t.range.period : undefined;
      if (!PERIODS.includes(period)) errs.push(`${label}: range must be a period (${PERIODS.join(', ')}) or {col, period}.`);
      const rc = rangeCol(t.range);
      if (!rc || !DATE_KINDS.includes(rc.kind)) errs.push(`${label}: range needs a date or datetime column on slot "${t.slot}".`);
      if (!['query', 'aggregate'].includes(t.op)) errs.push(`${label}: range only applies to query and aggregate tools.`);
    }

    const only = (keys) => { for (const k of keys) if (t[k] !== undefined) errs.push(`${label}: ${k} does not apply to a ${t.op} tool.`); };
    if (t.op === 'query') {
      only(['agg', 'col', 'set', 'scope']);
      if (t.rows !== true) errs.push(`${label}: a query returns rows, so it needs "rows": true.`);
      if (!Array.isArray(t.returns) || !t.returns.length || t.returns.length > TOOL_RETURNS_MAX) errs.push(`${label}: returns must list 1 to ${TOOL_RETURNS_MAX} columns.`);
      else for (const k of t.returns) if (!colOf(k)) errs.push(`${label}: returns "${k}" is not a column of slot "${t.slot}".`);
      if (t.limit !== undefined && !(Number.isInteger(t.limit) && t.limit >= 1 && t.limit <= TOOL_ROWS_MAX)) errs.push(`${label}: limit must be a whole number from 1 to ${TOOL_ROWS_MAX}.`);
      if (t.sort !== undefined && !(isPlainObj(t.sort) && colOf(t.sort.col) && ['asc', 'desc'].includes(t.sort.dir || 'desc') && Object.keys(t.sort).every((k) => ['col', 'dir'].includes(k)))) errs.push(`${label}: sort needs a column of slot "${t.slot}" and dir asc or desc.`);
    } else if (t.op === 'aggregate') {
      only(['returns', 'sort', 'limit', 'set', 'scope']);
      if (t.rows !== undefined) errs.push(`${label}: an aggregate returns a number, not rows; remove rows.`);
      if (!AGGS.includes(t.agg)) errs.push(`${label}: agg must be one of ${AGGS.join(', ')}.`);
      else if (t.agg !== 'count') {
        const c = colOf(t.col);
        if (!c) errs.push(`${label}: col "${t.col}" is not a column of slot "${t.slot}".`);
        else if (['sum', 'avg'].includes(t.agg) && !isNumeric(c.kind)) errs.push(`${label}: ${t.agg} needs a number or duration column.`);
      } else if (t.col !== undefined && !colOf(t.col)) errs.push(`${label}: col "${t.col}" is not a column of slot "${t.slot}".`);
    } else if (t.op === 'insert') {
      only(['returns', 'sort', 'limit', 'agg', 'col', 'set', 'where']);
      if (t.rows !== undefined) errs.push(`${label}: rows only applies to a query tool.`);
      for (const k of Object.keys(pnames)) {
        const c = colOf(k);
        if (!c) errs.push(`${label}: param "${k}" must be a column of slot "${t.slot}" (insert params are the columns written).`);
        else if (c.kind === 'ref') errs.push(`${label}: param "${k}" is a ref column; scope fills it.`);
        else if (pnames[k] && pnames[k].kind !== c.kind) errs.push(`${label}: param "${k}" must have kind "${c.kind}" like its column.`);
      }
      if (!Object.keys(pnames).length) errs.push(`${label}: an insert needs at least one param.`);
      if (t.scope !== undefined) {
        if (t.scope !== 'open') errs.push(`${label}: scope must be "open" (the row of the flow in progress).`);
        else if (!Object.values(sl.cols).some((c) => c.kind === 'ref' && slots[c.to] && slots[c.to].need.flow)) errs.push(`${label}: scope "open" needs a ref column to a slot with a flow.`);
      }
    } else if (t.op === 'update' || t.op === 'delete') {
      only(['returns', 'sort', 'limit', 'agg', 'col', 'scope', 'range', ...(t.op === 'delete' ? ['set'] : [])]);
      if (t.rows !== undefined) errs.push(`${label}: rows only applies to a query tool.`);
      if (!Array.isArray(t.where) || !t.where.length) errs.push(`${label}: ${t.op} needs a where that picks the rows.`);
      if (t.op === 'update') {
        if (!Array.isArray(t.set) || !t.set.length || t.set.length > TOOL_RETURNS_MAX) errs.push(`${label}: set must list 1 to ${TOOL_RETURNS_MAX} columns to change.`);
        else for (const k of t.set) {
          const c = colOf(k);
          if (!c) errs.push(`${label}: set "${k}" is not a column of slot "${t.slot}".`);
          else if (c.kind === 'ref') errs.push(`${label}: set "${k}" is a ref column.`);
          else if (!pnames[k]) errs.push(`${label}: set "${k}" needs a param of the same name.`);
          else if (pnames[k].kind !== c.kind) errs.push(`${label}: param "${k}" must have kind "${c.kind}" like its column.`);
        }
      }
    }
  });
  return errs;
}

// Can this table satisfy a need? Maps each needed column to a real column:
// same name first, then any unused column of the right kind.
export function matchTable(need, table) {
  const cols = columns(table);
  const used = new Set();
  const map = {};
  let nameMatches = 0;
  for (const c of need.columns) {
    const hit = cols.find((t) => t.name.toLowerCase() === c.key.toLowerCase() && kindsFit(c.kind, t.kind));
    if (hit) { map[c.key] = hit.name; used.add(hit.name); nameMatches++; }
  }
  for (const c of need.columns) {
    if (map[c.key]) continue;
    const free = cols.filter((t) => !used.has(t.name) && kindsFit(c.kind, t.kind));
    const hit = free.find((t) => t.kind === c.kind) || free[0];
    if (!hit) return { ok: false, table, columns: map, nameMatches };
    map[c.key] = hit.name; used.add(hit.name);
  }
  return { ok: true, table, columns: map, nameMatches };
}

// All tables ranked for a need, plus the one to suggest (null means "create new").
export function candidates(need) {
  const all = userTables().map((t) => matchTable(need, t));
  const ok = all.filter((m) => m.ok).sort((a, b) => b.nameMatches - a.nameMatches);
  const slotHit = ok.find((m) => m.table.toLowerCase() === need.slot.toLowerCase());
  // Only suggest a table when it clearly is the one meant: same name as the slot,
  // or every needed column present by name. Otherwise suggest creating a new table.
  const best = slotHit || ok.find((m) => m.nameMatches === need.columns.length) || null;
  return { all, suggested: best ? best.table : null };
}

// After a spec changes, which needs are no longer covered by the current bindings?
export function reconcile(spec, bindings) {
  const next = {};
  const missing = [];
  const tables = userTables();
  for (const need of spec.needs) {
    const b = bindings[need.slot];
    if (!b || !tables.includes(b.table)) { missing.push(need.slot); continue; }
    if (!accessCovers(b.access, need.access)) { missing.push(need.slot); continue; }
    const m = matchTable(need, b.table);
    // Keep the user's existing column choices where they still apply.
    const cols = {};
    let ok = true;
    for (const c of need.columns) {
      cols[c.key] = (b.columns && b.columns[c.key]) || m.columns[c.key];
      if (!cols[c.key]) ok = false;
    }
    if (!ok) { missing.push(need.slot); continue; }
    next[need.slot] = { table: b.table, columns: cols, access: b.access };
  }
  return { bindings: next, missing };
}

export function accessLabel(access) {
  return access === 'delete' ? 'Read, write & delete' : access === 'write' ? 'Read & write' : 'Read only';
}
// The line under a need in the binding sheet.
export function accessLine(access) {
  if (access === 'delete') return 'Can add, change and delete rows';
  if (access === 'write') return 'It can read this table, add rows, and change them. It cannot delete rows.';
  return 'It can read this table. It cannot change it.';
}
