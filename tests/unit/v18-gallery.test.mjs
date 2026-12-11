// 0.18.1: the Marketplace is the starters plus the 0.18 Sonnet validation apps; the old versions are gone from the list.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, trainingLog, workoutCards, bowlingScorer, sportsStats, expenseLog } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';
import { STARTERS } from '../../js/starters.js';
import { validateSpec } from '../../js/spec.js';
import { requirementReport } from '../../js/lint.js';
import { originOf } from '../../js/tools.js';

const APPS = ['budget-left', 'coffee-sleep', 'habit-squares', 'job-hunt', 'meal-week', 'my-day', 'plants-photos', 'routines', 'timetable', 'weight-goal'];

describe('0.18.1 marketplace', () => {
  test('the gallery is exactly the ten 0.18 Sonnet apps, each with its prompt and reply', () => {
    assert.deepEqual(GALLERY.map((g) => g.key).sort(), APPS.map((a) => `gen-${a}`));
    for (const g of GALLERY) {
      assert.equal(g.generated, true);
      assert.equal(g.preinstall, false);
      assert.deepEqual(g.run, { date: '2026-12-11', version: '0.18.0', model: 'claude-sonnet-5-5' }, g.key);
      assert.deepEqual(g.chat.map((m) => m.role), ['user', 'agent'], g.key);
      assert.ok(g.chat[0].text && g.chat[1].text, g.key);
      assert.deepEqual(validateSpec(g.spec), [], g.key);
      assert.deepEqual(requirementReport(g.spec).filter((r) => r.status === 'fail'), [], g.key);
    }
  });

  test('the catalog is the three starters then the gallery; the old marketplace-only entries are gone', () => {
    assert.deepEqual(CATALOG.map((c) => c.key), ['bowling', 'stats', 'expenses', ...GALLERY.map((g) => g.key)]);
    for (const old of ['training', 'workout-cards', 'gen-workout-fresh', 'gen-workout-v4-edit']) assert.ok(!CATALOG.some((c) => c.key === old), old);
    assert.deepEqual(CATALOG.filter((c) => c.preinstall !== false).map((c) => c.key), ['bowling', 'stats', 'expenses']);
  });

  test('the starters fit the tables seed() creates and Stats only reads', () => {
    const want = { bowling: ['games', ['date', 'score', 'location']], stats: ['games', ['date', 'score', 'location']], expenses: ['expenses', ['date', 'amount', 'category']] };
    for (const [key, [slot, cols]] of Object.entries(want)) {
      const { spec } = STARTERS[key];
      assert.deepEqual(validateSpec(spec), [], key);
      assert.equal(spec.needs.length, 1, key);
      assert.equal(spec.needs[0].slot, slot, key);
      assert.deepEqual(spec.needs[0].columns.map((c) => c.key).sort(), [...cols].sort(), key);
      assert.equal(CATALOG.find((c) => c.key === key).spec, spec);
    }
    assert.equal(STARTERS.stats.spec.needs[0].access, 'read');
    assert.notEqual(STARTERS.bowling.spec.needs[0].access, 'read');
    assert.notEqual(STARTERS.expenses.spec.needs[0].access, 'read');
  });

  test('the hand-written specs stay exported as fixtures', () => {
    for (const s of [trainingLog, workoutCards, bowlingScorer, sportsStats, expenseLog]) assert.deepEqual(validateSpec(s), []);
  });

  test('an app installed from a key that is no longer listed is an app of the person\'s own, not an error', () => {
    const keys = new Set(CATALOG.map((c) => c.key));
    assert.equal(originOf({ source: 'gen-workout-fresh' }, keys), 'built');
    assert.equal(originOf({ source: 'training' }, keys), 'built');
    assert.equal(originOf({ source: 'bowling' }, keys), 'built-in');
  });
});

describe('0.18.1 scripted edits on the new starters', async () => {
  const { scriptedSuggestions, scriptedEdit } = await import('../../js/agent.js');
  test('every offered edit really changes the spec; the chart edit lands in the saved blocks', () => {
    for (const k of Object.keys(STARTERS)) {
      const spec = STARTERS[k].spec;
      for (const chip of scriptedSuggestions(spec).slice(1)) {
        const out = scriptedEdit(chip, JSON.parse(JSON.stringify(spec)));
        assert.ok(out.spec && JSON.stringify(out.spec) !== JSON.stringify(spec), `${k}: ${chip}`);
        assert.deepEqual(validateSpec(out.spec), [], `${k}: ${chip}`);
      }
    }
    const out = scriptedEdit('Add a chart by location', JSON.parse(JSON.stringify(STARTERS.stats.spec)));
    assert.ok(out.spec.screens[0].blocks.some((b) => b.type === 'chart' && b.groupBy === 'value'));
  });
  test('a form drawn by a component gets no "Add a notes field" chip', () => {
    assert.ok(!scriptedSuggestions(STARTERS.bowling.spec).includes('Add a notes field'));
  });
});
