// Toolkit v2 (0.14.0) validator: containers, elements, shared attributes, collection layouts, value sources, screen
// headers, tags / longtext columns, limits, nesting, minVersion gating and the walkers. Exact messages: they are sent
// back to the model for its one repair.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec, walkNodes, allNodes, countNodes, nodeAt, rowSlotsOf, fieldSettings, FEATURES_0_14, isToolkitSpec, MAX_NODES_PER_SCREEN } from '../../js/spec.js';
import { checkToolkitNode, textTokens, TOOLKIT_TYPES, CONTAINER_TYPES, ELEMENT_TYPES, SPACE_STEPS, TONES, ROLES, SURFACES, ALIGNS, JUSTIFY, HEADERS, MAX_NODES_PER_SCREEN_V2, MAX_CONTAINER_DEPTH, ROW_MAX_CHILDREN, GRID_MAX_CHILDREN, CONTAINER_MAX_CHILDREN, isAggValue, isTrendValue, trendDateCol } from '../../js/toolkit.js';
import { CATALOG } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const NEEDS = [
  { slot: 'habits', access: 'write', columns: [{ key: 'name', kind: 'text' }, { key: 'goal', kind: 'number' }, { key: 'icon', kind: 'text' }, { key: 'done', kind: 'boolean' }] },
  { slot: 'ticks', access: 'delete', columns: [{ key: 'habit', kind: 'ref', to: 'habits' }, { key: 'day', kind: 'date' }, { key: 'mins', kind: 'duration' }, { key: 'note', kind: 'longtext' }, { key: 'tags', kind: 'tags' }, { key: 'mood', kind: 'choice', options: ['good', 'bad'] }] },
];
// A two-screen spec (home + detail, reached by the list) whose home screen holds `blocks`.
const mk = (blocks, extra = {}) => ({
  name: 'Habits', minVersion: '0.14.0', needs: clone(NEEDS),
  screens: [
    { id: 'home', title: 'Habits', blocks: [...blocks, { type: 'list', slot: 'habits', cols: { title: 'name' }, open: 'detail' }], ...extra },
    { id: 'detail', title: 'Habit', blocks: [{ type: 'note', text: 'x' }] },
  ],
});
const errs = (blocks, extra) => validateSpec(mk(blocks, extra));
const ok = (blocks, extra) => assert.deepEqual(errs(blocks, extra), []);
const one = (blocks, msg, extra) => assert.deepEqual(errs(blocks, extra), [msg]);
// A collection of habits whose template is `tpl` (so $row tokens and row calcs have a row).
const coll = (tpl, extra = {}) => ({ type: 'collection', slot: 'habits', template: tpl, ...extra });
const B1 = 'Screen "home", block 1';
const TPL = `${B1} › template`;

describe('vocabulary', () => {
  test('names, never numbers', () => {
    assert.deepEqual(SPACE_STEPS, ['none', 'xs', 'sm', 'md', 'lg', 'xl']);
    assert.deepEqual(TONES, ['default', 'muted', 'accent', 'good', 'warn', 'bad']);
    assert.deepEqual(ROLES, ['display', 'title', 'body', 'caption']);
    assert.deepEqual(SURFACES, ['plain', 'card', 'sunk', 'accent']);
    assert.deepEqual(ALIGNS, ['start', 'center', 'end', 'stretch']);
    assert.deepEqual(JUSTIFY, ['start', 'center', 'end', 'between']);
    assert.deepEqual(HEADERS, ['band', 'compact', 'hero', 'none']);
    assert.deepEqual(CONTAINER_TYPES, ['stack', 'row', 'grid', 'section', 'scroller', 'pager']);
    assert.deepEqual(ELEMENT_TYPES, ['text', 'number', 'badge', 'icon', 'ring', 'divider', 'spacer', 'insight']);
    assert.equal(MAX_NODES_PER_SCREEN_V2, 100);
    assert.equal(MAX_NODES_PER_SCREEN, 60);
  });
  test('textTokens', () => {
    assert.deepEqual(textTokens('Hi $row.name, it is $now ($group). $5 off, $rowx, $row.'), [{ token: '$row.name', col: 'name' }, { token: '$now', col: null }, { token: '$group', col: null }]);
  });
  test('isAggValue / isTrendValue / trendDateCol', () => {
    assert.equal(isAggValue({ agg: 'sum', of: 'x' }), true);
    assert.equal(isAggValue({ calc: 'sum', agg: 'sum' }), false);
    assert.equal(isTrendValue({ calc: 'trend' }), true);
    assert.equal(trendDateCol({}, NEEDS[1].columns), 'day');
    assert.equal(trendDateCol({ date: 'x' }, NEEDS[1].columns), 'x');
    assert.equal(trendDateCol({}, NEEDS[0].columns), null);
  });
});

describe('elements: valid', () => {
  test('every element at screen level', () => ok([{ type: 'stack', gap: 'lg', pad: 'md', surface: 'card', tone: 'accent', align: 'center', children: [
    { type: 'text', text: 'Today', role: 'display', tone: 'muted' },
    { type: 'number', value: { agg: 'count', of: 'ticks' }, label: 'Ticks', unit: 'x', format: 'whole', size: 'xl', trend: { calc: 'trend', agg: 'count', of: 'ticks', period: 'week' } },
    { type: 'badge', text: 'New', tone: 'good' },
    { type: 'badge', value: 42 },
    { type: 'icon', emoji: '🌿', size: 'lg' },
    { type: 'ring', value: { agg: 'sum', of: 'ticks', col: 'mins', range: { col: 'day', period: 'week' } }, goal: 3600, label: 'Minutes', unit: 'min', size: 'sm' },
    { type: 'divider' },
    { type: 'spacer', size: 'sm' },
  ] }]));
  test('elements inside a template read the row', () => ok([coll({ type: 'stack', open: 'detail', children: [
    { type: 'text', text: '$row.icon $row.name', role: 'title' },
    { type: 'number', value: { calc: 'count', of: 'ticks', range: { col: 'day', period: 'week' } }, label: 'this week' },
    { type: 'ring', value: { calc: 'count', of: 'ticks' }, goal: '$row.goal' },
    { type: 'badge', value: '$row.name', when: { col: 'done', op: 'eq', value: 1 } },
  ] })]));
  test('a ring without a goal is valid (lint warns)', () => ok([{ type: 'ring', value: 3 }]));
});

describe('elements: invalid, with exact messages', () => {
  const cases = [
    [{ type: 'text' }, `${B1}: a text needs "text" (1 to 500 characters).`],
    [{ type: 'text', text: 'x'.repeat(501) }, `${B1}: a text needs "text" (1 to 500 characters).`],
    [{ type: 'text', text: 'Hi', role: 'huge' }, `${B1}: role must be one of display, title, body, caption.`],
    [{ type: 'text', text: 'Hi $row.name' }, `${B1}: text "$row.name" needs a row: put it inside a collection template.`],
    [{ type: 'text', text: 'Hi $group' }, `${B1}: text "$group" only works inside a groupTemplate.`],
    [{ type: 'number' }, `${B1}: a number needs a value (a number, a "$row.column" token, a calc or a table aggregate).`],
    [{ type: 'number', value: 'ten' }, `${B1}: value must be a number, a "$row.column" token, a calc or a table aggregate, not text.`],
    [{ type: 'number', value: '$now' }, `${B1}: value "$now" is a date, not a number.`],
    [{ type: 'number', value: '$row.goal' }, `${B1}: value "$row.goal" needs a row: put it inside a collection template.`],
    [{ type: 'number', value: [1] }, `${B1}: value must be a number, a "$row.column" token, a calc or a table aggregate.`],
    [{ type: 'number', value: 1, format: 'money' }, `${B1}: format must be one of number, currency, percent, whole, duration.`],
    [{ type: 'number', value: 1, size: 'sm' }, `${B1}: size must be one of md, lg, xl.`],
    [{ type: 'number', value: 1, better: 'left' }, `${B1}: better must be one of up, down.`],
    [{ type: 'number', value: 1, label: '' }, `${B1}: label must be text of 1 to 40 characters.`],
    [{ type: 'number', value: 1, unit: 'kilometres and more' }, `${B1}: unit must be text of 1 to 16 characters.`],
    [{ type: 'badge' }, `${B1}: a badge needs either "text" or "value".`],
    [{ type: 'badge', text: 'a', value: 1 }, `${B1}: a badge needs either "text" or "value".`],
    [{ type: 'badge', text: 'x'.repeat(41) }, `${B1}: badge text must be 1 to 40 characters.`],
    [{ type: 'icon' }, `${B1}: an icon needs "emoji": one emoji or a short symbol.`],
    [{ type: 'icon', emoji: 'abcdefghi' }, `${B1}: an icon needs "emoji": one emoji or a short symbol.`],
    [{ type: 'ring', value: 1, goal: 0 }, `${B1}: ring goal must be a number above 0.`],
    [{ type: 'ring', value: 1, goal: 'lots' }, `${B1}: goal must be a number, a "$row.column" token, a calc or a table aggregate, not text.`],
    [{ type: 'ring' }, `${B1}: a ring needs a value (a number, a "$row.column" token, a calc or a table aggregate).`],
    [{ type: 'spacer', size: 'xl' }, `${B1}: size must be one of sm, md, lg.`],
    [{ type: 'divider', color: 'red' }, `${B1}: a divider has no "color".`],
    [{ type: 'divider', gap: 'huge' }, `${B1}: gap must be one of none, xs, sm, md, lg, xl.`],
    [{ type: 'divider', pad: 12 }, `${B1}: pad must be one of none, xs, sm, md, lg, xl.`],
    [{ type: 'divider', surface: 'glass' }, `${B1}: surface must be one of plain, card, sunk, accent.`],
    [{ type: 'divider', tone: 'red' }, `${B1}: tone must be one of default, muted, accent, good, warn, bad.`],
    [{ type: 'divider', align: 'left' }, `${B1}: align must be one of start, center, end, stretch.`],
    [{ type: 'divider', width: 2 }, `${B1}: width only applies to a child of a row.`],
    [{ type: 'divider', span: 2 }, `${B1}: span only applies to a child of a grid.`],
    [{ type: 'divider', when: { col: 'done', op: 'empty' } }, `${B1}: when needs an enclosing row: put it inside a collection template.`],
    [{ type: 'divider', open: 'nowhere' }, `${B1}: open goes to unknown screen "nowhere".`],
  ];
  for (const [node, msg] of cases) test(msg, () => one([node], msg));
  test('template rows: unknown columns, ref columns and number checks', () => {
    one([coll({ type: 'text', text: '$row.nope' })], `${TPL}: text "$row.nope": "nope" is not a column of slot "habits".`);
    one([coll({ type: 'number', value: '$row.name' })], `${TPL}: value "$row.name" must be a number or duration column, "name" is text.`);
    one([coll({ type: 'number', value: '$row.nope' })], `${TPL}: value "$row.nope": "nope" is not a column of slot "habits".`);
    one([{ type: 'collection', slot: 'ticks', template: { type: 'badge', text: '$row.habit' } }], `${TPL}: text "$row.habit" is a ref column; show a text or number column instead.`);
    one([coll({ type: 'divider', when: { col: 'nope', op: 'empty' } })], `${TPL}: when column "nope" is not a column of slot "habits".`);
  });
  test('open on a single-screen spec', () => {
    const s = { name: 'One', minVersion: '0.14.0', needs: clone(NEEDS), blocks: [{ type: 'divider', open: 'home' }] };
    assert.deepEqual(validateSpec(s), ['Block 1: open needs screens (a multi-screen interface).']);
  });
  test('open makes a screen reachable, and opens it for the enclosing row', () => {
    const s = mk([coll({ type: 'text', text: '$row.name', open: 'detail' })]);
    s.screens[0].blocks.pop(); // drop the list that opened "detail"
    assert.deepEqual(validateSpec(s), []);
    assert.deepEqual(rowSlotsOf(s, 'detail'), ['habits']);
    s.screens[1].blocks = [{ type: 'collection', slot: 'ticks', scope: 'row', template: { type: 'text', text: '$row.day' } }];
    assert.deepEqual(validateSpec(s), []);
  });
});

describe('value sources', () => {
  const v = (value) => [{ type: 'number', value }];
  test('table aggregates: valid forms', () => {
    ok(v({ agg: 'count', of: 'ticks' }));
    ok(v({ agg: 'count', of: 'ticks', col: 'note' }));
    ok(v({ agg: 'sum', of: 'ticks', col: 'mins', where: [{ col: 'tags', op: 'has', value: 'gym' }], range: { col: 'day', period: 'month' } }));
    ok(v({ agg: 'max', of: 'ticks', col: 'day' }));
    ok(v({ agg: 'latest', of: 'ticks', col: 'note' }));
  });
  const W = `${B1}: value aggregate`;
  const bad = [
    [{ agg: 'median', of: 'ticks' }, `${W}: agg must be one of count, sum, avg, min, max, latest.`],
    [{ agg: 'count', of: 'nope' }, `${W}: "of" must name a slot of this interface (got "nope").`],
    [{ agg: 'sum', of: 'ticks' }, `${W}: sum needs "col", a number column of slot "ticks".`],
    [{ agg: 'latest', of: 'ticks' }, `${W}: latest needs "col", a column of slot "ticks".`],
    [{ agg: 'sum', of: 'ticks', col: 'note' }, `${W}: sum needs a number or duration column, "note" is longtext.`],
    [{ agg: 'min', of: 'ticks', col: 'mood' }, `${W}: min needs a number, duration or date column, "mood" is choice.`],
    [{ agg: 'latest', of: 'ticks', col: 'habit' }, `${W}: "latest" can't read ref column "habit".`],
    [{ agg: 'count', of: 'ticks', col: 'nope' }, `${W}: col "nope" is not a column of slot "ticks".`],
    [{ agg: 'count', of: 'ticks', label: 'x' }, `${W}: "label" is not part of a table aggregate (it takes agg, of, col, where, range, scope).`],
    [{ agg: 'count', of: 'ticks', scope: 'everything' }, `${W}: scope must be open or row.`],
    [{ agg: 'count', of: 'ticks', scope: 'open' }, `${W}: scope "open" needs a ref column in slot "ticks" that points to a slot with a flow.`],
    [{ agg: 'count', of: 'ticks', range: { col: 'note', period: 'week' } }, `${W}: range column "note" must be date or datetime.`],
    [{ agg: 'count', of: 'ticks', where: [{ col: 'mood', op: 'gt', value: 'a' }] }, `${W}: where op "gt" needs a number, date or datetime column.`],
  ];
  for (const [value, msg] of bad) test(msg, () => one(v(value), msg));
  test('scope "row" is checked against the screen', () => {
    const s = mk([]);
    s.screens[1].blocks = [{ type: 'number', value: { agg: 'count', of: 'ticks', scope: 'row' } }];
    assert.deepEqual(validateSpec(s), []);
    one(v({ agg: 'count', of: 'ticks', scope: 'row' }), `${W}: scope "row" needs a screen opened by a list (open), and slot "ticks" must be that list's slot or have a ref column pointing to it.`);
  });
  const T = `${B1}: value trend`;
  test('trend: valid', () => {
    ok(v({ calc: 'trend', agg: 'sum', of: 'ticks', col: 'mins', period: 'month' }));
    ok(v({ calc: 'trend', agg: 'count', of: 'ticks', period: 'week', date: 'day', where: [{ col: 'mood', op: 'eq', value: 'good' }], label: 'vs last week' }));
  });
  const badTrend = [
    [{ calc: 'trend', agg: 'latest', of: 'ticks', period: 'week' }, `${T}: trend agg must be one of count, sum, avg, min, max.`],
    [{ calc: 'trend', agg: 'count', of: 'ticks', period: 'year' }, `${T}: trend period must be week or month.`],
    [{ calc: 'trend', agg: 'count', of: 'ticks', period: 'week', range: { col: 'day', period: 'week' } }, `${T}: a trend compares this period with the last one by itself; remove range.`],
    [{ calc: 'trend', agg: 'sum', of: 'ticks', period: 'week' }, `${T}: trend sum needs "col", a number column of slot "ticks".`],
    [{ calc: 'trend', agg: 'avg', of: 'ticks', col: 'note', period: 'week' }, `${T}: trend avg needs a number or duration column, "note" is longtext.`],
    [{ calc: 'trend', agg: 'count', of: 'habits', period: 'week' }, `${T}: slot "habits" has no date or datetime column to count periods on (add one, or name it with "date").`],
    [{ calc: 'trend', agg: 'count', of: 'ticks', period: 'week', date: 'mins' }, `${T}: date "mins" must be a date or datetime column.`],
    [{ calc: 'trend', agg: 'count', of: 'ticks', period: 'week', date: 'nope' }, `${T}: date "nope" is not a column of slot "ticks".`],
    [{ calc: 'trend', agg: 'count', of: 'nope', period: 'week' }, `${T}: "of" must name a slot of this interface (got "nope").`],
    [{ calc: 'trend', agg: 'count', of: 'ticks', period: 'week', by: 'x' }, `${T}: "by" is not part of a trend (it takes agg, of, col, period, date, where).`],
  ];
  for (const [value, msg] of badTrend) test(msg, () => one(v(value), msg));
  test("today's calcs are checked by the old rules", () => {
    one(v({ calc: 'median', of: 'ticks' }), `${B1}: value calc must be one of count, sum, avg, min, max, latest, volume, product, diff, elapsed, streak, days_since (from OneBase 0.14.0 also trend).`);
    one(v({ calc: 'product', a: 'x', b: 'y' }), `${B1}: value calc "product" needs an enclosing row: put it inside a collection template.`);
  });
  test('a trend is not a stats item calc', () => {
    const e = errs([{ type: 'stats', slot: 'ticks', items: [{ calc: 'trend', of: 'ticks', period: 'week' }] }]);
    assert.deepEqual(e, [`${B1}: item calc must be one of count, sum, avg, min, max, latest, volume, product, diff, elapsed, streak, days_since.`]);
  });
  test('table aggregates and trends in the text of old nodes', () => {
    ok([{ type: 'card', title: { agg: 'count', of: 'ticks' }, value: { calc: 'trend', agg: 'count', of: 'ticks', period: 'week' } }]);
    one([{ type: 'card', title: { agg: 'nope', of: 'ticks' } }], `${B1}: title aggregate: agg must be one of count, sum, avg, min, max, latest.`);
  });
});

describe('containers', () => {
  const kids = (n, node = { type: 'divider' }) => Array.from({ length: n }, () => clone(node));
  test('all five with their settings', () => ok([
    { type: 'section', title: 'Today', subtitle: 'At a glance', collapsible: true, action: { type: 'button', label: 'Add', to: 'detail' }, children: [
      { type: 'row', wrap: true, justify: 'between', children: [{ type: 'text', text: 'a', width: 'fit' }, { type: 'text', text: 'b', width: 3 }] },
      { type: 'grid', columns: 3, aspect: 'square', children: [{ type: 'number', value: 1, span: 2 }, { type: 'number', value: 2 }] },
      { type: 'scroller', children: [{ type: 'badge', text: 'x' }] },
      { type: 'stack', gap: 'none', children: [{ type: 'spacer' }] },
    ] },
  ]));
  test('screen blocks sit in containers at screen level, and keep their own rules', () => {
    ok([{ type: 'stack', children: [
      { type: 'stats', slot: 'ticks', items: [{ agg: 'count' }] },
      { type: 'form', slot: 'ticks', fields: [{ col: 'day' }, { col: 'tags' }, { col: 'note' }] },
      { type: 'filter', slot: 'ticks', col: 'tags' },
      { type: 'search', slot: 'ticks', cols: ['note', 'tags'] },
      { type: 'chart', slot: 'ticks', kind: 'bar', x: 'day', y: 'mins' },
      { type: 'button', label: 'Go', to: 'detail' },
      { type: 'note', text: 'n' },
      { type: 'collection', slot: 'habits', template: { type: 'line', title: '$row.name' } },
    ] }]);
    one([{ type: 'stack', children: [{ type: 'form', slot: 'habits', fields: [] }] }], `${B1} › child 1: form needs fields.`);
    one([{ type: 'stack', children: [{ type: 'hologram' }] }], `${B1} › child 1: type must be one of form, stats, chart, list, note, button, filter, collection, card, action, timer, progress, search. From OneBase 0.14.0 also ${TOOLKIT_TYPES.join(', ')}.`);
    one([{ type: 'stack', children: [{ type: 'toggle', col: 'done' }] }], `${B1} › child 1: toggle only works inside a card or a collection template.`);
  });
  test('inside a template a container holds only template nodes', () => {
    ok([coll({ type: 'stack', children: [{ type: 'toggle', col: 'done' }, { type: 'line', title: '$row.name' }, { type: 'action', label: 'Log', op: 'insert', target: 'ticks', set: { habit: '$row' } }] })]);
    one([coll({ type: 'stack', children: [{ type: 'list', slot: 'habits', cols: { title: 'name' } }] })], `${TPL} › child 1: inside a template a stack can hold collection, card, line, toggle, stepper, action, timer, progress, stack, row, grid, section, scroller, pager, text, number, badge, icon, ring, divider, spacer, insight, heatmap, sparkline or backlinks, not "list".`);
  });
  test('children counts', () => {
    one([{ type: 'stack' }], `${B1}: a stack needs children: a list of 1 to 12 nodes.`);
    one([{ type: 'stack', children: [] }], `${B1}: a stack needs children: a list of 1 to 12 nodes.`);
    one([{ type: 'row', children: kids(ROW_MAX_CHILDREN + 1) }], `${B1}: a row holds at most 4 children (use a grid, or a stack of rows, for more).`);
    one([{ type: 'grid', columns: 2, children: kids(GRID_MAX_CHILDREN + 1) }], `${B1}: a grid holds at most 12 children.`);
    one([{ type: 'scroller', children: kids(CONTAINER_MAX_CHILDREN + 1) }], `${B1}: a scroller holds at most 12 children.`);
    ok([{ type: 'grid', columns: 4, children: kids(12) }]);
  });
  test('container settings', () => {
    one([{ type: 'grid', children: kids(2) }], `${B1}: a grid needs columns: 2, 3 or 4.`);
    one([{ type: 'grid', columns: 5, children: kids(2) }], `${B1}: a grid needs columns: 2, 3 or 4.`);
    one([{ type: 'grid', columns: 2, aspect: 'round', children: kids(2) }], `${B1}: aspect must be one of square, wide, tall, auto.`);
    one([{ type: 'row', wrap: 'yes', children: kids(2) }], `${B1}: wrap must be true or false.`);
    one([{ type: 'row', justify: 'around', children: kids(2) }], `${B1}: justify must be one of start, center, end, between.`);
    one([{ type: 'section', children: kids(1) }], `${B1}: a section needs a title (1 to 60 characters).`);
    one([{ type: 'section', title: 'S', subtitle: 'x'.repeat(121), children: kids(1) }], `${B1}: subtitle must be text of 1 to 120 characters.`);
    one([{ type: 'section', title: 'S', collapsible: 1, children: kids(1) }], `${B1}: collapsible must be true or false.`);
    one([{ type: 'section', title: 'S', action: { type: 'text', text: 'x' }, children: kids(1) }], `${B1}: a section action must be a button or an action.`);
    one([{ type: 'section', title: 'S', action: { type: 'button', label: 'Go', to: 'nowhere' }, children: kids(1) }], `${B1} › action: button "to" goes to unknown screen "nowhere".`);
    one([{ type: 'stack', empty: '', children: kids(1) }], `${B1}: empty must be text of 1 to 120 characters.`);
    one([{ type: 'stack', columns: 2, children: kids(1) }], `${B1}: a stack has no "columns".`);
  });
  test('width and span are checked on every child, old blocks included', () => {
    one([{ type: 'row', children: [{ type: 'note', text: 'n', width: 5 }] }], `${B1} › child 1: width must be "fit" or a whole number from 1 to 4.`);
    one([{ type: 'grid', columns: 2, children: [{ type: 'note', text: 'n', span: 3 }] }], `${B1} › child 1: span 3 is wider than the grid's 2 columns.`);
    one([{ type: 'grid', columns: 2, children: [{ type: 'text', text: 'n', span: 0 }] }], `${B1} › child 1: span must be a whole number from 1 to 4.`);
    // width belongs to the row's own child, not to that child's children
    one([{ type: 'row', children: [{ type: 'stack', width: 2, children: [{ type: 'text', text: 't', width: 2 }] }] }], `${B1} › child 1 › child 1: width only applies to a child of a row.`);
    one([{ type: 'row', children: [{ type: 'card', title: 'c', children: [{ type: 'text', text: 't', width: 2 }] }] }], `${B1} › child 1 › child 1: width only applies to a child of a row.`);
  });
  test(`containers nest ${MAX_CONTAINER_DEPTH} deep, templates counting as a level`, () => {
    const nest = (n, inner = { type: 'divider' }) => (n === 0 ? inner : { type: 'stack', children: [nest(n - 1, inner)] });
    ok([nest(4)]);
    const deep = errs([nest(5)]);
    assert.deepEqual(deep, [`${B1} › child 1 › child 1 › child 1 › child 1: containers are nested more than 4 levels deep (each template around them counts as a level).`]);
    ok([coll(nest(3))]);
    assert.deepEqual(errs([coll(nest(4))]), [`${TPL} › child 1 › child 1 › child 1: containers are nested more than 4 levels deep (each template around them counts as a level).`]);
    ok([{ type: 'stack', children: [coll({ type: 'card', title: 'x', children: [nest(2)] })] }]);
  });
});

describe('cards, lines and collections', () => {
  test('a card holds elements and containers; a line holds elements', () => {
    ok([coll({ type: 'card', title: '$row.name', children: [{ type: 'row', children: [{ type: 'badge', text: 'x' }, { type: 'icon', emoji: '⭐' }] }, { type: 'ring', value: 1, goal: 2 }] })]);
    ok([coll({ type: 'line', title: '$row.name', children: [{ type: 'badge', value: '$row.name' }, { type: 'toggle', col: 'done' }] })]);
    one([coll({ type: 'line', children: [{ type: 'stack', children: [{ type: 'divider' }] }] })], `${TPL} › child 1: a line can hold toggle, stepper, action, not "stack" (also timer; from OneBase 0.14.0 also elements).`);
    one([coll({ type: 'card', children: [{ type: 'form', slot: 'ticks' }] })], `${TPL} › child 1: a card can hold collection, card, line, toggle, stepper, action, not "form" (also timer, progress; from OneBase 0.14.0 also any element or container).`);
  });
  test('collection layout, columns and gap', () => {
    ok([coll({ type: 'card', title: '$row.name' }, { layout: 'grid', columns: 3, gap: 'sm' })]);
    ok([coll({ type: 'line', title: '$row.name' }, { layout: 'scroller' })]);
    one([coll({ type: 'line' }, { layout: 'masonry' })], `${B1}: collection layout must be one of stack, row, grid, scroller.`);
    one([coll({ type: 'line' }, { columns: 2 })], `${B1}: columns only applies to a collection with layout "grid".`);
    one([coll({ type: 'line' }, { layout: 'grid', columns: 6 })], `${B1}: columns must be 2, 3 or 4.`);
    one([coll({ type: 'line' }, { gap: 'huge' })], `${B1}: gap must be one of none, xs, sm, md, lg, xl.`);
  });
  test('a template may be any element or container', () => {
    ok([coll({ type: 'text', text: '$row.name' })]);
    ok([coll({ type: 'grid', columns: 2, children: [{ type: 'icon', emoji: '🌿' }, { type: 'text', text: '$row.name' }] }, { layout: 'grid', columns: 2 })]);
    one([coll({ type: 'list', slot: 'habits' })], `${B1}: a collection needs a template that is a card or a line (from OneBase 0.14.0 also an element or a container).`);
  });
  test('templates still nest 3 deep: an element template is a level', () => {
    const nestT = (n, leaf) => (n === 0 ? leaf : { type: 'card', children: [coll(nestT(n - 1, leaf))] });
    ok([coll(nestT(2, { type: 'text', text: 'x' }))]); // card, card, text: three levels
    assert.deepEqual(errs([coll(nestT(3, { type: 'text', text: 'x' }))]), [`${TPL} › child 1 › template › child 1 › template › child 1 › template: templates are nested more than 3 levels deep.`]);
  });
});

describe('screen header and hero', () => {
  test('valid headers', () => {
    for (const header of ['band', 'compact', 'none']) ok([], { header });
    ok([], { header: 'hero', hero: { type: 'number', value: { agg: 'count', of: 'ticks' }, label: 'Ticks' } });
    ok([], { header: 'hero', hero: { type: 'row', children: [{ type: 'number', value: 1 }, { type: 'ring', value: 1, goal: 2 }] } });
  });
  test('invalid headers', () => {
    one([], 'Screen "home": header must be one of band, compact, hero, none.', { header: 'big' });
    one([], 'Screen "home": header "hero" needs a hero node (usually a number).', { header: 'hero' });
    one([], 'Screen "home": hero needs "header": "hero".', { hero: { type: 'number', value: 1 } });
    one([], 'Screen "home": hero must be an element or a container (usually a number), not "stats".', { header: 'hero', hero: { type: 'stats', slot: 'ticks', items: [] } });
    one([], 'Screen "home", hero: a number needs a value (a number, a "$row.column" token, a calc or a table aggregate).', { header: 'hero', hero: { type: 'number' } });
  });
  test('the hero is walked, addressed and counted', () => {
    const s = mk([], { header: 'hero', hero: { type: 'stack', children: [{ type: 'number', value: 1 }, { type: 'text', text: 't' }] } });
    const types = []; walkNodes(s, (n) => types.push(n.type));
    assert.deepEqual(types.slice(0, 3), ['stack', 'number', 'text']);
    assert.equal(nodeAt(s, 'home.hero/1').node.type, 'text');
    assert.equal(nodeAt(s, 'detail.hero'), null);
    assert.deepEqual(allNodes(s).slice(0, 3).map((x) => x.addr), ['home.hero', 'home.hero/0', 'home.hero/1']);
  });
});

describe('tags and longtext columns', () => {
  test('valid uses', () => ok([
    { type: 'list', slot: 'ticks', cols: { title: 'note', subtitle: 'tags' }, where: [{ col: 'tags', op: 'has', value: 'gym' }] },
    { type: 'filter', slot: 'ticks', col: 'tags' },
    { type: 'form', slot: 'ticks', fields: [{ col: 'note' }, { col: 'tags' }] },
    { type: 'collection', slot: 'ticks', template: { type: 'card', title: '$row.note', badge: '$row.tags', children: [{ type: 'action', label: 'Tag', op: 'insert', target: 'ticks', set: { tags: ['gym', 'am'], note: 'x' } }] } },
  ]));
  test('where has and tags columns', () => {
    const w = (where) => [{ type: 'list', slot: 'ticks', cols: { title: 'note' }, where }];
    one(w([{ col: 'note', op: 'has', value: 'x' }]), `${B1}: where op "has" only applies to a tags column, "note" is longtext.`);
    one(w([{ col: 'tags', op: 'has', value: ' ' }]), `${B1}: where "has" needs one tag as its value, like "work".`);
    one(w([{ col: 'tags', op: 'eq', value: 'gym' }]), `${B1}: where column "tags" is a tags column; use op "has" with one tag.`);
    one(w([{ col: 'tags', op: 'like', value: 'gym' }]), `${B1}: where op must be one of eq, ne, gt, gte, lt, lte (has for a tags column).`);
    one(w([{ col: 'note', op: 'gt', value: 'a' }]), `${B1}: where op "gt" needs a number, date or datetime column.`);
  });
  test('set, when and default', () => {
    const ins = (set) => [{ type: 'collection', slot: 'habits', template: { type: 'card', children: [{ type: 'action', label: 'Add', op: 'insert', target: 'ticks', set }] } }];
    one(ins({ tags: 'gym' }), `${TPL} › child 1: "tags" must be a list of tags, like ["work"].`);
    one(ins({ tags: [''] }), `${TPL} › child 1: "tags" must be a list of tags, like ["work"].`);
    ok(ins({ note: 'line 1\nline 2' }));
    one([{ type: 'collection', slot: 'ticks', template: { type: 'card', when: { col: 'tags', op: 'eq', value: 'x' } } }], `${TPL}: when "eq" doesn't apply to tags column "tags" (use empty or notEmpty).`);
    ok([{ type: 'collection', slot: 'ticks', template: { type: 'card', when: { col: 'tags', op: 'notEmpty' } } }]);
    const s = mk([]); s.needs[1].columns[3].default = 'Dear diary';
    assert.deepEqual(validateSpec(s), []);
    s.needs[1].columns[4].default = 'x';
    assert.deepEqual(validateSpec(s), ['Slot "ticks", column "tags": default must be a plain tags value (number, text or boolean columns only).']);
  });
  test('an unknown kind lists the new ones', () => {
    const s = mk([]); s.needs[0].columns[0].kind = 'blob';
    assert.deepEqual(validateSpec(s), ['Slot "habits", column "name": kind must be date, datetime, number, text, boolean, choice, duration or ref (from OneBase 0.14.0 also tags or longtext, from 0.15.0 also time or weekday).']);
  });
  test('a chart x or a stats sum does not take them', () => {
    one([{ type: 'stats', slot: 'ticks', items: [{ agg: 'sum', col: 'note' }] }], `${B1}: stat column "note" must be number.`);
  });
});

describe('minVersion 0.14.0 gating', () => {
  const NEED = 'which need OneBase 0.14.0. Add "minVersion": "0.14.0" to the spec.';
  // Without minVersion, and (unless keepKinds) without the tags and longtext columns of NEEDS.
  const without = (blocks, extra, mutate, keepKinds = false) => { const s = mk(blocks, extra); delete s.minVersion; if (!keepKinds) s.needs[1].columns.splice(3, 2); if (mutate) mutate(s); return validateSpec(s); };
  test('each new piece names itself and the version', () => {
    assert.deepEqual(without([{ type: 'stack', children: [{ type: 'note', text: 'x' }] }]), [`This interface uses containers, ${NEED}`]);
    assert.deepEqual(without([{ type: 'divider' }]), [`This interface uses elements, ${NEED}`]);
    assert.deepEqual(without([coll({ type: 'line', title: '$row.name' }, { layout: 'grid' })]), [`This interface uses collection layouts, ${NEED}`]);
    assert.deepEqual(without([{ type: 'card', title: { agg: 'count', of: 'ticks' } }]), [`This interface uses table aggregates, ${NEED}`]);
    assert.deepEqual(without([{ type: 'card', title: { calc: 'trend', agg: 'count', of: 'ticks', period: 'week' } }]), [`This interface uses trend, ${NEED}`]);
    assert.deepEqual(without([{ type: 'list', slot: 'ticks', cols: { title: 'day' }, where: [{ col: 'tags', op: 'has', value: 'x' }] }], {}, null, true), [`This interface uses where has, tags columns, long text columns, ${NEED}`]);
    assert.deepEqual(without([], { header: 'compact' }), [`This interface uses screen headers, ${NEED}`]);
    assert.deepEqual(without([], {}, (s) => { s.needs[1].columns.splice(4, 1); }, true), [`This interface uses long text columns, ${NEED}`]);
    assert.deepEqual(without([]), []);
  });
  test('an older minVersion is not enough; a newer one is fine', () => {
    const s = mk([{ type: 'divider' }]); s.needs[1].columns.splice(3, 2);
    s.minVersion = '0.13.0';
    assert.deepEqual(validateSpec(s), [`This interface uses elements, ${NEED}`]);
    s.minVersion = '0.14.0';
    assert.deepEqual(validateSpec(s), []);
    assert.equal(isToolkitSpec(s), true);
    assert.equal(isToolkitSpec({ minVersion: '0.5.0' }), false);
    assert.equal(isToolkitSpec({}), false);
  });
  test('the feature list (lint can show the same names)', () => {
    assert.deepEqual(FEATURES_0_14.map((f) => f.name), ['containers', 'elements', 'collection layouts', 'table aggregates', 'trend', 'where has', 'screen headers', 'tags columns', 'long text columns']);
  });
});

describe('limits', () => {
  // One block of exactly `total` nodes: a stack of stacks of dividers.
  const fill = (total) => {
    const kids = [];
    let left = total - 1;
    while (left > 0) { const k = Math.min(left - 1, 12); kids.push({ type: 'stack', children: Array.from({ length: Math.max(k, 1) }, () => ({ type: 'divider' })) }); left -= Math.max(k, 1) + 1; }
    return { type: 'stack', children: kids };
  };
  test('100 nodes per screen with minVersion 0.14.0', () => {
    assert.equal(countNodes(fill(99)), 99);
    ok([fill(99)]); // + the list = 100
    const s = mk([fill(100)]);
    assert.equal(s.screens[0].blocks.reduce((n, b) => n + countNodes(b), 0), 101);
    assert.deepEqual(validateSpec(s), ['Screen "home": at most 100 blocks and nested items per screen.']);
  });
  test('old specs keep 60', () => {
    const s = mk([{ type: 'card', title: 'c', children: [{ type: 'action', label: 'a', op: 'insert', target: 'ticks' }] }]);
    delete s.minVersion; s.needs[1].columns.splice(3, 2);
    s.screens[0].blocks = [...Array.from({ length: 6 }, () => ({ type: 'card', title: 'c', children: Array.from({ length: 6 }, () => ({ type: 'card', title: 'd', children: [{ type: 'action', label: 'a', op: 'insert', target: 'ticks' }] })) })), s.screens[0].blocks[1]];
    assert.ok(validateSpec(s).includes('Screen "home": at most 60 blocks and nested items per screen.'));
    s.minVersion = '0.14.0';
    assert.ok(!validateSpec(s).some((e) => /blocks and nested items/.test(e)));
  });
  test('filters, searches and calculators in containers count toward the per-screen limits', () => {
    const f = { type: 'filter', slot: 'ticks', col: 'mood' };
    one([f, { type: 'stack', children: [clone(f), clone(f)] }], 'Screen "home": at most 2 filter blocks per screen.');
  });
  test('the hero counts toward the node limit', () => {
    const hero = { type: 'grid', columns: 4, children: Array.from({ length: 12 }, () => ({ type: 'number', value: 1 })) };
    assert.equal(countNodes(hero), 13);
    ok([fill(86)], { header: 'hero', hero }); // 86 + list + 13 = 100
    const s = mk([fill(87)], { header: 'hero', hero });
    assert.deepEqual(validateSpec(s), ['Screen "home": at most 100 blocks and nested items per screen.']);
  });
});

describe('walkers see nested nodes', () => {
  const s = mk([
    { type: 'section', title: 'S', action: { type: 'button', label: 'Add', to: 'detail' }, children: [
      { type: 'form', slot: 'habits', fields: [{ col: 'goal', control: 'stepper', step: 5 }] },
      coll({ type: 'grid', columns: 2, children: [{ type: 'text', text: '$row.name', open: 'detail' }, { type: 'card', children: [{ type: 'toggle', col: 'done' }] }] }),
    ] },
  ]);
  test('the spec is valid', () => assert.deepEqual(validateSpec(s), []));
  test('allNodes: addresses, enclosing rows and template flags', () => {
    assert.deepEqual(allNodes(s).filter((x) => x.screen === 'home').map((x) => [x.addr, x.node.type, x.rows.join(','), x.inTemplate]), [
      ['home.0', 'section', '', false],
      ['home.0/a', 'button', '', false],
      ['home.0/0', 'form', '', false],
      ['home.0/1', 'collection', '', false],
      ['home.0/1/t', 'grid', 'habits', true],
      ['home.0/1/t/0', 'text', 'habits', true],
      ['home.0/1/t/1', 'card', 'habits', true],
      ['home.0/1/t/1/0', 'toggle', 'habits', true],
      ['home.1', 'list', '', false],
    ]);
  });
  test('nodeAt follows container children, templates and the section action', () => {
    for (const x of allNodes(s)) assert.equal(nodeAt(s, x.addr).node, x.node, x.addr);
    assert.deepEqual(nodeAt(s, 'home.0/1/t/1/0').slots, ['habits']);
    assert.equal(nodeAt(s, 'home.0/9'), null);
    assert.equal(nodeAt(s, 'home.1/a'), null);
  });
  test('walkNodes and countNodes include the section action', () => {
    const types = []; walkNodes(s, (n) => types.push(n.type));
    assert.deepEqual(types, ['section', 'button', 'form', 'collection', 'grid', 'text', 'card', 'toggle', 'list', 'note']);
    assert.equal(countNodes(s.screens[0].blocks[0]), 8);
  });
  test('fieldSettings finds a form in a container (the edit sheet uses its settings)', () => {
    assert.deepEqual(fieldSettings(s, 'habits', 'goal'), { col: 'goal', control: 'stepper', step: 5 });
  });
  test('rowSlotsOf: a template element with open opens the screen for its row', () => {
    assert.deepEqual(rowSlotsOf(s, 'detail'), ['habits']);
  });
});

describe('old specs are unchanged', () => {
  test('every gallery and seed spec still validates and uses no 0.14.0 feature', () => {
    const all = [...CATALOG.filter((c) => c.spec).map((c) => [c.key, c.spec]), ...GALLERY.map((g) => [g.key, g.spec])];
    for (const [key, sp] of all) {
      assert.deepEqual(validateSpec(sp), [], key);
      assert.deepEqual(FEATURES_0_14.filter((f) => f.uses(sp)).map((f) => f.name), [], key);
    }
  });
  test('allNodes agrees with walkNodes on every old spec', () => {
    for (const c of CATALOG.filter((x) => x.spec)) {
      const a = []; walkNodes(c.spec, (n) => a.push(n));
      assert.deepEqual(allNodes(c.spec).map((x) => x.node), a, c.key);
    }
  });
});

describe('checkToolkitNode in isolation (the hooks contract)', () => {
  test('it returns errors and calls checkChild for each child with the container depth and parent', () => {
    const seen = [];
    const tk = { slots: {}, checkChild: (c, at, env) => { seen.push([at, env.cdepth, env.parent]); return [`${at}: child`]; }, checkWhen: () => [], checkCalc: () => [], checkWhereRange: () => [], scopeError: () => null, openTarget: () => [] };
    const out = checkToolkitNode({ type: 'row', children: [{ type: 'divider' }, { type: 'text', text: 'x' }] }, 'X', { screenId: 'home', rows: [], tdepth: 0, level: 0 }, tk);
    assert.deepEqual(out, ['X › child 1: child', 'X › child 2: child']);
    assert.deepEqual(seen, [['X › child 1', 1, 'row'], ['X › child 2', 1, 'row']]);
  });
});
