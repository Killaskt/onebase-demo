// Toolkit v2 (0.15.0): the pure maths of the data-shaped pieces (js/data-shapes.js): axes, placing rows, board columns,
// month and week grids, the heatmap grid and the sparkline path. No database, no DOM.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../js/data-shapes.js';

const NOW = new Date(2026, 5, 17, 10, 0, 0); // Wed 17 Jun 2026
const row = (id, values) => ({ id, values });

describe('weeks', () => {
  test('weekDays: Monday first, offsets move whole weeks, Sunday still belongs to the week it ends', () => {
    assert.deepEqual(S.weekDays(NOW), ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-21']);
    assert.equal(S.weekDays(NOW, 1)[0], '2026-06-22');
    assert.equal(S.weekDays(NOW, -2)[0], '2026-06-01');
    assert.equal(S.weekDays(new Date(2026, 5, 21, 23, 0))[0], '2026-06-15'); // Sunday
    assert.equal(S.weekDays(new Date(2026, 5, 22, 0, 5))[0], '2026-06-22'); // Monday
    assert.equal(S.weekDays(new Date(2026, 11, 30), 1)[6], '2027-01-10'); // across the year end
  });
  test('weekTitle', () => {
    assert.equal(S.weekTitle(S.weekDays(NOW)), '15 – 21 Jun');
    assert.equal(S.weekTitle(S.weekDays(new Date(2026, 5, 29))), '29 Jun – 5 Jul');
  });
});

describe('matrix axes', () => {
  const choice = { kind: 'choice', options: ['Breakfast', 'Lunch', 'Dinner'] };
  test('options: one position per option, nothing else', () => {
    const a = S.matrixAxis({ col: 'meal', by: 'options' }, choice);
    assert.deepEqual(a.keys, ['Breakfast', 'Lunch', 'Dinner']);
    assert.equal(S.axisIndex(a, 'Lunch'), 1);
    assert.equal(S.axisIndex(a, 'Brunch'), -1);
    assert.equal(S.axisIndex(a, null), -1);
    assert.equal(S.axisFill(a, 2), 'Dinner');
    assert.equal(S.axisName(a, 0), 'Breakfast');
    assert.equal(a.nav, false);
  });
  test('weekday over a date column: the days of the shown week, today marked, a date or datetime lands on its day', () => {
    const a = S.matrixAxis({ col: 'day', by: 'weekday' }, { kind: 'date' }, { now: NOW });
    assert.equal(a.keys[0], '2026-06-15');
    assert.equal(a.today, 2);
    assert.deepEqual(a.range, { from: '2026-06-15', to: '2026-06-21' });
    assert.equal(a.nav, true);
    assert.equal(S.axisIndex(a, '2026-06-17'), 2);
    assert.equal(S.axisIndex(a, '2026-06-21T23:59'), 6);
    assert.equal(S.axisIndex(a, '2026-06-22'), -1);
    assert.equal(S.axisFill(a, 4), '2026-06-19');
    assert.equal(S.axisName(a, 2), 'Wednesday 17');
    const next = S.matrixAxis({ col: 'day', by: 'weekday' }, { kind: 'date' }, { now: NOW, offset: 1 });
    assert.equal(next.today, -1);
    assert.equal(S.axisFill(S.matrixAxis({ col: 'at', by: 'weekday' }, { kind: 'datetime' }, { now: NOW }), 0), '2026-06-15T09:00');
  });
  test('weekday over a weekday column: always Monday to Sunday, no nav, today by the clock', () => {
    const a = S.matrixAxis({ col: 'wd', by: 'weekday' }, { kind: 'weekday' }, { now: NOW });
    assert.deepEqual(a.keys, [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(a.nav, false);
    assert.equal(a.range, null);
    assert.equal(a.today, 2);
    assert.equal(S.axisIndex(a, 3), 2);
    assert.equal(S.axisIndex(a, '7'), 6);
    assert.equal(S.axisIndex(a, 0), -1);
    assert.equal(S.axisIndex(a, 8), -1);
    assert.equal(S.axisFill(a, 4), '5');
    assert.equal(S.axisName(a, 0), 'Monday');
  });
  test('hour over a time column: from..to, a time lands on its hour', () => {
    const a = S.matrixAxis({ col: 'start', by: 'hour', from: 8, to: 12 }, { kind: 'time' });
    assert.deepEqual(a.labels, ['08:00', '09:00', '10:00', '11:00', '12:00']);
    assert.equal(S.axisIndex(a, '09:30'), 1);
    assert.equal(S.axisIndex(a, '7:59'), -1);
    assert.equal(S.axisIndex(a, '12:45'), 4);
    assert.equal(S.axisIndex(a, '13:00'), -1);
    assert.equal(S.axisFill(a, 2), '10:00');
    assert.equal(S.matrixAxis({ col: 's', by: 'hour' }, { kind: 'time' }).keys.length, 10); // defaults: 8 to 17
  });
  test('placeRows: rows land in cells in order, rows off the grid are dropped', () => {
    const x = S.matrixAxis({ col: 'day', by: 'weekday' }, { kind: 'date' }, { now: NOW });
    const y = S.matrixAxis({ col: 'meal', by: 'options' }, choice);
    const rows = [row(1, { day: '2026-06-17', meal: 'Lunch' }), row(2, { day: '2026-06-17', meal: 'Lunch' }), row(3, { day: '2026-06-15', meal: 'Dinner' }), row(4, { day: '2026-07-01', meal: 'Lunch' }), row(5, { day: '2026-06-16', meal: 'Tea' })];
    const cells = S.placeRows(rows, x, y);
    assert.deepEqual([...cells.keys()], ['2,1', '0,2']);
    assert.deepEqual(cells.get('2,1').map((r) => r.id), [1, 2]);
  });
});

describe('board', () => {
  const opts = ['Wishlist', 'Applied', 'Interview'];
  test('one column per option in order; unknown or empty values go to Other, shown only when used', () => {
    const rows = [row(1, { stage: 'Applied' }), row(2, { stage: 'Wishlist' }), row(3, { stage: 'Applied' }), row(4, { stage: 'Hired' }), row(5, { stage: null })];
    const cols = S.boardColumns(opts, rows, 'stage');
    assert.deepEqual(cols.map((c) => [c.option, c.rows.map((r) => r.id)]), [['Wishlist', [2]], ['Applied', [1, 3]], ['Interview', []], ['Other', [4, 5]]]);
    assert.equal(cols[3].other, true);
    assert.equal(S.boardColumns(opts, [row(1, { stage: 'Applied' })], 'stage').length, 3);
  });
  test('neighbours: previous and next option, null at the ends', () => {
    assert.deepEqual(S.neighbours(opts, 0), { prev: null, next: 'Applied' });
    assert.deepEqual(S.neighbours(opts, 1), { prev: 'Wishlist', next: 'Interview' });
    assert.deepEqual(S.neighbours(opts, 2), { prev: 'Applied', next: null });
  });
});

describe('calendar', () => {
  test('monthGrid: whole weeks, Monday first, leading and trailing days belong to other months', () => {
    const g = S.monthGrid(NOW); // June 2026 starts on a Monday and has 30 days: 5 weeks
    assert.equal(g.title, 'June 2026');
    assert.equal(g.cells.length, 35);
    assert.equal(g.cells[0].day, '2026-06-01');
    assert.equal(g.cells[0].inMonth, true);
    assert.equal(g.cells[34].day, '2026-07-05');
    assert.equal(g.cells[34].inMonth, false);
    const may = S.monthGrid(NOW, -1); // May 2026 starts on a Friday: 4 days of April, 31 days: 5 weeks
    assert.equal(may.cells[0].day, '2026-04-27');
    assert.equal(may.cells[0].inMonth, false);
    assert.equal(may.cells.length, 35);
    assert.equal(S.monthGrid(NOW, 7).title, 'January 2027');
    assert.equal(S.monthGrid(new Date(2027, 1, 10)).cells.length, 28); // Feb 2027 starts on a Monday: exactly 4 weeks
    assert.equal(S.monthGrid(new Date(2026, 1, 10)).cells.length, 35); // Feb 2026 starts on a Sunday
  });
  test('weekGrid and rowsByDay', () => {
    const w = S.weekGrid(NOW, 1);
    assert.equal(w.cells.length, 7);
    assert.equal(w.from, '2026-06-22');
    const by = S.rowsByDay([row(1, { d: '2026-06-17' }), row(2, { d: '2026-06-17T08:30' }), row(3, { d: 'x' }), row(4, { d: null })], 'd');
    assert.deepEqual([...by.keys()], ['2026-06-17']);
    assert.equal(by.get('2026-06-17').length, 2);
  });
  test('heatLevel: 0 for none, 1 to 4 by share of the busiest day', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 8].map((n) => S.heatLevel(n, 8)), [0, 1, 1, 2, 2, 4]);
    assert.equal(S.heatLevel(1, 0), 0);
    assert.equal(S.heatLevel(5, 5), 4);
  });
});

describe('heatmap grid', () => {
  test('weeks columns of seven days, Monday on top, last column holds today, future days are blank', () => {
    const g = S.heatmapGrid(new Map([['2026-06-17', 3], ['2026-06-15', 1], ['2026-06-18', 9]]), 4, NOW);
    assert.equal(g.weeks.length, 4);
    assert.equal(g.weeks[0][0].day, '2026-05-25');
    assert.equal(g.weeks[3][0].day, '2026-06-15');
    assert.equal(g.weeks[3][2].v, 3);
    assert.equal(g.weeks[3][3].future, true);
    assert.equal(g.weeks[3][3].v, 0); // a value on a future day is ignored
    assert.equal(g.max, 3);
    assert.equal(g.total, 4);
    assert.equal(g.weeks[3][2].level, 4);
    assert.equal(g.weeks[3][0].level, 2);
    assert.equal(g.to, '2026-06-21');
  });
  test('weeks are clamped to 4..26 and default to 12', () => {
    assert.equal(S.heatmapGrid(new Map(), 1, NOW).weeks.length, 4);
    assert.equal(S.heatmapGrid(new Map(), 99, NOW).weeks.length, 26);
    assert.equal(S.heatmapGrid(new Map(), undefined, NOW).weeks.length, 12);
  });
});

describe('sparkline', () => {
  test('bucketKey and bucketKeys: day, week (Monday), month (first)', () => {
    assert.equal(S.bucketKey('2026-06-17', 'day'), '2026-06-17');
    assert.equal(S.bucketKey('2026-06-17T09:00', 'week'), '2026-06-15');
    assert.equal(S.bucketKey('2026-06-21', 'week'), '2026-06-15');
    assert.equal(S.bucketKey('2026-06-17', 'month'), '2026-06-01');
    assert.equal(S.bucketKey('nope', 'day'), null);
    const days = S.bucketKeys('day', NOW);
    assert.equal(days.length, 30);
    assert.equal(days[29], '2026-06-17');
    assert.equal(days[0], '2026-05-19');
    const weeks = S.bucketKeys('week', NOW);
    assert.equal(weeks.length, 12);
    assert.equal(weeks[11], '2026-06-15');
    const months = S.bucketKeys('month', NOW);
    assert.equal(months[11], '2026-06-01');
    assert.equal(months[0], '2025-07-01');
  });
  test('sparkSeries: count and sum fill empty buckets with 0, avg skips them', () => {
    const m = new Map([['b', 4]]);
    assert.deepEqual(S.sparkSeries(m, ['a', 'b'], 'sum').map((p) => p.v), [0, 4]);
    assert.deepEqual(S.sparkSeries(m, ['a', 'b'], 'count').map((p) => p.v), [0, 4]);
    assert.deepEqual(S.sparkSeries(m, ['a', 'b'], 'avg').map((p) => p.v), [null, 4]);
  });
  test('sparkPath: a rising line goes from bottom left to top right, flat data sits mid-height, too few points give no line', () => {
    const p = S.sparkPath([{ i: 0, v: 1 }, { i: 1, v: 2 }, { i: 2, v: 3 }], 100, 32, 3);
    assert.equal(p.line, 'M3 29L50 16L97 3');
    assert.deepEqual(p.last, { x: 97, y: 3 });
    assert.equal(p.min, 1);
    assert.equal(p.max, 3);
    assert.ok(p.area.endsWith('L97 32L3 32Z'));
    assert.equal(S.sparkPath([{ i: 0, v: 5 }, { i: 1, v: 5 }]).line, 'M3 16L97 16');
    const gap = S.sparkPath([{ i: 0, v: 1 }, { i: 1, v: null }, { i: 2, v: 2 }], 100, 32, 3);
    assert.equal(gap.line, 'M3 29L97 3'); // the missing bucket keeps its place on the x axis
    assert.equal(S.sparkPath([{ i: 0, v: 1 }]).line, '');
    assert.equal(S.sparkPath([]).last, null);
  });
});
