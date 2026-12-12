// RN-6 slice 1: js/render-model.js. The web draws the three starter apps from the view model; the HTML must equal what
// the code produced BEFORE the split (fixtures/render-model-golden.json, written from the unchanged renderer, see
// fixtures/make-render-model-golden.mjs). The model itself must be plain JSON with no HTML in it.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as db from '../../js/db.js';
import { STARTERS } from '../../js/starters.js';
import { screensOf } from '../../js/spec.js';
import { screenModel } from '../../js/render-model.js';
import { freshDb, renderStarters } from './fixtures/render-model-lib.mjs';
import { installStarter, withStarterClock } from '../fixtures/starter-scenarios.mjs';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'render-model-golden.json');
const golden = JSON.parse(readFileSync(file, 'utf8'));

describe('the starters draw the same HTML from the view model as before the split', () => {
  let now;
  before(async () => { await freshDb(); now = renderStarters(); });
  test('the same entries are rendered as in the fixture', () => assert.deepEqual(Object.keys(now).sort(), Object.keys(golden).sort()));
  test('the fixture is not trivial: charts, lists, filters, search and forms are in it', () => {
    const all = Object.values(golden).join('');
    for (const marker of ['class="bars"', 'class="chart"', 'class="item-title"', 'class="seg"', 'class="fchips"', 'class="searchbox"', 'data-form=', 'class="stats"', 'tk-number', 'tk-grid']) assert.ok(all.includes(marker), marker);
  });
  for (const key of Object.keys(golden)) test(`${key} is unchanged`, () => assert.equal(now[key], golden[key]));
});

describe('the model is plain data', () => {
  before(freshDb);
  for (const key of Object.keys(STARTERS)) {
    test(`${key}: every screen's model survives JSON and holds no HTML`, () => {
      const iface = installStarter(db, key);
      withStarterClock(() => {
        for (const sc of screensOf(iface.spec)) {
          const m = screenModel(iface, sc.id);
          const json = JSON.stringify(m);
          assert.deepEqual(JSON.parse(json), m, sc.id);
          assert.equal(/<\/?[a-z][^>]*>/i.test(json.replace(/&lt;/g, '')), false, `${sc.id} has markup`);
          assert.ok(!json.includes('"unsupported":true'), `${sc.id} has a block without a model`);
          assert.ok(!json.includes('"error"'), `${sc.id} has a block that failed`);
        }
      });
    });
  }
});
