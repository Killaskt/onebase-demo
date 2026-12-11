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

let resets = []; let cfg; let usage; let fetchCalls; let logs; let upstreamStatus; let turnstileOk;

const fakeDb = () => ({
  async getConfig() { return cfg; },
  async monthCost(day, scope = 'global', subject = 'global') { return [...usage.values()].filter((r) => r.scope === scope && r.subject === subject && r.day <= day && r.day.slice(0, 7) === day.slice(0, 7)).reduce((a, r) => a + r.cost_usd, 0); },
  async getUsage(day, scope, subject) { return usage.get(`${day}|${scope}|${subject}`) || null; },
  async resetDeviceMonth(day, subject) { resets.push({ day, subject }); },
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
  resets = []; usage = new Map(); fetchCalls = []; logs = []; upstreamStatus = 200; turnstileOk = true;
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

  test('max_tokens and key come from the server; an unpriced model is refused', async () => {
    const no = await call(req(body({ model: 'claude-expensive' })));
    assert.equal(no.status, 400); assert.equal(await code(no), 'model_not_allowed');
    await (await call(req(body({ max_tokens: 999999, effort: 'low', kind: 'edit' })))).text();
    const [c] = upstreamCalls();
    const sent = JSON.parse(c.init.body);
    assert.equal(sent.model, 'claude-test-model');
    assert.equal(sent.max_tokens, 8000);
    assert.equal(sent.stream, true);
    assert.deepEqual(sent.output_config, { effort: 'low' });
    assert.deepEqual(sent.system, [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }]);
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

  test('per-device monthly cap: blocks the device that spent it, not others', async () => {
    cfg.device_month_cap_usd = 0.3;
    const dev = await saltedHash('dev-1', 'salt');
    usage.set(`2026-12-02|device|${dev}`, { day: '2026-12-02', scope: 'device', subject: dev, cost_usd: 0.31, new_count: 0, edit_count: 0 });
    usage.set(`2026-11-30|device|${dev}`, { day: '2026-11-30', scope: 'device', subject: dev, cost_usd: 5, new_count: 0, edit_count: 0 });
    let res = await call(req(body({ device: 'dev-1' })));
    assert.equal(res.status, 429); assert.equal(await code(res), 'device_cap'); assert.equal(upstreamCalls().length, 0);
    res = await call(req(body({ device: 'dev-2' })));
    assert.equal(res.status, 200); await res.text();
    usage.get(`2026-12-02|device|${dev}`).cost_usd = 0.29; // last month's spend does not count
    res = await call(req(body({ device: 'dev-1' })));
    assert.equal(res.status, 200); await res.text();
  });

  test('the picked model is used and charged at its own price', async () => {
    cfg.model_prices = { 'claude-cheap': { in: 1, out: 2 } };
    const res = await call(req(body({ model: 'claude-cheap' })));
    assert.equal(res.status, 200); await res.text();
    assert.equal(JSON.parse(upstreamCalls()[0].init.body).model, 'claude-cheap');
    const g = usage.get(`${DAY}|global|global`);
    assert.ok(Math.abs(g.cost_usd - (1000 * 1 + 500 * 2) / 1e6) < 1e-12);
  });

  test('a model without a price is refused before any call', async () => {
    cfg.model_prices = { 'claude-cheap': { in: 1, out: 2 } };
    for (const m of ['claude-unpriced', 42, { x: 1 }]) {
      const res = await call(req(body({ model: m })));
      assert.equal(res.status, 400); assert.equal(await code(res), 'model_not_allowed');
    }
    cfg.model_prices = { 'claude-free': { in: 0, out: 0 } };
    const res = await call(req(body({ model: 'claude-free' })));
    assert.equal(res.status, 400);
    assert.equal(upstreamCalls().length, 0);
  });

  test('no model sent falls back to ai_model at the legacy prices', async () => {
    const res = await call(req());
    assert.equal(res.status, 200); await res.text();
    assert.equal(JSON.parse(upstreamCalls()[0].init.body).model, 'claude-test-model');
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

describe('prompt caching', () => {
  const cachedSse = (u) => [
    `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: u } })}\n\n`,
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1000}}\n\n',
  ].join('');
  const withUsage = (u) => async (url, init) => { fetchCalls.push({ url, init }); return new Response(cachedSse(u), { status: 200 }); };
  const run = async (u, price = { in: 2, out: 10 }) => {
    cfg.model_prices = { 'claude-sonnet-5-5': price };
    const d = deps(); d.fetch = withUsage(u);
    await (await call(req(body({ model: 'claude-sonnet-5-5' })), d)).text();
    return usage.get(`${DAY}|global|global`);
  };
  test('new and edit send the system as one cached text block of the client text', async () => {
    for (const kind of ['new', 'edit']) {
      fetchCalls = [];
      await (await call(req(body({ kind })))).text();
      const sent = JSON.parse(upstreamCalls()[0].init.body);
      assert.deepEqual(sent.system, [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }]);
      assert.equal(sent.tools, undefined);
    }
  });
  test('the prompt hash check uses the client text and still refuses an unknown prompt', async () => {
    cfg.allowed_prompt_hashes = [await sha256Hex(JSON.stringify([{ type: 'text', text: SYSTEM }]))]; // the hash of a block array is not what is checked
    assert.equal(await code(await call(req(body()))), 'prompt_not_allowed');
    cfg.allowed_prompt_hashes = [await sha256Hex(SYSTEM)];
    assert.equal((await call(req(body()))).status, 200);
    assert.equal(await code(await call(req(body({ system: `${SYSTEM} ` })))), 'prompt_not_allowed');
    assert.equal(await code(await call(req(body({ system: [{ type: 'text', text: SYSTEM }] })))), 'bad_request', 'a client cannot send blocks');
  });
  test('cache writes are charged at 1.25 x, reads at 0.1 x; input_tokens stays the total', async () => {
    const w = await run({ input_tokens: 100, cache_creation_input_tokens: 8000 });
    assert.equal(w.input_tokens, 8100);
    assert.ok(Math.abs(w.cost_usd - (100 * 2 + 8000 * 2.5 + 1000 * 10) / 1e6) < 1e-12);
    usage = new Map();
    const r = await run({ input_tokens: 100, cache_read_input_tokens: 8000 });
    assert.equal(r.input_tokens, 8100);
    assert.ok(Math.abs(r.cost_usd - (100 * 2 + 8000 * 0.2 + 1000 * 10) / 1e6) < 1e-12);
    assert.ok(logs.some((l) => JSON.parse(l).cache_read === 8000));
  });
  test('explicit cache_read and cache_write prices in model_prices win', async () => {
    const r = await run({ input_tokens: 0, cache_read_input_tokens: 1e6 }, { in: 2, out: 10, cache_read: 0.3 });
    assert.ok(Math.abs(r.cost_usd - (0.3 + 0.01)) < 1e-9);
  });
});

// The free-usage share (0.13.0): x-onebase-free-used (integer percent of this device's monthly free allowance)
// and x-onebase-free-resets (first day of next month, UTC). Never a dollar figure or the cap.
describe('free usage share headers', async () => {
  const { freeUsedPct, nextMonthStart, corsHeaders } = await import('../../supabase/functions/_shared/http.js');
  const devSpend = async (usd, device = 'dev-1') => { const s = await saltedHash(device, 'salt'); usage.set(`2026-12-01|device|${s}`, { day: '2026-12-01', scope: 'device', subject: s, cost_usd: usd, new_count: 0, edit_count: 0 }); };
  const noMoney = async (res, text) => {
    const all = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n') + '\n' + text;
    assert.ok(!all.includes('$'), 'no dollar sign');
    assert.ok(!/0\.3\b|0\.30|0\.12/.test(all), 'no cap or spend value');
  };

  test('freeUsedPct: 0 for nothing, at least 1 for any spend, rounded down, 100 only at the cap, null when off', () => {
    assert.equal(freeUsedPct(0, 0.3), 0);
    assert.equal(freeUsedPct(0.000001, 0.3), 1);
    assert.equal(freeUsedPct(0.12, 0.3), 40);
    assert.equal(freeUsedPct(0.2999, 0.3), 99);
    assert.equal(freeUsedPct(0.3, 0.3), 100);
    assert.equal(freeUsedPct(5, 0.3), 100); // clamped
    assert.equal(freeUsedPct(0.1, 0), null);
    assert.equal(freeUsedPct(0.1, undefined), null);
    assert.equal(nextMonthStart('2026-12-05'), '2027-01-01');
    assert.equal(nextMonthStart('2026-01-31'), '2026-02-01');
    assert.equal(nextMonthStart('2026-09-30'), '2026-10-01');
  });

  test('new and edit (streamed): the share before this call, sent with the stream; the stream still passes through', async () => {
    cfg.device_month_cap_usd = 0.3;
    for (const kind of ['new', 'edit']) {
      usage = new Map();
      await devSpend(0.12);
      const res = await call(req(body({ kind })));
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-onebase-free-used'), '40', kind); // before this call's cost (0.0175 would make it 45)
      assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01');
      const text = await res.text();
      assert.equal(text, sse);
      await noMoney(res, text);
    }
  });

  test('a tiny spend shows as 1, and no spend as 0', async () => {
    cfg.device_month_cap_usd = 0.3;
    let res = await call(req(body({ device: 'dev-9' })));
    assert.equal(res.headers.get('x-onebase-free-used'), '0'); await res.text();
    await devSpend(0.00001);
    res = await call(req(body()));
    assert.equal(res.headers.get('x-onebase-free-used'), '1'); await res.text();
  });

  test('cap off: no free-used header, resets only, and no device spend read', async () => {
    cfg.device_month_cap_usd = 0;
    const reads = [];
    const d = deps(); const mc = d.db.monthCost; d.db.monthCost = (...a) => { reads.push(a); return mc(...a); };
    const res = await call(req(), d);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-onebase-free-used'), null);
    assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01');
    assert.ok(!reads.some((a) => a[1] === 'device'), 'no per-device read when the cap is off');
    await res.text();
  });

  test('device_cap 429 says 100 and when it refills; the body is unchanged and has no money', async () => {
    cfg.device_month_cap_usd = 0.3;
    await devSpend(0.31);
    const res = await call(req());
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('x-onebase-free-used'), '100');
    assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01');
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: { code: 'device_cap', message: 'Monthly free limit reached on this device.' } });
    await noMoney(res, text);
    assert.equal(upstreamCalls().length, 0);
  });

  test('other errors send nothing new', async () => {
    cfg.device_month_cap_usd = 0.3;
    await devSpend(0.12);
    upstreamStatus = 500;
    let res = await call(req());
    assert.equal(res.status, 502);
    assert.equal(res.headers.get('x-onebase-free-used'), null); assert.equal(res.headers.get('x-onebase-free-resets'), null);
    upstreamStatus = 200;
    cfg.device_new_per_day = 0;
    res = await call(req());
    assert.equal(res.status, 429); assert.equal(await code(res), 'rate_limited');
    assert.equal(res.headers.get('x-onebase-free-used'), null); assert.equal(res.headers.get('x-onebase-free-resets'), null);
    res = await call(req(body({ effort: 'nope' })));
    assert.equal(res.status, 400); assert.equal(res.headers.get('x-onebase-free-used'), null);
  });

  test('the browser may read both headers: Access-Control-Expose-Headers on replies and preflight', async () => {
    assert.equal(corsHeaders(ORIGIN)['Access-Control-Expose-Headers'], 'x-onebase-free-used, x-onebase-free-resets, x-onebase-tester');
    cfg.device_month_cap_usd = 0.3;
    const res = await call(req());
    assert.equal(res.headers.get('access-control-expose-headers'), 'x-onebase-free-used, x-onebase-free-resets, x-onebase-tester'); await res.text();
    const pre = await call(req(undefined, { method: 'OPTIONS' }));
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-expose-headers'), /x-onebase-free-used/);
  });
});

// TEMPORARY (remove before launch): tester refill.
describe('tester refill', () => {
  const refill = (device = 'dev-1') => req({ kind: 'refill', device });
  test('a tester device is reset by its salted hash; 0% headers, tester header, no model call, no usage', async () => {
    cfg.tester_devices = ['dev-1'];
    const res = await call(refill());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(resets, [{ day: DAY, subject: await saltedHash('dev-1', 'salt') }]);
    assert.equal(res.headers.get('x-onebase-free-used'), '0');
    assert.equal(res.headers.get('x-onebase-free-resets'), '2027-01-01');
    assert.equal(res.headers.get('x-onebase-tester'), '1');
    assert.match(res.headers.get('access-control-expose-headers'), /x-onebase-tester/);
    assert.equal(fetchCalls.length, 0);
    assert.equal(usage.size, 0);
    assert.ok(logs.every((l) => !l.includes('dev-1')));
  });
  test('a device listed by its salted hash (usage_daily subject) is a tester too', async () => {
    cfg.tester_devices = [await saltedHash('dev-1', 'salt')];
    const res = await call(refill());
    assert.equal(res.status, 200);
    assert.deepEqual(resets, [{ day: DAY, subject: await saltedHash('dev-1', 'salt') }]);
    const ok = await call(req());
    assert.equal(ok.headers.get('x-onebase-tester'), '1'); await ok.text();
  });
  test('a device not in the list gets 403 and nothing is reset', async () => {
    cfg.tester_devices = ['someone-else'];
    const res = await call(refill());
    assert.equal(res.status, 403); assert.equal(await code(res), 'not_allowed');
    assert.equal(res.headers.get('x-onebase-tester'), null);
    assert.deepEqual(resets, []);
  });
  test('a missing tester_devices column counts as empty; origin checks still apply', async () => {
    const res = await call(refill());
    assert.equal(res.status, 403); assert.deepEqual(resets, []);
    cfg.tester_devices = ['dev-1'];
    const bad = await call(req({ kind: 'refill', device: 'dev-1' }, { origin: 'https://evil.test' }));
    assert.equal(bad.status, 403); assert.equal(await code(bad), 'forbidden_origin'); assert.deepEqual(resets, []);
  });
  test('the tester header is on a normal success and on device_cap for a tester, and absent for others', async () => {
    cfg.tester_devices = ['dev-1'];
    const ok = await call(req());
    assert.equal(ok.headers.get('x-onebase-tester'), '1'); await ok.text();
    const other = await call(req(body({ device: 'dev-2' })));
    assert.equal(other.headers.get('x-onebase-tester'), null); await other.text();
    cfg.device_month_cap_usd = 0.3;
    usage.set(`${DAY}|device|${await saltedHash('dev-1', 'salt')}`, { day: DAY, scope: 'device', subject: await saltedHash('dev-1', 'salt'), new_count: 0, edit_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 1 });
    const capped = await call(req());
    assert.equal(capped.status, 429); assert.equal(await code(capped), 'device_cap');
    assert.equal(capped.headers.get('x-onebase-tester'), '1');
  });
});
