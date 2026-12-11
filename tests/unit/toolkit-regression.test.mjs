// Toolkit v2 regression net: every gallery and seed spec renders exactly the HTML it did before Toolkit v2.
// The fixture was written from the unchanged code (tests/unit/fixtures/make-render-golden.mjs); any difference fails.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { freshDb, renderAllGolden, goldenSpecs } from './fixtures/render-golden-lib.mjs';
import { validateSpec } from '../../js/spec.js';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'render-golden.json');
const golden = JSON.parse(readFileSync(file, 'utf8'));

describe('toolkit regression: old specs render identical HTML', () => {
  let now;
  before(async () => { await freshDb(); now = renderAllGolden(); });
  test('the same screens are rendered as in the fixture', () => {
    assert.deepEqual(Object.keys(now).sort(), Object.keys(golden).sort());
  });
  test('no screen throws', () => {
    assert.deepEqual(Object.keys(now).filter((k) => now[k].startsWith('THROWS')), []);
  });
  for (const key of Object.keys(golden)) {
    test(`${key} is unchanged`, () => assert.equal(now[key], golden[key]));
  }
  test('every golden spec is still valid', () => {
    for (const { key, spec } of goldenSpecs()) assert.deepEqual(validateSpec(spec), [], key);
  });
});
