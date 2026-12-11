// Toolkit v2 (0.14.0) lint additions and the addMinVersion helper.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lintSpec, addMinVersion } from '../../js/lint.js';
import { validateSpec } from '../../js/spec.js';
import { showcases } from '../fixtures/toolkit-showcase.mjs';

const NEEDS = [{ slot: 'spend', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'amount', kind: 'number' }] }];
const mk = (blocks, extra = {}) => ({
  name: 'T', minVersion: '0.14.0', needs: JSON.parse(JSON.stringify(NEEDS)),
  screens: [{ id: 'home', title: 'Home', blocks, ...extra }],
});
const lint = (blocks, extra) => lintSpec(mk(blocks, extra), { shapes: ['calculator'] });
const num = { type: 'number', value: 1 };
const txt = { type: 'text', text: 'Hi' };

describe('lint: toolkit shapes', () => {
  test('a clean toolkit screen has no notes', () => {
    assert.deepEqual(lint([{ type: 'grid', columns: 2, children: [num, num] }, { type: 'ring', value: 1, goal: 3 }]), []);
  });
  test('grid with one child', () => {
    assert.match(lint([{ type: 'grid', children: [num] }]).join('\n'), /a grid has one child\. Use a stack/);
    assert.deepEqual(lint([{ type: 'grid', children: [num, num] }]), []);
  });
  test('row with more than 3 children that show text', () => {
    assert.match(lint([{ type: 'row', children: [num, num, num, num] }]).join('\n'), /more than 3 children that show text.*Use a grid/);
    assert.deepEqual(lint([{ type: 'row', children: [num, num, num] }]), []);
    assert.deepEqual(lint([{ type: 'row', children: [num, num, num, { type: 'spacer' }, { type: 'divider' }] }]), []);
  });
  test('ring without goal', () => {
    assert.match(lint([{ type: 'ring', value: 1 }]).join('\n'), /a ring has no goal.*Add "goal"/);
  });
  test('more than one hero node', () => {
    const hero = { type: 'row', children: [num, num] };
    assert.match(lint([txt], { header: 'hero', hero }).join('\n'), /more than one hero node \(2 numbers or rings in the hero\)/);
    assert.deepEqual(lint([txt], { header: 'hero', hero: num }), []);
  });
  test('header none on home without a title text', () => {
    assert.match(lint([num], { header: 'none' }).join('\n'), /header "none" but no text with role "display" or "title"/);
    assert.deepEqual(lint([{ type: 'stack', children: [{ type: 'text', text: 'Today', role: 'display' }] }], { header: 'none' }), []);
    assert.deepEqual(lint([{ type: 'text', text: 'Today', role: 'title' }], { header: 'none' }), []);
    assert.match(lint([{ type: 'text', text: 'Today' }], { header: 'none' }).join('\n'), /no title/); // body text is not a title
    // only the home screen is checked
    const s = mk([{ type: 'text', text: 'Today', role: 'title' }], { header: 'none' });
    s.screens.push({ id: 'two', title: 'Two', header: 'none', blocks: [num] });
    assert.deepEqual(lintSpec(s, { shapes: ['calculator'] }), []);
  });
  test('section with no children but its action', () => {
    assert.match(lint([{ type: 'section', title: 'Plan', children: [], action: { type: 'action', op: 'insert', target: 'spend', label: 'Add' } }]).join('\n'), /section "Plan" has no children/);
    assert.deepEqual(lint([{ type: 'section', title: 'Plan', children: [num] }]), []);
  });
  test('problems nested in containers and templates are found', () => {
    const s = mk([{ type: 'stack', children: [{ type: 'section', title: 'S', children: [{ type: 'ring', value: 1 }] }] }]);
    assert.match(lintSpec(s, { shapes: ['calculator'] }).join('\n'), /a ring has no goal/);
  });
  test('the showcase specs validate', () => {
    for (const sc of showcases()) assert.deepEqual(validateSpec(sc.spec), [], sc.spec.name);
  });
  test('the showcase specs lint clean', () => {
    for (const sc of showcases()) assert.deepEqual(lintSpec(sc.spec, { shapes: ['calculator'] }), [], sc.spec.name);
  });
});

describe('addMinVersion', () => {
  const spec = (extra) => ({ name: 'T', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'H', blocks: [num] }], ...extra });
  test('adds 0.14.0 when a 0.14 piece is used and minVersion is missing or lower', () => {
    assert.equal(addMinVersion(spec()).minVersion, '0.14.0');
    assert.equal(addMinVersion(spec({ minVersion: '0.5.0' })).minVersion, '0.14.0');
    assert.deepEqual(validateSpec(addMinVersion(spec())), []);
  });
  test('leaves a spec alone when nothing needs it', () => {
    const a = spec({ minVersion: '0.14.0' });
    assert.equal(addMinVersion(a), a);
    const b = spec({ minVersion: '0.15.0' });
    assert.equal(addMinVersion(b), b);
    const old = { name: 'T', needs: JSON.parse(JSON.stringify(NEEDS)), screens: [{ id: 'home', title: 'H', blocks: [{ type: 'note', text: 'x' }] }] };
    assert.equal(addMinVersion(old), old);
  });
  test('does not mutate its input', () => {
    const a = spec();
    addMinVersion(a);
    assert.equal(a.minVersion, undefined);
  });
  test('non-specs pass through', () => {
    assert.equal(addMinVersion(null), null);
    assert.equal(addMinVersion('x'), 'x');
  });
});
