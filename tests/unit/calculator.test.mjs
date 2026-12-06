// Phase 2a (0.5.1): the calculator block. Expression parser and evaluator, validator, FEATURES predicate, markup, save.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { parseExpr, evalExpr, EXPR_FUNCS } from '../../js/expr.js';
import { validateSpec, FEATURES_0_5_1, FEATURES_0_5, calculatorKeys } from '../../js/spec.js';
import { renderScreen, renderScreenParts, calcFormat, calcCompute, calcResultsHtml, saveCalculator, setNow } from '../../js/render.js';
import { readFileSync } from 'node:fs';

const clone = (o) => JSON.parse(JSON.stringify(o));
async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { await freshDb(); setNow(new Date(2026, 11, 5, 9, 30, 0)); });

const NAMES = ['buy', 'gain', 'invested'];
const env = (o) => Object.assign(Object.create(null), o);
const calc = (src, vars = {}) => {
  const r = parseExpr(src, Object.keys(vars));
  assert.ok(r.ast, `${src} should parse: ${r.error}`);
  return evalExpr(r.ast, env(vars));
};
const bad = (src, re, names = NAMES) => {
  const r = parseExpr(src, names);
  assert.equal(r.ast, undefined, `${src} should not parse`);
  assert.match(r.error, re);
};

describe('expr: parser', () => {
  test('accepts numbers, names, operators, parentheses and the whitelisted calls', () => {
    for (const s of ['1', '1.5', '.5', '5.', 'buy', 'buy * (1 + gain / 100)', '-buy', '+buy', '2 ^ 3 ^ 2', 'min(buy, gain, 3)', 'max(1,2)', 'round(buy)', 'round(buy, 2)', 'floor(1.5) + ceil(1.2) + abs(-3) + sqrt(4) + pow(2, 3)', '((buy))', '2^-1']) {
      const r = parseExpr(s, NAMES);
      assert.ok(r.ast, `${s}: ${r.error}`);
    }
  });
  test('rejects code-like input with a position and a hint', () => {
    bad('alert(1)', /position 1: unknown function "alert"/);
    bad('buy.constructor', /position 4: unexpected character "\."/);
    bad('constructor', /unknown name "constructor" \(use one of: buy, gain, invested\)/);
    bad('__proto__', /unknown name "__proto__"/);
    bad('toString', /unknown name "toString"/);
    bad('buy.__proto__', /unexpected character/);
    bad('a;b', /position 2: unexpected character ";"/, ['a', 'b']);
    bad('buy buy', /position 5: unexpected "buy"/);
    bad('price * 2', /unknown name "price" \(use one of: buy, gain, invested\)/);
    bad('buy[0]', /unexpected character "\["/);
    bad('`x`', /unexpected character/);
    bad('buy = 1', /unexpected character "="/);
    bad('1e3', /unexpected "e3"/);
    bad('constructor(1)', /unknown function "constructor"/);
    bad('Math.max(1)', /unexpected character "\."/);
    bad('buy()', /unknown function "buy"/);
  });
  test('rejects unbalanced parentheses, missing values, empty and bad call shapes', () => {
    bad('(buy', /expected "\)" but found the end/);
    bad('buy)', /unexpected "\)"/);
    bad('1 +', /ends too early/);
    bad('* 2', /found "\*"/);
    bad('', /empty/);
    bad('   ', /empty/);
    bad('min()', /takes 1 to 8 arguments/);
    bad('sqrt(1, 2)', /takes 1 argument/);
    bad('pow(2)', /takes 2 arguments/);
    bad('round(buy, 7)', /digits must be a whole number from 0 to 6/);
    bad('round(buy, 1.5)', /digits/);
    bad('round(buy, gain)', /digits/);
    bad('max(1,)', /found "\)"/);
  });
  test('a name list may be empty, a Set, or an array', () => {
    assert.match(parseExpr('x', []).error, /there are no names to use here/);
    assert.ok(parseExpr('x + 1', new Set(['x'])).ast);
  });
  test('limits: 200 characters, depth 20, 64 nodes', () => {
    bad(`1${'+1'.repeat(100)}`, /characters long; the limit is 200/);
    assert.ok(parseExpr(`${'('.repeat(19)}1${')'.repeat(19)}`, []).ast);
    bad(`${'('.repeat(21)}1${')'.repeat(21)}`, /too deeply nested/, []);
    bad(`${'-'.repeat(25)}1`, /too deeply nested/, []);
    bad(`${'min('.repeat(21)}1${')'.repeat(21)}`, /too deeply nested/, []);
    bad(`1${'+1'.repeat(40)}`, /more than 64 parts/, []);
    assert.ok(parseExpr(`1${'+1'.repeat(30)}`, []).ast);
  });
  test('the function whitelist is exactly the documented one', () => {
    assert.deepEqual(Object.keys(EXPR_FUNCS).sort(), ['abs', 'ceil', 'floor', 'max', 'min', 'pow', 'round', 'sqrt']);
  });
  test('expr.js never uses eval, Function, with or property access on user text', () => {
    const src = readFileSync(new URL('../../js/expr.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /\beval\b|new Function|\bFunction\(|\bwith\s*\(|globalThis|window|document/);
  });
});

describe('expr: evaluator', () => {
  test('precedence and associativity', () => {
    assert.equal(calc('1 + 2 * 3'), 7);
    assert.equal(calc('(1 + 2) * 3'), 9);
    assert.equal(calc('2 * 3 ^ 2'), 18);
    assert.equal(calc('2 ^ 3 ^ 2'), 512); // right associative: 2 ^ 9, not 8 ^ 2
    assert.equal(calc('-2 ^ 2'), -4);
    assert.equal(calc('2 ^ -1'), 0.5);
    assert.equal(calc('10 - 4 - 3'), 3);
    assert.equal(calc('100 / 10 / 5'), 2);
    assert.equal(calc('--3'), 3);
    assert.equal(calc('+3'), 3);
    assert.equal(calc('.5 + 5.'), 5.5);
  });
  test('the example outputs', () => {
    const v = { buy: 288, gain: 800, invested: 1000 };
    assert.equal(calc('buy * (1 + gain / 100)', v), 2592);
    assert.equal(calc('invested * (1 + gain / 100)', v), 9000);
    assert.equal(calc('invested / buy', v).toFixed(4), '3.4722');
  });
  test('functions', () => {
    assert.equal(calc('min(3, 1, 2)'), 1);
    assert.equal(calc('max(3, 1, 2)'), 3);
    assert.equal(calc('abs(-4.5)'), 4.5);
    assert.equal(calc('floor(2.9)'), 2);
    assert.equal(calc('ceil(2.1)'), 3);
    assert.equal(calc('sqrt(16)'), 4);
    assert.equal(calc('pow(2, 10)'), 1024);
  });
  test('round: whole by default, 0 to 6 digits, halves away from zero', () => {
    assert.equal(calc('round(2.5)'), 3);
    assert.equal(calc('round(-2.5)'), -3);
    assert.equal(calc('round(3.14159, 2)'), 3.14);
    assert.equal(calc('round(1.005, 2)'), 1.01);
    assert.equal(calc('round(1234.5678, 0)'), 1235);
    assert.equal(calc('round(0.1234567, 6)'), 0.123457);
    assert.equal(calc('round(2.675, 1)'), 2.7);
  });
  test('no answer (null): blank input, division by zero, non-finite results', () => {
    const r = parseExpr('a / b', ['a', 'b']);
    assert.equal(evalExpr(r.ast, env({ a: 1, b: 0 })), null);
    assert.equal(evalExpr(r.ast, env({ a: 1, b: null })), null);
    assert.equal(evalExpr(r.ast, env({ a: 1 })), null); // missing from env
    assert.equal(evalExpr(r.ast, env({ a: 6, b: 3 })), 2);
    assert.equal(calc('1 / 0'), null);
    assert.equal(calc('sqrt(-1)'), null);
    assert.equal(calc('pow(10, 1000)'), null);
    assert.equal(calc('0 ^ -1'), null);
    assert.equal(evalExpr(null, env({})), null);
  });
  test('env lookups are own keys only', () => {
    const r = parseExpr('constructor + 1', ['constructor']);
    assert.ok(r.ast); // a declared key may be called constructor
    assert.equal(evalExpr(r.ast, env({ constructor: 2 })), 3);
    assert.equal(evalExpr(r.ast, {}), null); // a plain object's inherited constructor is not a value
    assert.equal(evalExpr(r.ast, env({})), null);
  });
});

const COLS = [{ key: 'buy_price', kind: 'number' }, { key: 'gain_pct', kind: 'number' }, { key: 'worth', kind: 'number' }, { key: 'note', kind: 'text', optional: true }, { key: 'at', kind: 'datetime', optional: true }];
const CALC = () => clone({
  type: 'calculator', title: 'What if',
  inputs: [
    { key: 'buy', label: 'Buy price', kind: 'currency', default: 288 },
    { key: 'gain', label: 'Gain', kind: 'percent', default: 800 },
    { key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
  outputs: [
    { key: 'target', label: 'Price after gain', expr: 'buy * (1 + gain / 100)', format: 'currency' },
    { key: 'worth', label: 'Worth', expr: 'invested * (1 + gain / 100)', format: 'currency', big: true },
    { label: 'Profit', expr: 'worth - invested', format: 'currency' },
    { label: 'Shares', expr: 'invested / buy', format: 'number' }],
  save: { slot: 'scenarios', label: 'Save scenario', cols: { buy: 'buy_price', gain: 'gain_pct', worth: 'worth' } },
});
const spec = (blocks = [CALC()], access = 'write') => ({
  name: 'Stock what-ifs', minVersion: '0.5.1',
  needs: [{ slot: 'scenarios', label: 'Scenarios', access, columns: clone(COLS) }],
  screens: [{ id: 'home', title: 'What if', blocks }],
});
const errs = (mut, access) => { const c = CALC(); mut(c); return validateSpec(spec([c], access)); };
const has = (e, re) => assert.match(e.join(' | '), re);

describe('calculator: validator', () => {
  test('the example is valid, on a screen and in a single-screen spec', () => {
    assert.deepEqual(validateSpec(spec()), []);
    const single = { name: 'Calc', needs: spec().needs, blocks: [CALC()] };
    assert.deepEqual(validateSpec(single), []);
    const lean = { type: 'calculator', inputs: [{ key: 'a', label: 'A' }], outputs: [{ label: 'Double', expr: 'a * 2' }] };
    assert.deepEqual(validateSpec(spec([lean])), []);
    assert.deepEqual(calculatorKeys(CALC()), ['buy', 'gain', 'invested', 'target', 'worth']);
  });
  test('inputs', () => {
    has(errs((c) => { delete c.inputs; }), /calculator needs inputs: a list of 1 to 8/);
    has(errs((c) => { c.inputs = []; }), /1 to 8 inputs/);
    has(errs((c) => { c.inputs = Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, label: 'K' })); }), /1 to 8 inputs/);
    has(errs((c) => { c.inputs[0].key = 'Buy'; }), /input 1: key must be lowercase/);
    has(errs((c) => { c.inputs[0].key = '1a'; }), /key must be lowercase/);
    has(errs((c) => { c.inputs[0].key = 'a'.repeat(25); }), /key must be lowercase/);
    has(errs((c) => { c.inputs[1].key = 'buy'; }), /key "buy" is used twice/);
    has(errs((c) => { c.outputs[0].key = 'gain'; }), /key "gain" is used twice/);
    has(errs((c) => { delete c.inputs[0].label; }), /needs a label/);
    has(errs((c) => { c.inputs[0].label = 'x'.repeat(41); }), /needs a label of 40/);
    has(errs((c) => { c.inputs[0].kind = 'money'; }), /kind must be one of number, currency, percent, whole/);
    has(errs((c) => { c.inputs[0].default = 'a'; }), /default must be a number/);
    has(errs((c) => { c.inputs[0].default = Infinity; }), /default must be a number/);
    has(errs((c) => { c.inputs[0].step = 0; }), /step must be above 0/);
    has(errs((c) => { c.inputs[0].min = 5; c.inputs[0].max = 1; }), /min must not be above max/);
    has(errs((c) => { c.inputs[0].min = 300; }), /default must be between min and max/);
    has(errs((c) => { c.inputs[0].placeholder = 'x'.repeat(31); }), /placeholder must be short text/);
    has(errs((c) => { c.inputs[0].control = 'dial'; }), /control must be one of field, stepper, slider/);
    has(errs((c) => { c.inputs[0].control = 'slider'; }), /a slider needs min and max/);
    assert.deepEqual(errs((c) => { Object.assign(c.inputs[0], { control: 'slider', min: 0, max: 500, step: 1 }); }), []);
    assert.deepEqual(errs((c) => { c.inputs[0].control = 'stepper'; }), []);
    assert.deepEqual(errs((c) => { c.inputs[0].kind = 'whole'; c.inputs[0].placeholder = 'x'.repeat(30); }), []);
    has(errs((c) => { c.inputs.push(null); }), /input 4 must be an object/);
  });
  test('outputs and expressions', () => {
    has(errs((c) => { delete c.outputs; }), /calculator needs outputs/);
    has(errs((c) => { c.outputs = []; }), /1 to 8 outputs/);
    has(errs((c) => { c.outputs = Array.from({ length: 9 }, () => ({ label: 'x', expr: 'buy' })); }), /1 to 8 outputs/);
    has(errs((c) => { c.outputs[0].format = 'euro'; }), /format must be one of number, currency, percent, whole/);
    has(errs((c) => { c.outputs[2].big = true; c.outputs[3].big = true; }), /at most 2 outputs can be big/);
    has(errs((c) => { c.outputs[0].big = 'yes'; }), /big must be true or false/);
    has(errs((c) => { c.outputs[0].note = 'n'.repeat(81); }), /note must be short text/);
    has(errs((c) => { delete c.outputs[0].expr; }), /needs expr/);
    has(errs((c) => { c.outputs[0].expr = 'price * 2'; }), /expr "price \* 2": position 1: unknown name "price" \(use one of: buy, gain, invested\)\. An expression may use only input keys and the keys of earlier outputs/);
    has(errs((c) => { c.outputs[0].expr = 'alert(1)'; }), /unknown function "alert"/);
    has(errs((c) => { c.outputs[0].expr = `1${'+1'.repeat(100)}`; }), /characters long; the limit is 200/);
    // an output may use earlier outputs, not later ones
    has(errs((c) => { c.outputs[0].expr = 'worth + 1'; }), /unknown name "worth"/);
    has(errs((c) => { c.outputs[0].label = ''; }), /needs a label/);
    assert.deepEqual(errs((c) => { c.outputs[3].expr = 'round(worth / buy, 2)'; }), []);
  });
  test('title, block count', () => {
    has(errs((c) => { c.title = 't'.repeat(41); }), /title must be short text/);
    assert.deepEqual(validateSpec(spec([CALC(), CALC()])), []);
    has(validateSpec(spec([CALC(), CALC(), CALC()])), /Screen "home": at most 2 calculator blocks per screen/);
    has(validateSpec({ name: 'C', needs: spec().needs, blocks: [CALC(), CALC(), CALC()] }), /At most 2 calculator blocks per screen/);
  });
  test('save', () => {
    has(errs((c) => { c.save.slot = 'nope'; }), /save: unknown slot "nope"/);
    has(errs(() => {}, 'read'), /save: slot "scenarios" needs write access/);
    has(errs((c) => { delete c.save.label; }), /save needs a label/);
    has(errs((c) => { c.save.cols = {}; }), /save cols must map 1 to 8/);
    has(errs((c) => { delete c.save.cols; }), /save cols must map/);
    has(errs((c) => { c.save.cols = { nothing: 'worth' }; }), /"nothing" is not an input or output key of this calculator \(use one of: buy, gain, invested, target, worth\)/);
    has(errs((c) => { c.save.cols = { buy: 'missing' }; }), /"missing" is not a column of slot "scenarios"/);
    has(errs((c) => { c.save.cols = { buy: 'note' }; }), /column "note" must be a number column, it is text/);
    has(errs((c) => { c.save.cols = { buy: 'worth', gain: 'worth' }; }), /column "worth" is used twice/);
    assert.deepEqual(errs((c) => { c.save.stamp = 'at'; }), []);
    has(errs((c) => { c.save.stamp = 'note'; }), /stamp: column "note" must be a datetime column/);
    has(errs((c) => { c.save.stamp = 'zzz'; }), /stamp: "zzz" is not a column/);
    has(errs((c) => { delete c.save.slot; }), /unknown slot/);
  });
  test('not allowed inside a card or template; older errors unchanged', () => {
    const s = spec([{ type: 'collection', slot: 'scenarios', template: { type: 'card', children: [CALC()] } }]);
    assert.notDeepEqual(validateSpec(s), []);
    has(validateSpec(spec([{ type: 'nope' }])), /type must be one of form, stats, chart, list, note, button, filter, collection, card, action, timer, progress, search\./);
  });
});

describe('calculator: FEATURES predicate', () => {
  test('flags calculator blocks for 0.5.1 and nothing else', () => {
    assert.equal(FEATURES_0_5_1.length, 1);
    assert.equal(FEATURES_0_5_1[0].name, 'calculator blocks');
    assert.equal(FEATURES_0_5_1[0].uses(spec()), true);
    assert.equal(FEATURES_0_5_1[0].uses(spec([{ type: 'note', text: 'hi' }])), false);
    assert.equal(FEATURES_0_5_1[0].uses({ name: 'x', needs: spec().needs, blocks: [CALC()] }), true);
    assert.equal(FEATURES_0_5.some((f) => f.uses(spec())), false);
  });
});

const bindings = (access = 'write') => ({ scenarios: { table: 'scenarios', access, columns: Object.fromEntries(COLS.map((c) => [c.key, c.key])) } });
const mkIface = (s = spec()) => { db.createTable('scenarios', COLS); return { id: 'i1', spec: s, bindings: bindings() }; };

describe('calculator: markup and maths', () => {
  test('formats', () => {
    assert.equal(calcFormat(2592, 'currency'), '$2,592.00');
    assert.equal(calcFormat(-8, 'currency'), '-$8.00');
    assert.equal(calcFormat(-0.001, 'currency'), '$0.00');
    assert.equal(calcFormat(1234.5678, 'number'), '1,234.57');
    assert.equal(calcFormat(3, 'number'), '3');
    assert.equal(calcFormat(12.5, 'percent'), '12.5%');
    assert.equal(calcFormat(2.5, 'whole'), '3');
    assert.equal(calcFormat(null, 'currency'), '—');
    assert.equal(calcFormat(NaN, 'number'), '—');
  });
  test('defaults compute and render in the same currency format as the app', () => {
    const iface = mkIface();
    const html = renderScreen(iface, 'home');
    for (const t of ['$2,592.00', '$9,000.00', '$8,000.00', '3.47']) assert.ok(html.includes(t), `${t} in ${html.slice(0, 200)}`);
    const rows = calcCompute(iface.spec.screens[0].blocks[0], null).map((r) => r.value);
    assert.deepEqual(rows.slice(0, 3), [2592, 9000, 8000]);
    // big output first in the results card
    const res = html.slice(html.indexOf('calc-results'));
    assert.ok(res.indexOf('calc-big-val') < res.indexOf('calc-line'));
    assert.match(html, /<section class="block"><div class="calc">/);
  });
  test('typed texts override defaults; blank gives an em dash; division by zero too', () => {
    const b = spec().screens[0].blocks[0];
    const html = calcResultsHtml(b, { gain: '100' });
    assert.ok(html.includes('$2,000.00')); // worth
    assert.ok(html.includes('$1,000.00')); // profit
    const blank = calcResultsHtml(b, { gain: '' });
    assert.ok(!blank.includes('$'));
    assert.equal((blank.match(/—/g) || []).length, 3); // only Shares (invested / buy) still answers
    const zero = calcResultsHtml(b, { buy: '0' });
    assert.ok(zero.includes('—'));
    assert.ok(zero.includes('$9,000.00')); // outputs that do not use buy still answer
  });
  test('inputs are labelled, with $ and % affixes, numeric keypad for whole, results are a live region', () => {
    const c = CALC();
    c.inputs.push({ key: 'n', label: 'Count', kind: 'whole', default: 3, control: 'stepper', min: 0, max: 9, step: 1 });
    c.inputs.push({ key: 's', label: 'Slide', default: 5, control: 'slider', min: 0, max: 10 });
    const html = renderScreen(mkIface(spec([c])), 'home');
    assert.match(html, /<label class="calc-label" for="calc-home-0-buy">Buy price<\/label>/);
    assert.match(html, /<span class="calc-affix" aria-hidden="true">\$<\/span>/);
    assert.match(html, /<span class="calc-affix" aria-hidden="true">%<\/span>/);
    assert.match(html, /id="calc-home-0-gain"[^>]*inputmode="decimal"/);
    assert.match(html, /id="calc-home-0-n"[^>]*inputmode="numeric"/);
    assert.match(html, /data-act="step" data-dir="-1"/);
    assert.match(html, /type="range"[^>]*min="0" max="10"[^>]*value="5"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /data-act="calc-reset"/);
    assert.match(html, /data-act="calc-save"/);
  });
  test('without save there is no save button; a hostile label is escaped; tag adds data-bref', () => {
    const c = CALC();
    delete c.save;
    c.title = '<img src=x onerror=alert(1)>';
    const parts = renderScreenParts(mkIface(spec([c])), 'home', { tag: true });
    assert.ok(!parts.main.includes('calc-save'));
    assert.ok(!parts.main.includes('<img'));
    assert.ok(parts.main.includes('data-bref="home.0"'));
    assert.ok(parts.blocks['home.0']);
  });
  test('outputs may use earlier outputs; later ones get no answer', () => {
    const b = { type: 'calculator', inputs: [{ key: 'a', label: 'A', default: 2 }], outputs: [{ key: 'b', label: 'B', expr: 'a * 3' }, { label: 'C', expr: 'b + 1' }] };
    assert.deepEqual(calcCompute(b, null).map((r) => r.value), [6, 7]);
  });
  test('whole inputs round, sliders clamp', () => {
    const b = { type: 'calculator', inputs: [{ key: 'n', label: 'N', kind: 'whole' }, { key: 's', label: 'S', control: 'slider', min: 0, max: 10 }], outputs: [{ label: 'Sum', expr: 'n + s' }] };
    assert.equal(calcCompute(b, { n: '2.6', s: '99' })[0].value, 13);
  });
});

describe('calculator: save', () => {
  const rows = () => db.query('SELECT * FROM scenarios ORDER BY id');
  test('inserts one row with the mapped values and nothing else', () => {
    const iface = mkIface();
    const r = saveCalculator(iface, 'home.0', { gain: '100' });
    assert.equal(r.table, 'scenarios');
    assert.deepEqual(rows().map(({ id, ...x }) => x), [{ buy_price: 288, gain_pct: 100, worth: 2000, note: null, at: null }]);
    saveCalculator(iface, 'home.0', null);
    assert.equal(rows().length, 2);
    assert.equal(rows()[1].worth, 9000);
  });
  test('stamp writes now into the datetime column', () => {
    const s = spec(); s.screens[0].blocks[0].save.stamp = 'at';
    saveCalculator(mkIface(s), 'home.0', null);
    assert.equal(rows()[0].at, '2026-12-05T09:30');
  });
  test('blank values, read access and unknown blocks are refused with a message', () => {
    const iface = mkIface();
    assert.throws(() => saveCalculator(iface, 'home.0', { buy: '' }), /Buy price has no value yet/);
    assert.throws(() => saveCalculator(iface, 'home.0', { gain: '' }), /Gain has no value yet/);
    assert.throws(() => saveCalculator({ ...iface, bindings: bindings('read') }, 'home.0', null), /read access/);
    assert.throws(() => saveCalculator(iface, 'home.9', null), /Nothing to save/);
    assert.equal(rows().length, 0);
  });
  test('float noise is rounded away', () => {
    const iface = mkIface();
    saveCalculator(iface, 'home.0', { buy: '0.1', gain: '200', invested: '0.1' });
    assert.equal(rows()[0].worth, 0.3);
  });
});
