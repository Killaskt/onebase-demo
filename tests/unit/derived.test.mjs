// Toolkit v2 PR B stage 2 (0.15.0): the pure maths of ratio, left, next_due, days_left and projection (js/derived.js).
// Date edge cases (month ends, leap days, impossible dates), empty input and division by zero: no value, never NaN or Infinity.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dayNumber, dayString, ratio, left, nextDue, daysLeft, fitLine, project, NEXT_DUE_MAX_DAYS } from '../../js/derived.js';

describe('days', () => {
  test('dayNumber reads real calendar days only', () => {
    assert.equal(dayNumber('1970-01-01'), 0);
    assert.equal(dayNumber('1970-01-02'), 1);
    assert.equal(dayNumber('2026-12-11T09:30'), dayNumber('2026-12-11'));
    for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '2025-02-29', 'nope', '', null, undefined, 20260101]) assert.equal(dayNumber(bad), null, String(bad));
    assert.notEqual(dayNumber('2024-02-29'), null); // a leap day
  });
  test('dayString is the inverse, across month ends and leap years', () => {
    for (const d of ['1970-01-01', '2024-02-29', '2026-01-31', '2026-12-31', '2027-01-01', '2000-02-29']) assert.equal(dayString(dayNumber(d)), d);
    assert.equal(dayString(dayNumber('2026-02-28') + 1), '2026-03-01');
    assert.equal(dayString(dayNumber('2024-02-28') + 1), '2024-02-29');
    assert.equal(dayString(NaN), null);
  });
});

describe('ratio and left', () => {
  test('ratio divides, and gives no value for a zero, missing or odd divisor', () => {
    assert.equal(ratio(1, 4), 0.25);
    assert.equal(ratio(150, 100), 1.5);
    assert.equal(ratio(0, 5), 0);
    assert.equal(ratio('3', '4'), 0.75);
    for (const [a, b] of [[1, 0], [0, 0], [1, null], [null, 1], [1, ''], ['x', 2], [1, NaN], [1, Infinity], [Infinity, 1], [true, 2]]) assert.equal(ratio(a, b), null, `${a} / ${b}`);
  });
  test('ratio rounds away float noise', () => { assert.equal(ratio(1, 3), 0.333333); assert.equal(ratio(0.1 + 0.2, 1), 0.3); });
  test('left is limit minus used; an unused budget is the whole limit; no limit gives no value', () => {
    assert.equal(left(500, 120), 380);
    assert.equal(left(500, 620), -120);
    assert.equal(left(500, null), 500);
    assert.equal(left(500, undefined), 500);
    assert.equal(left(500, ''), 500);
    assert.equal(left(null, 10), null);
    assert.equal(left('', 10), null);
    assert.equal(left(NaN, 10), null);
    assert.equal(left(0.3, 0.1), 0.2);
  });
});

describe('next_due and days_left', () => {
  test('next_due adds days across month and year ends and leap days', () => {
    assert.equal(nextDue('2026-01-31', 30), '2026-03-02');
    assert.equal(nextDue('2026-12-25', 7), '2027-01-01');
    assert.equal(nextDue('2024-02-28', 1), '2024-02-29');
    assert.equal(nextDue('2025-02-28', 1), '2025-03-01');
    assert.equal(nextDue('2026-03-31', 1), '2026-04-01');
    assert.equal(nextDue('2026-06-17T08:15', 3), '2026-06-20');
    assert.equal(nextDue('2026-06-17', '7'), '2026-06-24');
    assert.equal(nextDue('2026-06-17', 2.6), '2026-06-20'); // a part day rounds to the nearest whole day
  });
  test('next_due gives no value without a real date or a sensible interval', () => {
    for (const [from, every] of [[null, 7], ['', 7], ['2026-02-30', 7], ['soon', 7], ['2026-06-17', null], ['2026-06-17', ''], ['2026-06-17', 0], ['2026-06-17', -3], ['2026-06-17', 0.2], ['2026-06-17', NaN], ['2026-06-17', NEXT_DUE_MAX_DAYS + 1], ['2026-06-17', Infinity]]) {
      assert.equal(nextDue(from, every), null, `${from} + ${every}`);
    }
    assert.equal(nextDue('2026-06-17', NEXT_DUE_MAX_DAYS), dayString(dayNumber('2026-06-17') + NEXT_DUE_MAX_DAYS));
  });
  test('days_left counts whole days; today is 0 and overdue is negative', () => {
    assert.equal(daysLeft('2026-06-17', '2026-06-17'), 0);
    assert.equal(daysLeft('2026-06-18', '2026-06-17'), 1);
    assert.equal(daysLeft('2026-06-10', '2026-06-17'), -7);
    assert.equal(daysLeft('2026-03-01', '2026-02-28'), 1);
    assert.equal(daysLeft('2024-03-01', '2024-02-28'), 2); // 29 Feb exists
    assert.equal(daysLeft('2027-01-01', '2026-12-31'), 1);
    assert.equal(daysLeft('2026-06-17T23:59', '2026-06-17T00:01'), 0);
  });
  test('days_left is the same across a daylight-saving change', () => {
    assert.equal(daysLeft('2026-03-30', '2026-03-28'), 2); // clocks change on 29 March in Europe
    assert.equal(daysLeft('2026-11-02', '2026-10-31'), 2);
  });
  test('days_left gives no value for a missing or impossible date', () => {
    for (const [to, today] of [[null, '2026-06-17'], ['', '2026-06-17'], ['2026-02-30', '2026-06-17'], ['2026-06-17', null], ['x', 'y'], [undefined, undefined]]) assert.equal(daysLeft(to, today), null);
  });
  test('next_due then days_left: the plant is thirsty in 2 days, or 3 days overdue', () => {
    assert.equal(daysLeft(nextDue('2026-06-14', 5), '2026-06-17'), 2);
    assert.equal(daysLeft(nextDue('2026-06-09', 5), '2026-06-17'), -3);
  });
});

describe('fitLine and project', () => {
  const pts = (arr) => arr.map(([date, y]) => ({ day: dayNumber(date), y }));
  test('a straight line through points', () => {
    const f = fitLine(pts([['2026-01-01', 80], ['2026-01-11', 79], ['2026-01-21', 78]]));
    assert.ok(Math.abs(f.slope - -0.1) < 1e-9);
    assert.equal(f.n, 3);
  });
  test('no line without two points on two different days', () => {
    assert.equal(fitLine([]), null);
    assert.equal(fitLine(null), null);
    assert.equal(fitLine(pts([['2026-01-01', 80]])), null);
    assert.equal(fitLine(pts([['2026-01-01', 80], ['2026-01-01', 79]])), null); // one day only: no trend
    assert.equal(fitLine([{ day: 1, y: 'x' }, { day: 2, y: 3 }]), null); // one usable point
    assert.equal(fitLine([{ day: NaN, y: 1 }, { day: 2, y: 3 }]), null);
  });
  test('projection lands on the line at the date and says whether the goal is reached', () => {
    const p = pts([['2026-01-01', 80], ['2026-01-11', 79], ['2026-01-21', 78]]); // down 0.1 a day
    const r = project(p, dayNumber('2026-03-02'), 75); // 60 days after 1 Jan
    assert.ok(Math.abs(r.value - 74) < 1e-6);
    assert.equal(r.onTrack, true); // losing weight: ends under 75
    assert.ok(Math.abs(r.gap - 1) < 1e-6); // goal - value
    const short = project(p, dayNumber('2026-01-31'), 75);
    assert.ok(Math.abs(short.value - 77) < 1e-6);
    assert.equal(short.onTrack, false);
  });
  test('a rising goal (saving up) is on track when the line ends above it', () => {
    const p = pts([['2026-01-01', 100], ['2026-01-31', 400]]); // up 10 a day
    assert.equal(project(p, dayNumber('2026-04-02'), 1000).onTrack, true); // 1000 a day or so before 2 Apr
    assert.equal(project(p, dayNumber('2026-03-02'), 1000).onTrack, false);
  });
  test('projection without data, or with a bad date, gives no value; without a goal there is no gap', () => {
    assert.equal(project([], dayNumber('2026-02-01'), 70), null);
    assert.equal(project(pts([['2026-01-01', 80]]), dayNumber('2026-02-01'), 70), null);
    assert.equal(project(pts([['2026-01-01', 80], ['2026-01-02', 79]]), NaN, 70), null);
    assert.equal(project(pts([['2026-01-01', 80], ['2026-01-02', 79]]), null, 70), null);
    const r = project(pts([['2026-01-01', 80], ['2026-01-02', 79]]), dayNumber('2026-01-03'), null);
    assert.equal(r.gap, null); assert.equal(r.onTrack, null); assert.equal(r.value, 78);
  });
  test('a flat series projects flat and never divides by zero', () => {
    const r = project(pts([['2026-01-01', 5], ['2026-01-05', 5], ['2026-01-09', 5]]), dayNumber('2026-06-01'), 5);
    assert.equal(r.value, 5); assert.equal(r.gap, 0);
    assert.ok(Number.isFinite(r.value) && Number.isFinite(r.slope));
  });
  test('a huge date or value stays finite or gives nothing', () => {
    const r = project(pts([['2026-01-01', 1e300], ['2026-01-02', -1e300]]), dayNumber('2026-06-01'), 1);
    assert.ok(r === null || Number.isFinite(r.value));
  });
});
