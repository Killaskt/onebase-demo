// Free import mapping on the server (kind 'map', 0.8.0): supabase/functions/ai/handler.js + _shared/map.js with an
// in-memory db and a fake Anthropic. Strict request validation (columns, types, target schemas, at most 5 sample rows
// of at most 20 cells of at most 200 characters, 32 KB), prompts per kind, the reply filter, and the cap and ledger
// (counted as an edit). No network.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleAi } from '../../supabase/functions/ai/handler.js';
import { sha256Hex, saltedHash } from '../../supabase/functions/_shared/http.js';
import {
  MAP_MODEL, MAP_MARKER, MAP_MAX_BODY, MAP_MAX_TOKENS, MAP_MAX_SAMPLE_ROWS, MAP_MAX_SAMPLE_CELLS, MAP_MAX_CELL,
  checkMapRequest, userText as serverUserText, filterReply, extractJson,
} from '../../supabase/functions/_shared/map.js';
import { CHAT_MODEL } from '../../supabase/functions/_shared/chat.js';
import { IMPORT_SYSTEM, IMPORT_MARKER, IMPORT_MODEL, userText as clientUserText, importPromptHash, freeBody } from '../../js/import-ai.js';
import { FREE_CHAT_SYSTEM } from '../../js/free-chat.js';
import { SYSTEM as BUILDER_SYSTEM } from '../../js/agent.js';

const ORIGIN = 'http://localhost:8765';
const NOW = new Date('2026-12-09T10:00:00Z');
const SONNET = { in: 2, out: 10 };
const HAIKU = { in: 0.1, out: 0.5 };
const SENTINEL = 'ZQX-SENTINEL-4412';

let cfg; let usage; let upstream; let logs; let reply;

const fakeDb = () => ({
  async getConfig() { return cfg; },
  async monthCost(day, scope = 'global', subject = 'global') { return [...usage.values()].filter((r) => r.scope === scope && r.subject === subject && r.day <= day && r.day.slice(0, 7) === day.slice(0, 7)).reduce((a, r) => a + r.cost_usd, 0); },
  async getUsage(day, scope, subject) { return usage.get(`${day}|${scope}|${subject}`) || null; },
  async bump(a) {
    const k = `${a.day}|${a.scope}|${a.subject}`;
    const r = usage.get(k) || { day: a.day, scope: a.scope, subject: a.subject, new_count: 0, edit_count: 0, chat_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 };
    r.new_count += a.new; r.edit_count += a.edit; r.chat_count += a.chat || 0; r.input_tokens += a.input; r.output_tokens += a.output; r.cost_usd += a.cost;
    usage.set(k, r);
    return { ...r };
  },
});
const fakeFetch = async (url, init) => {
  upstream.push({ url, body: JSON.parse(init.body), raw: init.body, headers: init.headers });
  if (reply.status !== 200) return new Response('{"error":{"message":"ACCOUNT-SECRET"}}', { status: reply.status });
  return new Response(JSON.stringify(reply.data), { status: 200, headers: { 'content-type': 'application/json' } });
};
const deps = () => ({ db: fakeDb(), fetch: fakeFetch, now: () => NOW, log: (o) => logs.push(o), env: { ANTHROPIC_API_KEY: 'sk-ant-REALKEY', ONEBASE_HASH_SALT: 'salt' } });

const columns = () => [{ name: 'Date', type: 'date', dateFormat: 'DMY' }, { name: 'Exercise Name', type: 'text' }, { name: 'Weight', type: 'number' }];
const targets = () => [{ interfaceId: 'igym', name: 'Gym', table: 'lifts', columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }, { name: 'done', kind: 'boolean' }] }];
const GOOD_MAPPING = () => ({ target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: { to: 'day', as: 'date', dateFormat: 'DMY' }, 'Exercise Name': { to: 'exercise', as: 'text' }, Weight: { to: 'weight', as: 'number' } } });
const body = (o = {}) => ({ kind: 'map', system: IMPORT_SYSTEM, model: MAP_MODEL, effort: 'low', device: 'dev-1', columns: columns(), targets: targets(), ...o });
const req = (b = body(), raw) => new Request('https://x.test/functions/v1/ai', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': '1.2.3.4' }, body: raw ?? JSON.stringify(b),
});
const call = (b) => handleAi(req(b), deps());
const err = async (res) => (await res.json()).error.code;
const say = (text, usageObj = { input_tokens: 1500, output_tokens: 120 }) => ({ status: 200, data: { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: usageObj } });

beforeEach(async () => {
  cfg = {
    ai_enabled: true, ai_model: 'claude-sonnet-5-5', ai_max_tokens: 16000, monthly_cap_usd: 20, daily_cap_usd: null,
    price_in_per_mtok: 2, price_out_per_mtok: 10, model_prices: { 'claude-sonnet-5-5': SONNET, [CHAT_MODEL]: HAIKU },
    device_new_per_day: 10, device_edit_per_day: 40, ip_multiplier: 3, device_month_cap_usd: 0.3,
    allowed_prompt_hashes: [await sha256Hex(BUILDER_SYSTEM), await sha256Hex(FREE_CHAT_SYSTEM), await sha256Hex(IMPORT_SYSTEM)], turnstile_required: false,
  };
  usage = new Map(); upstream = []; logs = [];
  reply = say(JSON.stringify(GOOD_MAPPING()));
});

describe('kind and prompts', () => {
  test('kind map is accepted and answers { mapping, usage }', async () => {
    const res = await call(body());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { mapping: GOOD_MAPPING(), usage: { input_tokens: 1500, output_tokens: 120 } });
  });
  test('the client and server agree on the marker and the model, and the prompt starts with the marker', async () => {
    assert.equal(IMPORT_MARKER, MAP_MARKER);
    assert.equal(IMPORT_MODEL, MAP_MODEL);
    assert.ok(IMPORT_SYSTEM.startsWith(`${MAP_MARKER}\n`));
    assert.match(await importPromptHash(), /^[0-9a-f]{64}$/);
    assert.equal(await importPromptHash(), await sha256Hex(IMPORT_SYSTEM));
  });
  test('a map prompt whose hash is not allowed is refused before Anthropic is called', async () => {
    cfg.allowed_prompt_hashes = [await sha256Hex(BUILDER_SYSTEM)];
    const res = await call(body());
    assert.equal(res.status, 403);
    assert.equal(await err(res), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
    assert.equal(usage.size, 0);
  });
  test('the map kind refuses the builder prompt, the chat prompt and any other prompt', async () => {
    for (const system of [BUILDER_SYSTEM, FREE_CHAT_SYSTEM, 'You are a helpful assistant.', `x${MAP_MARKER}`]) {
      const res = await call(body({ system }));
      assert.equal(res.status, 403, system.slice(0, 20));
      assert.equal(await err(res), 'prompt_not_allowed');
    }
    assert.equal(upstream.length, 0);
  });
  test('the builder kinds and the chat kind refuse the map prompt', async () => {
    for (const kind of ['new', 'edit']) {
      const res = await call({ kind, system: IMPORT_SYSTEM, effort: 'low', device: 'd', messages: [{ role: 'user', content: 'hi' }] });
      assert.equal(res.status, 403, kind);
      assert.equal(await err(res), 'prompt_not_allowed');
    }
    const chat = await call({ kind: 'chat', system: IMPORT_SYSTEM, model: CHAT_MODEL, effort: 'low', device: 'd', summary: [], tools: [], messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(chat.status, 403);
    assert.equal(await err(chat), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
  });
  test('the builder and chat prompts still work for their own kinds', async () => {
    const res = await call({ kind: 'chat', system: FREE_CHAT_SYSTEM, model: CHAT_MODEL, effort: 'low', device: 'd', summary: [], tools: [], messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.status, 200);
  });
  test('the model is MAP_MODEL only: another model in the request is refused, and the upstream call uses MAP_MODEL', async () => {
    assert.equal(await err(await call(body({ model: 'claude-opus-5-5' }))), 'model_not_allowed');
    assert.equal(upstream.length, 0);
    const res = await call(body({ model: undefined }));
    assert.equal(res.status, 200);
    assert.equal(upstream[0].body.model, MAP_MODEL);
  });
  test('without a price for the map model the request is refused before anything is counted', async () => {
    delete cfg.model_prices['claude-sonnet-5-5'];
    cfg.ai_model = 'x';
    assert.equal(await err(await call(body())), 'model_not_allowed');
    assert.equal(usage.size, 0);
  });
  test('unknown kinds are still refused', async () => {
    assert.equal(await err(await call(body({ kind: 'mapping' }))), 'bad_request');
  });
});

describe('what the request may carry', () => {
  const sample = (n, cells = 3) => Array.from({ length: n }, (_, i) => Array.from({ length: cells }, (_, j) => `r${i}c${j}`));
  test('up to 5 sample rows are fine', async () => {
    const res = await call(body({ samples: sample(MAP_MAX_SAMPLE_ROWS) }));
    assert.equal(res.status, 200);
  });
  test('more than 5 sample rows is refused (rows_not_allowed), so is the whole file', async () => {
    assert.equal(await err(await call(body({ samples: sample(6) }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ samples: sample(1000) }))), 'rows_not_allowed');
    for (const k of ['rows', 'file', 'data', 'csv', 'content', 'records']) {
      const res = await call(body({ [k]: sample(10) }));
      assert.equal(await err(res), 'rows_not_allowed', k);
    }
    assert.equal(upstream.length, 0);
  });
  test('a sample row has at most 20 cells and each cell at most 200 characters', async () => {
    const cols = Array.from({ length: 21 }, (_, i) => ({ name: `c${i}`, type: 'text' }));
    assert.equal((await call(body({ columns: cols, samples: [Array(20).fill('x')] }))).status, 200);
    assert.equal(await err(await call(body({ columns: cols, samples: [Array(21).fill('x')] }))), 'rows_not_allowed');
    assert.equal((await call(body({ samples: [['x'.repeat(MAP_MAX_CELL)]] }))).status, 200);
    assert.equal(await err(await call(body({ samples: [['x'.repeat(MAP_MAX_CELL + 1)]] }))), 'rows_not_allowed');
    assert.equal(MAP_MAX_SAMPLE_CELLS, 20);
  });
  test('sample cells are strings, numbers, booleans or null; objects and arrays are refused', async () => {
    assert.equal((await call(body({ samples: [['a', 1, true, null]] }))).status, 400); // 4 cells for 3 columns
    assert.equal((await call(body({ samples: [['a', 1, true]] }))).status, 200);
    assert.equal((await call(body({ samples: [['a', 1, null]] }))).status, 200);
    assert.equal(await err(await call(body({ samples: [[{ a: 1 }, 1, 1]] }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ samples: [[['a'], 1, 1]] }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ samples: { a: 1 } }))), 'rows_not_allowed');
  });
  test('unknown fields are refused: top level, columns, targets', async () => {
    assert.equal(await err(await call(body({ extra: 1 }))), 'bad_request');
    assert.equal(await err(await call(body({ messages: [{ role: 'user', content: 'x' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'a', type: 'text', sample: 'x' }] }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ columns: [{ name: 'a', type: 'text', foo: 1 }] }))), 'bad_request');
    assert.equal(await err(await call(body({ targets: [{ ...targets()[0], rows: 12 }] }))), 'rows_not_allowed');
  });
  test('columns and types: count, names, duplicates, type and date format', async () => {
    assert.equal(await err(await call(body({ columns: [] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: Array.from({ length: 61 }, (_, i) => ({ name: `c${i}`, type: 'text' })) }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'a', type: 'text' }, { name: 'a', type: 'text' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'a\nb', type: 'text' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'a', type: 'varchar' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'a', type: 'date', dateFormat: 'DDMM' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ columns: [{ name: 'x'.repeat(121), type: 'text' }] }))), 'bad_request');
    assert.equal((await call(body({ columns: Array.from({ length: 60 }, (_, i) => ({ name: `c${i}`, type: 'text' })) }))).status, 200);
  });
  test('target schemas: count, kinds, names', async () => {
    assert.equal(await err(await call(body({ targets: [] }))), 'bad_request');
    assert.equal(await err(await call(body({ targets: Array.from({ length: 13 }, (_, i) => ({ ...targets()[0], interfaceId: `i${i}` })) }))), 'bad_request');
    assert.equal(await err(await call(body({ targets: [{ ...targets()[0], columns: [{ name: 'a', kind: 'ref' }] }] }))), 'bad_request');
    assert.equal(await err(await call(body({ targets: [{ ...targets()[0], columns: Array.from({ length: 41 }, (_, i) => ({ name: `c${i}`, kind: 'text' })) }] }))), 'bad_request');
    assert.equal(await err(await call(body({ targets: [{ ...targets()[0], table: 't\nx' }] }))), 'bad_request');
  });
  test('the note is a short single line; the current mapping must fit what was offered', async () => {
    assert.equal((await call(body({ note: 'the date column is day/month' }))).status, 200);
    assert.equal(await err(await call(body({ note: 'x'.repeat(301) }))), 'bad_request');
    assert.equal(await err(await call(body({ note: 5 }))), 'bad_request');
    assert.equal((await call(body({ current: GOOD_MAPPING() }))).status, 200);
    const bad = GOOD_MAPPING(); bad.columns.Weight.to = 'nope';
    assert.equal(await err(await call(body({ current: bad }))), 'bad_request');
    const bad2 = GOOD_MAPPING(); bad2.target.table = 'other';
    assert.equal(await err(await call(body({ current: bad2 }))), 'bad_request');
  });
  test('a body over 32 KB is refused (413) before anything else', async () => {
    const big = body({ columns: Array.from({ length: 60 }, (_, i) => ({ name: `${'n'.repeat(110)}${i}`, type: 'text' })), targets: Array.from({ length: 12 }, (_, i) => ({ interfaceId: `i${i}`, name: 'App', table: `t${i}`, columns: Array.from({ length: 40 }, (_, j) => ({ name: `${'c'.repeat(60)}${j}`, kind: 'text' })) })) });
    assert.ok(JSON.stringify(big).length > MAP_MAX_BODY);
    const res = await call(big);
    assert.equal(res.status, 413);
    assert.equal(await err(res), 'too_large');
    assert.equal(upstream.length, 0);
  });
  test('missing device or effort is refused like every kind', async () => {
    assert.equal(await err(await call(body({ device: '' }))), 'bad_request');
    assert.equal(await err(await call(body({ effort: 'max' }))), 'bad_request');
  });
});

describe('what goes to Anthropic', () => {
  test('one non-streamed request: map model, max_tokens 1024, the fixed system prompt, one user message written by the server', async () => {
    await call(body({ note: 'the date column is day/month' }));
    assert.equal(upstream.length, 1);
    const u = upstream[0];
    assert.equal(u.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(u.headers['x-api-key'], 'sk-ant-REALKEY');
    assert.equal(u.body.model, MAP_MODEL);
    assert.equal(u.body.stream, false);
    assert.equal(u.body.max_tokens, MAP_MAX_TOKENS);
    assert.deepEqual(u.body.system, [{ type: 'text', text: IMPORT_SYSTEM, cache_control: { type: 'ephemeral' } }]);
    assert.equal(u.body.tools, undefined);
    assert.equal(u.body.messages.length, 1);
    assert.equal(u.body.messages[0].role, 'user');
    assert.match(u.body.messages[0].content, /"Exercise Name": text/);
    assert.match(u.body.messages[0].content, /"igym", "Gym", "lifts"/);
    assert.match(u.body.messages[0].content, /The person says: "the date column is day\/month"/);
    assert.doesNotMatch(u.raw, /dev-1|1\.2\.3\.4/);
  });
  test('no sample rows in the request means none go upstream; with samples, exactly those go', async () => {
    await call(body());
    assert.doesNotMatch(upstream[0].raw, /Sample rows/);
    await call(body({ samples: [[`${SENTINEL}`, 'x', 'y']] }));
    assert.match(upstream[1].body.messages[0].content, new RegExp(`Sample rows \\(the first 1;.*\\n1\\. \\["${SENTINEL}"`));
  });
  test('max_tokens follows a lower ai_max_tokens', async () => {
    cfg.ai_max_tokens = 300;
    await call(body());
    assert.equal(upstream[0].body.max_tokens, 300);
  });
  test('the text the model sees is the same on the device (own-key path) and on the server', () => {
    const full = { columns: columns(), targets: targets(), samples: [['01/03/2024', 'Squat "heavy"', 80]], note: 'day/month', current: GOOD_MAPPING() };
    assert.equal(clientUserText(full), serverUserText(checkMapRequest({ system: IMPORT_SYSTEM, ...full })));
    const bare = { columns: columns(), targets: targets() };
    assert.equal(clientUserText(bare), serverUserText(checkMapRequest({ system: IMPORT_SYSTEM, ...bare })));
  });
  test('what the app sends passes the server check as it is', () => {
    const b = freeBody({ columns: columns(), targets: targets(), samples: [['a', 'b', 1]], note: 'n' });
    assert.equal(b.kind, 'map');
    assert.doesNotThrow(() => checkMapRequest(b));
  });
});

describe('the reply is filtered down to one mapping', () => {
  const R = () => checkMapRequest(body());
  const fr = (text) => filterReply({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } }, R());
  test('prose and code fences around the JSON are dropped', () => {
    assert.deepEqual(fr(`Sure! Here you go:\n\`\`\`json\n${JSON.stringify(GOOD_MAPPING())}\n\`\`\`\nHope that helps.`).mapping, GOOD_MAPPING());
  });
  test('a table, column or type that was not offered gives no mapping', () => {
    const t = GOOD_MAPPING(); t.target.table = 'secrets';
    assert.equal(fr(JSON.stringify(t)).mapping, null);
    const c = GOOD_MAPPING(); c.columns.Weight.to = 'password';
    assert.equal(fr(JSON.stringify(c)).mapping, null);
    const f = GOOD_MAPPING(); f.columns.Ghost = null;
    assert.equal(fr(JSON.stringify(f)).mapping, null);
    const y = GOOD_MAPPING(); y.columns.Weight.as = 'text';
    assert.equal(fr(JSON.stringify(y)).mapping, null);
    const d = GOOD_MAPPING(); d.columns.Weight.to = 'day';
    assert.equal(fr(JSON.stringify(d)).mapping, null);
  });
  test('extra keys, tool calls, instructions and non-JSON text never come back', () => {
    const x = { ...GOOD_MAPPING(), run: 'rm -rf /' };
    assert.equal(fr(JSON.stringify(x)).mapping, null);
    const out = filterReply({ content: [{ type: 'tool_use', id: 't', name: 'x', input: {} }, { type: 'text', text: 'I cannot do that.' }], usage: {} }, R());
    assert.equal(out.mapping, null);
    assert.deepEqual(Object.keys(out).sort(), ['mapping', 'usage']);
    assert.equal(fr('{not json').mapping, null);
    assert.equal(extractJson('a {"b": "}"} c').b, '}');
  });
  test('end to end: a bad mapping from upstream reaches the app as null, and is still costed', async () => {
    reply = say('{"target":{"interfaceId":"igym","table":"secrets"},"columns":{}}');
    const res = await call(body());
    assert.deepEqual(await res.json(), { mapping: null, usage: { input_tokens: 1500, output_tokens: 120 } });
    assert.ok(usage.get('2026-12-09|global|global').cost_usd > 0);
  });
});

describe('cap and ledger (same as builds)', () => {
  const day = '2026-12-09';
  const global = () => usage.get(`${day}|global|global`);
  test('counts as an edit (edit_count), one per request, at the Sonnet price; no new or chat count', async () => {
    await call(body());
    const rows = [...usage.values()];
    assert.equal(rows.length, 3); // device, ip, global
    for (const r of rows) { assert.equal(r.edit_count, 1); assert.equal(r.new_count, 0); assert.equal(r.chat_count, 0); }
    assert.equal(global().input_tokens, 1500);
    assert.equal(global().output_tokens, 120);
    assert.ok(Math.abs(global().cost_usd - (1500 * 2 + 120 * 10) / 1e6) < 1e-12);
  });
  test('it shares the daily edit limit (device_edit_per_day) with edits; the next one is rate_limited and refunded', async () => {
    cfg.device_edit_per_day = 2;
    cfg.device_month_cap_usd = 0;
    assert.equal((await call(body())).status, 200);
    assert.equal((await call({ kind: 'edit', system: BUILDER_SYSTEM, effort: 'low', device: 'dev-1', messages: [{ role: 'user', content: 'x' }] })).status, 200);
    const res = await call(body());
    assert.equal(res.status, 429);
    assert.equal(await err(res), 'rate_limited');
    const dev = [...usage.values()].find((r) => r.scope === 'device');
    assert.equal(dev.edit_count, 2); // the refused one was given back
  });
  test('the per-device monthly cap, the budget, the kill switch and cap 0 apply', async () => {
    cfg.device_month_cap_usd = 0.00001;
    assert.equal((await call(body())).status, 200);
    assert.equal(await err(await call(body())), 'device_cap');
    cfg.device_month_cap_usd = 0;
    cfg.monthly_cap_usd = 0.00001;
    assert.equal(await err(await call(body())), 'over_budget');
    cfg.monthly_cap_usd = 20; cfg.ai_enabled = false;
    assert.equal(await err(await call(body())), 'paused');
    cfg.ai_enabled = true; cfg.monthly_cap_usd = 0;
    assert.equal(await err(await call(body())), 'paused');
  });
  test('upstream failure refunds the count, records no cost, and never forwards the upstream body', async () => {
    reply = { status: 500 };
    const res = await call(body());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.match(text, /"code":"upstream"/);
    assert.doesNotMatch(text, /ACCOUNT-SECRET/);
    for (const r of usage.values()) { assert.equal(r.edit_count, 0); assert.equal(r.cost_usd, 0); }
  });
  test('logs carry the kind, tokens and cost, never prompts or file content', async () => {
    await call(body({ samples: [[SENTINEL, 'x', 'y']], note: 'private note' }));
    const line = JSON.stringify(logs);
    assert.match(line, /"kind":"map"/);
    assert.doesNotMatch(line, new RegExp(`${SENTINEL}|private note|Exercise Name`));
  });
  test('builds and chat count as before (map adds nothing to them)', async () => {
    await call({ kind: 'new', system: BUILDER_SYSTEM, effort: 'low', device: 'dev-1', messages: [{ role: 'user', content: 'x' }] }).catch(() => {});
    const rows = [...usage.values()];
    for (const r of rows) { assert.equal(r.edit_count, 0); }
  });
});

// 0.13.0: a map reply carries this device's free-usage share AFTER its own cost (it is not streamed), and when it refills.
describe('map: free usage share headers', () => {
  const spend = async (usd) => { const s = await saltedHash('dev-1', 'salt'); usage.set(`2026-12-01|device|${s}`, { day: '2026-12-01', scope: 'device', subject: s, cost_usd: usd, new_count: 0, edit_count: 0, chat_count: 0 }); };
  test('the percent includes this call; resets is next month; the body has no money', async () => {
    await spend(0.15 - 1e-9); // 49.99...% before the call, so the pre-call share would be 49
    const res = await call();
    assert.equal(res.status, 200);
    const dev = await saltedHash('dev-1', 'salt');
    const after = [...usage.values()].filter((r) => r.scope === 'device' && r.subject === dev).reduce((a, r) => a + r.cost_usd, 0);
    const want = Math.floor((after / 0.3) * 100);
    assert.ok(want >= 50, 'this call cost something');
    assert.equal(res.headers.get('x-onebase-free-used'), String(want));
    assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01');
    assert.match(res.headers.get('access-control-expose-headers'), /x-onebase-free-used, x-onebase-free-resets/);
    const text = await res.text();
    const all = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n') + text;
    assert.ok(!all.includes('$') && !/0\.3\b|0\.30\b|0\.15/.test(all), 'no dollar figure or cap');
  });
  test('a call that crosses the cap reports 100 (clamped); cap off sends no percent', async () => {
    await spend(0.3 - 1e-9);
    let res = await call();
    assert.equal(res.status, 200); assert.equal(res.headers.get('x-onebase-free-used'), '100'); await res.text();
    usage = new Map(); cfg.device_month_cap_usd = 0;
    res = await call();
    assert.equal(res.status, 200); assert.equal(res.headers.get('x-onebase-free-used'), null);
    assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01'); await res.text();
  });
  test('device_cap 429 reports 100; an upstream failure sends nothing new', async () => {
    await spend(0.31);
    let res = await call();
    assert.equal(res.status, 429); assert.equal(await err(res), 'device_cap');
    assert.equal(res.headers.get('x-onebase-free-used'), '100');
    usage = new Map(); reply = { status: 500 };
    res = await call();
    assert.equal(res.status, 502); assert.equal(res.headers.get('x-onebase-free-used'), null); assert.equal(res.headers.get('x-onebase-free-resets'), null);
  });
});
