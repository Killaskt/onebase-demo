// Import (0.8.0), the AI side on the device: js/import-ai.js. Request-body spy tests: the request carries no sample rows
// unless the person tapped Yes, never more than 5 rows, never the whole file, for both the own-key and the free path.
// fetch is a spy; nothing leaves the machine.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { parseSource, inferColumns } from '../../js/import.js';
import { buildMapRequest, sampleRows, askOwnKey, askFree, askMapping, importAiPath, freeBody, IMPORT_SYSTEM, SAMPLE_ROWS, SAMPLE_CELLS, CELL_MAX } from '../../js/import-ai.js';
import { checkMapRequest } from '../../supabase/functions/_shared/map.js';

const SENTINEL = (i) => `ZQX-ROW-${i}-SECRET`;
const TARGETS = [{ interfaceId: 'igym', name: 'Gym', about: 'x', table: 'lifts', rows: 3, columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }] }];
const file = (n) => {
  const csv = 'Date,Exercise Name,Weight\n' + Array.from({ length: n }, (_, i) => `2024-03-${String((i % 28) + 1).padStart(2, '0')},${SENTINEL(i)},${i}`).join('\n');
  const r = parseSource(csv);
  return { parsed: { headers: r.headers, rows: r.rows }, cols: inferColumns(r.headers, r.rows) };
};

let calls; let realFetch; let answer;
beforeEach(() => {
  calls = []; realFetch = globalThis.fetch;
  answer = { status: 200, body: { content: [{ type: 'text', text: '{"target":{"interfaceId":"igym","table":"lifts"},"columns":{"Date":{"to":"day","as":"date","dateFormat":"YMD"}}}' }], usage: {} } };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, raw: init.body, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  };
  globalThis.__obAiConfig = { endpoint: 'https://free.test/functions/v1/ai' };
  localStorage.clear();
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.__obAiConfig; });

describe('what the request carries', () => {
  test('"Just column names": column names, types and table schemas only; no samples key at all', () => {
    const f = file(50);
    const req = buildMapRequest({ ...f, targets: TARGETS, sendSamples: false });
    assert.equal('samples' in req, false);
    assert.deepEqual(req.columns, [{ name: 'Date', type: 'date', dateFormat: 'YMD' }, { name: 'Exercise Name', type: 'text' }, { name: 'Weight', type: 'number' }]);
    assert.deepEqual(req.targets[0].columns, TARGETS[0].columns);
    assert.equal('rows' in req.targets[0], false); // not even the row count of the table
    assert.doesNotMatch(JSON.stringify(req), /ZQX-ROW/);
  });
  test('"Yes": the first 5 rows only, at most 20 cells each, each cell clipped to 200 characters', () => {
    const f = file(50);
    const req = buildMapRequest({ ...f, targets: TARGETS, sendSamples: true });
    assert.equal(req.samples.length, SAMPLE_ROWS);
    assert.match(JSON.stringify(req), new RegExp(SENTINEL(4)));
    assert.doesNotMatch(JSON.stringify(req), new RegExp(SENTINEL(5)));
    const wide = { parsed: { headers: Array.from({ length: 30 }, (_, i) => `c${i}`), rows: [Array.from({ length: 30 }, () => 'x'.repeat(500))] } };
    wide.cols = inferColumns(wide.parsed.headers, wide.parsed.rows);
    const s = buildMapRequest({ ...wide, targets: TARGETS, sendSamples: true }).samples;
    assert.equal(s.length, 1);
    assert.equal(s[0].length, SAMPLE_CELLS);
    assert.ok(s[0].every((c) => c.length === CELL_MAX));
  });
  test('a 50,000 row file still sends at most 5 rows, and fewer when the file is short; blank rows are not samples', () => {
    const big = file(50000);
    assert.equal(buildMapRequest({ ...big, targets: TARGETS, sendSamples: true }).samples.length, 5);
    assert.ok(JSON.stringify(buildMapRequest({ ...big, targets: TARGETS, sendSamples: true })).length < 2000);
    assert.equal(sampleRows([['', ''], ['a', 'b'], [null, null]]).length, 1);
    assert.equal(sampleRows([]).length, 0);
    assert.equal('samples' in buildMapRequest({ parsed: { headers: ['a'], rows: [['']] }, cols: [{ name: 'a', type: 'text' }], targets: TARGETS, sendSamples: true }), false);
  });
  test('typed JSON values stay typed in samples; undefined becomes null', () => {
    assert.deepEqual(sampleRows([[1, true, null, 'a', undefined]]), [[1, true, null, 'a', null]]);
  });
  test('a follow-up carries the person\'s words (clipped) and the current mapping; the first ask does not', () => {
    const f = file(3);
    const cur = { target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: null } };
    const first = buildMapRequest({ ...f, targets: TARGETS });
    assert.equal('note' in first, false);
    assert.equal('current' in first, false);
    const follow = buildMapRequest({ ...f, targets: TARGETS, note: `${'x'.repeat(400)}\nline`, current: cur });
    assert.equal(follow.note.length, 300);
    assert.equal(/\n/.test(follow.note), false);
    assert.deepEqual(follow.current, cur);
  });
  test('wide tables are dropped from the end until the request fits the server\'s 32 KB; the preferred table stays first', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ interfaceId: `i${i}`, name: 'App', table: `t${i}`, columns: Array.from({ length: 40 }, (_, j) => ({ name: `${'c'.repeat(50)}${j}`, kind: 'text' })) }));
    const req = buildMapRequest({ ...file(3), targets: many, prefer: 'i7:t7' });
    assert.equal(req.targets[0].interfaceId, 'i7');
    assert.ok(JSON.stringify(freeBody(req)).length < 32 * 1024);
    assert.doesNotThrow(() => checkMapRequest(freeBody(req)));
  });
  test('whatever the app builds passes the server\'s own check', () => {
    for (const sendSamples of [false, true]) assert.doesNotThrow(() => checkMapRequest(freeBody(buildMapRequest({ ...file(40), targets: TARGETS, sendSamples, note: 'day first' }))));
  });
});

describe('own key: straight to Anthropic', () => {
  test('no samples on the wire after "Just column names"; the person\'s model, not streamed, max_tokens 1024', async () => {
    localStorage.setItem('onebase.model', 'claude-opus-5-5');
    const req = buildMapRequest({ ...file(30), targets: TARGETS, sendSamples: false });
    const m = await askOwnKey(req, { key: 'sk-ant-test-0000' });
    assert.equal(calls.length, 1);
    const c = calls[0];
    assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(c.init.headers['x-api-key'], 'sk-ant-test-0000');
    assert.equal(c.body.model, 'claude-opus-5-5');
    assert.equal(c.body.stream, false);
    assert.equal(c.body.max_tokens, 1024);
    assert.equal(c.body.system, IMPORT_SYSTEM);
    assert.doesNotMatch(c.raw, /ZQX-ROW/);
    assert.doesNotMatch(c.raw, /Sample rows/);
    assert.equal(m.target.table, 'lifts');
  });
  test('after "Yes": exactly 5 rows go, never the 6th, never the file', async () => {
    await askOwnKey(buildMapRequest({ ...file(30), targets: TARGETS, sendSamples: true }), { key: 'sk-ant-test-0000' });
    const raw = calls[0].raw;
    const hits = [...raw.matchAll(/ZQX-ROW-(\d+)-SECRET/g)].map((x) => Number(x[1]));
    assert.deepEqual([...new Set(hits)].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
  });
  test('the reply may have talk around the JSON; garbage is null; errors are friendly', async () => {
    const req = buildMapRequest({ ...file(3), targets: TARGETS });
    answer.body = { content: [{ type: 'text', text: 'Here:\n```json\n{"target":{"interfaceId":"igym","table":"lifts"},"columns":{}}\n```' }] };
    assert.equal((await askOwnKey(req, { key: 'sk-ant-x' })).target.table, 'lifts');
    answer.body = { content: [{ type: 'text', text: 'no idea' }] };
    assert.equal(await askOwnKey(req, { key: 'sk-ant-x' }), null);
    answer = { status: 401, body: { error: { message: 'bad key' } } };
    await assert.rejects(() => askOwnKey(req, { key: 'sk-ant-x' }), /rejected the API key/);
    await assert.rejects(() => askOwnKey(req, { key: 'sk-ant-é' }), /can't be used/);
    await assert.rejects(() => askOwnKey(req, { key: '' }), /can't be used/);
  });
});

describe('free AI: the OneBase server, kind map', () => {
  test('the request is kind map with the fixed prompt, a device id, and no samples after "Just column names"', async () => {
    const m = (answer.body = { mapping: { target: { interfaceId: 'igym', table: 'lifts' }, columns: {} }, usage: {} }, await askFree(buildMapRequest({ ...file(30), targets: TARGETS, sendSamples: false })));
    const c = calls[0];
    assert.equal(c.url, 'https://free.test/functions/v1/ai');
    assert.equal(c.body.kind, 'map');
    assert.equal(c.body.system, IMPORT_SYSTEM);
    assert.equal(c.body.model, 'claude-sonnet-5-5');
    assert.equal(c.body.effort, 'low');
    assert.equal('samples' in c.body, false);
    assert.equal('messages' in c.body, false);
    assert.doesNotMatch(c.raw, /ZQX-ROW/);
    assert.equal(m.target.table, 'lifts');
  });
  test('after "Yes" the body has exactly 5 sample rows, never more, for any file size', async () => {
    answer.body = { mapping: null };
    for (const n of [1, 3, 5, 6, 100, 50000]) {
      calls.length = 0;
      await askFree(buildMapRequest({ ...file(n), targets: TARGETS, sendSamples: true }));
      assert.equal(calls[0].body.samples.length, Math.min(n, 5), `${n} rows`);
      assert.equal([...calls[0].raw.matchAll(/ZQX-ROW-\d+-SECRET/g)].length, Math.min(n, 5));
    }
  });
  test('server error codes become plain sentences; a null mapping stays null', async () => {
    const req = buildMapRequest({ ...file(3), targets: TARGETS });
    answer = { status: 429, body: { error: { code: 'device_cap' } } };
    await assert.rejects(() => askFree(req), /used up on this device|used up/);
    answer = { status: 403, body: { error: { code: 'prompt_not_allowed' } } };
    await assert.rejects(() => askFree(req), /isn't available on the server yet/);
    answer = { status: 200, body: { mapping: null, usage: {} } };
    assert.equal(await askFree(req), null);
  });
  test('with no endpoint (tests, or free AI off) nothing is sent', async () => {
    globalThis.__obAiConfig = { endpoint: '' };
    await assert.rejects(() => askFree(buildMapRequest({ ...file(3), targets: TARGETS })), /off/);
    assert.equal(calls.length, 0);
  });
});

describe('which path', () => {
  test('own key first, then the free server, else none', async () => {
    assert.equal(importAiPath({ key: 'k', serverOn: true }), 'own');
    assert.equal(importAiPath({ key: '', serverOn: true }), 'free');
    assert.equal(importAiPath({ key: '', serverOn: false }), null);
    await assert.rejects(() => askMapping({}, { path: null }), /isn't available/);
    answer.body = { mapping: null };
    await askMapping(buildMapRequest({ ...file(3), targets: TARGETS }), { path: 'free' });
    assert.equal(calls.length, 1);
  });
});
