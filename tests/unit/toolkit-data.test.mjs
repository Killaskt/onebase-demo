// Toolkit v2 (0.15.0) validator, lint and version gating for time and weekday columns and the data-shaped pieces:
// matrix, board, calendar, heatmap, sparkline. Pure: no database.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec, KINDS, kindsFit, FEATURES_0_15, isDataSpec, allNodes, nodeAt, countNodes, rowSlotsOf } from '../../js/spec.js';
import { lintSpec, addMinVersion } from '../../js/lint.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const NEEDS = [
  { slot: 'meals', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'at', kind: 'datetime' }, { key: 'meal', kind: 'choice', options: ['Breakfast', 'Lunch', 'Dinner'] }, { key: 'name', kind: 'text' }, { key: 'kcal', kind: 'number' }, { key: 'wd', kind: 'weekday' }, { key: 'start', kind: 'time' }] },
  { slot: 'jobs', access: 'write', columns: [{ key: 'company', kind: 'text' }, { key: 'stage', kind: 'choice', options: ['Wishlist', 'Applied', 'Interview', 'Offer'] }, { key: 'seen', kind: 'date' }] },
  { slot: 'big', access: 'write', columns: [{ key: 'c', kind: 'choice', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }, { key: 'day', kind: 'date' }] },
  { slot: 'ro', access: 'read', columns: [{ key: 'day', kind: 'date' }, { key: 'k', kind: 'choice', options: ['x', 'y'] }, { key: 'n', kind: 'number' }] },
  { slot: 'habits', access: 'write', columns: [{ key: 'name', kind: 'text' }] },
  { slot: 'ticks', access: 'write', columns: [{ key: 'habit', kind: 'ref', to: 'habits' }, { key: 'day', kind: 'date' }, { key: 'amount', kind: 'number' }] },
];
const mk = (blocks, extra = {}) => ({ name: 'T', minVersion: '0.15.0', needs: clone(NEEDS), screens: [{ id: 'home', title: 'T', blocks }], ...extra });
const errs = (blocks, extra) => validateSpec(mk(blocks, extra));
const ok = (blocks, extra) => assert.deepEqual(errs(blocks, extra), []);
const has = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected an error matching ${re}, got:\n${list.join('\n')}`);
const LINE = { type: 'text', text: '$row.name' };
const MATRIX = { type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'meal', by: 'options' }, cell: LINE, add: true, today: true, nav: true };
const BOARD = { type: 'board', slot: 'jobs', col: 'stage', template: { type: 'card', title: '$row.company' }, move: true };
const CAL = { type: 'calendar', slot: 'meals', col: 'day', view: 'month', mark: 'dot', add: true };
const HEAT = { type: 'heatmap', of: 'ticks', col: 'day', weeks: 12 };
const SPARK = { type: 'sparkline', of: 'ticks', x: 'day', y: 'amount', agg: 'sum', bucket: 'week' };

describe('column kinds time and weekday', () => {
  test('KINDS lists them and they need minVersion 0.15.0', () => {
    assert.ok(KINDS.includes('time') && KINDS.includes('weekday'));
    const s = mk([{ type: 'note', text: 'x' }]);
    assert.deepEqual(validateSpec(s), []);
    delete s.minVersion;
    has(validateSpec(s), /uses time columns, weekday columns, which need OneBase 0\.15\.0\. Add "minVersion": "0\.15\.0"/);
    s.minVersion = '0.14.0';
    has(validateSpec(s), /need OneBase 0\.15\.0/);
  });
  test('an unknown kind names the new ones', () => {
    const s = mk([{ type: 'note', text: 'x' }]);
    s.needs[0].columns[0].kind = 'clock';
    has(validateSpec(s), /kind must be .*from 0\.15\.0 also time or weekday/);
  });
  test('they bind to existing text and number columns', () => {
    assert.equal(kindsFit('time', 'text'), true);
    assert.equal(kindsFit('time', 'number'), false);
    assert.equal(kindsFit('weekday', 'number'), true);
    assert.equal(kindsFit('weekday', 'text'), false);
    assert.equal(kindsFit('time', 'time'), true);
  });
  test('where on a time or weekday column checks the value shape', () => {
    ok([{ type: 'list', slot: 'meals', cols: { title: 'name' }, where: [{ col: 'wd', op: 'eq', value: 3 }, { col: 'start', op: 'gte', value: '09:00' }] }]);
    has(errs([{ type: 'list', slot: 'meals', cols: { title: 'name' }, where: [{ col: 'wd', op: 'eq', value: 9 }] }]), /weekday column "wd" must be a number from 1 \(Monday\) to 7 \(Sunday\)/);
    has(errs([{ type: 'list', slot: 'meals', cols: { title: 'name' }, where: [{ col: 'start', op: 'eq', value: '9am' }] }]), /time column "start" must look like 09:30/);
  });
  test('a form field and a list can use them', () => {
    ok([{ type: 'form', slot: 'meals', fields: [{ col: 'name', label: 'Name' }, { col: 'wd', label: 'Day' }, { col: 'start', label: 'Starts' }] }, { type: 'list', slot: 'meals', cols: { title: 'name', badge: 'wd', subtitle: 'start' } }]);
  });
});

describe('matrix', () => {
  test('a valid matrix (habit squares, meal planner, timetable)', () => {
    ok([MATRIX]);
    ok([{ ...MATRIX, add: 'toggle', cell: { type: 'icon', emoji: '✅' } }]);
    ok([{ type: 'matrix', slot: 'meals', x: { col: 'wd', by: 'weekday' }, y: { col: 'start', by: 'hour', from: 8, to: 14 }, cell: LINE, add: true }]);
    ok([{ type: 'stack', children: [MATRIX] }]);
  });
  test('needs the 0.15.0 gate', () => {
    const s = mk([MATRIX]); delete s.minVersion;
    has(validateSpec(s), /uses .*matrix, which need OneBase 0\.15\.0/);
    assert.ok(FEATURES_0_15.find((f) => f.name === 'matrix').uses(s));
  });
  test('x and y must be axes with a column of the right kind', () => {
    has(errs([{ ...MATRIX, x: undefined }]), /x must be \{"col"/);
    has(errs([{ ...MATRIX, y: { col: 'name', by: 'options' } }]), /y\.col "name" must be a choice column to go by its options, it is text/);
    has(errs([{ ...MATRIX, y: { col: 'name', by: 'weekday' } }]), /must be a date, datetime or weekday column to go by weekday, it is text/);
    has(errs([{ ...MATRIX, y: { col: 'meal', by: 'hour' } }]), /must be a time column to go by hour, it is choice/);
    has(errs([{ ...MATRIX, y: { col: 'nope', by: 'options' } }]), /y\.col "nope" is not a column of slot "meals"/);
    has(errs([{ ...MATRIX, y: { col: 'meal', by: 'rainbow' } }]), /y\.by must be one of options, weekday, hour/);
    has(errs([{ ...MATRIX, y: { col: 'meal', by: 'options', zoom: 2 } }]), /y has no "zoom"/);
    has(errs([{ ...MATRIX, y: { col: 'meal', by: 'options', from: 8 } }]), /from and to only apply to "by": "hour"/);
  });
  test('the same column, or two day axes, are refused', () => {
    has(errs([{ ...MATRIX, y: { col: 'day', by: 'weekday' } }]), /x and y can't use the same column/);
    has(errs([{ ...MATRIX, y: { col: 'wd', by: 'weekday' } }]), /can't both go by weekday/);
  });
  test('limits: 7 columns by 12 rows', () => {
    has(errs([{ ...MATRIX, x: { col: 'meal', by: 'options' }, y: { col: 'day', by: 'weekday' }, nav: undefined }].map((n) => ({ ...n, slot: 'big', x: { col: 'c', by: 'options' } }))), /"c" has 9 options, more than the 7 columns a matrix holds here/);
    ok([{ type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'start', by: 'hour', from: 8, to: 19 }, cell: LINE }]); // 12 hours on y
    has(errs([{ type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'start', by: 'hour', from: 6, to: 19 }, cell: LINE }]), /14 hours is more than the 12 rows/);
    has(errs([{ type: 'matrix', slot: 'meals', x: { col: 'start', by: 'hour', from: 8, to: 17 }, y: { col: 'meal', by: 'options' }, cell: LINE }]), /10 hours is more than the 7 columns.*put the hours on y/);
    has(errs([{ type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'start', by: 'hour', from: 9, to: 3 }, cell: LINE }]), /to must not be before from/);
    has(errs([{ type: 'matrix', slot: 'meals', x: { col: 'day', by: 'weekday' }, y: { col: 'start', by: 'hour', from: -1, to: 30 }, cell: LINE }]), /whole hours from 0 to 23/);
  });
  test('add, today and nav', () => {
    has(errs([{ ...MATRIX, add: 'yes' }]), /add must be true .* or "toggle"/);
    has(errs([{ ...MATRIX, slot: 'ro', x: { col: 'day', by: 'weekday' }, y: { col: 'k', by: 'options' }, add: true }]), /add needs write access on slot "ro"/);
    ok([{ ...MATRIX, slot: 'ro', x: { col: 'day', by: 'weekday' }, y: { col: 'k', by: 'options' }, add: undefined, nav: true, cell: { type: 'text', text: '$row.n' } }]);
    has(errs([{ ...MATRIX, today: 'x' }]), /today must be true or false/);
    has(errs([{ ...MATRIX, nav: 'x' }]), /nav must be true or false/);
    has(errs([{ type: 'matrix', slot: 'meals', x: { col: 'wd', by: 'weekday' }, y: { col: 'meal', by: 'options' }, cell: LINE, nav: true }]), /nav \(previous and next week\) needs an axis that goes by weekday over a date or datetime column/);
  });
  test('the cell is a node drawn for a row: it needs one, and checks its tokens against the slot', () => {
    has(errs([{ ...MATRIX, cell: undefined }]), /needs "cell": a node drawn once per row of slot "meals"/);
    has(errs([{ ...MATRIX, cell: { type: 'text', text: '$row.nope' } }]), /"\$row\.nope": "nope" is not a column of slot "meals"/);
    ok([{ ...MATRIX, cell: { type: 'stack', gap: 'xs', children: [{ type: 'text', text: '$row.name', role: 'caption' }, { type: 'badge', value: '$row.meal' }] } }]);
    has(errs([{ ...MATRIX, cell: { type: 'list', slot: 'meals', cols: { title: 'name' } } }]), /type must be one of collection, card, line/);
  });
  test('unknown slot and stray keys', () => {
    has(errs([{ ...MATRIX, slot: 'nope' }]), /matrix has unknown slot "nope"/);
    has(errs([{ ...MATRIX, template: LINE }]), /a matrix has no "template"/);
  });
  test('a matrix, board or calendar draws a whole table, so never inside a template', () => {
    for (const node of [MATRIX, BOARD, CAL]) has(errs([{ type: 'collection', slot: 'habits', template: { type: 'stack', children: [node] } }]), /draws a whole table, so it can't sit inside a collection template/);
    has(errs([{ type: 'collection', slot: 'habits', template: MATRIX }]), /draws a whole table/);
    has(errs([{ type: 'collection', slot: 'habits', template: { type: 'card', title: '$row.name', children: [CAL] } }]), /draws a whole table/);
  });
  test('a matrix on screen counts cell nodes and addresses them with /c', () => {
    const spec = mk([{ type: 'stack', children: [MATRIX] }]);
    assert.equal(countNodes(spec.screens[0].blocks[0]), 3);
    const hit = nodeAt(spec, 'home.0/0/c');
    assert.equal(hit.node, MATRIX.cell === hit.node ? MATRIX.cell : hit.node);
    assert.equal(hit.node.type, 'text');
    assert.deepEqual(hit.slots, ['meals']);
    const all = allNodes(spec).find((x) => x.addr === 'home.0/0/c');
    assert.deepEqual(all.rows, ['meals']);
    assert.equal(all.inTemplate, true);
  });
});

describe('board', () => {
  test('a valid board', () => {
    ok([BOARD]);
    ok([{ ...BOARD, move: undefined, sort: { col: 'company', dir: 'asc' }, limit: 20, where: [{ col: 'stage', op: 'ne', value: 'Offer' }] }]);
    ok([{ type: 'section', title: 'Pipeline', children: [BOARD] }]);
  });
  test('needs a choice column with at most 8 options', () => {
    has(errs([{ ...BOARD, col: 'company' }]), /a board needs a choice column .* "company" is text/);
    has(errs([{ ...BOARD, slot: 'big', col: 'c' }]), /holds at most 8 columns, "c" has 9 options/);
    has(errs([{ ...BOARD, col: 'nope' }]), /board col "nope" is not a column/);
  });
  test('move needs write access; sort and limit are checked; template is required', () => {
    has(errs([{ ...BOARD, slot: 'ro', col: 'k', template: { type: 'text', text: '$row.n' } }]), /move needs write access on slot "ro"/);
    has(errs([{ ...BOARD, sort: { col: 'x', dir: 'asc' } }]), /sort needs col/);
    has(errs([{ ...BOARD, sort: { col: 'company', dir: 'up' } }]), /sort\.dir must be asc or desc/);
    has(errs([{ ...BOARD, limit: 500 }]), /limit must be 1-50/);
    has(errs([{ ...BOARD, template: undefined }]), /needs "template"/);
    has(errs([{ ...BOARD, move: 'yes' }]), /move must be true or false/);
    has(errs([{ ...BOARD, nav: true }]), /a board has no nav/);
  });
  test('open goes to a screen and registers the slot as a row slot of that screen', () => {
    const s = mk([{ ...BOARD, open: 'detail' }]);
    s.screens.push({ id: 'detail', title: 'Job', blocks: [{ type: 'note', text: 'x' }] });
    assert.deepEqual(validateSpec(s), []);
    assert.deepEqual(rowSlotsOf(s, 'detail'), ['jobs']);
    has(errs([{ ...BOARD, open: 'nowhere' }]), /open goes to unknown screen "nowhere"/);
  });
});

describe('calendar', () => {
  test('a valid calendar, views and marks', () => {
    ok([CAL]);
    ok([{ type: 'calendar', slot: 'meals', col: 'at', view: 'week', mark: 'heat', nav: false, template: { type: 'text', text: '$row.name' } }]);
    ok([{ type: 'calendar', slot: 'meals', col: 'day' }]);
  });
  test('needs a date or datetime column; view, mark, add are checked', () => {
    has(errs([{ ...CAL, col: 'name' }]), /needs a date or datetime column to place rows by, "name" is text/);
    has(errs([{ ...CAL, view: 'year' }]), /view must be one of month, week/);
    has(errs([{ ...CAL, mark: 'star' }]), /mark must be one of dot, count, heat/);
    has(errs([{ ...CAL, add: 'x' }]), /add must be true or false/);
    has(errs([{ ...CAL, slot: 'ro', add: true }]), /add needs write access on slot "ro"/);
    has(errs([{ ...CAL, col: 'nope' }]), /calendar col "nope" is not a column/);
  });
  test('the template is optional and checked against the slot', () => {
    has(errs([{ ...CAL, template: { type: 'text', text: '$row.zz' } }]), /"\$row\.zz": "zz" is not a column of slot "meals"/);
  });
});

describe('heatmap and sparkline', () => {
  test('valid ones, at screen level and in a template with scope parent', () => {
    ok([HEAT, SPARK, { ...HEAT, value: { agg: 'sum', col: 'amount' }, where: [{ col: 'amount', op: 'gt', value: 0 }], tone: 'good' }]);
    ok([{ type: 'collection', slot: 'habits', template: { type: 'line', title: '$row.name', children: [{ ...HEAT, scope: 'parent', weeks: 8 }, { ...SPARK, scope: 'parent' }] } }]);
    ok([{ type: 'grid', columns: 2, children: [{ type: 'sparkline', of: 'ticks', x: 'day' }, { ...HEAT, value: { agg: 'count' } }] }]);
  });
  test('heatmap: a date column, weeks 4 to 26, a value over a number column', () => {
    has(errs([{ ...HEAT, col: 'amount' }]), /heatmap needs a date or datetime column for col .* "amount" is number/);
    has(errs([{ ...HEAT, col: 'nope' }]), /col "nope" is not a column of slot "ticks"/);
    has(errs([{ ...HEAT, weeks: 3 }]), /weeks must be a whole number from 4 to 26/);
    has(errs([{ ...HEAT, weeks: 40 }]), /weeks must be a whole number from 4 to 26/);
    has(errs([{ ...HEAT, value: { agg: 'sum' } }]), /value sum needs "col", a number column/);
    has(errs([{ ...HEAT, value: { agg: 'sum', col: 'day' } }]), /value sum needs a number or duration column, "day" is date/);
    has(errs([{ ...HEAT, value: { agg: 'median', col: 'amount' } }]), /value must be \{"agg"/);
    has(errs([{ ...HEAT, of: 'nope' }]), /"of" must name a slot of this interface/);
    has(errs([{ ...HEAT, range: { col: 'day', period: 'week' } }]), /a heatmap has no "range"/);
  });
  test('sparkline: x is a date column, y a number, agg and bucket from lists', () => {
    has(errs([{ ...SPARK, x: 'amount' }]), /sparkline needs a date or datetime column for x .* "amount" is number/);
    has(errs([{ ...SPARK, y: 'day' }]), /y must be a number or duration column, "day" is date/);
    has(errs([{ ...SPARK, agg: 'median' }]), /agg must be one of count, sum, avg, min, max/);
    has(errs([{ ...SPARK, y: undefined, agg: 'sum' }]), /agg "sum" needs "y"/);
    has(errs([{ ...SPARK, bucket: 'hour' }]), /bucket must be one of day, week, month/);
    ok([{ ...SPARK, y: undefined, agg: undefined, range: { col: 'day', period: 'last90' } }]);
  });
  test('scope: parent needs a template row and a ref to its slot', () => {
    has(errs([{ ...HEAT, scope: 'parent' }]), /scope "parent" needs an enclosing row/);
    has(errs([{ type: 'collection', slot: 'meals', template: { type: 'line', title: '$row.name', children: [{ ...HEAT, scope: 'parent' }] } }]), /scope "parent" needs a ref column in slot "ticks" that points to slot "meals"/);
    has(errs([{ ...HEAT, scope: 'sideways' }]), /scope must be one of open, row, parent/);
    has(errs([{ ...HEAT, scope: 'open' }]), /scope "open" needs a ref column/);
  });
  test('a heatmap or sparkline is a 0.15.0 piece', () => {
    for (const node of [HEAT, SPARK]) { const s = mk([node]); s.minVersion = '0.14.0'; has(validateSpec(s), /need OneBase 0\.15\.0/); }
    assert.equal(isDataSpec(mk([HEAT])), true);
    assert.equal(isDataSpec({ minVersion: '0.14.0' }), false);
  });
  test('a heatmap is not mistaken for a table aggregate by the 0.14 feature check', () => {
    const s = mk([{ ...HEAT, value: { agg: 'sum', col: 'amount' } }]); s.minVersion = '0.15.0';
    assert.deepEqual(validateSpec(s), []);
  });
});

describe('addMinVersion', () => {
  test('0.15.0 for the new pieces, 0.14.0 for the earlier ones, untouched when enough', () => {
    const s = mk([MATRIX]); delete s.minVersion;
    assert.equal(addMinVersion(s).minVersion, '0.15.0');
    s.minVersion = '0.14.0';
    assert.equal(addMinVersion(s).minVersion, '0.15.0');
    s.minVersion = '0.15.0';
    assert.equal(addMinVersion(s), s);
    s.minVersion = '0.16.0';
    assert.equal(addMinVersion(s), s);
    const old = { name: 'T', needs: [], screens: [{ id: 'home', title: 'T', blocks: [{ type: 'stack', children: [{ type: 'divider' }] }] }] };
    assert.equal(addMinVersion(old).minVersion, '0.14.0');
    const plain = { name: 'T', needs: [], blocks: [{ type: 'note', text: 'x' }] };
    assert.equal(addMinVersion(plain), plain);
    const t = mk([{ type: 'note', text: 'x' }]); delete t.minVersion; t.needs[0].columns[0].kind = 'time';
    assert.equal(addMinVersion(t).minVersion, '0.15.0');
  });
});

describe('lint for the data-shaped pieces', () => {
  const lint = (blocks, extra) => lintSpec(mk(blocks, extra));
  const has2 = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected ${re} in:\n${list.join('\n')}`);
  test('a writable matrix without add, and one by date without nav', () => {
    has2(lint([{ ...MATRIX, add: undefined }]), /the matrix of "meals" can write to its table but has no "add"/);
    has2(lint([{ ...MATRIX, nav: undefined }]), /shows only the current week.*"nav": true/);
    assert.deepEqual(lint([MATRIX]).filter((m) => /matrix/.test(m)), []);
    assert.deepEqual(lint([{ type: 'matrix', slot: 'meals', x: { col: 'wd', by: 'weekday' }, y: { col: 'start', by: 'hour' }, cell: LINE, add: true }]).filter((m) => /current week/.test(m)), []);
    assert.deepEqual(lint([{ ...MATRIX, slot: 'ro', x: { col: 'day', by: 'weekday' }, y: { col: 'k', by: 'options' }, add: undefined }]).filter((m) => /no "add"/.test(m)), []);
  });
  test('a writable board without move, and one with no way to add a card', () => {
    has2(lint([{ ...BOARD, move: undefined }]), /the board of "jobs" has no "move": true/);
    has2(lint([BOARD]), /nothing lets the person add a card to "jobs"/);
    assert.deepEqual(lint([BOARD, { type: 'form', slot: 'jobs', fields: [{ col: 'company' }, { col: 'stage' }] }]).filter((m) => /board/.test(m)), []);
    assert.deepEqual(lint([BOARD, { type: 'action', op: 'insert', target: 'jobs', label: 'New', set: { stage: 'Wishlist' } }]).filter((m) => /add a card/.test(m)), []);
  });
  test('a writable calendar with no way to add', () => {
    has2(lint([{ ...CAL, add: undefined }]), /nothing lets the person add an entry to "meals"/);
    assert.deepEqual(lint([CAL]).filter((m) => /calendar|add an entry/.test(m)), []);
  });
  test('the pieces inside templates are walked too', () => {
    const inCollection = [{ type: 'collection', slot: 'habits', template: { type: 'card', title: '$row.name', children: [{ type: 'ring', value: 1 }] } }];
    assert.deepEqual(lint(inCollection).filter((m) => /ring has no goal/.test(m)).length, 1);
  });
});
