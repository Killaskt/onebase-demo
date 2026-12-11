// Toolkit v2 PR D (0.17.0): prebuilt components. Each is a shortcut the builder may write instead of the base pieces it
// stands for; a pure function expands it into toolkit nodes (js/toolkit.js) and today's blocks before validation and
// drawing. The STORED spec keeps the short form, so an edit sees (and keeps) the component the builder wrote.
//
//   - componentErrors(spec)    the components' own problems, in their own words (sent back to the model for a repair).
//   - expandComponents(spec)   the spec with every component replaced by base pieces. Same object when there are none.
//   - hasComponents(spec)      does the spec use any component? (minVersion 0.17.0)
//
// Components sit at screen level: in a screen's blocks, inside containers there (stack, row, grid, section, scroller,
// pager pages), and hero_number as a screen's "hero". Not inside a template (a collection, card, board or matrix cell).
// Nothing here reads rows or the DOM. Expansion output is valid by construction when componentErrors is empty
// (tests/unit/components.test.mjs checks every component).

export const MIN_VERSION_COMPONENTS = '0.17.0';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v, max = 40) => typeof v === 'string' && v.trim().length > 0 && [...v].length <= max;
const DATE_KINDS = ['date', 'datetime'];
const NUMERIC = ['number', 'duration'];
const TEXTISH = ['text', 'choice', 'longtext', 'tags'];
// Shared attributes a component passes on to the node it expands to (js/toolkit.js SHARED_ATTRS).
const PASS = ['gap', 'pad', 'surface', 'tone', 'align', 'width', 'span', 'when', 'open'];
const CONTAINERS = ['stack', 'row', 'grid', 'section', 'scroller'];

// slots: { name: { need, cols: { key: column } } } from spec.needs, tolerant of junk (the validator reports that).
function slotsOf(spec) {
  const out = {};
  for (const n of (spec && Array.isArray(spec.needs) ? spec.needs : [])) {
    if (!isObj(n) || typeof n.slot !== 'string') continue;
    const cols = {};
    for (const c of Array.isArray(n.columns) ? n.columns : []) if (isObj(c) && typeof c.key === 'string') cols[c.key] = c;
    out[n.slot] = { need: n, cols, list: (Array.isArray(n.columns) ? n.columns : []).filter(isObj) };
  }
  return out;
}
const writable = (s) => !!s && (s.need.access === 'write' || s.need.access === 'delete');
const firstCol = (s, kinds) => (s ? s.list.find((c) => kinds.includes(c.kind)) : null) || null;
const pass = (n) => Object.fromEntries(PASS.filter((k) => n[k] !== undefined).map((k) => [k, n[k]]));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const row = (col) => `$row.${col}`;

// Checks shared by the components: `ctx` = { at, errs, slots }.
function keysOnly(n, keys, ctx) {
  const extra = Object.keys(n).filter((k) => k !== 'type' && !keys.includes(k) && !PASS.includes(k));
  if (extra.length) ctx.errs.push(`${ctx.at}: ${n.type} has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes ${keys.join(', ')}).`);
}
function needSlot(n, key, ctx, { write = false } = {}) {
  const s = typeof n[key] === 'string' ? ctx.slots[n[key]] : null;
  if (!s) { ctx.errs.push(`${ctx.at}: ${n.type} "${key}" must name a slot of this interface (got "${n[key]}").`); return null; }
  if (write && !writable(s)) ctx.errs.push(`${ctx.at}: ${n.type} adds rows, so slot "${n[key]}" needs "access": "write".`);
  return s;
}
// A column of slot s named by n[key]; kinds limits it. optional: absent is fine.
function needCol(n, key, s, kinds, ctx, { optional = false, what = '' } = {}) {
  if (n[key] == null) { if (!optional) ctx.errs.push(`${ctx.at}: ${n.type} needs "${key}"${what ? `: ${what}` : ''}.`); return null; }
  const c = typeof n[key] === 'string' && s ? s.cols[n[key]] : null;
  if (!c) { if (s) ctx.errs.push(`${ctx.at}: ${n.type} ${key} "${n[key]}" is not a column of slot "${s.need.slot}".`); return null; }
  if (kinds && !kinds.includes(c.kind)) { ctx.errs.push(`${ctx.at}: ${n.type} ${key} must be a ${kinds.join(' or ')} column, "${n[key]}" is ${c.kind}.`); return null; }
  return c;
}
const isValue = (v) => (typeof v === 'number' && Number.isFinite(v)) || isStr(v, 80) || isObj(v);
function needValue(o, key, ctx, what, { optional = false } = {}) {
  if (o[key] == null) { if (!optional) ctx.errs.push(`${ctx.at}: ${what} needs "${key}" (a number, a "$row.column" token, a calc or a table aggregate such as {"agg": "sum", "of": slot, "col": column}).`); return; }
  if (!isValue(o[key])) ctx.errs.push(`${ctx.at}: ${what} "${key}" must be a number, a token, a calc or a table aggregate.`);
}
function optText(o, key, ctx, what, max = 40) {
  if (o[key] != null && !isStr(o[key], max)) ctx.errs.push(`${ctx.at}: ${what} ${key} must be text of 1 to ${max} characters.`);
}
const NUMBER_KEYS = ['value', 'label', 'unit', 'trend', 'format', 'better'];
function checkFigure(o, ctx, what) {
  needValue(o, 'value', ctx, what);
  needValue(o, 'trend', ctx, what, { optional: true });
  optText(o, 'label', ctx, what);
  optText(o, 'unit', ctx, what, 16); // 0.18.0 polish: was 8
  if (o.format != null && !['number', 'currency', 'percent', 'whole', 'duration'].includes(o.format)) ctx.errs.push(`${ctx.at}: ${what} format must be one of number, currency, percent, whole, duration.`);
  if (o.better != null && !['up', 'down'].includes(o.better)) ctx.errs.push(`${ctx.at}: ${what} better must be "up" or "down".`);
}
const figure = (o) => clean({ value: o.value, label: o.label, unit: o.unit, trend: o.trend, format: o.format, better: o.better });

// ---------- the components ----------
// Each: keys (its parameters), check(n, ctx) pushes errors, expand(n, x) returns base nodes. x = { slots }.
export const COMPONENTS = {
  // A grid of big numbers (2 to 6 tiles), each with an optional trend.
  stat_tiles: {
    keys: ['items', 'columns'],
    check(n, ctx) {
      if (!Array.isArray(n.items) || n.items.length < 2 || n.items.length > 6) { ctx.errs.push(`${ctx.at}: stat_tiles needs items: 2 to 6 tiles, each {"label", "value", "unit"?, "trend"?, "format"?, "better"?} (one figure is a number or a hero_number).`); return; }
      n.items.forEach((it, i) => {
        const what = `stat_tiles item ${i + 1}`;
        if (!isObj(it)) { ctx.errs.push(`${ctx.at}: ${what} must be {"label", "value", ...}.`); return; }
        const extra = Object.keys(it).filter((k) => !NUMBER_KEYS.includes(k) && k !== 'open');
        if (extra.length) ctx.errs.push(`${ctx.at}: ${what} has no ${extra.map((k) => `"${k}"`).join(', ')} (it takes ${NUMBER_KEYS.join(', ')}, open).`);
        if (!isStr(it.label)) ctx.errs.push(`${ctx.at}: ${what} needs a label (1 to 40 characters).`);
        checkFigure(it, ctx, what);
      });
      if (n.columns != null && ![2, 3].includes(n.columns)) ctx.errs.push(`${ctx.at}: stat_tiles columns must be 2 or 3.`);
    },
    expand(n) {
      const k = n.items.length;
      return { ...pass(n), type: 'grid', columns: n.columns || (k % 3 === 0 ? 3 : 2), children: n.items.map((it) => clean({ type: 'number', surface: 'card', ...figure(it), open: it.open })) };
    },
  },

  // One big figure in the screen's coloured band. Only as a screen's "hero" (the screen gets "header": "hero").
  hero_number: {
    keys: NUMBER_KEYS,
    check(n, ctx) {
      if (!ctx.hero) ctx.errs.push(`${ctx.at}: hero_number goes in the screen's "hero" key, not in blocks: {"id": ..., "header": "hero", "hero": {"type": "hero_number", "value": ..., "label": ...}, "blocks": [...]}.`);
      checkFigure(n, ctx, 'hero_number');
    },
    expand(n) { return { ...pass(n), type: 'number', size: 'xl', ...figure(n) }; },
  },

  // A short add form: 1 to 3 fields of one slot and an Add button.
  quick_add: {
    keys: ['slot', 'fields', 'submit', 'title', 'scope', 'then'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx, { write: true });
      if (!Array.isArray(n.fields) || n.fields.length < 1 || n.fields.length > 3) { ctx.errs.push(`${ctx.at}: quick_add needs fields: 1 to 3 column names (or form fields {"col", ...}) of slot "${n.slot}". Use a form for more.`); return; }
      n.fields.forEach((f) => {
        const key = isObj(f) ? f.col : f;
        const c = s && typeof key === 'string' ? s.cols[key] : null;
        if (s && !c) ctx.errs.push(`${ctx.at}: quick_add field "${key}" is not a column of slot "${n.slot}".`);
        else if (c && c.kind === 'ref') ctx.errs.push(`${ctx.at}: quick_add field "${key}" is a ref column; it is filled in by scope, never typed.`);
      });
      optText(n, 'submit', ctx, 'quick_add', 24);
      optText(n, 'title', ctx, 'quick_add', 60);
      if (n.scope != null && !['open', 'row'].includes(n.scope)) ctx.errs.push(`${ctx.at}: quick_add scope must be "open" (the open flow) or "row" (the row this screen was opened for).`);
    },
    expand(n, x) {
      const fields = n.fields.map((f) => (isObj(f) ? f : { col: f }));
      // 0.18.0: a slot's only date or datetime column that the fields leave out is stamped with now when the row is saved,
      // so a one-field add ("kg") still lands on the charts, latest values and ranges that read that column.
      const s = x && x.slots ? x.slots[n.slot] : null;
      const dates = s ? s.list.filter((c) => c.kind === 'date' || c.kind === 'datetime') : [];
      const stamp = dates.length === 1 && !fields.some((f) => f.col === dates[0].key) ? [dates[0].key] : undefined;
      return clean({ type: 'form', slot: n.slot, title: n.title, submit: n.submit || 'Add', scope: n.scope, then: n.then, fields, stamp });
    },
  },

  // Habits ticked per day: a week matrix (habit x weekday, one tap ticks or unticks), then per habit a streak and a heatmap.
  // One table of ticks: a choice column names the habit, a date column the day.
  habit_grid: {
    keys: ['slot', 'habit', 'col', 'weeks'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      const h = needCol(n, 'habit', s, ['choice'], ctx, { what: 'the choice column that names the habit' });
      needCol(n, 'col', s, DATE_KINDS, ctx, { what: 'the date column of the tick' });
      if (h && Array.isArray(h.options) && h.options.length > 8) ctx.errs.push(`${ctx.at}: habit_grid shows at most 8 habits, "${n.habit}" has ${h.options.length} options.`);
      if (n.weeks != null && !(Number.isInteger(n.weeks) && n.weeks >= 4 && n.weeks <= 26)) ctx.errs.push(`${ctx.at}: habit_grid weeks must be a whole number from 4 to 26.`);
    },
    expand(n, x) {
      const s = x.slots[n.slot];
      const options = s.cols[n.habit].options || [];
      const by = (o) => [{ col: n.habit, op: 'eq', value: o }];
      return { ...pass(n), type: 'stack', gap: n.gap || 'md', children: [
        clean({ type: 'matrix', slot: n.slot, x: { col: n.col, by: 'weekday' }, y: { col: n.habit, by: 'options' }, cell: { type: 'text', text: '✓', role: 'title' }, add: writable(s) ? 'toggle' : undefined, today: true, nav: true }),
        ...options.map((o) => ({ type: 'stack', surface: 'card', gap: 'xs', children: [
          { type: 'row', justify: 'between', children: [
            { type: 'text', text: o, role: 'title' },
            { type: 'number', width: 'fit', label: 'Streak', unit: 'days', value: { calc: 'streak', of: n.slot, col: n.col, where: by(o) } },
          ] },
          { type: 'heatmap', of: n.slot, col: n.col, weeks: n.weeks || 12, where: by(o) },
        ] })),
      ] };
    },
  },

  // A ring per category against its own limit, with what is left. Categories are rows of `slot` (a name and a limit);
  // spends are rows of `of` with a ref to the category, a number and a date.
  ring_set: {
    keys: ['slot', 'name', 'limit', 'of', 'col', 'date', 'period', 'columns', 'rowOpen'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      const o = needSlot(n, 'of', ctx);
      if (s) {
        needCol(n, 'limit', s, ['number'], ctx, { what: 'the number column of each category\'s limit' });
        if (n.name != null) needCol(n, 'name', s, TEXTISH, ctx);
        else if (!firstCol(s, TEXTISH)) ctx.errs.push(`${ctx.at}: ring_set needs "name", a text column of slot "${n.slot}".`);
      }
      if (o) {
        needCol(n, 'col', o, NUMERIC, ctx, { what: `the number column of "${n.of}" to add up` });
        if (n.date != null) needCol(n, 'date', o, DATE_KINDS, ctx);
        else if (!firstCol(o, DATE_KINDS)) ctx.errs.push(`${ctx.at}: ring_set needs "date", a date column of slot "${n.of}" (to count this ${n.period || 'month'} only).`);
        if (s) {
          const refs = o.list.filter((c) => c.kind === 'ref' && c.to === n.slot).length;
          if (refs !== 1) ctx.errs.push(`${ctx.at}: ring_set needs exactly one ref column in slot "${n.of}" pointing to slot "${n.slot}" (it has ${refs}).`);
        }
      }
      if (n.period != null && !['week', 'month'].includes(n.period)) ctx.errs.push(`${ctx.at}: ring_set period must be "week" or "month".`);
      if (n.columns != null && ![2, 3].includes(n.columns)) ctx.errs.push(`${ctx.at}: ring_set columns must be 2 or 3.`);
      if (n.rowOpen != null && typeof n.rowOpen !== 'string') ctx.errs.push(`${ctx.at}: ring_set rowOpen must be a screen id (the screen a tapped category opens).`);
    },
    expand(n, x) {
      const s = x.slots[n.slot];
      const o = x.slots[n.of];
      const name = n.name || firstCol(s, TEXTISH).key;
      const date = n.date || firstCol(o, DATE_KINDS).key;
      const used = { calc: 'sum', of: n.of, col: n.col, range: { col: date, period: n.period || 'month' } };
      const leftOf = { calc: 'left', limit: row(n.limit), used };
      // 0.18.0: the middle of the ring shows what is LEFT (with the word "left" under it), the same figure the old "Left" line
      // showed, so it is said once; the arc still fills with what is spent. Least left first, so what needs care leads.
      return { ...pass(n), type: 'collection', slot: n.slot, layout: 'grid', columns: n.columns || 2, sort: { by: leftOf, dir: 'asc' }, empty: 'No categories yet', template: clean({
        type: 'stack', surface: 'card', gap: 'xs', align: 'center', open: n.rowOpen, children: [
          clean({ type: 'ring', size: 'md', value: used, goal: row(n.limit), center: leftOf, unit: 'left' }),
          { type: 'text', text: row(name), role: 'title' },
        ] }) };
    },
  },

  // A week grid: days across, a choice column down (meals, periods); tap an empty cell to fill it in.
  week_planner: {
    keys: ['slot', 'day', 'slotCol', 'show'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'day', s, [...DATE_KINDS, 'weekday'], ctx, { what: 'a date or weekday column' });
      const y = needCol(n, 'slotCol', s, ['choice'], ctx, { what: 'the choice column for the rows (meal, period)' });
      if (y && Array.isArray(y.options) && y.options.length > 12) ctx.errs.push(`${ctx.at}: week_planner shows at most 12 rows, "${n.slotCol}" has ${y.options.length} options.`);
      if (n.show != null) needCol(n, 'show', s, TEXTISH, ctx);
      else if (!s.list.some((c) => TEXTISH.includes(c.kind) && c.key !== n.slotCol)) ctx.errs.push(`${ctx.at}: week_planner needs "show", the text column a cell shows.`);
    },
    expand(n, x) {
      const s = x.slots[n.slot];
      const show = n.show || s.list.find((c) => TEXTISH.includes(c.kind) && c.key !== n.slotCol).key;
      const dated = DATE_KINDS.includes(s.cols[n.day].kind);
      return clean({ ...pass(n), type: 'matrix', slot: n.slot, x: { col: n.day, by: 'weekday' }, y: { col: n.slotCol, by: 'options' }, cell: { type: 'text', text: row(show), role: 'caption' }, add: writable(s) ? true : undefined, today: true, nav: dated ? true : undefined });
    },
  },

  // A month calendar with a dot per day that has rows; tap a day to see (and add) its rows.
  month_calendar: {
    keys: ['slot', 'col', 'show', 'mark'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'col', s, DATE_KINDS, ctx, { what: 'the date column rows sit on' });
      if (n.show != null) needCol(n, 'show', s, TEXTISH, ctx);
      if (n.mark != null && !['dot', 'count', 'heat'].includes(n.mark)) ctx.errs.push(`${ctx.at}: month_calendar mark must be dot, count or heat.`);
    },
    expand(n, x) {
      const s = x.slots[n.slot];
      return clean({ ...pass(n), type: 'calendar', slot: n.slot, col: n.col, view: 'month', mark: n.mark || 'dot', add: writable(s) ? true : undefined, template: n.show ? { type: 'text', text: row(n.show) } : undefined });
    },
  },

  // A board: a column per option of a choice column, cards that move between columns.
  kanban: {
    keys: ['slot', 'col', 'title', 'subtitle', 'empty'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      const c = needCol(n, 'col', s, ['choice'], ctx, { what: 'the choice column of the stage' });
      if (c && Array.isArray(c.options) && c.options.length > 8) ctx.errs.push(`${ctx.at}: kanban shows at most 8 columns, "${n.col}" has ${c.options.length} options.`);
      needCol(n, 'title', s, null, ctx, { what: 'the column shown as each card\'s title' });
      if (n.subtitle != null) needCol(n, 'subtitle', s, null, ctx);
      // 0.18.0 stage 3: what a first open says when no card is on the board yet (requirement 6).
      if (n.empty != null) optText(n, 'empty', ctx, 'kanban', 120);
    },
    expand(n, x) {
      const s = x.slots[n.slot];
      return clean({ ...pass(n), type: 'board', slot: n.slot, col: n.col, move: writable(s) ? true : undefined, empty: n.empty, template: { type: 'stack', gap: 'xs', children: [
        { type: 'text', text: row(n.title), role: 'title' },
        ...(n.subtitle ? [{ type: 'text', text: row(n.subtitle), role: 'caption', tone: 'muted' }] : []),
      ] } });
    },
  },

  // Progress toward a goal by a date: the latest figure, where the trend lands, and a line chart with the goal line and
  // a dashed projection (the chart says "on track" or how far off in words).
  goal_chart: {
    keys: ['slot', 'x', 'y', 'goal', 'by', 'unit', 'title'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'x', s, DATE_KINDS, ctx, { what: 'the date column' });
      needCol(n, 'y', s, NUMERIC, ctx, { what: 'the number column' });
      needValue(n, 'goal', ctx, 'goal_chart');
      if (n.by == null) ctx.errs.push(`${ctx.at}: goal_chart needs "by": the goal date ("YYYY-MM-DD") or a value that gives a date.`);
      else if (!(typeof n.by === 'string' || isObj(n.by))) ctx.errs.push(`${ctx.at}: goal_chart by must be a date ("YYYY-MM-DD") or a value that gives a date.`);
      optText(n, 'unit', ctx, 'goal_chart', 8);
      optText(n, 'title', ctx, 'goal_chart', 60);
    },
    expand(n) {
      return { ...pass(n), type: 'stack', gap: n.gap || 'md', children: [
        { type: 'grid', columns: 2, children: [
          clean({ type: 'number', surface: 'card', label: 'Now', unit: n.unit, value: { agg: 'latest', of: n.slot, col: n.y } }),
          clean({ type: 'number', surface: 'card', label: 'On this path', unit: n.unit, value: { calc: 'projection', of: n.slot, x: n.x, y: n.y, goal: n.goal, by: n.by } }),
        ] },
        { type: 'chart', slot: n.slot, kind: 'line', title: n.title || 'Progress', x: n.x, y: n.y, goal: n.goal, projection: true, by: n.by },
      ] };
    },
  },

  // The top of a detail screen (one opened for a row): its title large, a subtitle and up to 3 badges.
  detail_header: {
    keys: ['slot', 'title', 'subtitle', 'badges'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'title', s, null, ctx, { what: 'the column shown as the title' });
      if (n.subtitle != null) needCol(n, 'subtitle', s, null, ctx);
      if (n.badges != null) {
        if (!Array.isArray(n.badges) || n.badges.length > 3) ctx.errs.push(`${ctx.at}: detail_header badges must be a list of up to 3 column names.`);
        else n.badges.forEach((b) => { if (!(typeof b === 'string' && s.cols[b])) ctx.errs.push(`${ctx.at}: detail_header badge "${b}" is not a column of slot "${n.slot}".`); });
      }
    },
    expand(n) {
      const kids = [
        { type: 'text', text: row(n.title), role: 'display' },
        ...(n.subtitle ? [{ type: 'text', text: row(n.subtitle), role: 'caption', tone: 'muted' }] : []),
        ...(Array.isArray(n.badges) && n.badges.length ? [{ type: 'row', wrap: true, justify: 'start', children: n.badges.map((b) => ({ type: 'badge', value: row(b), tone: 'accent', width: 'fit' })) }] : []),
      ];
      return { ...pass(n), type: 'collection', slot: n.slot, scope: 'row', limit: 1, sort: { col: n.title, dir: 'asc' }, template: { type: 'stack', gap: 'sm', children: kids } };
    },
  },

  // Rows newest first, each with its date at the side: a diary, a log read as a story.
  timeline: {
    keys: ['slot', 'col', 'title', 'subtitle', 'limit', 'rowOpen'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'col', s, DATE_KINDS, ctx, { what: 'the date column' });
      needCol(n, 'title', s, null, ctx, { what: 'the column shown for each row' });
      if (n.subtitle != null) needCol(n, 'subtitle', s, null, ctx);
      if (n.limit != null && !(Number.isInteger(n.limit) && n.limit >= 1 && n.limit <= 50)) ctx.errs.push(`${ctx.at}: timeline limit must be a whole number from 1 to 50.`);
      if (n.rowOpen != null && typeof n.rowOpen !== 'string') ctx.errs.push(`${ctx.at}: timeline rowOpen must be a screen id (the screen a tapped row opens).`);
    },
    expand(n) {
      return { ...pass(n), type: 'collection', slot: n.slot, sort: { col: n.col, dir: 'desc' }, limit: n.limit || 30, empty: 'Nothing here yet', template: clean({ type: 'row', gap: 'md', open: n.rowOpen, children: [
        { type: 'text', text: row(n.col), role: 'caption', tone: 'muted', width: 'fit' },
        { type: 'stack', gap: 'xs', children: [
          { type: 'text', text: row(n.title), role: 'body' },
          ...(n.subtitle ? [{ type: 'text', text: row(n.subtitle), role: 'caption', tone: 'muted' }] : []),
        ] },
      ] }) };
    },
  },

  // Bars per value of a text or choice column, biggest first (up to 12).
  top_bars: {
    keys: ['slot', 'group', 'agg', 'col', 'title', 'range'],
    check(n, ctx) {
      const s = needSlot(n, 'slot', ctx);
      if (!s) return;
      needCol(n, 'group', s, ['text', 'choice'], ctx, { what: 'the text or choice column to group by' });
      if (!['count', 'sum', 'avg', 'max', 'min'].includes(n.agg)) ctx.errs.push(`${ctx.at}: top_bars agg must be one of count, sum, avg, max, min.`);
      else if (n.agg !== 'count') needCol(n, 'col', s, NUMERIC, ctx, { what: `the number column to ${n.agg}` });
      if (!isStr(n.title, 60)) ctx.errs.push(`${ctx.at}: top_bars needs a title (1 to 60 characters).`);
      if (n.range != null && !isObj(n.range)) ctx.errs.push(`${ctx.at}: top_bars range must be {"col": dateColumn, "period": ...}.`);
    },
    expand(n) {
      return clean({ type: 'chart', slot: n.slot, kind: 'bar', title: n.title, x: n.group, y: n.agg === 'count' ? undefined : n.col, groupBy: 'value', agg: n.agg, range: n.range });
    },
  },
};
export const COMPONENT_TYPES = Object.keys(COMPONENTS);
export const isComponentType = (t) => Object.prototype.hasOwnProperty.call(COMPONENTS, t);

// ---------- walking ----------
// Children a component may sit among at screen level (containers' children and pager pages' children).
const screenKids = (n) => (n.type === 'pager' ? (Array.isArray(n.pages) ? n.pages : []).flatMap((p) => (isObj(p) && Array.isArray(p.children) ? p.children : [])) : CONTAINERS.includes(n.type) && Array.isArray(n.children) ? n.children : []);
// Every nested node, also through templates (used to find components where they can't go).
const allKids = (n) => {
  const out = [...screenKids(n)];
  for (const k of ['template', 'groupTemplate', 'cell', 'action']) if (isObj(n[k])) out.push(n[k]);
  if ((n.type === 'card' || n.type === 'line') && Array.isArray(n.children)) out.push(...n.children);
  return out.filter(isObj);
};
const screensRaw = (spec) => (Array.isArray(spec && spec.screens) ? spec.screens.filter(isObj) : spec && Array.isArray(spec.blocks) ? [{ id: 'home', blocks: spec.blocks, v1: true }] : []);

// Does the spec use a component anywhere (blocks, containers, templates or a hero)?
export function hasComponents(spec) {
  let found = false;
  const go = (n, depth) => {
    if (found || !isObj(n) || depth > 16) return;
    if (isComponentType(n.type)) { found = true; return; }
    for (const k of allKids(n)) go(k, depth + 1);
  };
  for (const sc of screensRaw(spec)) {
    go(sc.hero, 0);
    for (const b of Array.isArray(sc.blocks) ? sc.blocks : []) go(b, 0);
  }
  return found;
}

// The components' own problems. Locations read like the validator's ("Screen "home", block 2 › child 1").
export function componentErrors(spec) {
  if (!hasComponents(spec)) return [];
  const errs = [];
  const slots = slotsOf(spec);
  const visit = (n, at, depth, inTemplate) => {
    if (!isObj(n) || depth > 16) return;
    if (isComponentType(n.type)) {
      if (inTemplate) { errs.push(`${at}: ${n.type} is a screen-level component; it can't sit inside a template, card or cell. Put it on the screen, or in a stack, section or grid there.`); return; }
      const ctx = { at, errs, slots, hero: false };
      keysOnly(n, COMPONENTS[n.type].keys, ctx);
      COMPONENTS[n.type].check(n, ctx);
      return;
    }
    if (n.type === 'pager') {
      (Array.isArray(n.pages) ? n.pages : []).forEach((p, pi) => (isObj(p) && Array.isArray(p.children) ? p.children : []).forEach((c, i) => visit(c, `${at} › page ${pi + 1} › child ${i + 1}`, depth + 1, inTemplate)));
      return;
    }
    if (CONTAINERS.includes(n.type)) (Array.isArray(n.children) ? n.children : []).forEach((c, i) => visit(c, `${at} › child ${i + 1}`, depth + 1, inTemplate));
    for (const k of ['template', 'groupTemplate', 'cell']) if (isObj(n[k])) visit(n[k], `${at} › ${k}`, depth + 1, true);
    if ((n.type === 'card' || n.type === 'line') && Array.isArray(n.children)) n.children.forEach((c, i) => visit(c, `${at} › child ${i + 1}`, depth + 1, true));
  };
  for (const sc of screensRaw(spec)) {
    const label = sc.v1 ? null : sc.id ? `Screen "${sc.id}"` : 'Screen';
    if (isObj(sc.hero) && isComponentType(sc.hero.type)) {
      const at = `${label}, hero`;
      if (sc.hero.type !== 'hero_number') errs.push(`${at}: a hero holds one big figure; use hero_number (or a number), not ${sc.hero.type}.`);
      else {
        const ctx = { at, errs, slots, hero: true };
        keysOnly(sc.hero, COMPONENTS.hero_number.keys, ctx);
        COMPONENTS.hero_number.check(sc.hero, ctx);
        if (sc.header != null && sc.header !== 'hero') errs.push(`${at}: hero_number needs "header": "hero" (or no header).`);
      }
    }
    (Array.isArray(sc.blocks) ? sc.blocks : []).forEach((b, i) => visit(b, label ? `${label}, block ${i + 1}` : `Block ${i + 1}`, 0, false));
  }
  return errs;
}

// ---------- expansion ----------
// Replaces components with base pieces. Nodes that hold no component are shared, not copied (so a node found through
// the expanded spec is the stored node, and changing it changes the stored spec). A component whose parameters are
// wrong expands to a spacer: componentErrors names the problem, and the rest of the spec is still checked.
const PLACEHOLDER = { type: 'spacer' };
function expandOne(n, x) {
  try {
    const ctx = { at: '', errs: [], slots: x.slots, hero: !!x.hero };
    COMPONENTS[n.type].check(n, ctx);
    return ctx.errs.length ? { ...PLACEHOLDER } : COMPONENTS[n.type].expand(n, x);
  } catch { return { ...PLACEHOLDER }; }
}
function expandNode(n, x, depth = 0) {
  if (!isObj(n) || depth > 16) return n;
  if (isComponentType(n.type)) return expandOne(n, x);
  if (n.type === 'pager' && Array.isArray(n.pages)) {
    let changed = false;
    const pages = n.pages.map((p) => {
      if (!isObj(p) || !Array.isArray(p.children)) return p;
      const kids = p.children.map((c) => expandNode(c, x, depth + 1));
      if (kids.every((k, i) => k === p.children[i])) return p;
      changed = true;
      return { ...p, children: kids };
    });
    return changed ? { ...n, pages } : n;
  }
  if (CONTAINERS.includes(n.type) && Array.isArray(n.children)) {
    const kids = n.children.map((c) => expandNode(c, x, depth + 1));
    return kids.every((k, i) => k === n.children[i]) ? n : { ...n, children: kids };
  }
  return n;
}
function expandScreen(sc, x) {
  if (!isObj(sc)) return sc;
  let out = sc;
  if (Array.isArray(sc.blocks)) {
    const blocks = sc.blocks.map((b) => expandNode(b, x));
    if (!blocks.every((b, i) => b === sc.blocks[i])) out = { ...out, blocks };
  }
  if (isObj(sc.hero) && isComponentType(sc.hero.type)) {
    out = { ...out, hero: sc.hero.type === 'hero_number' ? expandOne(sc.hero, { ...x, hero: true }) : { ...PLACEHOLDER } };
    if (out.header == null) out.header = 'hero';
  }
  return out;
}
export function expandComponents(spec) {
  if (!isObj(spec) || !hasComponents(spec)) return spec;
  const x = { slots: slotsOf(spec) };
  if (Array.isArray(spec.screens)) return { ...spec, screens: spec.screens.map((sc) => expandScreen(sc, x)) };
  if (Array.isArray(spec.blocks)) return { ...spec, blocks: spec.blocks.map((b) => expandNode(b, x)) };
  return spec;
}

// Expanded screens (or v1 blocks), cached per stored array, for js/spec.js screensOf: the renderer, the app shell and
// the walkers all see base pieces, and see the same objects on every call while the stored spec is unchanged. Stored
// specs are replaced, not changed in place (the app clones, edits and saves), so the array identity is the key.
const cache = new WeakMap();
export function expandedList(spec, list, key = 'screens') {
  if (!Array.isArray(list) || !hasComponents(key === 'screens' ? { screens: list } : { blocks: list })) return list;
  const hit = cache.get(list);
  if (hit && hit.needs === spec.needs) return hit.out;
  const out = expandComponents(spec)[key];
  cache.set(list, { needs: spec.needs, out });
  return out;
}
