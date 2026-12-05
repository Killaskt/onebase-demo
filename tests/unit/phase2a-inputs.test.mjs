// Phase 2a (0.5.0) section A: whole numbers, steppers in any form, the edit sheet honouring field settings,
// choice columns, rating, slider, duration, the chat box, and backward compatibility.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { validateSpec, kindsFit, matchTable, parseDuration, fmtDuration, useSegmented, fieldSettings, KINDS } from '../../js/spec.js';
import { renderScreen, submitForm, editFields, editFieldRow, updateRow, runNodeAction, setNow } from '../../js/render.js';
import { lintSpec } from '../../js/lint.js';
import { CATALOG, trainingLog, workoutCards } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';

const fd = (o) => ({ get: (k) => (k in o ? o[k] : null) });
const clone = (o) => JSON.parse(JSON.stringify(o));
const rowsOf = (sql, p) => db.query(sql, p);

async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 11, 5, 9, 0)); });

const COLS = [
  { key: 'name', kind: 'text' },
  { key: 'reps', kind: 'number', whole: true },
  { key: 'weight', kind: 'number' },
  { key: 'kind', kind: 'choice', options: ['Strength', 'Technique', 'Cardio'] },
  { key: 'rating', kind: 'number', whole: true },
  { key: 'effort', kind: 'number' },
  { key: 'length', kind: 'duration' },
];
const FIELDS = [
  { col: 'name' },
  { col: 'reps', control: 'stepper', min: 1, max: 30, step: 2 },
  { col: 'weight', step: 2.5, min: 0, max: 400 },
  { col: 'kind' },
  { col: 'rating', control: 'rating', optional: true },
  { col: 'effort', control: 'slider', min: 0, max: 10, step: 1 },
  { col: 'length', optional: true },
];
const mk = (mutate) => {
  const spec = {
    name: 'Inputs', minVersion: '0.5.0',
    needs: [{ slot: 'logs', label: 'Logs', access: 'write', columns: clone(COLS) }],
    screens: [{ id: 'home', title: 'Home', blocks: [
      { type: 'form', slot: 'logs', fields: clone(FIELDS) },
      { type: 'list', slot: 'logs', edit: true, sort: { col: 'name', dir: 'asc' }, cols: { title: 'name', subtitle: 'kind', value: 'length' } },
    ] }],
  };
  if (mutate) mutate(spec);
  return spec;
};
const errs = (mutate) => validateSpec(mk(mutate));
const has = (e, re) => assert.match(e.join(' | '), re);
function install(spec) {
  const need = spec.needs[0];
  db.run('DROP TABLE IF EXISTS logs');
  db.createTable('logs', need.columns);
  return { spec, bindings: { logs: { table: 'logs', access: 'write', columns: Object.fromEntries(need.columns.map((c) => [c.key, c.key])) } } };
}
const FORM_REF = 'home.0';
const form = (o = {}) => fd({ name: 'Squat', reps: '5', weight: '60', kind: 'Strength', rating: '', effort: '5', length: '', ...o });

describe('A1 whole numbers', () => {
  test('validator: whole is a boolean on a number column only', () => {
    assert.deepEqual(errs(), []);
    has(errs((s) => { s.needs[0].columns[0].whole = true; }), /whole only applies to a number column/);
    has(errs((s) => { s.needs[0].columns[1].whole = 'yes'; }), /whole must be true or false/);
  });
  test('a plain whole field has inputmode numeric and step 1, a plain decimal one decimal and step any', () => {
    const spec = mk((s) => { s.screens[0].blocks[0].fields = [{ col: 'reps' }, { col: 'weight', optional: true }]; });
    const html = renderScreen(install(spec), 'home');
    assert.match(html, /inputmode="numeric" name="reps"[^>]* step="1"/);
    assert.match(html, /inputmode="decimal" name="weight"[^>]* step="any"/);
  });
  test('a field step wins over the default step 1', () => {
    const spec = mk((s) => { s.screens[0].blocks[0].fields = [{ col: 'reps', step: 5 }]; });
    assert.match(renderScreen(install(spec), 'home'), /inputmode="numeric" name="reps"[^>]* step="5"/);
  });
  test('the write rounds to an integer; non-numbers are still rejected', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form({ reps: '7.6' }));
    assert.equal(rowsOf('SELECT reps FROM logs')[0].reps, 8);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ reps: 'abc' })), /must be a number/);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ reps: 'Infinity' })), /must be a number/);
    // a non-whole column keeps its decimals
    submitForm(ctx, FORM_REF, form({ weight: '62.5' }));
    assert.equal(rowsOf('SELECT weight FROM logs ORDER BY id DESC LIMIT 1')[0].weight, 62.5);
  });
  test('the edit sheet write rounds too', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form());
    updateRow(ctx, 'logs', 1, fd({ name: 'Squat', reps: '9.4', weight: '60', kind: 'Strength', rating: '', effort: '5', length: '' }));
    assert.equal(rowsOf('SELECT reps FROM logs')[0].reps, 9);
  });
});

describe('A2 steppers in any form', () => {
  test('validator: control must be known and fit a number column', () => {
    has(errs((s) => { s.screens[0].blocks[0].fields[0].control = 'stepper'; }), /a stepper needs a number column/);
    has(errs((s) => { s.screens[0].blocks[0].fields[1].control = 'dial'; }), /control must be one of stepper, rating, slider/);
    has(errs((s) => { s.screens[0].blocks[0].fields[1].step = 0; }), /step must be a number above 0/);
    has(errs((s) => { s.screens[0].blocks[0].fields[1].min = 9; s.screens[0].blocks[0].fields[1].max = 3; }), /min is above max/);
    has(errs((s) => { s.screens[0].blocks[0].fields[1].options = ['1', '2']; }), /can't also have options/);
  });
  test('a normal form draws the - / input / + stepper with data-act="step" and the field step', () => {
    const html = renderScreen(install(mk()), 'home');
    const row = html.match(/<div class="row field step-field">(?:(?!<div class="row field).)*?name="reps"[^>]*>.*?<\/div><\/div>/s)[0];
    assert.equal((row.match(/data-act="step"/g) || []).length, 2);
    assert.match(row, /data-dir="-1"/);
    assert.match(row, /± 2/);
    assert.match(row, /class="step-input"/);
    assert.match(row, /min="1"/);
    assert.match(row, /max="30"/);
    assert.ok(!/log-sheet/.test(html), 'it is not the docked log sheet');
  });
  test('outside the log sheet the stepper input has a placeholder; it prefills the column default, else min when required', () => {
    const one = (patch, col) => renderScreen(install(mk((s) => { Object.assign(s.screens[0].blocks[0].fields[1], patch); if (col) Object.assign(s.needs[0].columns[1], col); })), 'home').match(/<input id="f-home-0-reps"[^>]*>/)[0];
    assert.match(one({}), /placeholder="0"/);
    assert.match(one({}), /value="1"/); // required, min 1
    assert.ok(!/ value=/.test(one({ optional: true })));
    assert.match(one({ optional: true }, { default: 6 }), /value="6"/);
    assert.match(one({ placeholder: 'reps' }), /placeholder="reps"/);
  });
  test('the stepper input saves like any number field', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form({ reps: '12' }));
    assert.equal(rowsOf('SELECT reps FROM logs')[0].reps, 12);
  });
});

describe('A3 the edit sheet honours the first form field for each column', () => {
  test('fieldSettings finds the first form field on any screen', () => {
    const spec = mk((s) => { s.screens.push({ id: 'other', title: 'Other', blocks: [{ type: 'form', slot: 'logs', fields: [{ col: 'reps', max: 99 }] }] }); s.screens[0].blocks.push({ type: 'button', label: 'Go', to: 'other' }); });
    assert.deepEqual(validateSpec(spec), []);
    assert.equal(fieldSettings(spec, 'logs', 'reps').max, 30);
    assert.equal(fieldSettings(spec, 'logs', 'length').optional, true);
    assert.equal(fieldSettings(spec, 'logs', 'nope'), null);
  });
  test('options on a text column become a select, with min, max, step, control and label', () => {
    const spec = mk((s) => {
      s.screens[0].blocks[0].fields = [{ col: 'name', label: 'Exercise', options: ['Squat', 'Bench'] }, { col: 'reps', control: 'stepper', min: 1, max: 30, step: 2, label: 'Reps done' }, { col: 'weight', min: 0, max: 400, step: 2.5, placeholder: 'kg' }];
    });
    const ctx = install(spec);
    db.run("INSERT INTO logs (name, reps, weight, kind) VALUES ('Bench', 8, 50, 'Cardio')");
    const m = editFields(ctx, 'logs', 1);
    const by = Object.fromEntries(m.fields.map((f) => [f.key, f]));
    assert.deepEqual(by.name.options, ['Squat', 'Bench']);
    assert.equal(by.name.label, 'Exercise');
    assert.equal(by.reps.control, 'stepper');
    assert.equal(by.reps.step, 2);
    assert.equal(by.weight.min, 0);
    assert.equal(by.weight.max, 400);
    const nameHtml = editFieldRow(by.name, by.name.value);
    assert.match(nameHtml, /<select name="name">/);
    assert.match(nameHtml, /<option selected>Bench<\/option>/);
    const repsHtml = editFieldRow(by.reps, '8');
    assert.match(repsHtml, /data-act="step"/);
    assert.match(repsHtml, /max="30"/);
    assert.match(repsHtml, /data-step="2"/);
    const wHtml = editFieldRow(by.weight, '50');
    assert.match(wHtml, /min="0"/);
    assert.match(wHtml, /step="any" data-step="2.5"/); // a stored value off the step grid can still be saved
    assert.match(wHtml, /placeholder="kg"/);
  });
  test('a column no form edits falls back to a plain field', () => {
    const spec = mk((s) => { s.screens[0].blocks[0].fields = [{ col: 'name' }]; });
    const ctx = install(spec);
    db.run("INSERT INTO logs (name, weight) VALUES ('x', 3.5)");
    const m = editFields(ctx, 'logs', 1);
    const w = m.fields.find((f) => f.key === 'weight');
    assert.equal(w.control, null);
    assert.match(editFieldRow(w, '3.5'), /type="number" inputmode="decimal" name="weight" value="3.5"[^>]* step="any"/);
  });
  test('a current value outside the options stays selectable', () => {
    const spec = mk((s) => { s.screens[0].blocks[0].fields = [{ col: 'name', options: ['A', 'B'] }]; });
    const ctx = install(spec);
    db.run("INSERT INTO logs (name) VALUES ('Old')");
    const f = editFields(ctx, 'logs', 1).fields.find((x) => x.key === 'name');
    assert.match(editFieldRow(f, 'Old'), /<option selected>Old<\/option>/);
  });
});

describe('A4 choice columns', () => {
  test('KINDS, SQL type and binding fit', () => {
    assert.ok(KINDS.includes('choice') && KINDS.includes('duration'));
    db.createTable('c1', [{ key: 'k', kind: 'choice', options: ['a', 'b'] }, { key: 'd', kind: 'duration' }]);
    assert.deepEqual(rowsOf("SELECT name, type FROM pragma_table_info('c1') WHERE name IN ('k','d') ORDER BY name"), [{ name: 'd', type: 'INTEGER' }, { name: 'k', type: 'TEXT' }]);
    assert.equal(kindsFit('choice', 'text'), true);
    assert.equal(kindsFit('choice', 'number'), false);
    assert.equal(kindsFit('text', 'choice'), false);
    assert.equal(kindsFit('duration', 'number'), true);
    assert.equal(kindsFit('duration', 'text'), false);
    db.createTable('plain', [{ key: 'kind', kind: 'text' }, { key: 'secs', kind: 'number' }]);
    const m = matchTable({ slot: 'x', access: 'write', columns: [{ key: 'kind', kind: 'choice', options: ['a', 'b'] }, { key: 'secs', kind: 'duration' }] }, 'plain');
    assert.equal(m.ok, true);
    assert.deepEqual(m.columns, { kind: 'kind', secs: 'secs' });
  });
  test('options: 2 to 12, unique, non-empty, at most 40 characters', () => {
    const k = (options) => errs((s) => { s.needs[0].columns[3].options = options; });
    assert.deepEqual(k(['a', 'b']), []);
    assert.deepEqual(k(Array.from({ length: 12 }, (_, i) => `o${i}`)), []);
    has(k(['only']), /needs 2 to 12 options/);
    has(k(Array.from({ length: 13 }, (_, i) => `o${i}`)), /needs 2 to 12 options/);
    has(k(undefined), /needs 2 to 12 options/);
    has(k(['a', 'a']), /must be unique/);
    has(k(['a', '']), /1 to 40 characters/);
    has(k(['a', ' ']), /1 to 40 characters/);
    has(k(['a', 'x'.repeat(41)]), /1 to 40 characters/);
    assert.deepEqual(k(['a', 'x'.repeat(40)]), []);
    has(k(['a', 5]), /1 to 40 characters/);
  });
  test('a field may not carry its own options for a choice column', () => {
    has(errs((s) => { s.screens[0].blocks[0].fields[3].options = ['x', 'y']; }), /belong on the column/);
  });
  test('segmented up to 4 options of 12 characters or less, otherwise chips', () => {
    assert.equal(useSegmented(['a', 'b', 'c', 'd']), true);
    assert.equal(useSegmented(['a', 'b', 'c', 'd', 'e']), false);
    assert.equal(useSegmented(['a', 'x'.repeat(13)]), false);
    assert.equal(useSegmented(['x'.repeat(12), 'b']), true);
    const seg = renderScreen(install(mk()), 'home');
    assert.match(seg, /class="seg choice" role="radiogroup"/);
    assert.equal((seg.match(/role="radio" class="seg-btn/g) || []).length, 3);
  });
  test('chips for five options; both are radio groups with a hidden value', async () => {
    const spec = mk((s) => { s.needs[0].columns[3].options = ['One', 'Two', 'Three', 'Four', 'Five']; });
    const html = renderScreen(install(spec), 'home');
    assert.match(html, /class="choice choice-chips" role="radiogroup"/);
    assert.match(html, /<input type="hidden" name="kind" value="One">/);
    assert.match(html, /role="radio" class="fchip on"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-value="One"/);
    assert.match(html, /aria-checked="false" tabindex="-1"[^>]*data-value="Two"/);
  });
  test('a required field preselects the first option; an optional one starts on None', () => {
    const spec = mk((s) => { s.screens[0].blocks[0].fields[3].optional = true; });
    const html = renderScreen(install(spec), 'home');
    assert.match(html, /<input type="hidden" name="kind" value="">/);
    assert.match(html, /seg-btn on none"[^>]*data-value="">None</);
  });
  test('writes reject a value that is not in options; the edit sheet too', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form({ kind: 'Technique' }));
    assert.equal(rowsOf('SELECT kind FROM logs')[0].kind, 'Technique');
    assert.throws(() => submitForm(ctx, FORM_REF, form({ kind: 'Yoga' })), /must be one of: Strength, Technique, Cardio/);
    assert.throws(() => updateRow(ctx, 'logs', 1, fd({ name: 'x', reps: '1', weight: '1', kind: 'Yoga', effort: '5' })), /must be one of/);
    updateRow(ctx, 'logs', 1, fd({ name: 'x', reps: '1', weight: '1', kind: 'Cardio', effort: '5' }));
    assert.equal(rowsOf('SELECT kind FROM logs')[0].kind, 'Cardio');
  });
  test('a legacy stored value that is not an option does not block saving other fields', () => {
    const ctx = install(mk());
    db.run("INSERT INTO logs (name, kind) VALUES ('a', 'Legacy')");
    updateRow(ctx, 'logs', 1, fd({ name: 'b', kind: 'Legacy', effort: '5' }));
    assert.equal(rowsOf('SELECT name, kind FROM logs')[0].name, 'b');
  });
  test('an optional choice left on None is stored as NULL', () => {
    const ctx = install(mk((s) => { s.screens[0].blocks[0].fields[3].optional = true; }));
    submitForm(ctx, FORM_REF, form({ kind: '' }));
    assert.equal(rowsOf('SELECT kind FROM logs')[0].kind, null);
  });
  test('lists, cards and when-eq treat choice as text; where works with eq', () => {
    const spec = mk((s) => {
      s.screens[0].blocks[1].where = [{ col: 'kind', op: 'eq', value: 'Cardio' }];
      s.screens[0].blocks.push({ type: 'filter', slot: 'logs', col: 'kind' });
    });
    assert.deepEqual(validateSpec(spec), []);
    has(errs((s) => { s.screens[0].blocks[1].where = [{ col: 'kind', op: 'gt', value: 'a' }]; }), /needs a number, date or datetime column/);
    const ctx = install(spec);
    submitForm(ctx, FORM_REF, form({ kind: 'Cardio', name: 'Run' }));
    submitForm(ctx, FORM_REF, form({ kind: 'Strength', name: 'Squat' }));
    const html = renderScreen(ctx, 'home');
    assert.match(html, /Run/);
    assert.ok(!/item-title">Squat/.test(html));
  });
  test('a choice default must be an option', () => {
    has(errs((s) => { s.needs[0].columns[3].default = 'Yoga'; }), /default must be/);
    assert.deepEqual(errs((s) => { s.needs[0].columns[3].default = 'Cardio'; }), []);
  });
});

describe('A5 rating', () => {
  test('validator: max 3 to 10, number column only', () => {
    const r = (max) => errs((s) => { s.screens[0].blocks[0].fields[4].max = max; });
    assert.deepEqual(r(3), []);
    assert.deepEqual(r(10), []);
    assert.deepEqual(r(undefined), []);
    has(r(2), /rating's max must be a whole number from 3 to 10/);
    has(r(11), /rating's max must be a whole number from 3 to 10/);
    has(r(4.5), /rating's max/);
    has(errs((s) => { s.screens[0].blocks[0].fields[0].control = 'rating'; }), /a rating needs a number column/);
  });
  test('renders a radio group of stars, 5 by default or max', () => {
    const html = renderScreen(install(mk()), 'home');
    const grp = html.match(/<div class="rating"[^>]*>.*?<\/div>/s)[0];
    assert.equal((grp.match(/class="star/g) || []).length, 5);
    assert.match(grp, /role="radiogroup"/);
    assert.match(grp, /data-clearable="1"/);
    const spec = mk((s) => { s.screens[0].blocks[0].fields[4].max = 7; s.screens[0].blocks[0].fields[4].optional = false; });
    const g2 = renderScreen(install(spec), 'home').match(/<div class="rating"[^>]*>.*?<\/div>/s)[0];
    assert.equal((g2.match(/class="star/g) || []).length, 7);
    assert.ok(!/data-clearable/.test(g2));
  });
  test('the value is written; empty clears an optional rating; out of range is rejected', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form({ rating: '4' }));
    assert.equal(rowsOf('SELECT rating FROM logs')[0].rating, 4);
    submitForm(ctx, FORM_REF, form({ rating: '' }));
    assert.equal(rowsOf('SELECT rating FROM logs ORDER BY id DESC LIMIT 1')[0].rating, null);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ rating: '6' })), /must be from 1 to 5/);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ rating: '0' })), /must be from 1 to 5/);
  });
  test('a required rating must be set', () => {
    const ctx = install(mk((s) => { s.screens[0].blocks[0].fields[4].optional = false; }));
    assert.throws(() => submitForm(ctx, FORM_REF, form({ rating: '' })), /is required/);
  });
  test('format "stars" on a list column shows stars, otherwise the number', () => {
    const spec = mk((s) => {
      s.needs[0].columns[4].format = 'stars';
      s.screens[0].blocks[1].cols = { title: 'name', value: 'rating' };
    });
    assert.deepEqual(validateSpec(spec), []);
    const ctx = install(spec);
    submitForm(ctx, FORM_REF, form({ rating: '3' }));
    assert.match(renderScreen(ctx, 'home'), /item-value">★★★☆☆</);
    has(errs((s) => { s.needs[0].columns[2].format = 'stars'; s.needs[0].columns[0].format = 'stars'; }), /format "stars" needs a number column/);
    has(errs((s) => { s.needs[0].columns[4].format = 'stars'; s.needs[0].columns[4].max = 12; }), /max must be a whole number from 3 to 10/);
    const plain = mk((s) => { s.screens[0].blocks[1].cols = { title: 'name', value: 'rating' }; });
    const c2 = install(plain);
    submitForm(c2, FORM_REF, form({ rating: '3' }));
    assert.match(renderScreen(c2, 'home'), /item-value">3</);
  });
});

describe('A6 slider', () => {
  test('requires min and max', () => {
    const f = (patch) => errs((s) => { Object.assign(s.screens[0].blocks[0].fields[5], patch); });
    assert.deepEqual(f({}), []);
    has(f({ min: undefined }), /a slider needs min and max/);
    has(f({ max: undefined }), /a slider needs min and max/);
    has(f({ min: 3, max: 3 }), /min and max must differ/);
    has(f({ min: 8, max: 2 }), /min is above max/);
    has(f({ step: -1 }), /step must be a number above 0/);
  });
  test('renders a range input with its value; default is the middle, or the column default', () => {
    const html = renderScreen(install(mk()), 'home');
    assert.match(html, /<input id="f-home-0-effort" type="range" name="effort" min="0" max="10" step="1" value="5"><output class="slider-val mono" for="f-home-0-effort">5<\/output>/);
    const spec = mk((s) => { s.needs[0].columns[5].default = 8; });
    assert.match(renderScreen(install(spec), 'home'), /name="effort" min="0" max="10" step="1" value="8"/);
    const odd = mk((s) => { Object.assign(s.screens[0].blocks[0].fields[5], { min: 0, max: 100, step: 25 }); });
    assert.match(renderScreen(install(odd), 'home'), /name="effort" min="0" max="100" step="25" value="50"/);
    const skew = mk((s) => { Object.assign(s.screens[0].blocks[0].fields[5], { min: 1, max: 10, step: 3 }); });
    assert.match(renderScreen(install(skew), 'home'), /name="effort" min="1" max="10" step="3" value="7"/);
  });
  test('the value is saved; out of range is rejected', () => {
    const ctx = install(mk());
    submitForm(ctx, FORM_REF, form({ effort: '7' }));
    assert.equal(rowsOf('SELECT effort FROM logs')[0].effort, 7);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ effort: '11' })), /must be from 0 to 10/);
  });
});

describe('A7 duration', () => {
  test('parseDuration', () => {
    assert.equal(parseDuration('1:30'), 90);
    assert.equal(parseDuration('0:45'), 45);
    assert.equal(parseDuration('90:00'), 5400);
    assert.equal(parseDuration('1:02:03'), 3723);
    assert.equal(parseDuration('90'), 5400);
    assert.equal(parseDuration('1.5'), 90);
    assert.equal(parseDuration(' 2:05 '), 125);
    assert.equal(parseDuration('0'), 0);
    for (const bad of ['', '   ', 'abc', '1:75', '1:2', '1:02:75', '1:75:00', '-5', '1:-3', '1::2', ':30', '1:30:', '1e3', null, undefined]) assert.equal(parseDuration(bad), null, String(bad));
  });
  test('fmtDuration', () => {
    assert.equal(fmtDuration(90), '1:30');
    assert.equal(fmtDuration(3723), '1:02:03');
    assert.equal(fmtDuration(0), '0:00');
    assert.equal(fmtDuration(59), '0:59');
    assert.equal(fmtDuration(3599), '59:59');
    assert.equal(fmtDuration(3600), '1:00:00');
    assert.equal(fmtDuration(null), '');
    assert.equal(fmtDuration(''), '');
    assert.equal(fmtDuration('abc'), '');
    assert.equal(fmtDuration(89.6), '1:30');
    for (const n of [0, 1, 59, 60, 90, 3599, 3600, 3723, 86399]) assert.equal(parseDuration(fmtDuration(n)), n);
  });
  test('the form input is numeric with a mm:ss hint; the write stores seconds', () => {
    const ctx = install(mk());
    const html = renderScreen(ctx, 'home');
    assert.match(html, /<input type="text" name="length" value="" placeholder="min or m:ss" autocomplete="off" autocapitalize="off"/);
    assert.ok(!/inputmode="numeric" name="length"/.test(html) && !/field-sub">mm:ss/.test(html));
    submitForm(ctx, FORM_REF, form({ length: '1:30' }));
    submitForm(ctx, FORM_REF, form({ length: '1:02:03' }));
    submitForm(ctx, FORM_REF, form({ length: '90' }));
    assert.deepEqual(rowsOf('SELECT length FROM logs ORDER BY id').map((r) => r.length), [90, 3723, 5400]);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ length: '1:75' })), /must look like mm:ss/);
    assert.throws(() => submitForm(ctx, FORM_REF, form({ length: 'soon' })), /must look like mm:ss/);
  });
  test('a required duration must be filled in', () => {
    const ctx = install(mk((s) => { s.screens[0].blocks[0].fields[6].optional = false; }));
    assert.throws(() => submitForm(ctx, FORM_REF, form({ length: '' })), /is required/);
  });
  test('lists, cards and stats show m:ss; aggregates work on seconds; the edit sheet shows m:ss', () => {
    const spec = mk((s) => {
      s.screens[0].blocks.push({ type: 'stats', slot: 'logs', items: [{ agg: 'sum', col: 'length', label: 'Total' }, { agg: 'avg', col: 'length', label: 'Avg' }, { agg: 'max', col: 'length', label: 'Longest' }] });
      s.screens[0].blocks.push({ type: 'chart', slot: 'logs', kind: 'bar', x: 'name', groupBy: 'value', agg: 'max', y: 'length' });
    });
    assert.deepEqual(validateSpec(spec), []);
    const ctx = install(spec);
    submitForm(ctx, FORM_REF, form({ name: 'a', length: '1:30' }));
    submitForm(ctx, FORM_REF, form({ name: 'b', length: '1:02:03' }));
    const html = renderScreen(ctx, 'home');
    assert.match(html, /item-value">1:30</);
    assert.match(html, /item-value">1:02:03</);
    assert.match(html, /stat-value">1:03:33<\/div><div class="stat-label">Total/);
    assert.match(html, /stat-value">31:47<\/div><div class="stat-label">Avg/);
    assert.match(html, /stat-value">1:02:03<\/div><div class="stat-label">Longest/);
    assert.match(html, /bar-val">1:02:03</);
    const f = editFields(ctx, 'logs', 1).fields.find((x) => x.key === 'length');
    assert.equal(f.value, '1:30');
    updateRow(ctx, 'logs', 1, fd({ name: 'a', reps: '1', weight: '1', kind: 'Strength', effort: '5', length: '2:00' }));
    assert.equal(rowsOf('SELECT length FROM logs WHERE id = 1')[0].length, 120);
  });
  test('duration accepts number defaults, where with numbers, and a number column binding', () => {
    assert.deepEqual(errs((s) => { s.needs[0].columns[6].default = 60; }), []);
    assert.deepEqual(errs((s) => { s.screens[0].blocks[1].where = [{ col: 'length', op: 'gt', value: 60 }]; }), []);
    has(errs((s) => { s.screens[0].blocks[1].where = [{ col: 'length', op: 'gt', value: 'x' }]; }), /must be a number/);
  });
  test('an action insert can set a duration in seconds and a choice option', () => {
    const spec = mk((s) => {
      s.screens[0].blocks.push({ type: 'collection', slot: 'logs', template: { type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Copy', op: 'insert', target: 'logs', set: { name: 'copy', kind: 'Cardio', length: 75, reps: 4.6 } }] } });
    });
    assert.deepEqual(validateSpec(spec), []);
    has(validateSpec(mk((s) => { s.screens[0].blocks.push({ type: 'collection', slot: 'logs', template: { type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Copy', op: 'insert', target: 'logs', set: { kind: 'Yoga' } }] } }); })), /one of its options/);
    const ctx = install(spec);
    submitForm(ctx, FORM_REF, form());
    runNodeAction(ctx, 'home.2/t/0', '1');
    const r = rowsOf('SELECT * FROM logs WHERE name = ?', ['copy'])[0];
    assert.equal(r.length, 75);
    assert.equal(r.kind, 'Cardio');
    assert.equal(r.reps, 5);
  });
});

describe('A8 chat box', () => {
  const src = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
  test('the cap is about 8 lines and enterkeyhint="send" is dropped on coarse pointers', () => {
    assert.match(src, /const CHAT_MAX_PX = 8 \* 22 \+ 16;/);
    assert.match(src, /Math\.min\(ta\.scrollHeight, CHAT_MAX_PX\)/);
    assert.match(src, /coarsePointer\(\) \? '' : ' enterkeyhint="send"'/);
    assert.match(readFileSync(new URL('../../styles.css', import.meta.url), 'utf8'), /\.composer textarea \{[^}]*max-height: 192px/);
  });
});

describe('lint: minVersion for 0.5.0 features', () => {
  const note = (spec) => lintSpec(spec).filter((l) => /minVersion/.test(l));
  test('a spec using a section A feature without minVersion 0.5.0 gets a soft note', () => {
    assert.equal(note(mk((s) => { delete s.minVersion; })).length, 1);
    assert.equal(note(mk((s) => { s.minVersion = '0.4.4'; })).length, 1);
    assert.match(note(mk((s) => { delete s.minVersion; }))[0], /whole numbers, choice columns, duration columns, field controls/);
  });
  test('no note with minVersion 0.5.0 or above, or when no new feature is used', () => {
    assert.equal(note(mk()).length, 0);
    assert.equal(note(mk((s) => { s.minVersion = '0.5.0'; })).length, 0);
    assert.equal(note({ ...clone(workoutCards), minVersion: '0.4.1' }).length, 0);
  });
});

describe('backward compatibility', () => {
  test('every seed, gallery spec and fixture still validates with zero errors', async () => {
    const all = [...CATALOG.map((c) => [`seed:${c.key}`, c.spec]), ...GALLERY.map((g) => [`gallery:${g.key}`, g.spec]), ['trainingLog', trainingLog], ['workoutCards', workoutCards]];
    const root = new URL('../fixtures/', import.meta.url);
    const walk = async (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) await walk(u);
        else if (e.name.endsWith('.mjs')) {
          const mod = await import(u.href);
          for (const [k, v] of Object.entries(mod)) if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.needs)) all.push([`${e.name}:${k}`, v]);
        }
      }
    };
    await walk(root);
    assert.ok(all.length > 20, `only ${all.length} specs found`);
    for (const [k, spec] of all) assert.deepEqual(validateSpec(spec), [], k);
  });
});
