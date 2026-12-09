// Import (0.8.0, story S1), the pure part: js/import.js. Parser (RFC 4180, delimiters, JSON shapes, limits), column
// types, strict mapping validation, the device's guess, MDY vs DMY dates, hashes. No DOM, no database, no network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseSource, parseDelimited, detectDelimiter, inferColumns, parseNumber, parseDate, parseBool, dateReadings,
  validateMapping, guessMapping, setColumn, fillDateFormats, prepareRows, convertCell, rowHash, normCell, headerSignature, columnsSignature,
  nameSimilarity, localeDateFormat, describeForBuilder, MAX_BYTES, MAX_ROWS,
} from '../../js/import.js';

const fx = (n) => readFileSync(new URL(`../fixtures/import/${n}`, import.meta.url), 'utf8');
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };

describe('CSV parsing (RFC 4180)', () => {
  test('quoted fields, escaped quotes, commas and line breaks inside quotes', () => {
    assert.deepEqual(parseDelimited('a,"b,c","say ""hi""","x\ny"\n1,2,3,4'), [['a', 'b,c', 'say "hi"', 'x\ny'], ['1', '2', '3', '4']]);
  });
  test('CRLF, LF and lone CR end records; a trailing newline adds nothing; blank lines are skipped', () => {
    assert.deepEqual(parseDelimited('a,b\r\n1,2\r\n\r\n3,4\r\n'), [['a', 'b'], ['1', '2'], ['3', '4']]);
    assert.deepEqual(parseDelimited('a,b\r1,2\n3,4'), [['a', 'b'], ['1', '2'], ['3', '4']]);
  });
  test('empty fields and a quoted empty field are kept as empty strings', () => {
    assert.deepEqual(parseDelimited('a,,"",d\n,,,'), [['a', '', '', 'd'], ['', '', '', '']]);
  });
  test('CRLF inside a quoted field stays in the field', () => {
    assert.deepEqual(parseDelimited('"a\r\nb",c'), [['a\r\nb', 'c']]);
  });
  test('a UTF-8 BOM is dropped (the first header is clean)', () => {
    const r = ok(parseSource('﻿Date,Amount\n2024-01-01,5'));
    assert.deepEqual(r.headers, ['Date', 'Amount']);
    assert.deepEqual(ok(parseSource(fx('bank-dmy.csv'))).headers, ['Date', 'Description', 'Amount']);
  });
  test('the Strong-like fixture: quotes, a comma, a line break and doubled quotes inside notes', () => {
    const r = ok(parseSource(fx('strong-workouts.csv'), { name: 'strong.csv' }));
    assert.equal(r.format, 'csv');
    assert.equal(r.headers.length, 7);
    assert.equal(r.rows.length, 6);
    assert.equal(r.rows[1][6], 'Felt heavy, slow lockout');
    assert.equal(r.rows[3][6], 'Belt on\r\nsecond line of the note'); // the fixture is CRLF: a quoted line break is kept as it was
    assert.equal(r.rows[5][6], 'He said "one more"');
  });
  test('short rows are padded, long rows are cut to the header width', () => {
    const r = ok(parseSource('a,b,c\n1,2\n1,2,3,4'));
    assert.deepEqual(r.rows, [['1', '2', ''], ['1', '2', '3']]);
  });
  test('empty and duplicate header names are made usable', () => {
    assert.deepEqual(ok(parseSource('a,,A,a\n1,2,3,4')).headers, ['a', 'Column 2', 'A (2)', 'a (3)']);
  });
  test('only a header, or nothing, is a friendly refusal', () => {
    assert.match(parseSource('a,b\n').error, /no rows/);
    assert.match(parseSource('   \n').error, /nothing/i);
  });
});

describe('delimiters', () => {
  test('semicolon, tab and comma are detected', () => {
    assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
    assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
    assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  });
  test('a semicolon file with decimal commas is still semicolon', () => {
    const r = ok(parseSource('Date;Amount\n01.03.2024;1,5\n02.03.2024;2,5'));
    assert.equal(r.delimiter, ';');
    assert.deepEqual(r.rows[0], ['01.03.2024', '1,5']);
  });
  test('tab separated text, pasted or from a .tsv file', () => {
    assert.equal(ok(parseSource('a\tb\n1\t2')).format, 'tsv');
    assert.deepEqual(ok(parseSource('a,b\tc\n1,2\t3', { name: 'x.tsv' })).headers, ['a,b', 'c']);
  });
  test('a delimiter inside quotes does not count', () => {
    assert.equal(detectDelimiter('"a;b","c;d"\n"1;2","3;4"'), ',');
  });
});

describe('JSON', () => {
  test('an array of flat objects: headers are the keys in first-seen order, values keep their types', () => {
    const r = ok(parseSource('[{"name":"a","n":1,"ok":true},{"name":"b","extra":"x"}]'));
    assert.equal(r.format, 'json');
    assert.deepEqual(r.headers, ['name', 'n', 'ok', 'extra']);
    assert.deepEqual(r.rows, [['a', 1, true, null], ['b', null, null, 'x']]);
  });
  test('an object with one array in it', () => {
    assert.deepEqual(ok(parseSource('{"exported":"2024","items":[{"a":1},{"a":2}]}')).rows, [[1], [2]]);
  });
  test('nested values are kept as text; arrays of arrays, several lists, no list and bad JSON are refused', () => {
    assert.equal(ok(parseSource('[{"a":{"b":1}}]')).rows[0][0], '{"b":1}');
    assert.match(parseSource('[[1,2],[3,4]]', { name: 'x.json' }).error, /object/);
    assert.match(parseSource('{"a":[{"x":1}],"b":[{"y":1}]}').error, /several lists/);
    assert.match(parseSource('{"a":1}').error, /no list/);
    assert.match(parseSource('[{"a":1},', { name: 'x.json' }).error, /isn't valid JSON/);
    assert.match(parseSource('[]').error, /nothing/);
  });
  test('text that starts with a bracket but is really CSV falls back to CSV', () => {
    assert.equal(ok(parseSource('[id],name\n1,a')).format, 'csv');
  });
});

describe('limits', () => {
  test('over 10 MB is a friendly refusal naming the size and the limits', () => {
    const r = parseSource('a,b\n' + 'x,y\n'.repeat(Math.ceil(MAX_BYTES / 4) + 10));
    assert.equal(r.ok, false);
    assert.match(r.error, /10 MB or 50,000 rows/);
    assert.match(r.error, /splitting/);
  });
  test('10 MB is measured in bytes, not characters', () => {
    const r = parseSource('a\n' + 'é'.repeat(MAX_BYTES / 2));
    assert.equal(r.ok, false);
  });
  test('exactly 50,000 rows is fine; 50,001 is refused', () => {
    const body = (n) => 'a,b\n' + Array.from({ length: n }, (_, i) => `${i},x`).join('\n');
    const r = ok(parseSource(body(MAX_ROWS)));
    assert.equal(r.rows.length, MAX_ROWS);
    const over = parseSource(body(MAX_ROWS + 1));
    assert.equal(over.ok, false);
    assert.match(over.error, /more than 50,000 rows/);
  });
  test('50,001 JSON records are refused too, and more than 60 columns', () => {
    assert.match(parseSource(JSON.stringify(Array.from({ length: MAX_ROWS + 1 }, (_, i) => ({ i })))).error, /50,000/);
    assert.match(parseSource(Array.from({ length: 61 }, (_, i) => `c${i}`).join(',') + '\n' + Array(61).fill('1').join(',')).error, /61 columns/);
  });
});

describe('type inference', () => {
  const infer = (headers, rows) => inferColumns(headers, rows);
  test('number, date, boolean and text; blanks are ignored', () => {
    const c = infer(['n', 'd', 'b', 't', 'blank'], [['1', '2024-03-04', 'yes', 'hello', ''], ['2.5', '2024-03-05', 'no', 'x', ''], ['', '', '', 'y', '']]);
    assert.deepEqual(c.map((x) => x.type), ['number', 'date', 'boolean', 'text', 'text']);
    assert.equal(c[0].blank, 1);
    assert.equal(c[4].filled, 0);
  });
  test('numbers: signs, thousands separators, decimal commas, currency, parentheses', () => {
    assert.equal(parseNumber('1,234.56'), 1234.56);
    assert.equal(parseNumber('1.234,56'), 1234.56);
    assert.equal(parseNumber('1,5'), 1.5);
    assert.equal(parseNumber('$ 12.00'), 12);
    assert.equal(parseNumber('(12.50)'), -12.5);
    assert.equal(parseNumber('-7'), -7);
    assert.equal(parseNumber('1,2,3'), null);
    assert.equal(parseNumber('abc'), null);
    assert.equal(parseNumber('12abc'), null);
  });
  test('ids with leading zeros and very long digit strings stay text', () => {
    assert.equal(infer(['zip'], [['01234'], ['02134']])[0].type, 'text');
    assert.equal(infer(['id'], [['12345678901234567890']])[0].type, 'text');
  });
  test('a mixed column is text; JSON numbers and booleans are typed', () => {
    assert.equal(infer(['x'], [['1'], ['n/a']])[0].type, 'text');
    assert.equal(infer(['x', 'y'], [[1, true], [2, false]]).map((c) => c.type).join(), 'number,boolean');
  });
  test('1 and 0 are numbers, not booleans', () => {
    assert.equal(infer(['x'], [['1'], ['0']])[0].type, 'number');
  });
  test('the three fixtures infer as a person would read them', () => {
    const strong = ok(parseSource(fx('strong-workouts.csv')));
    assert.deepEqual(inferColumns(strong.headers, strong.rows).map((c) => c.type), ['date', 'text', 'text', 'number', 'number', 'number', 'text']);
    const bank = ok(parseSource(fx('bank-dmy.csv')));
    const bc = inferColumns(bank.headers, bank.rows);
    assert.deepEqual(bc.map((c) => c.type), ['date', 'text', 'number']);
    assert.equal(bc[0].dateFormat, 'DMY');
    const gr = ok(parseSource(fx('goodreads.csv')));
    const gc = inferColumns(gr.headers, gr.rows);
    assert.deepEqual(gc.map((c) => c.type), ['text', 'text', 'number', 'date', 'text', 'number', 'boolean']);
    assert.equal(gc[3].dateFormat, 'YMD');
  });
});

describe('dates: MDY vs DMY', () => {
  test('a day above 12 settles the order; all-small days are ambiguous', () => {
    assert.equal(inferColumns(['d'], [['13/03/2024'], ['01/03/2024']])[0].dateFormat, 'DMY');
    assert.equal(inferColumns(['d'], [['03/13/2024'], ['01/03/2024']])[0].dateFormat, 'MDY');
    const amb = inferColumns(['d'], [['01/03/2024'], ['02/04/2024']])[0];
    assert.equal(amb.type, 'date');
    assert.equal(amb.dateFormat, null);
    assert.equal(amb.ambiguous, true);
  });
  test('the same text reads differently under MDY and DMY', () => {
    assert.equal(parseDate('03/04/2024', 'MDY'), '2024-03-04');
    assert.equal(parseDate('03/04/2024', 'DMY'), '2024-04-03');
    assert.equal(parseDate('13/04/2024', 'MDY'), '2024-04-13'); // 13 can only be the day, whatever was asked for
    assert.equal(parseDate('2024-04-03', 'DMY'), '2024-04-03'); // ISO is never ambiguous
    assert.equal(parseDate('2024/04/03'), '2024-04-03');
  });
  test('month names, times, 2-digit years and impossible dates', () => {
    assert.equal(parseDate('Jan 5, 2024'), '2024-01-05');
    assert.equal(parseDate('5 March 2024'), '2024-03-05');
    assert.equal(parseDate('05-Mar-2024'), '2024-03-05');
    assert.equal(parseDate('2024-03-04 18:30:00'), '2024-03-04');
    assert.equal(parseDate('2024-03-04T18:30:00Z', null, true), '2024-03-04T18:30');
    assert.equal(parseDate('3/4/24', 'MDY'), '2024-03-04');
    assert.equal(parseDate('2024-02-30'), null);
    assert.equal(parseDate('31/04/2024', 'DMY'), null);
    assert.equal(parseDate('hello'), null);
    assert.equal(dateReadings('03/04/2024').length, 2);
    assert.equal(dateReadings('05/05/2024').length, 1);
  });
  test('a mapping with dateFormat DMY imports the bank fixture dates correctly; MDY would not', () => {
    const bank = ok(parseSource(fx('bank-dmy.csv')));
    const target = { interfaceId: 'i1', table: 'tx', columns: [{ name: 'day', kind: 'date' }, { name: 'what', kind: 'text' }, { name: 'amt', kind: 'number' }] };
    const m = (fmt) => ({ target: { interfaceId: 'i1', table: 'tx' }, columns: { Date: { to: 'day', as: 'date', dateFormat: fmt }, Description: { to: 'what', as: 'text' }, Amount: { to: 'amt', as: 'number' } } });
    const dmy = prepareRows(bank, validateMapping(m('DMY'), bank.headers, [target]).mapping, target);
    assert.deepEqual(dmy.fresh.map((r) => r.values.day), ['2024-03-13', '2024-03-05', '2024-02-28', '2024-03-02', '2024-03-01']);
    assert.deepEqual(dmy.fresh.map((r) => r.values.amt), [-4.5, 2150, -89, -1234.56, 12.99]);
    assert.equal(dmy.badCells, 0);
    const mdy = prepareRows(bank, validateMapping(m('MDY'), bank.headers, [target]).mapping, target);
    assert.equal(mdy.fresh[1].values.day, '2024-05-03'); // 05/03 read month first
    assert.equal(mdy.fresh[0].values.day, '2024-03-13'); // 13/03: the 13 can only be the day, still right
    assert.equal(mdy.fresh[2].values.day, '2024-02-28');
  });
  test('locale default for ambiguous dates', () => {
    assert.equal(localeDateFormat('en-US'), 'MDY');
    assert.equal(localeDateFormat('en-GB'), 'DMY');
    assert.equal(localeDateFormat('de-DE'), 'DMY');
    assert.equal(localeDateFormat('ja-JP'), 'YMD');
  });
});

const GYM = { interfaceId: 'igym', name: 'Gym', table: 'lifts', columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }, { name: 'reps', kind: 'number' }, { name: 'done', kind: 'boolean' }, { name: 'note', kind: 'text' }] };
const BOOKS = { interfaceId: 'ibooks', name: 'Books', table: 'books', columns: [{ name: 'title', kind: 'text' }, { name: 'author', kind: 'text' }, { name: 'rating', kind: 'number' }, { name: 'finished', kind: 'date' }, { name: 'pages', kind: 'number' }] };
const SPEND = { interfaceId: 'ispend', name: 'Spending', table: 'spend', columns: [{ name: 'date', kind: 'date' }, { name: 'description', kind: 'text' }, { name: 'amount', kind: 'number' }] };
const TARGETS = [GYM, BOOKS, SPEND];
const H = ['Date', 'Exercise Name', 'Weight', 'Reps'];

describe('mapping validation (strict, against the real columns)', () => {
  const good = () => ({ target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: { to: 'day', as: 'date', dateFormat: 'YMD' }, 'Exercise Name': { to: 'exercise', as: 'text' }, Weight: { to: 'weight', as: 'number' }, Reps: null } });
  const check = (m, headers = H, targets = TARGETS) => validateMapping(m, headers, targets);
  test('a good mapping passes and comes back cleaned, with every source column present', () => {
    const v = check(good());
    assert.equal(v.ok, true);
    assert.deepEqual(Object.keys(v.mapping.columns), H);
    assert.equal(v.mapping.columns.Reps, null);
  });
  test('rejects a target column that does not exist', () => {
    const m = good(); m.columns.Weight.to = 'kilos';
    const v = check(m);
    assert.equal(v.ok, false);
    assert.match(v.errors[0], /kilos.*not a column of lifts/);
  });
  test('rejects an unknown table, an unknown interface, a missing target', () => {
    assert.equal(check({ ...good(), target: { interfaceId: 'igym', table: 'nope' } }).ok, false);
    assert.equal(check({ ...good(), target: { interfaceId: 'inope', table: 'lifts' } }).ok, false);
    assert.equal(check({ columns: good().columns }).ok, false);
  });
  test('rejects bad types: unknown, or one that does not fit the target column', () => {
    let m = good(); m.columns.Weight.as = 'integer';
    assert.match(check(m).errors[0], /"as" must be/);
    m = good(); m.columns.Weight.as = 'text'; // number column cannot take text
    assert.match(check(m).errors[0], /doesn't fit weight/);
    m = good(); m.columns.Date.as = 'number';
    assert.equal(check(m).ok, false);
    m = good(); m.columns['Exercise Name'].as = 'number'; // a text column may take a number
    assert.equal(check(m).ok, true);
  });
  test('rejects extra keys at every level (and prototype tricks)', () => {
    assert.equal(check({ ...good(), sql: 'DROP TABLE x' }).ok, false);
    assert.equal(check({ ...good(), target: { interfaceId: 'igym', table: 'lifts', extra: 1 } }).ok, false);
    const m = good(); m.columns.Weight.code = 'x => x';
    assert.match(check(m).errors.join(), /unknown field "code"/);
    const p = JSON.parse('{"target":{"interfaceId":"igym","table":"lifts"},"columns":{"__proto__":{"to":"day","as":"date"}}}');
    assert.equal(check(p).ok, false);
  });
  test('rejects a source column that is not in the file, two sources into one column, and nothing mapped', () => {
    const m = good(); m.columns.Ghost = { to: 'reps', as: 'number' };
    assert.match(check(m).errors[0], /not a column of this file/);
    const d = good(); d.columns.Reps = { to: 'weight', as: 'number' };
    assert.match(check(d).errors.join(), /Two columns map to "weight"/);
    const none = good(); for (const k of Object.keys(none.columns)) none.columns[k] = null;
    assert.match(check(none).errors[0], /No column is mapped/);
  });
  test('dateFormat only goes with dates and must be MDY, DMY or YMD', () => {
    let m = good(); m.columns.Date.dateFormat = 'DDMM';
    assert.equal(check(m).ok, false);
    m = good(); m.columns.Weight.dateFormat = 'MDY';
    assert.equal(check(m).ok, false);
  });
  test('non-objects are refused', () => {
    for (const m of [null, 'x', 5, [], { target: 'x', columns: {} }, { target: good().target, columns: [] }]) assert.equal(check(m).ok, false);
  });
  test('fillDateFormats gives an AI date column a format from the file, else the default', () => {
    const cols = inferColumns(['Date'], [['13/03/2024']]);
    const m = fillDateFormats({ target: {}, columns: { Date: { to: 'day', as: 'date' }, Other: { to: 'x', as: 'date' } } }, cols, 'MDY');
    assert.equal(m.columns.Date.dateFormat, 'DMY');
    assert.equal(m.columns.Other.dateFormat, 'MDY');
  });
  test('setColumn keeps `as` right for the target kind and frees a column taken by another source', () => {
    const m = validateMapping(good(), H, TARGETS).mapping;
    const m2 = setColumn(m, 'Reps', 'weight', GYM);
    assert.equal(m2.columns.Weight, null);
    assert.deepEqual(m2.columns.Reps, { to: 'weight', as: 'number' });
    assert.deepEqual(setColumn(m, 'Weight', 'day', GYM, { dateFormat: 'DMY' }).columns.Weight, { to: 'day', as: 'date', dateFormat: 'DMY' });
    assert.equal(setColumn(m, 'Weight', '', GYM).columns.Weight, null);
  });
});

describe('the device guess (names and types, no AI)', () => {
  const guess = (file, targets = TARGETS, o = {}) => {
    const r = ok(parseSource(fx(file)));
    return { r, g: guessMapping(r.headers, inferColumns(r.headers, r.rows), targets, o) };
  };
  test('Strong-like columns go to the Gym table', () => {
    const { g } = guess('strong-workouts.csv');
    assert.deepEqual(g.mapping.target, { interfaceId: 'igym', table: 'lifts' });
    assert.equal(g.mapping.columns.Date.to, 'day');
    assert.equal(g.mapping.columns['Exercise Name'].to, 'exercise');
    assert.equal(g.mapping.columns.Weight.to, 'weight');
    assert.equal(g.mapping.columns.Reps.to, 'reps');
    assert.equal(g.mapping.columns.Notes.to, 'note');
    assert.equal(g.mapping.columns['Workout Name'], null);
    assert.equal(g.mapping.columns['Set Order'], null);
  });
  test('bank-like columns go to Spending, and the DMY the file shows is kept', () => {
    const { g } = guess('bank-dmy.csv');
    assert.deepEqual(g.mapping.target, { interfaceId: 'ispend', table: 'spend' });
    assert.deepEqual(g.mapping.columns.Date, { to: 'date', as: 'date', dateFormat: 'DMY' });
    assert.equal(g.mapping.columns.Description.to, 'description');
    assert.equal(g.mapping.columns.Amount.to, 'amount');
  });
  test('Goodreads-like columns go to Books (synonyms: My Rating, Date Read, Number of Pages)', () => {
    const { g } = guess('goodreads.csv');
    assert.deepEqual(g.mapping.target, { interfaceId: 'ibooks', table: 'books' });
    assert.equal(g.mapping.columns.Title.to, 'title');
    assert.equal(g.mapping.columns.Author.to, 'author');
    assert.equal(g.mapping.columns['My Rating'].to, 'rating');
    assert.deepEqual(g.mapping.columns['Date Read'], { to: 'finished', as: 'date', dateFormat: 'YMD' });
    assert.equal(g.mapping.columns['Number of Pages'].to, 'pages');
    assert.equal(g.mapping.columns['Exclusive Shelf'], null);
  });
  test('the guess is always a valid mapping, and a preferred target wins when it can take the file', () => {
    const { r, g } = guess('strong-workouts.csv');
    assert.equal(validateMapping(g.mapping, r.headers, TARGETS).ok, true);
    const alt = { ...GYM, interfaceId: 'igym2', name: 'Gym copy' };
    assert.equal(guess('strong-workouts.csv', [GYM, alt], { prefer: 'igym2:lifts' }).g.mapping.target.interfaceId, 'igym2');
  });
  test('ambiguous dates use the default order; nothing fits: no mapping', () => {
    const r = ok(parseSource('Date,Description,Amount\n01/03/2024,a,1\n02/04/2024,b,2'));
    const g = guessMapping(r.headers, inferColumns(r.headers, r.rows), [SPEND], { defaultDateFormat: 'DMY' });
    assert.equal(g.mapping.columns.Date.dateFormat, 'DMY');
    const none = ok(parseSource('Zebra,Quux\nfoo,bar'));
    assert.equal(guessMapping(none.headers, inferColumns(none.headers, none.rows), [SPEND]).mapping, null);
  });
  test('name similarity: exact, token, synonym, unrelated', () => {
    assert.equal(nameSimilarity('Exercise Name', 'exercise_name'), 1);
    assert.ok(nameSimilarity('Exercise Name', 'exercise') > 0.7);
    assert.ok(nameSimilarity('Memo', 'description') >= 0.6);
    assert.equal(nameSimilarity('Zebra', 'amount'), 0);
  });
});

describe('applying a mapping: conversion, blanks, duplicates', () => {
  const m = () => validateMapping({ target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: { to: 'day', as: 'date', dateFormat: 'YMD' }, 'Exercise Name': { to: 'exercise', as: 'text' }, Weight: { to: 'weight', as: 'number' }, Reps: { to: 'reps', as: 'number' } } }, H, TARGETS).mapping;
  test('rows are converted per column; a cell that cannot be read is left empty and counted', () => {
    const p = { headers: H, rows: [['2024-03-04', ' Squat ', '80', '5'], ['2024-03-05', 'Bench', 'heavy', ''], ['not a date', 'Row', '1', '1']] };
    const r = prepareRows(p, m(), GYM);
    assert.deepEqual(r.fresh.map((x) => x.values), [
      { day: '2024-03-04', exercise: 'Squat', weight: 80, reps: 5 },
      { day: '2024-03-05', exercise: 'Bench', weight: null, reps: null },
      { day: null, exercise: 'Row', weight: 1, reps: 1 },
    ]);
    assert.equal(r.badCells, 2);
  });
  test('blank rows are dropped and counted', () => {
    const r = prepareRows({ headers: H, rows: [['', '', '', ''], ['2024-03-04', 'Squat', '1', '1']] }, m(), GYM);
    assert.equal(r.blank, 1);
    assert.equal(r.fresh.length, 1);
  });
  test('duplicates within the file and against existing rows are skipped (case, spacing and number format ignored)', () => {
    const cols = ['day', 'exercise', 'reps', 'weight'];
    const existing = new Set([rowHash(cols, { day: '2024-03-04', exercise: 'squat', weight: 80, reps: 5 })]);
    const p = { headers: H, rows: [['2024-03-04', 'Squat', '80.0', '5'], ['2024-03-04', ' SQUAT ', '80', '5'], ['2024-03-05', 'Squat', '80', '5'], ['2024-03-05', 'squat', '80', '5']] };
    const r = prepareRows(p, m(), GYM, existing);
    assert.equal(r.fresh.length, 1);
    assert.equal(r.duplicates, 3);
  });
  test('booleans become 1 and 0; text columns take numbers as text', () => {
    assert.equal(convertCell('yes', 'bool'), 1);
    assert.equal(convertCell('No', 'bool'), 0);
    assert.equal(convertCell('maybe', 'bool'), undefined);
    assert.equal(convertCell(82.5, 'text'), '82.5');
    assert.equal(convertCell('', 'number'), null);
    assert.equal(convertCell('2024-03-04 18:30', 'date', 'YMD', 'datetime'), '2024-03-04T18:30');
    assert.equal(parseBool('x'), 1);
  });
  test('normCell and rowHash', () => {
    assert.equal(normCell(5), normCell('5.0'));
    assert.equal(normCell('007'), '007');
    assert.equal(normCell(null), '');
    assert.notEqual(rowHash(['a', 'b'], { a: '1', b: '2' }), rowHash(['a', 'b'], { a: '2', b: '1' }));
    assert.equal(rowHash(['a', 'b'], { a: '1', b: '2' }), rowHash(['b', 'a'], { a: '1', b: '2' }));
    assert.equal(rowHash(['a'], { a: 'X' }).length, 28);
  });
});

describe('signatures and the builder hand-off text', () => {
  test('the header signature ignores column order and case, and depends on the target', () => {
    const t = { interfaceId: 'i1', table: 't' };
    assert.equal(headerSignature(['A', 'b'], t), headerSignature(['B', 'a'], t));
    assert.notEqual(headerSignature(['A', 'b'], t), headerSignature(['A', 'c'], t));
    assert.notEqual(headerSignature(['A', 'b'], t), headerSignature(['A', 'b'], { interfaceId: 'i1', table: 'u' }));
    assert.equal(columnsSignature(['A', 'b']), columnsSignature(['b', 'a']));
  });
  test('the description for a new app names the columns and their types', () => {
    const r = ok(parseSource(fx('goodreads.csv')));
    const text = describeForBuilder('goodreads_library_export.csv', inferColumns(r.headers, r.rows));
    assert.match(text, /goodreads library export/);
    assert.match(text, /Title \(text\)/);
    assert.match(text, /Date Read \(date\)/);
    assert.match(text, /Read \(yes\/no\)/);
  });
});

describe('wiring', () => {
  test('sw.js precaches the import modules, and the import code never evaluates anything it reads', () => {
    const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
    for (const f of ['import.js', 'import-store.js', 'import-ai.js']) {
      assert.match(sw, new RegExp(`'js/${f.replace('.', '\\.')}'`));
      const src = readFileSync(new URL(`../../js/${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /\beval\s*\(|new Function|import\(/, f);
    }
  });
  test('import.js is pure: no DOM, database or network access', () => {
    const src = readFileSync(new URL('../../js/import.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /\b(document|window|localStorage|fetch|indexedDB)\b|from '\.\/(db|rows|app)\.js'/);
  });
});
