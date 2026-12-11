// Toolkit v2 (OneBase 0.14.0): the vocabulary and validation rules of the new containers, elements and value sources.
// Pure: no DOM, no database, no imports. js/spec.js calls checkToolkitNode from its checkNode and passes `tk`, the hooks
// into its own validator (child nodes, `when`, calcs, where/range, scope, screen targets), so the old rules and their
// messages stay in one place. The contract is docs/toolkit-v2-spec.md.

export const MIN_VERSION_TOOLKIT = '0.14.0';
export const MIN_VERSION_DATA = '0.15.0'; // matrix, board, calendar, heatmap, sparkline, time and weekday columns
export const MIN_VERSION_PAGER = '0.16.0'; // pager, start with copy, insight, open another app

// ---- vocabulary: names, never numbers (the renderer owns pixels, sizes and colours) ----
export const SPACE_STEPS = ['none', 'xs', 'sm', 'md', 'lg', 'xl'];
export const SPACE_PX = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 }; // before density scaling (roomy x1.15, compact x0.85)
export const TONES = ['default', 'muted', 'accent', 'good', 'warn', 'bad'];
export const ROLES = ['display', 'title', 'body', 'caption'];
export const SURFACES = ['plain', 'card', 'sunk', 'accent'];
export const ALIGNS = ['start', 'center', 'end', 'stretch'];
export const JUSTIFY = ['start', 'center', 'end', 'between'];
export const HEADERS = ['band', 'compact', 'hero', 'none'];
export const GRID_ASPECTS = ['square', 'wide', 'tall', 'auto'];
export const COLLECTION_LAYOUTS = ['stack', 'row', 'grid', 'scroller'];
export const NUMBER_FORMATS = ['number', 'currency', 'percent', 'whole', 'duration'];
export const NUMBER_SIZES = ['md', 'lg', 'xl'];
export const ICON_SIZES = ['sm', 'md', 'lg'];
export const RING_SIZES = ['sm', 'md', 'lg'];
export const SPACER_SIZES = ['sm', 'md', 'lg'];

export const CONTAINER_TYPES = ['stack', 'row', 'grid', 'section', 'scroller', 'pager'];
export const ELEMENT_TYPES = ['text', 'number', 'badge', 'icon', 'ring', 'divider', 'spacer', 'insight'];
// 0.15.0: data-shaped pieces. They read a whole slot (not the enclosing row), so a matrix, board or calendar never sits
// inside a template; a heatmap or sparkline may (with scope "parent"). They are not in CONTAINER_TYPES: they hold no children.
export const DATA_CONTAINER_TYPES = ['matrix', 'board', 'calendar'];
export const DATA_ELEMENT_TYPES = ['heatmap', 'sparkline', 'backlinks'];
export const DATA_TYPES = [...DATA_CONTAINER_TYPES, ...DATA_ELEMENT_TYPES];
export const TOOLKIT_TYPES = [...CONTAINER_TYPES, ...ELEMENT_TYPES, ...DATA_TYPES];
export const isToolkitType = (t) => TOOLKIT_TYPES.includes(t);
export const isContainerType = (t) => CONTAINER_TYPES.includes(t);

// ---- limits ----
export const ROW_MAX_CHILDREN = 4;
export const GRID_MIN_COLUMNS = 2;
export const GRID_MAX_COLUMNS = 4;
export const GRID_MAX_CHILDREN = 12;
export const CONTAINER_MAX_CHILDREN = 12; // stack, section, scroller
export const MAX_CONTAINER_DEPTH = 4; // containers nested in containers; each template level around them counts too
export const MAX_NODES_PER_SCREEN_V2 = 100; // specs with minVersion 0.14.0 or later (older specs keep 60)
export const WIDTH_MAX = 4;
export const SPAN_MAX = 4;
export const TEXT_MAX = 500;
export const LABEL_MAX = 40;
export const UNIT_MAX = 16; // 0.18.0 polish: was 8; the renderer cuts a long unit with an ellipsis
export const SECTION_TITLE_MAX = 60;
export const SECTION_SUBTITLE_MAX = 120;
export const BADGE_TEXT_MAX = 40;
export const EMOJI_MAX = 8; // code points
export const EMPTY_MAX = 120;
export const VALUE_TEXT_MAX = 80; // a literal string VALUE (like today's card text)
export const MATRIX_AXES = ['options', 'weekday', 'hour'];
export const MATRIX_MAX_COLS = 7; // x: seven weekdays, or up to 7 options or hours
export const MATRIX_MAX_ROWS = 12; // y
export const BOARD_MAX_OPTIONS = 8;
export const BOARD_MAX_ROWS = 50;
export const CALENDAR_VIEWS = ['month', 'week'];
export const CALENDAR_MARKS = ['dot', 'count', 'heat'];
export const HEATMAP_WEEKS = [4, 26];
export const HEATMAP_AGGS = ['count', 'sum', 'avg', 'max'];
export const SPARK_AGGS = ['count', 'sum', 'avg', 'min', 'max'];
export const SPARK_BUCKETS_LIST = ['day', 'week', 'month'];
export const DATA_SCOPES = ['open', 'row', 'parent'];
export const BACKLINKS_MAX = 20;
export const BACKLINKS_DEFAULT = 5;
// 0.16.0: pager (in-screen pages), insight (a local compare of two slots), start with copy, open another app.
export const PAGER_MIN_PAGES = 2;
export const PAGER_MAX_PAGES = 6;
export const PAGE_LABEL_MAX = 24;
export const INSIGHT_BUCKETS = ['day', 'week'];
export const INSIGHT_AGGS = ['sum', 'avg', 'count', 'max', 'min'];
export const INSIGHT_RANGE = [7, 365];
export const INSIGHT_MIN_PAIRS = 7; // fewer paired days or weeks: the card says how many more to log
export const COPY_MAX_ROWS = 50;
const SIDE_KEYS = ['of', 'date', 'col', 'agg', 'label'];
// The nodes inside a container, in drawing order. A pager's are its pages' children one after the other, so an address
// "home.0/3" is the fourth node of the pager whatever page it is on (the renderer cuts them back into pages).
export const kidsOf = (n) => (!n || typeof n !== 'object' ? [] : n.type === 'pager'
  ? (Array.isArray(n.pages) ? n.pages.flatMap((p) => (p && typeof p === 'object' && Array.isArray(p.children) ? p.children : [])) : [])
  : (Array.isArray(n.children) ? n.children : []));

// ---- value sources (VALUE): literal, "$row.col", today's calcs, table aggregates, trend ----
export const AGG_FNS = ['count', 'sum', 'avg', 'min', 'max', 'latest'];
export const TREND_AGGS = ['count', 'sum', 'avg', 'min', 'max'];
export const TREND_PERIODS = ['week', 'month'];
export const VALUE_SCOPES = ['open', 'row'];
const AGG_KEYS = ['agg', 'of', 'col', 'where', 'range', 'scope'];
const TREND_KEYS = ['calc', 'agg', 'of', 'col', 'period', 'date', 'where', 'label', 'unit'];
const DATE_KINDS = ['date', 'datetime'];
const numericKind = (k) => k === 'number' || k === 'duration';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// A table aggregate: {agg, of, ...} (no "calc" key). A trend: {calc: "trend", ...}.
export const isAggValue = (v) => isObj(v) && v.calc === undefined && v.agg !== undefined;
export const isTrendValue = (v) => isObj(v) && v.calc === 'trend';
// 0.15.0 derived values: {calc: ratio | left | next_due | days_left | projection, ...} (js/derived.js does the maths).
export const DERIVED_CALCS = ['ratio', 'left', 'next_due', 'days_left', 'ago', 'projection'];
// 0.18.0 "N days ago" for a row: {calc:"days_since","from":DATE} (or its short name "ago"). The older stats calc
// {calc:"days_since","of":slot,"col":dateCol} (days since the newest row of a table) keeps working: it has no "from".
export const isDerivedValue = (v) => isObj(v) && (DERIVED_CALCS.includes(v.calc) || (v.calc === 'days_since' && v.from !== undefined));
export const isToolkitValue = (v) => isAggValue(v) || isTrendValue(v) || isDerivedValue(v);

// The tokens inside a text ("Hello $row.name, it is $now"): $row.<col>, $now and $group. Anything else is plain text.
const TOKEN_RE = /\$(row\.[A-Za-z_][A-Za-z0-9_]*|now\b|group\b)/g;
export function textTokens(s) {
  return [...String(s).matchAll(TOKEN_RE)].map((m) => ({ token: m[0], col: m[1].startsWith('row.') ? m[1].slice(4) : null }));
}
// The trend's date column: `date` when given, else the first date or datetime column of the slot.
export function trendDateCol(v, columns) {
  if (typeof v.date === 'string') return v.date;
  const c = (columns || []).find((x) => x && DATE_KINDS.includes(x.kind));
  return c ? c.key : null;
}

const enclosingRow = (env, tk) => (env.rows && env.rows.length ? tk.slots[env.rows[env.rows.length - 1]] || null : null);
const listOf = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}` : a.join(''));
const shortText = (v, max) => typeof v === 'string' && v.trim().length > 0 && [...v].length <= max;

// Tokens in a text: each $row.col names a non-ref column of the enclosing row; $group needs a groupTemplate.
function checkTokens(s, at, what, env, tk) {
  const errs = [];
  for (const { token, col } of textTokens(s)) {
    if (token === '$now') continue;
    if (token === '$group') { if (!env.group) errs.push(`${at}: ${what} "${token}" only works inside a groupTemplate.`); continue; }
    const rs = enclosingRow(env, tk);
    if (!rs) { errs.push(`${at}: ${what} "${token}" needs a row: put it inside a collection template.`); continue; }
    const c = rs.cols[col];
    if (!c) errs.push(`${at}: ${what} "${token}": "${col}" is not a column of slot "${rs.need.slot}".`);
    else if (c.kind === 'ref') errs.push(`${at}: ${what} "${token}" is a ref column; show a text or number column instead.`);
  }
  return errs;
}

// A table aggregate {agg, of, col?, where?, range?, scope?}: one SQL query over the slot (scope, where and range as
// on a stats block).
function checkAgg(v, env, tk, w) {
  const errs = [];
  const extra = Object.keys(v).filter((k) => !AGG_KEYS.includes(k));
  if (extra.length) errs.push(`${w}: ${extra.map((k) => `"${k}"`).join(', ')} ${extra.length > 1 ? 'are' : 'is'} not part of a table aggregate (it takes ${AGG_KEYS.join(', ')}).`);
  if (!AGG_FNS.includes(v.agg)) { errs.push(`${w}: agg must be one of ${AGG_FNS.join(', ')}.`); return errs; }
  const os = typeof v.of === 'string' ? tk.slots[v.of] : null;
  if (!os) { errs.push(`${w}: "of" must name a slot of this interface (got "${v.of}").`); return errs; }
  const c = v.col == null ? null : os.cols[v.col];
  if (v.col != null && !c) errs.push(`${w}: col "${v.col}" is not a column of slot "${v.of}".`);
  else if (v.agg === 'count') { /* col is optional and only checked to exist */ }
  else if (v.col == null) errs.push(`${w}: ${v.agg} needs "col", a ${v.agg === 'latest' ? '' : 'number '}column of slot "${v.of}".`);
  else if (v.agg === 'latest') { if (c.kind === 'ref') errs.push(`${w}: "latest" can't read ref column "${v.col}".`); }
  else if (['min', 'max'].includes(v.agg)) { if (!numericKind(c.kind) && !DATE_KINDS.includes(c.kind)) errs.push(`${w}: ${v.agg} needs a number, duration or date column, "${v.col}" is ${c.kind}.`); }
  else if (!numericKind(c.kind)) errs.push(`${w}: ${v.agg} needs a number or duration column, "${v.col}" is ${c.kind}.`);
  errs.push(...tk.checkWhereRange({ where: v.where, range: v.range }, w, v.of));
  if (v.scope != null) {
    if (!VALUE_SCOPES.includes(v.scope)) errs.push(`${w}: scope must be open or row.`);
    else { const e = tk.scopeError(v.of, v.scope, env); if (e) errs.push(`${w}: ${e}`); }
  }
  return errs;
}

// {calc: "trend", agg, of, col?, period: week|month, date?, where?}: the change, in percent, of this period's agg
// against the previous period's. `date` (the column periods are counted on) defaults to the slot's first date column.
function checkTrend(v, env, tk, w) {
  const errs = [];
  if (v.range !== undefined) errs.push(`${w}: a trend compares this period with the last one by itself; remove range.`);
  const extra = Object.keys(v).filter((k) => !TREND_KEYS.includes(k) && k !== 'range');
  if (extra.length) errs.push(`${w}: ${extra.map((k) => `"${k}"`).join(', ')} ${extra.length > 1 ? 'are' : 'is'} not part of a trend (it takes agg, of, col, period, date, where).`);
  if (!TREND_AGGS.includes(v.agg)) errs.push(`${w}: trend agg must be one of ${TREND_AGGS.join(', ')}.`);
  if (!TREND_PERIODS.includes(v.period)) errs.push(`${w}: trend period must be week or month.`);
  if (v.label != null && !shortText(v.label, 16)) errs.push(`${w}: label must be text of 1 to 16 characters.`);
  if (v.unit != null && !shortText(v.unit, UNIT_MAX)) errs.push(`${w}: unit must be text of 1 to ${UNIT_MAX} characters.`);
  const os = typeof v.of === 'string' ? tk.slots[v.of] : null;
  if (!os) { errs.push(`${w}: "of" must name a slot of this interface (got "${v.of}").`); return errs; }
  if (TREND_AGGS.includes(v.agg) && v.agg !== 'count') {
    const c = v.col == null ? null : os.cols[v.col];
    if (v.col == null) errs.push(`${w}: trend ${v.agg} needs "col", a number column of slot "${v.of}".`);
    else if (!c) errs.push(`${w}: col "${v.col}" is not a column of slot "${v.of}".`);
    else if (!numericKind(c.kind)) errs.push(`${w}: trend ${v.agg} needs a number or duration column, "${v.col}" is ${c.kind}.`);
  } else if (v.col != null && !os.cols[v.col]) errs.push(`${w}: col "${v.col}" is not a column of slot "${v.of}".`);
  const dk = trendDateCol(v, os.need.columns);
  if (dk === null) errs.push(`${w}: slot "${v.of}" has no date or datetime column to count periods on (add one, or name it with "date").`);
  else if (!os.cols[dk]) errs.push(`${w}: date "${dk}" is not a column of slot "${v.of}".`);
  else if (!DATE_KINDS.includes(os.cols[dk].kind)) errs.push(`${w}: date "${dk}" must be a date or datetime column.`);
  errs.push(...tk.checkWhereRange({ where: v.where }, w, v.of));
  return errs;
}

// 0.15.0 derived values. ratio {a, b}; left {limit, used}; next_due {from, every} (the enclosing row's date and interval
// columns: a date); days_left {to} (whole days until a date, negative when overdue); projection {of, x, y, goal, by}.
const DERIVED_KEYS = {
  ratio: ['calc', 'a', 'b', 'label', 'unit'],
  left: ['calc', 'limit', 'used', 'label', 'unit'],
  next_due: ['calc', 'from', 'every', 'label', 'unit'],
  days_left: ['calc', 'to', 'label', 'unit'],
  days_since: ['calc', 'from', 'label', 'unit'],
  ago: ['calc', 'from', 'label', 'unit'], // 0.18.0: "ago" is another name for days_since
  projection: ['calc', 'of', 'x', 'y', 'goal', 'by', 'where', 'label', 'unit'],
};
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}/;
// A value that must be a date: a "2026-12-25" literal, a "$row.col" date column, a calc that gives a date (next_due) or a
// table aggregate (max, min or latest of a date column).
export function checkDateValue(v, env, tk, at, what) {
  const w = `${at}: ${what}`;
  if (v === null || v === undefined) return [`${w} is required (a date like "2026-12-25", a "$row.column" date column or next_due).`];
  if (typeof v === 'string' && !/^\$[A-Za-z]/.test(v)) return DATE_TEXT.test(v) ? [] : [`${w} must be a date like "2026-12-25".`];
  if (typeof v === 'string') {
    const errs = checkValue(v, env, tk, at, what);
    const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
    const rs = enclosingRow(env, tk);
    const c = m && rs ? rs.cols[m[1]] : null;
    if (!errs.length && v !== '$now' && c && !DATE_KINDS.includes(c.kind)) errs.push(`${w} "${v}" must be a date or datetime column, "${m[1]}" is ${c.kind}.`);
    return errs;
  }
  if (typeof v === 'number') return [`${w} must be a date, not a number.`];
  return checkValue(v, env, tk, at, what);
}
function checkDerived(v, env, tk, at, what, o) {
  const w = `${at}: ${what} ${v.calc}`;
  const errs = [];
  const extra = Object.keys(v).filter((k) => !DERIVED_KEYS[v.calc].includes(k));
  if (extra.length) errs.push(`${w}: ${extra.map((k) => `"${k}"`).join(', ')} ${extra.length > 1 ? 'are' : 'is'} not part of ${v.calc} (it takes ${DERIVED_KEYS[v.calc].slice(1, -2).join(', ')}).`);
  if (v.label != null && !shortText(v.label, 16)) errs.push(`${w}: label must be text of 1 to 16 characters.`);
  if (v.unit != null && !shortText(v.unit, UNIT_MAX)) errs.push(`${w}: unit must be text of 1 to ${UNIT_MAX} characters.`);
  if (v.calc === 'ratio') {
    errs.push(...checkValue(v.a, env, tk, at, `${what} ratio a`, { numeric: true }), ...checkValue(v.b, env, tk, at, `${what} ratio b`, { numeric: true }));
  } else if (v.calc === 'left') {
    errs.push(...checkValue(v.limit, env, tk, at, `${what} left limit`, { numeric: true }), ...checkValue(v.used, env, tk, at, `${what} left used`, { numeric: true }));
  } else if (v.calc === 'next_due') {
    if (o.numeric) errs.push(`${w} is a date, not a number: use days_left of it for a count of days.`);
    const rs = enclosingRow(env, tk);
    if (!rs) errs.push(`${w} needs a row: put it inside a collection template.`);
    else {
      const f = typeof v.from === 'string' ? rs.cols[v.from] : null;
      const e = typeof v.every === 'string' ? rs.cols[v.every] : null;
      if (!f) errs.push(`${w}: from "${v.from}" is not a column of slot "${rs.need.slot}".`);
      else if (!DATE_KINDS.includes(f.kind)) errs.push(`${w}: from must be a date or datetime column (when it was last done), "${v.from}" is ${f.kind}.`);
      if (!e) errs.push(`${w}: every "${v.every}" is not a column of slot "${rs.need.slot}".`);
      else if (!numericKind(e.kind)) errs.push(`${w}: every must be a number column (days between), "${v.every}" is ${e.kind}.`);
    }
  } else if (v.calc === 'days_left') {
    errs.push(...checkDateValue(v.to, env, tk, at, `${what} days_left to`));
  } else if (v.calc === 'days_since' || v.calc === 'ago') {
    errs.push(...checkDateValue(v.from, env, tk, at, `${what} ${v.calc} from`)); // "N days ago": from is a date, "$row.applied_on" for example
  } else {
    const os = typeof v.of === 'string' ? tk.slots[v.of] : null;
    if (!os) errs.push(`${w}: "of" must name a slot of this interface (got "${v.of}").`);
    else {
      const x = typeof v.x === 'string' ? os.cols[v.x] : null;
      const y = typeof v.y === 'string' ? os.cols[v.y] : null;
      if (!x) errs.push(`${w}: x "${v.x}" is not a column of slot "${v.of}".`);
      else if (!DATE_KINDS.includes(x.kind)) errs.push(`${w}: x must be a date or datetime column, "${v.x}" is ${x.kind}.`);
      if (!y) errs.push(`${w}: y "${v.y}" is not a column of slot "${v.of}".`);
      else if (!numericKind(y.kind)) errs.push(`${w}: y must be a number or duration column, "${v.y}" is ${y.kind}.`);
      errs.push(...tk.checkWhereRange({ where: v.where }, w, v.of));
    }
    errs.push(...checkValue(v.goal, env, tk, at, `${what} projection goal`, { numeric: true }));
    errs.push(...checkDateValue(v.by, env, tk, at, `${what} projection by`));
  }
  return errs;
}

// One VALUE. o.numeric: it must be a figure (number, ring). Returns error strings.
export function checkValue(v, env, tk, at, what, o = {}) {
  const w = `${at}: ${what}`;
  const figure = 'a number, a "$row.column" token, a calc or a table aggregate';
  if (v === null || v === undefined) return [`${w} is required (${figure}).`];
  if (typeof v === 'number') return Number.isFinite(v) ? [] : [`${w} must be a finite number.`];
  if (typeof v === 'string') {
    if (!/^\$[A-Za-z]/.test(v)) {
      if (o.numeric) return [`${w} must be ${figure}, not text.`];
      return [...v].length <= VALUE_TEXT_MAX ? [] : [`${w} is too long (${VALUE_TEXT_MAX} characters at most).`];
    }
    if (v === '$now') return o.numeric ? [`${w} "$now" is a date, not a number.`] : [];
    const m = /^\$row\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(v);
    if (!m) return [`${w} "${v}" isn't a known token (use $row.column).`];
    const rs = enclosingRow(env, tk);
    if (!rs) return [`${w} "${v}" needs a row: put it inside a collection template.`];
    const c = rs.cols[m[1]];
    if (!c) return [`${w} "${v}": "${m[1]}" is not a column of slot "${rs.need.slot}".`];
    if (c.kind === 'ref') return [`${w} "${v}" is a ref column; show a text or number column instead.`];
    if (o.numeric && !numericKind(c.kind)) return [`${w} "${v}" must be a number or duration column, "${m[1]}" is ${c.kind}.`];
    return [];
  }
  if (isTrendValue(v)) return checkTrend(v, env, tk, `${w} trend`);
  if (isDerivedValue(v)) return checkDerived(v, env, tk, at, what, o);
  if (isAggValue(v)) return checkAgg(v, env, tk, `${w} aggregate`);
  if (isObj(v) && v.calc !== undefined) return tk.checkCalc(v, what, at, env);
  return [`${w} must be ${figure}.`];
}

// ---- nodes ----
export const SHARED_ATTRS = ['gap', 'pad', 'surface', 'tone', 'align', 'width', 'span', 'when', 'open'];
const TYPE_KEYS = {
  stack: ['children', 'empty'],
  row: ['children', 'wrap', 'justify', 'empty'],
  grid: ['children', 'columns', 'aspect', 'empty'],
  section: ['children', 'title', 'subtitle', 'action', 'collapsible', 'empty'],
  scroller: ['children', 'empty'],
  pager: ['pages'],
  insight: ['a', 'b', 'bucket', 'lag', 'range', 'title', 'empty'],
  text: ['text', 'role'],
  number: ['value', 'label', 'unit', 'format', 'size', 'trend', 'better'],
  badge: ['text', 'value'],
  icon: ['emoji', 'size'],
  ring: ['value', 'goal', 'label', 'unit', 'size', 'center'],
  divider: [],
  spacer: ['size'],
  matrix: ['slot', 'x', 'y', 'cell', 'add', 'today', 'nav', 'where', 'empty'],
  board: ['slot', 'col', 'template', 'move', 'sort', 'where', 'limit', 'empty'],
  calendar: ['slot', 'col', 'view', 'mark', 'template', 'nav', 'add', 'where', 'empty'],
  heatmap: ['of', 'col', 'weeks', 'value', 'where', 'scope'],
  backlinks: ['of', 'ref', 'template', 'limit', 'empty', 'where'],
  sparkline: ['of', 'x', 'y', 'agg', 'bucket', 'range', 'where', 'scope', 'empty'],
};
const MAX_CHILDREN = { stack: CONTAINER_MAX_CHILDREN, row: ROW_MAX_CHILDREN, grid: GRID_MAX_CHILDREN, section: CONTAINER_MAX_CHILDREN, scroller: CONTAINER_MAX_CHILDREN, pager: CONTAINER_MAX_CHILDREN };
// What a container may hold inside a template (card children, line, plus every toolkit node). At screen level it holds
// any screen block too; spec.js checks those with its block rules.
export const TEMPLATE_CHILD_TYPES = ['collection', 'card', 'line', 'toggle', 'stepper', 'action', 'timer', 'progress', ...CONTAINER_TYPES, ...ELEMENT_TYPES, ...DATA_ELEMENT_TYPES];

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const oneOf = (errs, at, name, v, list) => { if (v != null && !list.includes(v)) errs.push(`${at}: ${name} must be one of ${list.join(', ')}.`); };
const optText = (errs, at, name, v, max) => { if (v != null && !shortText(v, max)) errs.push(`${at}: ${name} must be text of 1 to ${max} characters.`); };

// width (a child of a row) and span (a child of a grid), checked by the container on every child, old blocks included.
function checkPlacement(c, cat, parent, columns) {
  const errs = [];
  if (!isObj(c)) return errs;
  if (parent === 'row' && c.width != null && c.width !== 'fit' && !isInt(c.width, 1, WIDTH_MAX)) errs.push(`${cat}: width must be "fit" or a whole number from 1 to ${WIDTH_MAX}.`);
  if (parent === 'grid' && c.span != null) {
    if (!isInt(c.span, 1, SPAN_MAX)) errs.push(`${cat}: span must be a whole number from 1 to ${SPAN_MAX}.`);
    else if (isInt(columns, GRID_MIN_COLUMNS, GRID_MAX_COLUMNS) && c.span > columns) errs.push(`${cat}: span ${c.span} is wider than the grid's ${columns} columns.`);
  }
  return errs;
}

// env (from spec.js checkNode): { screenId, rows: [enclosing row slots], tdepth, level, group?, cdepth?, parent? }.
// tk: { slots, checkChild(node, at, env) -> errs, checkWhen(when, at, env) -> errs, checkCalc(calc, what, at, env) -> errs,
//       checkWhereRange({where, range}, at, slot) -> errs, scopeError(slot, scope, env) -> message | null,
//       openTarget(screenId, at) -> errs }
export function checkToolkitNode(n, at, env, tk) {
  const errs = [];
  const t = n.type;
  const allowed = ['type', ...SHARED_ATTRS, ...(TYPE_KEYS[t] || [])];
  for (const k of Object.keys(n)) if (!allowed.includes(k)) errs.push(`${at}: a ${t} has no "${k}".`);
  // shared attributes
  oneOf(errs, at, 'gap', n.gap, SPACE_STEPS);
  oneOf(errs, at, 'pad', n.pad, SPACE_STEPS);
  oneOf(errs, at, 'surface', n.surface, SURFACES);
  oneOf(errs, at, 'tone', n.tone, TONES);
  oneOf(errs, at, 'align', n.align, ALIGNS);
  if (n.width != null && env.parent !== 'row') errs.push(`${at}: width only applies to a child of a row.`);
  if (n.span != null && env.parent !== 'grid') errs.push(`${at}: span only applies to a child of a grid.`);
  errs.push(...tk.checkWhen(n.when, at, env));
  if (n.open != null) errs.push(...(isObj(n.open) ? checkOpenApp(n.open, at, tk) : tk.openTarget(n.open, at)));

  if (DATA_TYPES.includes(t)) { errs.push(...checkDataNode(n, at, env, tk)); return errs; }

  if (isContainerType(t)) {
    const cdepth = (env.cdepth || 0) + 1; // containers on the path, this one included
    const depth = cdepth + (env.tdepth || 0);
    if (depth > MAX_CONTAINER_DEPTH) { errs.push(`${at}: containers are nested more than ${MAX_CONTAINER_DEPTH} levels deep (each template around them counts as a level).`); return errs; }
    const max = MAX_CHILDREN[t];
    if (t === 'pager') return [...errs, ...checkPager(n, at, env, tk, cdepth)];
    if (t === 'grid' && !isInt(n.columns, GRID_MIN_COLUMNS, GRID_MAX_COLUMNS)) errs.push(`${at}: a grid needs columns: ${GRID_MIN_COLUMNS}, 3 or ${GRID_MAX_COLUMNS}.`);
    if (t === 'grid') oneOf(errs, at, 'aspect', n.aspect, GRID_ASPECTS);
    if (t === 'row') {
      if (n.wrap != null && typeof n.wrap !== 'boolean') errs.push(`${at}: wrap must be true or false.`);
      oneOf(errs, at, 'justify', n.justify, JUSTIFY);
    }
    if (t === 'section') {
      if (!shortText(n.title, SECTION_TITLE_MAX)) errs.push(`${at}: a section needs a title (1 to ${SECTION_TITLE_MAX} characters).`);
      optText(errs, at, 'subtitle', n.subtitle, SECTION_SUBTITLE_MAX);
      if (n.collapsible != null && typeof n.collapsible !== 'boolean') errs.push(`${at}: collapsible must be true or false.`);
      if (n.action != null) {
        if (!isObj(n.action) || !['button', 'action'].includes(n.action.type)) errs.push(`${at}: a section action must be a button or an action.`);
        else errs.push(...tk.checkChild(n.action, `${at} › action`, { ...env, cdepth, parent: null, level: env.level + 1 }));
      }
    }
    optText(errs, at, 'empty', n.empty, EMPTY_MAX);
    if (!Array.isArray(n.children) || n.children.length === 0) { errs.push(`${at}: a ${t} needs children: a list of 1 to ${max} nodes.`); return errs; }
    if (n.children.length > max) errs.push(t === 'row' ? `${at}: a row holds at most ${max} children (use a grid, or a stack of rows, for more).` : `${at}: a ${t} holds at most ${max} children.`);
    const inTemplate = (env.rows && env.rows.length > 0) || (env.tdepth || 0) > 0;
    n.children.forEach((c, i) => {
      const cat = `${at} › child ${i + 1}`;
      if (inTemplate && isObj(c) && DATA_CONTAINER_TYPES.includes(c.type)) { errs.push(`${cat}: a ${c.type} draws a whole table, so it can't sit inside a collection template or card. Put it on the screen, in a stack, section or grid.`); return; }
      if (inTemplate && isObj(c) && !TEMPLATE_CHILD_TYPES.includes(c.type)) { errs.push(`${cat}: inside a template a ${t} can hold ${listOf(TEMPLATE_CHILD_TYPES)}, not "${c.type}".`); return; }
      errs.push(...checkPlacement(c, cat, t, n.columns));
      errs.push(...tk.checkChild(c, cat, { ...env, cdepth, parent: t, level: env.level + 1 }));
    });
    return errs;
  }

  if (t === 'insight') { errs.push(...checkInsight(n, at, tk)); return errs; }
  if (t === 'text') {
    if (!shortText(n.text, TEXT_MAX)) errs.push(`${at}: a text needs "text" (1 to ${TEXT_MAX} characters).`);
    else errs.push(...checkTokens(n.text, at, 'text', env, tk));
    oneOf(errs, at, 'role', n.role, ROLES);
    return errs;
  }
  if (t === 'number') {
    if (n.value == null) errs.push(`${at}: a number needs a value (a number, a "$row.column" token, a calc or a table aggregate).`);
    else errs.push(...checkValue(n.value, env, tk, at, 'value', { numeric: true }));
    if (n.trend != null) errs.push(...checkValue(n.trend, env, tk, at, 'trend', { numeric: true }));
    optText(errs, at, 'label', n.label, LABEL_MAX);
    optText(errs, at, 'unit', n.unit, UNIT_MAX);
    oneOf(errs, at, 'format', n.format, NUMBER_FORMATS);
    oneOf(errs, at, 'size', n.size, NUMBER_SIZES);
    oneOf(errs, at, 'better', n.better, ['up', 'down']);
    return errs;
  }
  if (t === 'badge') {
    if ((n.text == null) === (n.value == null)) errs.push(`${at}: a badge needs either "text" or "value".`);
    else if (n.text != null) {
      if (!shortText(n.text, BADGE_TEXT_MAX)) errs.push(`${at}: badge text must be 1 to ${BADGE_TEXT_MAX} characters.`);
      else errs.push(...checkTokens(n.text, at, 'text', env, tk));
    } else errs.push(...checkValue(n.value, env, tk, at, 'value'));
    return errs;
  }
  if (t === 'icon') {
    if (!(typeof n.emoji === 'string' && n.emoji.trim().length > 0 && [...n.emoji].length <= EMOJI_MAX)) errs.push(`${at}: an icon needs "emoji": one emoji or a short symbol.`);
    oneOf(errs, at, 'size', n.size, ICON_SIZES);
    return errs;
  }
  if (t === 'ring') {
    if (n.value == null) errs.push(`${at}: a ring needs a value (a number, a "$row.column" token, a calc or a table aggregate).`);
    else errs.push(...checkValue(n.value, env, tk, at, 'value', { numeric: true }));
    if (n.goal != null) {
      if (typeof n.goal === 'number') { if (!(Number.isFinite(n.goal) && n.goal > 0)) errs.push(`${at}: ring goal must be a number above 0.`); }
      else errs.push(...checkValue(n.goal, env, tk, at, 'goal', { numeric: true }));
    }
    // 0.18.0: center, a figure shown in the middle instead of the value (a ring set shows what is left there).
    if (n.center != null) errs.push(...checkValue(n.center, env, tk, at, 'center', { numeric: true }));
    optText(errs, at, 'label', n.label, LABEL_MAX);
    optText(errs, at, 'unit', n.unit, UNIT_MAX);
    oneOf(errs, at, 'size', n.size, RING_SIZES);
    return errs;
  }
  if (t === 'spacer') { oneOf(errs, at, 'size', n.size, SPACER_SIZES); return errs; }
  return errs; // divider: shared attributes only
}

// open: {app: slot}: opens the installed app that writes the table bound to this interface's slot (js/open-app.js picks it).
function checkOpenApp(o, at, tk) {
  const extra = Object.keys(o).filter((k) => k !== 'app');
  if (extra.length) return [`${at}: open has no ${extra.map((k) => `"${k}"`).join(', ')} (to open another app use {"app": slot}).`];
  if (typeof o.app !== 'string' || !tk.slots[o.app]) return [`${at}: open {"app": "${o.app}"} must name a slot of this interface: the app that fills that table is the one that opens.`];
  return [];
}

// pager: {pages: [{label, children: [nodes]}]}, 2 to 6 pages that scroll sideways inside the screen, with dots.
function checkPager(n, at, env, tk, cdepth) {
  const errs = [];
  if (!Array.isArray(n.pages) || n.pages.length < PAGER_MIN_PAGES || n.pages.length > PAGER_MAX_PAGES) return [`${at}: a pager needs pages: a list of ${PAGER_MIN_PAGES} to ${PAGER_MAX_PAGES} pages, each {"label": text, "children": [nodes]} (use a stack for a single page).`];
  const inTemplate = (env.rows && env.rows.length > 0) || (env.tdepth || 0) > 0;
  n.pages.forEach((p, pi) => {
    const pat = `${at} › page ${pi + 1}`;
    if (!isObj(p)) { errs.push(`${pat}: a page must be {"label": text, "children": [nodes]}.`); return; }
    for (const k of Object.keys(p)) if (!['label', 'children'].includes(k)) errs.push(`${pat}: a page has no "${k}" (it takes label and children).`);
    if (!shortText(p.label, PAGE_LABEL_MAX)) errs.push(`${pat}: a page needs a label (1 to ${PAGE_LABEL_MAX} characters): it names the dot for screen readers.`);
    if (!Array.isArray(p.children) || p.children.length === 0 || p.children.length > CONTAINER_MAX_CHILDREN) { errs.push(`${pat}: a page needs children: a list of 1 to ${CONTAINER_MAX_CHILDREN} nodes.`); return; }
    p.children.forEach((c, i) => {
      const cat = `${pat} › child ${i + 1}`;
      if (inTemplate && isObj(c) && DATA_CONTAINER_TYPES.includes(c.type)) { errs.push(`${cat}: a ${c.type} draws a whole table, so it can't sit inside a collection template or card. Put it on the screen, in a stack, section or grid.`); return; }
      if (inTemplate && isObj(c) && !TEMPLATE_CHILD_TYPES.includes(c.type)) { errs.push(`${cat}: inside a template a pager can hold ${listOf(TEMPLATE_CHILD_TYPES)}, not "${c.type}".`); return; }
      errs.push(...tk.checkChild(c, cat, { ...env, cdepth, parent: 'pager', level: env.level + 1 }));
    });
  });
  return errs;
}

// insight: a sentence computed on the device from two slots over time ("on days you slept more, you trained harder").
// {a: {of, date, col?, agg?, label?}, b: {...}, bucket?: day|week, lag?: 0|1, range?: 7-365 days, title?}.
function checkInsight(n, at, tk) {
  const errs = [];
  const sides = {};
  for (const which of ['a', 'b']) {
    const s = n[which];
    const w = `${at}: insight ${which}`;
    if (!isObj(s)) { errs.push(`${w} must be {"of": slot, "date": dateColumn, "col": numberColumn, "agg": "avg"}.`); continue; }
    const extra = Object.keys(s).filter((k) => !SIDE_KEYS.includes(k));
    if (extra.length) errs.push(`${w} has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes ${SIDE_KEYS.join(', ')}).`);
    const os = typeof s.of === 'string' ? tk.slots[s.of] : null;
    if (!os) { errs.push(`${w}: "of" must name a slot of this interface (got "${s.of}").`); continue; }
    const d = typeof s.date === 'string' ? os.cols[s.date] : null;
    if (!d) errs.push(`${w}: date "${s.date}" is not a column of slot "${s.of}".`);
    else if (!DATE_KINDS.includes(d.kind)) errs.push(`${w}: date must be a date or datetime column, "${s.date}" is ${d.kind}.`);
    const agg = s.agg == null ? (s.col == null ? 'count' : 'avg') : s.agg;
    if (!INSIGHT_AGGS.includes(agg)) errs.push(`${w}: agg must be one of ${INSIGHT_AGGS.join(', ')}.`);
    const c = s.col == null ? null : os.cols[s.col];
    if (s.col != null && !c) errs.push(`${w}: col "${s.col}" is not a column of slot "${s.of}".`);
    else if (c && !numericKind(c.kind)) errs.push(`${w}: col must be a number or duration column, "${s.col}" is ${c.kind}.`);
    else if (agg !== 'count' && s.col == null) errs.push(`${w}: ${agg} needs "col", a number column of slot "${s.of}" (count needs none).`);
    if (s.label != null && !shortText(s.label, 24)) errs.push(`${w}: label must be text of 1 to 24 characters.`);
    sides[which] = { of: s.of, date: s.date, col: s.col ?? null, agg };
  }
  if (sides.a && sides.b && sides.a.of === sides.b.of && sides.a.col === sides.b.col && sides.a.agg === sides.b.agg) errs.push(`${at}: insight a and b are the same figure; compare two different columns or slots.`);
  oneOf(errs, at, 'bucket', n.bucket, INSIGHT_BUCKETS);
  if (n.lag != null && n.lag !== 0 && n.lag !== 1) errs.push(`${at}: lag must be 0 (same ${n.bucket || 'day'}) or 1 (b the ${n.bucket || 'day'} after a).`);
  if (n.range != null && !isInt(n.range, INSIGHT_RANGE[0], INSIGHT_RANGE[1])) errs.push(`${at}: range must be a whole number of days from ${INSIGHT_RANGE[0]} to ${INSIGHT_RANGE[1]}.`);
  optText(errs, at, 'title', n.title, 60);
  optText(errs, at, 'empty', n.empty, EMPTY_MAX); // 0.18.0 polish: optional; without it the insight says "Not enough entries yet"
  return errs;
}

// The VALUE objects a node holds in its own keys (not its children): calcs, aggregates and trends.
const VALUE_KEYS = ['title', 'subtitle', 'value', 'badge', 'goal', 'trend', 'center'];
export const nodeValues = (n) => (isObj(n) && n.type !== 'heatmap' ? VALUE_KEYS.map((k) => n[k]).filter(isObj) : []);


// ---------- 0.15.0: matrix, board, calendar, heatmap, sparkline ----------
const inTemplateEnv = (env) => (env.rows && env.rows.length > 0) || (env.tdepth || 0) > 0;
const slotOf = (tk, name) => (typeof name === 'string' ? tk.slots[name] || null : null);
const writable = (s) => s.need.access === 'write' || s.need.access === 'delete';
const colKinds = (s, key) => (s.cols[key] ? s.cols[key].kind : null);

// One matrix axis: {col, by: options|weekday|hour, from?, to?}. `max` is how many positions this axis may have.
function checkAxis(a, which, n, s, at, max) {
  const errs = [];
  const w = `${at}: ${which}`;
  if (!isObj(a)) return [`${w} must be {"col": ..., "by": "options" | "weekday" | "hour"}.`];
  const extra = Object.keys(a).filter((k) => !['col', 'by', 'from', 'to'].includes(k));
  if (extra.length) errs.push(`${w} has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes col, by, from, to).`);
  if (!MATRIX_AXES.includes(a.by)) { errs.push(`${w}.by must be one of ${MATRIX_AXES.join(', ')}.`); return errs; }
  const c = typeof a.col === 'string' ? s.cols[a.col] : null;
  if (!c) { errs.push(`${w}.col "${a.col}" is not a column of slot "${n.slot}".`); return errs; }
  if ((a.from != null || a.to != null) && a.by !== 'hour') errs.push(`${w}: from and to only apply to "by": "hour".`);
  if (a.by === 'options') {
    if (c.kind !== 'choice') errs.push(`${w}.col "${a.col}" must be a choice column to go by its options, it is ${c.kind}.`);
    else if (Array.isArray(c.options) && c.options.length > max) errs.push(`${w}: "${a.col}" has ${c.options.length} options, more than the ${max} ${which === 'x' ? 'columns' : 'rows'} a matrix holds here. ${which === 'x' ? 'Put it on y (up to 12 rows).' : 'Use fewer options.'}`);
  } else if (a.by === 'weekday') {
    if (!['date', 'datetime', 'weekday'].includes(c.kind)) errs.push(`${w}.col "${a.col}" must be a date, datetime or weekday column to go by weekday, it is ${c.kind}.`);
  } else {
    if (c.kind !== 'time') errs.push(`${w}.col "${a.col}" must be a time column to go by hour, it is ${c.kind}.`);
    const from = a.from ?? 8; const to = a.to ?? from + 9;
    if (!isInt(from, 0, 23) || !isInt(to, 0, 23)) errs.push(`${w}: from and to are whole hours from 0 to 23.`);
    else if (to < from) errs.push(`${w}: to must not be before from.`);
    else if (to - from + 1 > max) errs.push(`${w}: ${to - from + 1} hours is more than the ${max} ${which === 'x' ? 'columns' : 'rows'} a matrix holds here. Narrow from and to${which === 'x' ? ', or put the hours on y' : ''}.`);
  }
  return errs;
}

// The node drawn once per row of the slot (a matrix's cell, a board's or calendar's template), with that row enclosing it.
function checkRowNode(t, what, n, at, env, tk) {
  if (!isObj(t)) return [`${at}: needs "${what}": a node drawn once per row of slot "${n.slot}".`];
  return tk.checkChild(t, `${at} › ${what}`, { ...env, rows: [...env.rows, n.slot], tdepth: (env.tdepth || 0) + 1, parent: null, level: env.level + 1 });
}

function checkDataContainer(n, at, env, tk) {
  const errs = [];
  const t = n.type;
  if (inTemplateEnv(env)) return [`${at}: a ${t} draws a whole table, so it can't sit inside a collection template or card. Put it on the screen, in a stack, section or grid.`];
  const s = slotOf(tk, n.slot);
  if (!s) return [`${at}: ${t} has unknown slot "${n.slot}".`];
  errs.push(...tk.checkWhereRange({ where: n.where }, at, n.slot));
  optText(errs, at, 'empty', n.empty, EMPTY_MAX);
  if (n.nav != null && typeof n.nav !== 'boolean') errs.push(`${at}: nav must be true or false.`);
  if (t === 'matrix') {
    errs.push(...checkAxis(n.x, 'x', n, s, at, MATRIX_MAX_COLS), ...checkAxis(n.y, 'y', n, s, at, MATRIX_MAX_ROWS));
    if (isObj(n.x) && isObj(n.y)) {
      if (n.x.col === n.y.col) errs.push(`${at}: x and y can't use the same column ("${n.x.col}").`);
      if (n.x.by === n.y.by && n.x.by !== 'options') errs.push(`${at}: x and y can't both go by ${n.x.by}; one axis is the day or hour, the other the options.`);
    }
    if (n.add != null && n.add !== true && n.add !== 'toggle') errs.push(`${at}: add must be true (a tap opens a form with the cell filled in) or "toggle" (a tap adds or removes a row).`);
    if (n.add && !writable(s)) errs.push(`${at}: add needs write access on slot "${n.slot}".`);
    if (n.today != null && typeof n.today !== 'boolean') errs.push(`${at}: today must be true or false.`);
    if (n.nav === true && !(isObj(n.x) && isObj(n.y) && [n.x, n.y].some((a) => a.by === 'weekday' && ['date', 'datetime'].includes(colKinds(s, a.col))))) errs.push(`${at}: nav (previous and next week) needs an axis that goes by weekday over a date or datetime column.`);
    errs.push(...checkRowNode(n.cell, 'cell', n, at, env, tk));
    return errs;
  }
  if (t === 'board') {
    const c = typeof n.col === 'string' ? s.cols[n.col] : null;
    if (!c) errs.push(`${at}: board col "${n.col}" is not a column of slot "${n.slot}".`);
    else if (c.kind !== 'choice') errs.push(`${at}: a board needs a choice column (one board column per option), "${n.col}" is ${c.kind}.`);
    else if (Array.isArray(c.options) && c.options.length > BOARD_MAX_OPTIONS) errs.push(`${at}: a board holds at most ${BOARD_MAX_OPTIONS} columns, "${n.col}" has ${c.options.length} options.`);
    if (n.move != null && typeof n.move !== 'boolean') errs.push(`${at}: move must be true or false.`);
    if (n.move === true && !writable(s)) errs.push(`${at}: move needs write access on slot "${n.slot}".`);
    if (n.nav != null) errs.push(`${at}: a board has no nav.`);
    if (n.sort != null) {
      if (!isObj(n.sort) || !s.cols[n.sort.col]) errs.push(`${at}: sort needs col (a column of slot "${n.slot}") and dir.`);
      else if (!['asc', 'desc'].includes(n.sort.dir)) errs.push(`${at}: sort.dir must be asc or desc.`);
    }
    if (n.limit != null && !isInt(n.limit, 1, BOARD_MAX_ROWS)) errs.push(`${at}: limit must be 1-${BOARD_MAX_ROWS}.`);
    errs.push(...checkRowNode(n.template, 'template', n, at, env, tk));
    return errs;
  }
  // calendar
  const c = typeof n.col === 'string' ? s.cols[n.col] : null;
  if (!c) errs.push(`${at}: calendar col "${n.col}" is not a column of slot "${n.slot}".`);
  else if (!['date', 'datetime'].includes(c.kind)) errs.push(`${at}: a calendar needs a date or datetime column to place rows by, "${n.col}" is ${c.kind}.`);
  oneOf(errs, at, 'view', n.view, CALENDAR_VIEWS);
  oneOf(errs, at, 'mark', n.mark, CALENDAR_MARKS);
  if (n.add != null && typeof n.add !== 'boolean') errs.push(`${at}: add must be true or false.`);
  if (n.add === true && !writable(s)) errs.push(`${at}: add needs write access on slot "${n.slot}".`);
  if (n.template != null) errs.push(...checkRowNode(n.template, 'template', n, at, env, tk));
  return errs;
}

// heatmap and sparkline: read slot `of`, optionally for the enclosing row (scope "parent"), the open flow or the open row.
function checkDataScope(n, at, env, tk, os) {
  if (n.scope == null) return [];
  if (!DATA_SCOPES.includes(n.scope)) return [`${at}: scope must be one of ${DATA_SCOPES.join(', ')}.`];
  if (n.scope === 'parent') {
    const rs = enclosingRow(env, tk);
    if (!rs) return [`${at}: scope "parent" needs an enclosing row: put the ${n.type} inside a collection template.`];
    if (!Object.values(os.cols).some((c) => c.kind === 'ref' && c.to === rs.need.slot)) return [`${at}: scope "parent" needs a ref column in slot "${n.of}" that points to slot "${rs.need.slot}".`];
    return [];
  }
  const e = tk.scopeError(n.of, n.scope, env);
  return e ? [`${at}: ${e}`] : [];
}

// backlinks: the rows of slot `of` whose ref column `ref` points at the enclosing row ("mentioned in"), drawn with `template`.
function checkBacklinks(n, at, env, tk, os) {
  const errs = [];
  const rs = enclosingRow(env, tk);
  if (!rs) errs.push(`${at}: backlinks shows the rows that point at the enclosing row, so it goes inside a collection template (or a board, calendar or matrix cell).`);
  const c = typeof n.ref === 'string' ? os.cols[n.ref] : null;
  if (!c) errs.push(`${at}: ref "${n.ref}" is not a column of slot "${n.of}".`);
  else if (c.kind !== 'ref') errs.push(`${at}: ref must be a ref column of slot "${n.of}", "${n.ref}" is ${c.kind}.`);
  else if (rs && c.to !== rs.need.slot) errs.push(`${at}: ref "${n.ref}" points to slot "${c.to}", not to the enclosing row's slot "${rs.need.slot}".`);
  if (n.limit != null && !isInt(n.limit, 1, BACKLINKS_MAX)) errs.push(`${at}: limit must be a whole number from 1 to ${BACKLINKS_MAX}.`);
  optText(errs, at, 'empty', n.empty, EMPTY_MAX);
  errs.push(...tk.checkWhereRange({ where: n.where }, at, n.of));
  if (n.template != null) {
    if (!isObj(n.template)) errs.push(`${at}: template must be a node drawn once per linking row.`);
    else errs.push(...tk.checkChild(n.template, `${at} › template`, { ...env, rows: [...(env.rows || []), n.of], tdepth: (env.tdepth || 0) + 1, parent: null, level: env.level + 1 }));
  }
  return errs;
}

function checkDataElement(n, at, env, tk) {
  const errs = [];
  const t = n.type;
  const os = slotOf(tk, n.of);
  if (!os) return [`${at}: ${t} "of" must name a slot of this interface (got "${n.of}").`];
  const dateCol = (key, what) => {
    const c = typeof key === 'string' ? os.cols[key] : null;
    if (!c) errs.push(`${at}: ${what} "${key}" is not a column of slot "${n.of}".`);
    else if (!['date', 'datetime'].includes(c.kind)) errs.push(`${at}: a ${t} needs a date or datetime column for ${what} (one per day), "${key}" is ${c.kind}.`);
  };
  if (t === 'backlinks') return checkBacklinks(n, at, env, tk, os);
  errs.push(...tk.checkWhereRange({ where: n.where, range: t === 'sparkline' ? sparkRange(n) : n.range }, at, n.of));
  errs.push(...checkDataScope(n, at, env, tk, os));
  if (t === 'heatmap') {
    dateCol(n.col, 'col');
    if (n.weeks != null && !isInt(n.weeks, HEATMAP_WEEKS[0], HEATMAP_WEEKS[1])) errs.push(`${at}: weeks must be a whole number from ${HEATMAP_WEEKS[0]} to ${HEATMAP_WEEKS[1]}.`);
    if (n.value != null) {
      const v = n.value;
      if (!isObj(v) || !HEATMAP_AGGS.includes(v.agg)) errs.push(`${at}: value must be {"agg": ${HEATMAP_AGGS.map((a) => `"${a}"`).join(' | ')}, "col": ...} (count needs no col).`);
      else {
        const extra = Object.keys(v).filter((k) => !['agg', 'col'].includes(k));
        if (extra.length) errs.push(`${at}: value has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes agg and col).`);
        const vc = typeof v.col === 'string' ? os.cols[v.col] : null;
        if (v.agg !== 'count') {
          if (!vc) errs.push(`${at}: value ${v.agg} needs "col", a number column of slot "${n.of}".`);
          else if (!numericKind(vc.kind)) errs.push(`${at}: value ${v.agg} needs a number or duration column, "${v.col}" is ${vc.kind}.`);
        } else if (v.col != null && !vc) errs.push(`${at}: value col "${v.col}" is not a column of slot "${n.of}".`);
      }
    }
    if (n.range != null) errs.push(`${at}: a heatmap shows its own weeks; remove range (use "weeks", or "where").`);
    return errs;
  }
  // sparkline
  dateCol(n.x, 'x');
  const yc = n.y == null ? null : os.cols[n.y];
  if (n.y != null) { if (!yc) errs.push(`${at}: y "${n.y}" is not a column of slot "${n.of}".`); else if (!numericKind(yc.kind)) errs.push(`${at}: y must be a number or duration column, "${n.y}" is ${yc.kind}.`); }
  if (n.agg != null && !SPARK_AGGS.includes(n.agg)) errs.push(`${at}: agg must be one of ${SPARK_AGGS.join(', ')}.`);
  else if (n.agg != null && n.agg !== 'count' && n.y == null) errs.push(`${at}: agg "${n.agg}" needs "y", a number column of slot "${n.of}" (count needs none).`);
  oneOf(errs, at, 'bucket', n.bucket, SPARK_BUCKETS_LIST);
  optText(errs, at, 'empty', n.empty, EMPTY_MAX);
  return errs;
}

// 0.18.0 polish: a sparkline already looks back a fixed number of buckets, so a bare period word ("last30") in `range` is read as
// that period on its own x column instead of failing the build; an object is left as it is.
const RANGE_WORDS = ['today', 'week', 'month', 'year', 'last7', 'last30', 'last90']; // = PERIODS in spec.js
export function sparkRange(n) {
  return typeof n.range === 'string' && RANGE_WORDS.includes(n.range) && typeof n.x === 'string' ? { col: n.x, period: n.range } : n.range;
}

function checkDataNode(n, at, env, tk) {
  return DATA_CONTAINER_TYPES.includes(n.type) ? checkDataContainer(n, at, env, tk) : checkDataElement(n, at, env, tk);
}

// ---------- 0.18.0 polish: plain words on a person-facing screen ----------
// Words a person never needs to read: they belong to the builder, not to the app ("Nothing matches this rule", "Writes to
// eval_meals"). Whole words, any case; "record" only as a noun after a determiner ("this record"), because "Record weight" is a
// good button. Tokens ("$row.company", "{amount}") are not text and are skipped.
const BANNED_RE = /\b(rules?|slots?|tables?|fields?|specs?|schemas?|records)\b|\b(?:a|an|the|this|that|each|every|your|new|no|any|one)\s+(record)\b|\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/i;
export function bannedWord(text) {
  if (typeof text !== 'string') return null;
  const clean = text.replace(/\$[A-Za-z_][\w.]*|\{[^{}]*\}/g, ' ');
  const m = BANNED_RE.exec(clean);
  const w = m ? (m[1] || m[2] || m[3]).toLowerCase() : null;
  if (w && /^slots?$/.test(w) && /\b(grid|week|day|time|calendar|schedule|timetable|planner|class|lesson)\b/i.test(clean)) return null; // a time slot in a timetable is everyday
  return w;
}
// The empty text to show: the builder's own when it is plain, else ours ("Tap + to add one" only where rows can be added).
export function plainEmpty(text, writable, fallback = null) {
  if (typeof text === 'string' && text.trim() && !bannedWord(text)) return text;
  return fallback || (writable ? 'Nothing here yet. Tap + to add one.' : 'Nothing here yet.');
}
