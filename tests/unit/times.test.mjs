// Toolkit v2 (0.15.0): time of day and weekday values (js/times.js). Pure.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, fmtTime, timeMinutes, timeHour, parseWeekday, weekdayName, weekdayOfDay, WEEKDAY_NAMES } from '../../js/times.js';

describe('parseTime', () => {
  test('reads the usual ways to type a time and stores 24-hour HH:MM', () => {
    const cases = { '9:30': '09:30', '09:30': '09:30', '9.30': '09:30', '930': '09:30', '0930': '09:30', '1830': '18:30', '21:05': '21:05', '9': '09:00', '09:30:15': '09:30', '9:30 pm': '21:30', '9pm': '21:00', '12 am': '00:00', '12:15 PM': '12:15', '12pm': '12:00', ' 7:05 ': '07:05' };
    for (const [from, to] of Object.entries(cases)) assert.equal(parseTime(from), to, from);
  });
  test('refuses what is not a time', () => {
    for (const bad of ['', null, undefined, 'noon', '24:00', '9:60', '13pm', '0pm', '9:5', '99', 'ab:cd', '1:2:3:4']) assert.equal(parseTime(bad), null, String(bad));
  });
  test('fmtTime, timeMinutes and timeHour', () => {
    assert.equal(fmtTime('9:05'), '09:05');
    assert.equal(fmtTime('whenever'), 'whenever');
    assert.equal(fmtTime(null), '');
    assert.equal(timeMinutes('01:30'), 90);
    assert.equal(timeMinutes('x'), null);
    assert.equal(timeHour('18:45'), 18);
    assert.equal(timeHour(null), null);
  });
});

describe('parseWeekday', () => {
  test('numbers 1 to 7 (Monday first), names and short names', () => {
    assert.equal(parseWeekday(1), 1);
    assert.equal(parseWeekday('7'), 7);
    assert.equal(parseWeekday('Mon'), 1);
    assert.equal(parseWeekday('monday'), 1);
    assert.equal(parseWeekday('Tue.'), 2);
    assert.equal(parseWeekday('wed'), 3);
    assert.equal(parseWeekday(' Sunday '), 7);
    assert.equal(parseWeekday('thurs'), 4);
    for (const bad of [0, 8, 1.5, '0', '8', '', null, undefined, 'funday', 'm']) assert.equal(parseWeekday(bad), null, String(bad));
  });
  test('weekdayName and weekdayOfDay', () => {
    assert.equal(weekdayName(1), 'Mon');
    assert.equal(weekdayName('7', false), 'Sunday');
    assert.equal(weekdayName(null), '');
    assert.equal(weekdayName('soon'), 'soon');
    assert.equal(WEEKDAY_NAMES.length, 7);
    assert.equal(weekdayOfDay('2026-06-15'), 1); // a Monday
    assert.equal(weekdayOfDay('2026-06-21T08:00'), 7);
    assert.equal(weekdayOfDay('nope'), null);
  });
});
