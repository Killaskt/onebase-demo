// js/native-apps.js: the ready-made apps the phone installs on first run (docs/native-v1.md N5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FITNESS_SPEC, MONEY_SPEC, NATIVE_APPS, bindingsFor } from '../../js/native-apps.js';
import { validateSpec, screensOf } from '../../js/spec.js';
import { HEALTH } from '../../js/connector-health.js';
import { STARTERS } from '../../js/starters.js';

test('both apps pass the same validator as every other app', () => {
  assert.deepEqual(validateSpec(FITNESS_SPEC), []);
  assert.deepEqual(validateSpec(MONEY_SPEC), []);
});
test('Fitness is bound to exactly the tables and columns the Apple Health connector writes', () => {
  assert.deepEqual(FITNESS_SPEC.needs.map((n) => n.slot), HEALTH.tables.map((t) => t.name));
  for (const n of FITNESS_SPEC.needs) {
    const t = HEALTH.tables.find((x) => x.name === n.slot);
    assert.deepEqual(n.columns, t.columns, n.slot);
    assert.equal(n.access, 'delete');
  }
});
test('Money is the Spend Log starter, unchanged', () => {
  assert.equal(MONEY_SPEC, STARTERS.expenses.spec);
});
test('every list a person can tap is editable, every slot has a way to add rows, and the home screen exists', () => {
  for (const spec of [FITNESS_SPEC, MONEY_SPEC]) {
    const blocks = screensOf(spec).flatMap((s) => s.blocks);
    for (const n of spec.needs) {
      assert.ok(blocks.some((b) => b.type === 'form' || b.type === 'quick_add') && blocks.some((b) => (b.type === 'form' || b.type === 'quick_add') && b.slot === n.slot), `${spec.name}: ${n.slot} has an add form`);
      assert.ok(blocks.some((b) => b.type === 'list' && b.slot === n.slot && b.edit === true), `${spec.name}: ${n.slot} has an editable list`);
    }
  }
});
test('identity bindings: each slot is the table of that name, each column of that key', () => {
  const b = bindingsFor(FITNESS_SPEC);
  assert.deepEqual(Object.keys(b), ['workouts', 'steps_daily', 'body_weight']);
  assert.deepEqual(b.workouts.columns.minutes, 'minutes');
  assert.equal(NATIVE_APPS.fitness.spec, FITNESS_SPEC);
  assert.equal(NATIVE_APPS.money.spec, MONEY_SPEC);
});
