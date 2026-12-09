// Import metrics and the high-cost confirm (0.9.0, L11): js/ai-prices.js (price map, estimate, the 2-cent rule) and the
// on-device bookkeeping in js/import-store.js (_ob_import_ai, importStats, importCosts). No network.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { ensureMeta } from '../../js/seed.js';
import { parseSource, inferColumns, guessMapping } from '../../js/import.js';
import { importTargets, runImport, undoImport, recordImportAi, importStats, importCosts, ensureImportTables } from '../../js/import-store.js';
import { AI_PRICES, costUsd, priceOf, estimateTokens, needsCostConfirm, formatCost, COST_CONFIRM_USD } from '../../js/ai-prices.js';
import { estimateMapCost, normUsage, buildMapRequest, askMapping, IMPORT_MODEL, MAP_TOKENS } from '../../js/import-ai.js';
import { MODELS } from '../../js/agent.js';

const fx = (n) => readFileSync(new URL(`../fixtures/import/${n}`, import.meta.url), 'utf8');

describe('prices and the estimate', () => {
  test('every model the person can pick has a price, and the arithmetic is tokens times USD per million', () => {
    for (const m of MODELS) assert.ok(AI_PRICES[m.id].in > 0 && AI_PRICES[m.id].out > 0, m.id);
    assert.equal(costUsd('claude-sonnet-5-5', 1000000, 1000000), 12);
    assert.equal(costUsd('claude-haiku-5-5', 2000, 500), (2000 * 0.1 + 500 * 0.5) / 1e6);
    assert.deepEqual(priceOf('some-new-model'), AI_PRICES['claude-opus-5-5']); // unknown: the dearest, never too low
    assert.equal(costUsd('claude-sonnet-5-5', undefined, NaN), 0);
  });
  test('the 2-cent rule, and the "a third of what is left" rule only when the remaining free AI is known', () => {
    assert.equal(COST_CONFIRM_USD, 0.02);
    assert.equal(needsCostConfirm({ estimateUsd: 0.019 }), false);
    assert.equal(needsCostConfirm({ estimateUsd: 0.0201 }), true);
    assert.equal(needsCostConfirm({ estimateUsd: 0 }), false);
    assert.equal(needsCostConfirm({ estimateUsd: 0.01, remainingFreeUsd: null }), false); // not known: no second rule
    assert.equal(needsCostConfirm({ estimateUsd: 0.01, remainingFreeUsd: 0.2 }), false); // 0.01 < 0.2 / 3
    assert.equal(needsCostConfirm({ estimateUsd: 0.01, remainingFreeUsd: 0.03 }), true); // over a third of what is left
  });
  test('cost text', () => {
    assert.equal(formatCost(0), '0¢');
    assert.equal(formatCost(0.004), 'under 1¢');
    assert.equal(formatCost(0.0235), '2.4¢');
    assert.equal(formatCost(0.12), '12¢');
    assert.equal(formatCost(1.2), '$1.20');
  });
  test('a small file is well under 2 cents on every model; a wide file with many tables on Opus is over', () => {
    const r = parseSource(fx('strong-workouts.csv'), { name: 's.csv' });
    const cols = inferColumns(r.headers, r.rows);
    const targets = [{ interfaceId: 'i1', name: 'Gym', table: 'lifts', columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }] }];
    const small = buildMapRequest({ parsed: { headers: r.headers, rows: r.rows }, cols, targets, sendSamples: true });
    for (const m of MODELS) assert.equal(needsCostConfirm({ estimateUsd: estimateMapCost(small, { path: 'own', model: m.id }).usd }), false, m.id);
    const wide = { columns: Array.from({ length: 60 }, (_, i) => ({ name: `Column number ${i}`, type: 'text' })), targets: Array.from({ length: 12 }, (_, t) => ({ interfaceId: `i${t}`, name: `App ${t}`, table: `t${t}`, columns: Array.from({ length: 40 }, (_, c) => ({ name: `col_${c}_of_table`, kind: 'text' })) })), samples: [Array(20).fill('x'.repeat(200))] };
    const e = estimateMapCost(wide, { path: 'own', model: 'claude-opus-5-5' });
    assert.ok(e.tokensOut <= MAP_TOKENS);
    assert.equal(needsCostConfirm({ estimateUsd: e.usd }), true);
    assert.equal(estimateMapCost(wide, { path: 'free' }).model, IMPORT_MODEL);
  });
  test('the estimate is not wildly below what a real call used (a 3-column file, about 1.5k tokens in)', () => {
    const e = estimateMapCost({ columns: [{ name: 'Date', type: 'date' }, { name: 'Exercise Name', type: 'text' }, { name: 'Weight', type: 'number' }], targets: [{ interfaceId: 'igym', name: 'Gym', table: 'lifts', columns: [{ name: 'day', kind: 'date' }] }] }, { path: 'free' });
    assert.ok(e.tokensIn > 300 && e.tokensIn < 1500, String(e.tokensIn));
    assert.equal(estimateTokens('x'.repeat(35)), 10);
  });
  test('usage from either reply shape reads the same, cache tokens included', () => {
    assert.deepEqual(normUsage({ input_tokens: 10, output_tokens: 4 }), { input_tokens: 10, output_tokens: 4 });
    assert.deepEqual(normUsage({ input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 2, output_tokens: 4 }), { input_tokens: 17, output_tokens: 4 });
    assert.deepEqual(normUsage(null), { input_tokens: 0, output_tokens: 0 });
    assert.deepEqual(normUsage({ input_tokens: 'x', output_tokens: -3 }), { input_tokens: 0, output_tokens: 0 });
  });
  test('askMapping reports the usage of the reply on both paths', async () => {
    const real = globalThis.fetch;
    globalThis.__obAiConfig = { endpoint: 'https://free.test/ai' };
    localStorage.clear();
    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ mapping: { target: { interfaceId: 'a', table: 'b' }, columns: {} }, usage: { input_tokens: 900, output_tokens: 80 } }), { status: 200 });
      let u; await askMapping({ columns: [], targets: [] }, { path: 'free', onUsage: (x) => { u = x; } });
      assert.deepEqual(u, { input_tokens: 900, output_tokens: 80 });
      globalThis.fetch = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 700, output_tokens: 50 } }), { status: 200 });
      localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000');
      u = null; await askMapping({ columns: [], targets: [] }, { path: 'own', onUsage: (x) => { u = x; } });
      assert.deepEqual(u, { input_tokens: 700, output_tokens: 50 });
    } finally { globalThis.fetch = real; delete globalThis.__obAiConfig; localStorage.clear(); }
  });
});

describe('metrics on the device', () => {
  async function freshDb() {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false);
    await db.claimWriter();
    await db.openFromStore();
    db.setWritable(true);
  }
  const GYM = { name: 'Gym', icon: 'G', description: 'Sets', needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }], screens: [{ id: 'home', title: 'Sets', blocks: [] }] };
  let n = 0;
  const importOnce = (extra = {}) => {
    const r = parseSource(fx('strong-workouts.csv'), { name: 'strong.csv' });
    const targets = importTargets();
    const g = guessMapping(r.headers, inferColumns(r.headers, r.rows), targets, {});
    // a different row set each time so duplicates do not hide the import
    const rows = r.rows.map((row) => row.map((c, i) => (i === 0 ? `2024-04-${String(10 + n).padStart(2, '0')}` : c)));
    n++;
    const mapping = { ...g.mapping };
    return runImport({ parsed: { headers: r.headers, rows }, mapping, source: { name: `s${n}.csv`, kind: 'file' }, targets, now: new Date(Date.UTC(2026, 11, 9, 10, n)), ...extra });
  };
  beforeEach(async () => {
    await freshDb(); ensureMeta(); n = 0;
    db.run('CREATE TABLE lifts (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, exercise TEXT, weight REAL, reps REAL, note TEXT)');
    db.run('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym', JSON.stringify(GYM), JSON.stringify({ lifts: { table: 'lifts', access: 'delete', columns: { day: 'day', exercise: 'exercise', weight: 'weight', reps: 'reps', note: 'note' } } }), '[]', 1, null]);
  });

  test('no imports yet: nothing to show, and the stats read before the table exists', () => {
    db.run('DROP TABLE _ob_import_ai');
    assert.deepEqual(importStats(), { total: 0, undone: 0, finished: 0, successRate: null, aiCalls: 0, aiCost: 0, avgCost: null });
    assert.equal(importCosts().size, 0);
    ensureImportTables();
    assert.equal(importStats().total, 0);
  });
  test('imports finished vs undone, success rate, and the average AI cost over all calls', async () => {
    const a = recordImportAi({ kind: 'map', path: 'free', model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 100 }, costUsd: costUsd('claude-sonnet-5-5', 1000, 100) });
    const r1 = importOnce({ aiCalls: [a] });
    const r2 = importOnce();
    const r3 = importOnce();
    const r4 = importOnce();
    undoImport(r4.importId);
    // an AI call whose import was never finished still counts in the average
    recordImportAi({ kind: 'map', path: 'own', model: 'claude-haiku-5-5', usage: { input_tokens: 500, output_tokens: 50 }, costUsd: costUsd('claude-haiku-5-5', 500, 50) });
    const s = importStats();
    assert.equal(s.total, 4); assert.equal(s.undone, 1); assert.equal(s.finished, 3);
    assert.equal(s.successRate, 0.75);
    assert.equal(s.aiCalls, 2);
    const total = costUsd('claude-sonnet-5-5', 1000, 100) + costUsd('claude-haiku-5-5', 500, 50);
    assert.ok(Math.abs(s.aiCost - total) < 1e-12);
    assert.ok(Math.abs(s.avgCost - total / 4) < 1e-12);
    // per import: only the linked call
    const c = importCosts();
    assert.ok(Math.abs(c.get(r1.importId) - costUsd('claude-sonnet-5-5', 1000, 100)) < 1e-12);
    assert.equal(c.has(r2.importId), false); assert.equal(c.has(r3.importId), false);
    const row = db.query('SELECT * FROM _ob_import_ai WHERE id = ?', [a])[0];
    assert.deepEqual({ kind: row.kind, path: row.path, model: row.model, tokens_in: row.tokens_in, tokens_out: row.tokens_out, import_id: row.import_id }, { kind: 'map', path: 'free', model: 'claude-sonnet-5-5', tokens_in: 1000, tokens_out: 100, import_id: r1.importId });
  });
  test('a call is linked to one import only, and a failed import leaves it unlinked', () => {
    const a = recordImportAi({ kind: 'photo', path: 'own', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 10 }, costUsd: 0.01 });
    const r1 = importOnce({ aiCalls: [a] });
    importOnce({ aiCalls: [a] }); // already linked: stays with the first
    assert.equal(db.query('SELECT import_id FROM _ob_import_ai WHERE id = ?', [a])[0].import_id, r1.importId);
    const b = recordImportAi({ kind: 'photo', path: 'own', model: 'x', usage: {}, costUsd: 0.01 });
    assert.throws(() => runImport({ parsed: { headers: ['x'], rows: [['1']] }, mapping: { target: { interfaceId: 'nope', table: 'nope' }, columns: {} }, source: { name: 'x', kind: 'file' }, targets: importTargets(), aiCalls: [b] }));
    assert.equal(db.query('SELECT import_id FROM _ob_import_ai WHERE id = ?', [b])[0].import_id, null);
  });
  test('the loader keeps source kind photo', () => {
    importOnce({ source: { name: 'Photo', kind: 'photo' } });
    assert.equal(db.query('SELECT kind FROM _ob_imports')[0].kind, 'photo');
  });
});
