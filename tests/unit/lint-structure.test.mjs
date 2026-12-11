// Toolkit v2 PR D (0.17.0): lint rules about a spec's structure (js/lint.js lintStructure), the log rules that toolkit
// pieces now satisfy, the hint prefix, and addMinVersion covering every release.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lintSpec, addMinVersion, isHint, HINT, screenShape, SHAPES } from '../../js/lint.js';
import { validateSpec } from '../../js/spec.js';
import { trainingLog } from '../../js/seed.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const NEEDS = [{ slot: 'runs', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'km', kind: 'number' }] }];
const LIST = { type: 'list', slot: 'runs', title: 'Runs', cols: { title: 'day', value: 'km' }, sort: { col: 'day', dir: 'desc' }, limit: 50, rule: true, edit: true };
const FORM = { type: 'form', slot: 'runs', fields: [{ col: 'day' }, { col: 'km' }], then: 'back' };
const app = (home, more = [], extra = {}) => ({ name: 'Runs', minVersion: '0.17.0', needs: clone(NEEDS), screens: [{ id: 'home', title: 'Runs', blocks: home }, ...more], ...extra });
const has = (list, re) => assert.ok(list.some((m) => re.test(m)), `expected ${re} in:\n${list.join('\n') || '(none)'}`);
const hasNo = (list, re) => assert.ok(!list.some((m) => re.test(m)), `did not expect ${re} in:\n${list.join('\n')}`);

describe('lint: hints', () => {
  test('a hint starts with "Hint: " and isHint tells', () => {
    assert.equal(HINT, 'Hint: ');
    assert.equal(isHint('Hint: something'), true);
    assert.equal(isHint('Screen "home" has 2 primary buttons.'), false);
  });
  test('"dashboard" is a shape the brief can name', () => {
    assert.ok(SHAPES.includes('dashboard'));
  });
});

describe('lint: structure', () => {
  test('a screen that opens with a section of only buttons', () => {
    const spec = app([{ type: 'section', title: 'Do', children: [{ type: 'button', label: 'Add', to: 'add', style: 'primary' }] }, LIST], [{ id: 'add', title: 'Add', present: 'sheet', blocks: [FORM] }]);
    assert.deepEqual(validateSpec(spec), []);
    has(lintSpec(spec, { shapes: ['collection'] }), /Screen "home" opens with a section that holds only buttons/);
    spec.screens[0].blocks.reverse();
    hasNo(lintSpec(spec, { shapes: ['collection'] }), /opens with a section/);
  });
  test('two screens with the same structure get a hint; sheets and one-block screens do not count', () => {
    const page = (id) => ({ id, title: id, blocks: [{ type: 'stats', slot: 'runs', items: [{ label: 'Runs', agg: 'count' }] }, clone(LIST)] });
    const spec = app([{ type: 'button', label: 'A', to: 'a' }, { type: 'button', label: 'B', to: 'b' }], [page('a'), page('b')]);
    assert.deepEqual(validateSpec(spec), []);
    const msgs = lintSpec(spec, { shapes: ['collection'] });
    const dup = msgs.filter((m) => /same structure/.test(m));
    assert.equal(dup.length, 1);
    assert.ok(isHint(dup[0]));
    assert.match(dup[0], /screens "a" and "b" have the same structure \(stats,list\)/);
    const sheets = app([{ type: 'button', label: 'A', to: 'a' }, { type: 'button', label: 'B', to: 'b' }], [{ id: 'a', title: 'a', present: 'sheet', blocks: [FORM] }, { id: 'b', title: 'b', present: 'sheet', blocks: [clone(FORM)] }]);
    hasNo(lintSpec(sheets, { shapes: ['collection'] }), /same structure/);
  });
  test('screenShape ignores names, notes and spacers and looks into containers', () => {
    assert.equal(screenShape({ blocks: [{ type: 'note', text: 'x' }, { type: 'grid', columns: 2, children: [{ type: 'number', value: 1 }, { type: 'spacer' }, { type: 'number', value: 2 }] }, LIST] }), 'grid>(number,number),list');
  });
  test('the stock home is flagged on a new build only, and not when the home has a hero or a toolkit piece', () => {
    const stock = app([{ type: 'stats', slot: 'runs', items: [{ label: 'Runs', agg: 'count' }] }, { type: 'button', label: 'Add', to: 'add', style: 'primary' }, LIST], [{ id: 'add', title: 'Add', present: 'sheet', blocks: [FORM] }]);
    const sh = { shapes: ['collection'] };
    hasNo(lintSpec(stock, sh), /stock layout/);
    has(lintSpec(stock, { ...sh, build: true }), /Home "home" is the stock layout/);
    const withHero = clone(stock);
    Object.assign(withHero.screens[0], { header: 'hero', hero: { type: 'number', label: 'Km', value: { agg: 'sum', of: 'runs', col: 'km' } } });
    assert.deepEqual(validateSpec(withHero), []);
    hasNo(lintSpec(withHero, { ...sh, build: true }), /stock layout/);
    const withHeat = clone(stock);
    withHeat.screens[0].blocks.splice(1, 0, { type: 'heatmap', of: 'runs', col: 'day' });
    assert.deepEqual(validateSpec(withHeat), []);
    hasNo(lintSpec(withHeat, { ...sh, build: true }), /stock layout/);
  });
});

describe('lint: toolkit pieces satisfy the log rules', () => {
  const log = { shapes: ['log'] };
  test('a quick_add (a form) on home is the main action; a heatmap is history and trend', () => {
    const spec = app([{ type: 'quick_add', slot: 'runs', fields: ['km', 'day'] }, { type: 'heatmap', of: 'runs', col: 'day' }]);
    assert.deepEqual(validateSpec(spec), []);
    const msgs = lintSpec(spec, log);
    hasNo(msgs, /no primary button/);
    hasNo(msgs, /no history screen/);
    hasNo(msgs, /no chart/);
  });
  test('a primary action inside a section counts as the main action', () => {
    const spec = app([{ type: 'section', title: 'Runs', action: { type: 'button', label: 'Add', to: 'add', style: 'primary' }, children: [LIST] }], [{ id: 'add', title: 'Add', present: 'sheet', blocks: [FORM] }]);
    assert.deepEqual(validateSpec(spec), []);
    hasNo(lintSpec(spec, log), /no primary button/);
  });
  test('without any of them the old messages stay', () => {
    const spec = app([{ type: 'stats', slot: 'runs', items: [{ label: 'Runs', agg: 'count' }] }]);
    const msgs = lintSpec(spec, log);
    has(msgs, /no primary button/);
    has(msgs, /no history screen/);
    has(msgs, /no chart/);
  });
});

describe('addMinVersion', () => {
  test('picks the newest release whose pieces the spec uses', () => {
    const base = { name: 'x', needs: clone(NEEDS), screens: [{ id: 'home', title: 'x', blocks: [clone(LIST)] }] };
    assert.equal(addMinVersion(base), base, 'old blocks only: unchanged');
    const k = clone(base); k.screens[0].blocks.push({ type: 'quick_add', slot: 'runs', fields: ['km'] });
    assert.equal(addMinVersion(k).minVersion, '0.17.0');
    const h = clone(base); h.screens[0].blocks.push({ type: 'heatmap', of: 'runs', col: 'day' });
    assert.equal(addMinVersion(h).minVersion, '0.15.0');
    const t = clone(base); t.screens[0].blocks.push({ type: 'stack', children: [{ type: 'text', text: 'hi' }] });
    assert.equal(addMinVersion(t).minVersion, '0.14.0');
  });
  test('covers the 0.5 releases too, so lint has nothing to add about minVersion', () => {
    const tl = clone(trainingLog);
    delete tl.minVersion;
    const fixed = addMinVersion(tl);
    assert.equal(fixed.minVersion, trainingLog.minVersion);
    hasNo(lintSpec(fixed), /minVersion/);
  });
  test('never lowers a higher minVersion and never touches the input', () => {
    const s = app([{ type: 'quick_add', slot: 'runs', fields: ['km'] }], [], { minVersion: '0.18.0' });
    assert.equal(addMinVersion(s), s);
    const low = app([{ type: 'quick_add', slot: 'runs', fields: ['km'] }], [], { minVersion: '0.5.0' });
    const out = addMinVersion(low);
    assert.equal(low.minVersion, '0.5.0');
    assert.equal(out.minVersion, '0.17.0');
  });
});
