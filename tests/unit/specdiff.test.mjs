import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { diffSpecs } from '../../js/specdiff.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const BASE = {
  name: 'Workout', needs: [{ slot: 'sets', access: 'write', columns: [{ key: 'date', kind: 'date' }, { key: 'reps', kind: 'number' }] }],
  screens: [
    { id: 'home', title: 'Home', blocks: [
      { type: 'stats', slot: 'sets', items: [{ label: 'Sets', agg: 'count' }] },
      { type: 'button', label: 'Log a set', to: 'log', style: 'primary' },
    ] },
    { id: 'log', title: 'Log a set', blocks: [{ type: 'form', slot: 'sets', title: 'Log', fields: [{ col: 'date' }, { col: 'reps' }] }] },
    { id: 'history', title: 'History', blocks: [{ type: 'list', slot: 'sets', cols: { title: 'date' }, sort: { col: 'date', dir: 'desc' }, limit: 50 }] },
  ],
};

describe('diffSpecs', () => {
  test('no change gives no lines', () => {
    assert.deepEqual(diffSpecs(BASE, clone(BASE)), []);
    assert.deepEqual(diffSpecs(null, BASE), []);
  });
  test('added and removed screens', () => {
    const a = clone(BASE);
    a.screens.push({ id: 'progress', title: 'Progress', blocks: [{ type: 'note', text: 'x' }] });
    a.screens = a.screens.filter((s) => s.id !== 'history');
    assert.deepEqual(diffSpecs(BASE, a), ['Added screen: Progress', 'Removed screen: History']);
  });
  test('an added chart block', () => {
    const a = clone(BASE);
    a.screens[0].blocks.push({ type: 'chart', slot: 'sets', title: 'Weight over time', kind: 'line', x: 'date', y: 'reps' });
    assert.deepEqual(diffSpecs(BASE, a), ['Home: added a chart “Weight over time”']);
  });
  test('a form that gained a field, a removed block, a chart kind change', () => {
    const a = clone(BASE);
    a.screens[1].blocks[0].fields.push({ col: 'notes' }, { col: 'weight' });
    a.screens[0].blocks.shift();
    assert.deepEqual(diffSpecs(BASE, a), ['Home: removed summary numbers', 'Log a set: form now has 4 fields']);
    const b = clone(BASE);
    b.screens[0].blocks.push({ type: 'chart', slot: 'sets', title: 'Reps', kind: 'bar', x: 'date', y: 'reps' });
    const c = clone(b);
    c.screens[0].blocks[2].kind = 'line';
    assert.deepEqual(diffSpecs(b, c), ['Home: chart “Reps” is now a line chart']);
  });
  test('new and removed columns, new access', () => {
    const a = clone(BASE);
    a.needs[0].columns.push({ key: 'notes', kind: 'text' });
    a.needs.push({ slot: 'plans', access: 'read', columns: [{ key: 'name', kind: 'text' }] });
    assert.deepEqual(diffSpecs(BASE, a), ['New column: notes (text) in sets', 'New table access: plans']);
    assert.deepEqual(diffSpecs(a, BASE), ['Removed column: notes from sets', 'No longer uses: plans']);
  });
  test('rename', () => {
    const a = clone(BASE);
    a.name = 'Workout Log';
    assert.deepEqual(diffSpecs(BASE, a), ['Renamed to Workout Log']);
  });
  test('v1 specs (top-level blocks) compare through screensOf', () => {
    const v1 = { name: 'Alley', needs: [{ slot: 'g', access: 'read', columns: [{ key: 'score', kind: 'number' }] }], blocks: [{ type: 'stats', slot: 'g', items: [{ label: 'Best', agg: 'max', col: 'score' }] }] };
    const a = clone(v1);
    a.name = 'Alley 2';
    a.blocks[0].items.push({ label: 'Games', agg: 'count' });
    a.blocks.push({ type: 'list', slot: 'g', title: 'Top', cols: { title: 'score' }, sort: { col: 'score', dir: 'desc' }, limit: 5 });
    assert.deepEqual(diffSpecs(v1, a), ['Renamed to Alley 2', 'Home: summary now shows 2 numbers', 'Home: added a list “Top”']);
    assert.deepEqual(diffSpecs(v1, clone(v1)), []);
  });
  test('caps at six lines with a +N more line', () => {
    const a = clone(BASE);
    for (let i = 0; i < 9; i++) a.needs[0].columns.push({ key: `c${i}`, kind: 'text' });
    const d = diffSpecs(BASE, a);
    assert.equal(d.length, 6);
    assert.equal(d[5], '+4 more');
  });
});
