// supabase/functions/ai/handler.js with an in-memory db and a fake Anthropic. No network.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleAi } from '../../supabase/functions/ai/handler.js';
import { sha256Hex, saltedHash } from '../../supabase/functions/_shared/http.js';

const ORIGIN = 'http://localhost:8765';
const SYSTEM = 'SECRET-SYSTEM-PROMPT you design apps';
const NOW = new Date('2026-12-05T10:00:00Z');
const DAY = '2026-12-05';

const sse = [
  'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":1000,"output_tokens":1}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello SECRET-REPLY"}}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":500}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join('');

let cfg; let usage; let fetchCalls; let logs; let upstreamStatus; let turnstileOk;

const fakeDb = () => ({
  async getConfig() { return cfg; },
  async monthCost(day) { return [...usage.values()].filter((r) => r.scope === 'global' && r.day <= day && r.day.slice(0, 7) === day.slice(0, 7)).reduce((a, r) => a + r.cost_usd, 0); },
  async getUsage(day, scope, subject) { return usage.get(`${day}|${scope}|${subject}`) || null; },
  async bump(a) {
    const k = `${a.day}|${a.scope}|${a.subject}`;
    const r = usage.get(k) || { day: a.day, scope: a.scope, subject: a.subject, new_count: 0, edit_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 };
    r.new_count += a.new; r.edit_count += a.edit; r.input_tokens += a.input; r.output_tokens += a.output; r.cost_usd += a.cost;
    usage.set(k, r);
    return { ...r };
  },
});

const fakeFetch = async (url, init) => {
  fetchCalls.push({ url, init });
  if (String(url).includes('turnstile')) return new Response(JSON.stringify({ success: turnstileOk }), { status: 200 });
  if (upstreamStatus !== 200) return new Response('{"error":{"message":"ACCOUNT-SECRET org_123"}}', { status: upstreamStatus });
  const bytes = new TextEncoder().encode(sse);
  return new Response(new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 50)); c.enqueue(bytes.slice(50)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

const deps = (extra = {}) => ({
  db: fakeDb(), fetch: fakeFetch, now: () => NOW, log: (o) => logs.push(JSON.stringify(o)),
  env: { ANTHROPIC_API_KEY: 'sk-ant-REALKEY', ONEBASE_HASH_SALT: 'salt', TURNSTILE_SECRET: 'ts', ...(extra.env || {}) },
});
const body = (o = {}) => ({ kind: 'new', system: SYSTEM, messages: [{ role: 'user', content: 'hi' }], effort: 'medium', device: 'dev-1', ...o });
const req = (b = body(), { headers = {}, method = 'POST', origin = ORIGIN, raw } = {}) => new Request('https://x.test/functions/v1/ai', {
  method, headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}), 'x-forwarded-for': '1.2.3.4', ...headers },
  body: method === 'POST' ? (raw ?? JSON.stringify(b)) : undefined,
});
const call = (r, d = deps()) => handleAi(r, d);
const upstreamCalls = () => fetchCalls.filter((c) => String(c.url).includes('anthropic'));

beforeEach(async () => {
  cfg = {
    ai_enabled: true, ai_model: 'claude-test-model', ai_max_tokens: 8000, monthly_cap_usd: 30, daily_cap_usd: null,
    price_in_per_mtok: 5, price_out_per_mtok: 25, device_new_per_day: 2, device_edit_per_day: 3, ip_multiplier: 2,
    allowed_prompt_hashes: [await sha256Hex(SYSTEM)], turnstile_required: false,
  };
  usage = new Map(); fetchCalls = []; logs = []; upstreamStatus = 200; turnstileOk = true;
});

const code = async (res) => (await res.json()).error.code;

describe('allowed path', () => {
  test('streams bytes through unchanged and records usage for device, ip and global', async () => {
    const res = await call(req());
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(await res.text(), sse);
    const cost = (1000 * 5 + 500 * 25) / 1e6;
    const dev = usage.get(`${DAY}|device|${await saltedHash('dev-1', 'salt')}`);
    const ip = usage.get(`${DAY}|ip|${await saltedHash('1.2.3.4', 'salt')}`);
    const glob = usage.get(`${DAY}|global|global`);
    for (const r of [dev, ip, glob]) {
      assert.equal(r.new_count, 1); assert.equal(r.input_tokens, 1000); assert.equal(r.output_tokens, 500);
      assert.ok(Math.abs(r.cost_usd - cost) < 1e-12);
    }
    assert.ok(![...usage.values()].some((r) => r.subject === 'dev-1' || r.subject === '1.2.3.4'), 'raw ids are not stored');
  });

  test('model, max_tokens and key come from the server, not the client', async () => {
    await (await call(req(body({ model: 'claude-expensive', max_tokens: 999999, effort: 'low', kind: 'edit' })))).text();
    const [c] = upstreamCalls();
    const sent = JSON.parse(c.init.body);
    assert.equal(sent.model, 'claude-test-model');
    assert.equal(sent.max_tokens, 8000);
    assert.equal(sent.stream, true);
    assert.deepEqual(sent.output_config, { effort: 'low' });
    assert.equal(sent.system, SYSTEM);
    assert.equal(c.init.headers['x-api-key'], 'sk-ant-REALKEY');
    assert.ok(c.init.headers['anthropic-version']);
  });

  test('a client asking for fewer tokens is honoured', async () => {
    await (await call(req(body({ max_tokens: 100 })))).text();
    assert.equal(JSON.parse(upstreamCalls()[0].init.body).max_tokens, 100);
  });

  test('daily cap defaults to monthly / 30', async () => {
    usage.set(`${DAY}|global|global`, { day: DAY, scope: 'global', subject: 'global', new_count: 0, edit_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0.99 });
    assert.equal((await call(req())).status, 200); // cap is 1.00
  });

  test('a client that disconnects early still has usage recorded', async () => {
    const res = await call(req());
    const reader = res.body.getReader();
    await reader.read();
    await reader.cancel();
    assert.equal(usage.get(`${DAY}|global|global`).new_count, 1);
    assert.ok(logs.some((l) => l.includes('"status":200')));
  });

  test('preflight from an allowed origin', async () => {
    const res = await call(req(null, { method: 'OPTIONS' }));
    assert.equal(res.status, 204);
    assert.equal(fetchCalls.length, 0);
  });

  test('no Origin is allowed only with ONEBASE_ALLOW_NO_ORIGIN=1', async () => {
    assert.equal((await call(req(body(), { origin: '' }))).status, 403);
    const ok = await call(req(body(), { origin: '' }), deps({ env: { ONEBASE_ALLOW_NO_ORIGIN: '1' } }));
    assert.equal(ok.status, 200);
    await ok.text();
  });
});

describe('rejections never call upstream', () => {
  const cases = [
    ['bad origin', () => req(body(), { origin: 'https://evil.example' }), 403, 'forbidden_origin'],
    ['non-POST', () => req(null, { method: 'GET' }), 405, 'bad_request'],
    ['oversize', () => req(body({ messages: [{ role: 'user', content: 'x'.repeat(210 * 1024) }] })), 413, 'too_large'],
    ['invalid JSON', () => req(null, { raw: '{nope' }), 400, 'bad_request'],
    ['too many messages', () => req(body({ messages: Array.from({ length: 41 }, () => ({ role: 'user', content: 'a' })) })), 400, 'bad_request'],
    ['bad role', () => req(body({ messages: [{ role: 'system', content: 'a' }] })), 400, 'bad_request'],
    ['non-string content', () => req(body({ messages: [{ role: 'user', content: [1] }] })), 400, 'bad_request'],
    ['empty messages', () => req(body({ messages: [] })), 400, 'bad_request'],
    ['bad kind', () => req(body({ kind: 'other' })), 400, 'bad_request'],
    ['bad effort', () => req(body({ effort: 'max' })), 400, 'bad_request'],
    ['missing device', () => req(body({ device: '' })), 400, 'bad_request'],
    ['unknown prompt', () => req(body({ system: 'a different prompt' })), 403, 'prompt_not_allowed'],
  ];
  for (const [name, make, status, c] of cases) {
    test(name, async () => {
      const res = await call(make());
      assert.equal(res.status, status);
      assert.equal(await code(res), c);
      assert.equal(fetchCalls.length, 0);
      assert.equal(usage.size, 0);
    });
  }

  test('ai_enabled false is paused', async () => {
    cfg.ai_enabled = false;
    const res = await call(req());
    assert.equal(res.status, 503); assert.equal(await code(res), 'paused'); assert.equal(fetchCalls.length, 0);
  });

  test('monthly cap 0 is paused', async () => {
    cfg.monthly_cap_usd = 0;
    const res = await call(req());
    assert.equal(res.status, 503); assert.equal(await code(res), 'paused'); assert.equal(fetchCalls.length, 0);
  });

  test('turnstile required: missing or failed token is 403; valid token passes', async () => {
    cfg.turnstile_required = true;
    let res = await call(req());
    assert.equal(res.status, 403); assert.equal(await code(res), 'turnstile_failed');
    turnstileOk = false;
    res = await call(req(body(), { headers: { 'x-onebase-turnstile': 'tok' } }));
    assert.equal(res.status, 403);
    assert.equal(upstreamCalls().length, 0);
    turnstileOk = true;
    res = await call(req(body(), { headers: { 'x-onebase-turnstile': 'tok' } }));
    assert.equal(res.status, 200); await res.text();
  });

  test('turnstile required without a secret is paused', async () => {
    cfg.turnstile_required = true;
    const res = await call(req(body(), { headers: { 'x-onebase-turnstile': 'tok' } }), deps({ env: { TURNSTILE_SECRET: '' } }));
    assert.equal(res.status, 503);
  });

  test('over the monthly cap', async () => {
    usage.set('2026-12-01|global|global', { day: '2026-12-01', scope: 'global', subject: 'global', cost_usd: 30, new_count: 0, edit_count: 0 });
    cfg.daily_cap_usd = 1000;
    const res = await call(req());
    assert.equal(res.status, 429); assert.equal(await code(res), 'over_budget'); assert.equal(fetchCalls.length, 0);
  });

  test('over the daily cap (explicit)', async () => {
    cfg.daily_cap_usd = 2;
    usage.set(`${DAY}|global|global`, { day: DAY, scope: 'global', subject: 'global', cost_usd: 2, new_count: 0, edit_count: 0 });
    const res = await call(req());
    assert.equal(res.status, 429); assert.equal(await code(res), 'over_budget'); assert.equal(fetchCalls.length, 0);
  });

  test('device limit: new and edit are counted separately', async () => {
    for (let i = 0; i < 2; i++) await (await call(req())).text();
    let res = await call(req());
    assert.equal(res.status, 429); assert.equal(await code(res), 'rate_limited');
    assert.equal(upstreamCalls().length, 2);
    // edits still have their own allowance (3)
    for (let i = 0; i < 3; i++) { res = await call(req(body({ kind: 'edit' }))); assert.equal(res.status, 200); await res.text(); }
    res = await call(req(body({ kind: 'edit' })));
    assert.equal(res.status, 429);
    assert.equal(upstreamCalls().length, 5);
  });

  test('ip limit is device limit x ip_multiplier across devices', async () => {
    cfg.device_new_per_day = 2; cfg.ip_multiplier = 2; // 4 per ip
    for (let i = 0; i < 4; i++) { const r = await call(req(body({ device: `d${i}` }))); assert.equal(r.status, 200); await r.text(); }
    const res = await call(req(body({ device: 'd-other' })));
    assert.equal(res.status, 429); assert.equal(await code(res), 'rate_limited');
    assert.equal(upstreamCalls().length, 4);
  });

  test('parallel requests cannot slip past the device limit', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => call(req())));
    await Promise.all(rs.filter((r) => r.status === 200).map((r) => r.text()));
    assert.equal(rs.filter((r) => r.status === 200).length, 2);
    assert.equal(upstreamCalls().length, 2);
  });
});

describe('upstream failure and privacy', () => {
  test('upstream 500 becomes 502 without forwarding the body, and the count is refunded', async () => {
    upstreamStatus = 500;
    const res = await call(req());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(!/ACCOUNT-SECRET|org_123/.test(text));
    assert.equal(JSON.parse(text).error.code, 'upstream');
    assert.equal(usage.get(`${DAY}|global|global`).new_count, 0);
  });

  test('logs carry no prompt, reply or key', async () => {
    await (await call(req())).text();
    upstreamStatus = 500; await call(req());
    const all = logs.join('\n');
    assert.ok(logs.length >= 2);
    assert.ok(!/SECRET-SYSTEM-PROMPT|SECRET-REPLY|sk-ant|"hi"/.test(all));
  });
});
