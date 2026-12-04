// Phase 1b composition fixtures: workout, packing and reading are built from 1a + 1b pieces and must validate and lint clean.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec } from '../../js/spec.js';
import { lintSpec } from '../../js/lint.js';
import { trainingLog, workoutCards } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';
import { WORKOUT } from '../fixtures/composition/workout.mjs';
import { PACKING } from '../fixtures/composition/packing.mjs';
import { READING } from '../fixtures/composition/reading.mjs';

const FIXTURES = { workout: WORKOUT, packing: PACKING, reading: READING };

describe('composition fixtures', () => {
  for (const [name, spec] of Object.entries(FIXTURES)) {
    test(`${name} passes validateSpec`, () => assert.deepEqual(validateSpec(spec), []));
    test(`${name} has no card, child-flow or delete lint problems`, () => {
      // The fixtures are deliberately small (no history or progress screen), so the generic app-shape rules are skipped.
      const shape = /primary button|history screen|no chart/;
      assert.deepEqual(lintSpec(spec).filter((m) => !shape.test(m)), []);
    });
    test(`${name} asks for 0.4.1`, () => assert.equal(spec.minVersion, '0.4.1'));
  }
  test('the workout fixture uses a child flow, two refs, $last and when', () => {
    const j = JSON.stringify(WORKOUT);
    assert.ok(WORKOUT.needs[1].flow && WORKOUT.needs[1].flow.screen === null);
    for (const w of ['"$last.weight"', '"$open"', '"$parent"', '"when"']) assert.ok(j.includes(w), w);
  });
  test('the packing fixture uses groupBy, groupTemplate and $group', () => {
    const j = JSON.stringify(PACKING);
    for (const w of ['"groupBy"', '"groupTemplate"', '"$group"']) assert.ok(j.includes(w), w);
  });
});

describe('backward compatibility', () => {
  test('the Training Log (seed, prompt example, scripted workout) validates and lints clean', () => {
    assert.deepEqual(validateSpec(trainingLog), []);
    assert.deepEqual(lintSpec(trainingLog), []);
    assert.equal(trainingLog.minVersion, '0.4.1');
  });
  test('the 0.4.0 Workout Cards preview still validates', () => assert.deepEqual(validateSpec(workoutCards), []));
  test('every gallery spec still validates', () => {
    for (const g of GALLERY) if (g.spec) assert.deepEqual(validateSpec(g.spec), [], g.key);
  });
});
