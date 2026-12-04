// The declarative interface spec: what is allowed in it, and how its data
// needs are matched against the user's tables.
import { columns, userTables, validIdent } from './db.js';
import { VERSION } from './version.js';

export const KINDS = ['date', 'datetime', 'number', 'text', 'ref', 'boolean'];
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

// ---- screens (shared contract: validator, renderer, app shell and agent all use these) ----
// A spec has either top-level `blocks` (v1: one screen) or `screens` (v2), never both.
// screens: [{ id, title, blocks }]; the first screen is home. 'back' is not a valid screen id.
// A block is addressed by a ref string "<screenId>.<index>", e.g. "home.0".
export function screensOf(spec) {
  if (spec && Array.isArray(spec.screens)) return spec.screens;
  return [{ id: 'home', title: (spec && spec.name) || '', blocks: (spec && spec.blocks) || [] }];
}
export const homeScreenId = (spec) => screensOf(spec)[0].id;
export const screenById = (spec, id) => screensOf(spec).find((s) => s.id === id) || null;
// Every block with its screen and ref, in order.
export function allBlocks(spec) {
  return screensOf(spec).flatMap((s) => (s.blocks || []).map((block, index) => ({ screen: s.id, index, ref: `${s.id}.${index}`, block })));
}
export function blockAt(spec, ref) {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\.(\d+)$/.exec(String(ref));
  if (!m) return null;
  const s = screenById(spec, m[1]);
  return (s && s.blocks && s.blocks[Number(m[2])]) || null;
}

// The bottom tab bar of a v2 spec: [{ screen, label, icon? }]. [] when there is none.
export function tabsOf(spec) {
  if (!spec || !Array.isArray(spec.screens) || !Array.isArray(spec.tabs)) return [];
  return spec.tabs.filter((t) => t && typeof t === 'object' && typeof t.screen === 'string' && screenById(spec, t.screen));
}

// ---- flows, refs and scope (slice 2) ----
export const needOf = (spec, slot) => (spec && Array.isArray(spec.needs) ? spec.needs.find((n) => n && n.slot === slot) : null) || null;
// Slots whose lists open the given screen for a tapped row.
export function rowSlotsOf(spec, screenId) {
  const out = [];
  for (const { block } of allBlocks(spec)) if (block && block.type === 'list' && block.open === screenId && !out.includes(block.slot)) out.push(block.slot);
  return out;
}
// What a scoped block follows. null when the scope can't be resolved.
//  { mode: 'open', ref, parent }   ref column of the block's slot -> parent slot (a flow slot): its open flow
//  { mode: 'row', ref, parent }    ref column -> the slot of the row this screen was opened for
//  { mode: 'row', same: true, parent }  the block's own slot is the row's slot: that one row
export function scopeOf(spec, b, screenId) {
  if (!b || !b.scope) return null;
  const need = needOf(spec, b.slot);
  if (!need || !Array.isArray(need.columns)) return null;
  const refs = need.columns.filter((c) => c && c.kind === 'ref' && c.to);
  if (b.scope === 'open') {
    const r = refs.find((c) => { const t = needOf(spec, c.to); return t && t.flow; });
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
  return want === 'ref' && have === 'number'; // a boolean fits only a boolean column
}

// Returns a list of problems. Empty list means the spec is safe to render.
export function validateSpec(spec) {
  const errs = [];
  const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['Spec must be a JSON object.'];
  if (!isStr(spec.name)) errs.push('name is required.');
  if (spec.minVersion != null) {
    if (!isVersion(spec.minVersion)) errs.push('minVersion must look like 0.4.0.');
    else if (compareVersions(spec.minVersion, VERSION) > 0) errs.push(`This interface needs OneBase ${spec.minVersion} or newer (this is ${VERSION}).`);
  }
  if (!Array.isArray(spec.needs) || spec.needs.length === 0) errs.push('needs must list at least one table slot.');
  const hasBlocks = spec.blocks !== undefined && spec.blocks !== null;
  const hasScreens = spec.screens !== undefined && spec.screens !== null;
  if (hasBlocks && hasScreens) errs.push('Use either blocks or screens, not both.');
  else if (hasScreens) {
    if (!Array.isArray(spec.screens) || spec.screens.length === 0) errs.push('screens must list at least one screen.');
    else if (spec.screens.length > MAX_SCREENS) errs.push(`At most ${MAX_SCREENS} screens are allowed.`);
  } else if (!Array.isArray(spec.blocks) || spec.blocks.length === 0) errs.push('blocks must list at least one block.');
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
      if (!KINDS.includes(c.kind)) errs.push(`Slot "${n.slot}", column "${c.key}": kind must be date, datetime, number, text, boolean or ref.`);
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
    if (typeof f.screen === 'string' && screenIds.has(f.screen)) targets.add(f.screen);
    else errs.push(`${at}.screen goes to unknown screen "${f.screen}".`);
  }
  const target = (at, what, to) => {
    if (to === 'back') return;
    if (!v2) { errs.push(`${at}: ${what} must be "back" in a single-screen interface.`); return; }
    if (typeof to === 'string' && screenIds.has(to)) { targets.add(to); return; }
    errs.push(`${at}: ${what} goes to unknown screen "${to}".`);
  };

  const checkBlock = (b, at, screenId) => {
    if (!b || !BLOCK_TYPES.includes(b.type)) { errs.push(`${at}: type must be one of ${BLOCK_TYPES.join(', ')}.`); return; }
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
          if (!canWrite(fs.need.access)) errs.push(`${at}: a button action needs write access on slot "${b.slot}".`);
        }
      } else target(at, 'button "to"', b.to);
      if (b.style != null && !BUTTON_STYLES.includes(b.style)) errs.push(`${at}: button style must be one of ${BUTTON_STYLES.join(', ')}.`);
      return;
    }
    const s = slots[b.slot];
    if (!s) { errs.push(`${at}: unknown slot "${b.slot}".`); return; }
    const col = (key, kinds, what) => {
      const c = s.cols[key];
      if (!c) { errs.push(`${at}: ${what} "${key}" is not a column of slot "${b.slot}".`); return null; }
      if (kinds && !kinds.includes(c.kind)) errs.push(`${at}: ${what} "${key}" must be ${kinds.join(' or ')}.`);
      return c;
    };
    if (b.scope != null && SCOPED_BLOCKS.includes(b.type)) {
      if (!SCOPES.includes(b.scope)) errs.push(`${at}: scope must be open or row.`);
      else if (!scopeOf(spec, b, screenId)) {
        errs.push(b.scope === 'open'
          ? `${at}: scope "open" needs a ref column in slot "${b.slot}" that points to a slot with a flow.`
          : `${at}: scope "row" needs a screen opened by a list (open), and slot "${b.slot}" must${b.type === 'form' ? ' have a ref column pointing to that list\'s slot' : ' be that list\'s slot or have a ref column pointing to it'}.`);
      }
    }
    if (b.type === 'filter') {
      const fc = col(b.col, ['text', 'date', 'datetime'], 'filter column');
      if (b.periods != null) {
        if (fc && !DATE_KINDS.includes(fc.kind)) errs.push(`${at}: periods only apply to a date or datetime filter column.`);
        else if (!Array.isArray(b.periods) || b.periods.length < 2 || b.periods.length > 5) errs.push(`${at}: periods must list 2 to 5 periods.`);
        else if (!b.periods.every((p) => FILTER_PERIODS.includes(p))) errs.push(`${at}: periods must be from ${FILTER_PERIODS.join(', ')}.`);
        else if (new Set(b.periods).size !== b.periods.length) errs.push(`${at}: periods must not repeat.`);
      }
      return;
    }
    if (b.where != null) {
      if (!Array.isArray(b.where) || b.where.length > MAX_WHERE) errs.push(`${at}: where must list up to ${MAX_WHERE} conditions.`);
      else {
        for (const w of b.where) {
          if (!w || typeof w !== 'object') { errs.push(`${at}: each where condition needs col, op and value.`); continue; }
          const wc = col(w.col, null, 'where column');
          if (!WHERE_OPS.includes(w.op)) errs.push(`${at}: where op must be one of ${WHERE_OPS.join(', ')}.`);
          const numVal = typeof w.value === 'number' && Number.isFinite(w.value);
          if (!numVal && typeof w.value !== 'string') errs.push(`${at}: where value must be a string or a number.`);
          if (!wc) continue;
          if (wc.kind === 'ref') errs.push(`${at}: where column "${w.col}" is a ref column.`);
          if (wc.kind === 'boolean') {
            if (!['eq', 'ne'].includes(w.op)) errs.push(`${at}: where op "${w.op}" doesn't apply to boolean column "${w.col}" (use eq or ne with 0 or 1).`);
            if (!(w.value === 0 || w.value === 1)) errs.push(`${at}: where value for boolean column "${w.col}" must be 0 or 1.`);
            continue;
          }
          if (['gt', 'gte', 'lt', 'lte'].includes(w.op) && wc.kind === 'text') errs.push(`${at}: where op "${w.op}" needs a number, date or datetime column.`);
          if (wc.kind === 'number' && !numVal && typeof w.value === 'string') errs.push(`${at}: where value for number column "${w.col}" must be a number.`);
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
    if (b.type === 'form') {
      if (!canWrite(s.need.access)) errs.push(`${at}: a form needs write access on slot "${b.slot}".`);
      if (b.then != null) target(at, 'form "then"', b.then);
      if (!Array.isArray(b.fields) || !b.fields.length) { errs.push(`${at}: form needs fields.`); return; }
      for (const f of b.fields) {
        if (!f) { errs.push(`${at}: empty field.`); continue; }
        const fc = col(f.col, null, 'field');
        if (fc && fc.kind === 'ref') errs.push(`${at}: field "${f.col}" is a ref column; it is filled in by scope, never typed.`);
        if (f.options && !Array.isArray(f.options)) errs.push(`${at}: options must be a list.`);
        if (f.optional != null && typeof f.optional !== 'boolean') errs.push(`${at}: field "optional" must be true or false.`);
      }
    }
    if (b.type === 'stats') {
      if (!Array.isArray(b.items) || !b.items.length) { errs.push(`${at}: stats needs items.`); return; }
      for (const it of b.items) {
        if (!it || !AGGS.includes(it.agg)) { errs.push(`${at}: agg must be one of ${AGGS.join(', ')}.`); continue; }
        if (it.agg !== 'count') col(it.col, ['number'], 'stat column');
      }
    }
    if (b.type === 'chart') {
      if (!['line', 'bar'].includes(b.kind)) errs.push(`${at}: chart kind must be line or bar.`);
      if (b.agg && !AGGS.includes(b.agg)) errs.push(`${at}: agg must be one of ${AGGS.join(', ')}.`);
      // The renderer plots y-less charts only as grouped counts; otherwise y is required.
      const yOptional = !!b.groupBy && b.agg === 'count';
      if (b.y) col(b.y, ['number'], 'y');
      else if (!yOptional) errs.push(`${at}: chart needs a y number column.`);
      const xc = col(b.x, ['date', 'datetime', 'text'], 'x');
      if (b.groupBy && !['value', 'month'].includes(b.groupBy)) errs.push(`${at}: groupBy must be "value" or "month".`);
      if (b.groupBy === 'month' && xc && !DATE_KINDS.includes(xc.kind)) errs.push(`${at}: groupBy month needs a date x column.`);
      if (b.groupBy && !b.agg) errs.push(`${at}: a grouped chart needs agg.`);
      if (xc && xc.kind === 'text' && !b.groupBy) errs.push(`${at}: a text x column needs groupBy "value".`);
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

  if (v2) {
    spec.screens.forEach((sc) => {
      if (!sc || typeof sc !== 'object') return;
      const label = sc.id ? `Screen "${sc.id}"` : 'Screen';
      if (!isStr(sc.title)) errs.push(`${label}: title is required.`);
      if (!Array.isArray(sc.blocks) || sc.blocks.length === 0) { errs.push(`${label}: blocks must list at least one block.`); return; }
      if (sc.blocks.length > MAX_BLOCKS_PER_SCREEN) errs.push(`${label}: at most ${MAX_BLOCKS_PER_SCREEN} blocks per screen.`);
      sc.blocks.forEach((b, i) => checkBlock(b, `${label}, block ${i + 1}`, sc.id));
      if (sc.blocks.filter((b) => b && b.type === 'filter').length > MAX_FILTERS_PER_SCREEN) errs.push(`${label}: at most ${MAX_FILTERS_PER_SCREEN} filter blocks per screen.`);
    });
    for (const id of screenIds) {
      if (id !== spec.screens[0].id && !targets.has(id)) errs.push(`Screen "${id}" can't be reached: add a button or form "then" that goes to it.`);
    }
  } else {
    spec.blocks.forEach((b, i) => checkBlock(b, `Block ${i + 1}`, 'home'));
    if (spec.blocks.filter((b) => b && b.type === 'filter').length > MAX_FILTERS_PER_SCREEN) errs.push(`At most ${MAX_FILTERS_PER_SCREEN} filter blocks per screen.`);
  }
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
