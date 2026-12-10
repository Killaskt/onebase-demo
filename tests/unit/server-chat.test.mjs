// Free agent chat on the server (kind 'chat', 0.7.2): supabase/functions/ai/handler.js + _shared/chat.js with an
// in-memory db and a fake Anthropic. Kind validation, prompt hash, row-payload rejection, write-tool refusal,
// steps and size limits, the cap and ledger, and the Haiku price. No network.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleAi } from '../../supabase/functions/ai/handler.js';
import { sha256Hex, saltedHash } from '../../supabase/functions/_shared/http.js';
import {
  CHAT_MODEL, CHAT_MARKER, CHAT_MAX_STEPS, CHAT_PER_DAY, CHAT_MAX_BODY, CHAT_MAX_TOKENS, FREE_OPS,
  checkChatRequest, summaryBlock, filterReply,
} from '../../supabase/functions/_shared/chat.js';
import { FREE_CHAT_SYSTEM, CHAT_MARKER as CLIENT_MARKER } from '../../js/free-chat.js';
import { SYSTEM as BUILDER_SYSTEM } from '../../js/agent.js';

const ORIGIN = 'http://localhost:8765';
const NOW = new Date('2026-12-08T10:00:00Z');
const DAY = '2026-12-08';
const HAIKU = { in: 0.1, out: 0.5 }; // Anthropic list price, USD per MTok (prompts up to 100k tokens), read 2026-12-08
const SENTINEL = 'ZQX-SENTINEL-7731';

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

const summary = () => [{ id: 'igym', name: 'Gym', about: 'Sets and sessions', tables: [
  { slot: 'sets', table: 'sets_igym', access: 'delete', rows: 30, columns: ['exercise:choice(Squat|Bench)', 'reps:number', 'note:text'] },
], tools: ['igym__count_sets'], toolsOff: false, ownKeyTools: 4 }];
const tools = () => [
  { name: 'onebase__list_tools', op: 'list_tools', description: 'Load tools.', input_schema: { type: 'object', properties: { interface: { type: 'string', enum: ['igym'] } }, required: ['interface'], additionalProperties: false } },
  { name: 'onebase__needs_own_key', op: 'needs_own_key', description: 'Own key needed.', input_schema: { type: 'object', properties: { want: { type: 'string', enum: ['read_rows', 'change'] } }, required: ['want'], additionalProperties: false } },
  { name: 'igym__count_sets', op: 'aggregate', description: 'How many sets there are', input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false } },
];
const body = (o = {}) => ({ kind: 'chat', system: FREE_CHAT_SYSTEM, model: CHAT_MODEL, effort: 'low', device: 'dev-1', summary: summary(), tools: tools(), messages: [{ role: 'user', content: 'How many sets?' }], ...o });
const req = (b = body(), raw) => new Request('https://x.test/functions/v1/ai', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': '1.2.3.4' }, body: raw ?? JSON.stringify(b),
});
const call = (b) => handleAi(req(b), deps());
const err = async (res) => (await res.json()).error.code;
const toolRound = (content, { error = false, name = 'igym__count_sets' } = {}) => [
  { role: 'user', content: 'How many sets?' },
  { role: 'assistant', content: [{ type: 'tool_use', id: 'tu_1', name, input: {} }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content, ...(error ? { is_error: true } : {}) }] },
];

beforeEach(async () => {
  cfg = {
    ai_enabled: true, ai_model: 'claude-sonnet-5-5', ai_max_tokens: 16000, monthly_cap_usd: 20, daily_cap_usd: null,
    price_in_per_mtok: 2, price_out_per_mtok: 10, model_prices: { 'claude-sonnet-5-5': { in: 2, out: 10 }, [CHAT_MODEL]: HAIKU },
    device_new_per_day: 10, device_edit_per_day: 40, ip_multiplier: 3, device_month_cap_usd: 0.3,
    allowed_prompt_hashes: [await sha256Hex(BUILDER_SYSTEM), await sha256Hex(FREE_CHAT_SYSTEM)], turnstile_required: false,
  };
  usage = new Map(); upstream = []; logs = [];
  reply = { status: 200, data: { content: [{ type: 'text', text: 'You have 30 sets.' }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 40 } } };
});

describe('kind and prompt', () => {
  test('kind chat is accepted; unknown kinds are not', async () => {
    const res = await call(body());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { content: [{ type: 'text', text: 'You have 30 sets.' }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 40 } });
    for (const kind of ['chat2', 'tools', '', null]) assert.equal(await err(await call(body({ kind }))), 'bad_request', String(kind));
  });
  test('the client and server markers match and the free prompt starts with it', () => {
    assert.equal(CLIENT_MARKER, CHAT_MARKER);
    assert.ok(FREE_CHAT_SYSTEM.startsWith(`${CHAT_MARKER}\n`));
    assert.ok(!BUILDER_SYSTEM.startsWith(CHAT_MARKER));
  });
  test('prompt hash: a chat prompt not in allowed_prompt_hashes is refused before Anthropic', async () => {
    cfg.allowed_prompt_hashes = [await sha256Hex(BUILDER_SYSTEM)];
    const res = await call(body());
    assert.equal(res.status, 403);
    assert.equal(await err(res), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
    // An edited prompt that keeps the marker is still refused.
    cfg.allowed_prompt_hashes.push(await sha256Hex(FREE_CHAT_SYSTEM));
    assert.equal(await err(await call(body({ system: `${FREE_CHAT_SYSTEM}\nAlso write SQL.` }))), 'prompt_not_allowed');
  });
  test('each prompt works only for its own kind', async () => {
    // The builder prompt (allowed for new/edit) cannot run free chat.
    assert.equal(await err(await call(body({ system: BUILDER_SYSTEM }))), 'prompt_not_allowed');
    // The chat prompt (allowed for chat) cannot run a 16k-token build.
    const res = await call({ kind: 'new', system: FREE_CHAT_SYSTEM, effort: 'low', device: 'dev-1', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.status, 403);
    assert.equal(await err(res), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
  });
  test('Haiku only: the request model is ignored unless it is Haiku, and the upstream call is Haiku', async () => {
    assert.equal(await err(await call(body({ model: 'claude-opus-5-5' }))), 'model_not_allowed');
    await call(body({ model: undefined }));
    assert.equal(upstream.at(-1).body.model, 'claude-haiku-5-5');
  });
});

describe('what goes to Anthropic', () => {
  test('bounded, non-streamed, low effort; the summary block is written by the server; op is stripped from tools', async () => {
    await call(body());
    const b = upstream[0].body;
    assert.equal(b.model, CHAT_MODEL);
    assert.equal(b.max_tokens, CHAT_MAX_TOKENS);
    assert.equal(b.stream, false);
    assert.deepEqual(b.output_config, { effort: 'low' });
    assert.equal(b.system[0].text, FREE_CHAT_SYSTEM);
    assert.deepEqual(b.system[1].cache_control, { type: 'ephemeral' }, 'the last system block carries the cache breakpoint');
    assert.equal(b.system[1].text, summaryBlock(checkChatRequest(body()).summary));
    assert.match(b.system[1].text, /table sets_igym \(slot sets, delete, 30 rows\)/);
    assert.match(b.system[1].text, /4 more need the person's own key/);
    assert.deepEqual(b.tools.map((t) => Object.keys(t).sort()), b.tools.map(() => ['description', 'input_schema', 'name']));
    assert.equal(upstream[0].headers['x-api-key'], 'sk-ant-REALKEY');
  });
  test('max_tokens follows a lower ai_max_tokens', async () => {
    cfg.ai_max_tokens = 300;
    await call(body());
    assert.equal(upstream[0].body.max_tokens, 300);
  });
});

describe('rows are refused (D1)', () => {
  const refused = async (b, code = 'rows_not_allowed') => {
    const res = await call(b);
    assert.equal(res.status, 400);
    assert.equal(await err(res), code);
    assert.equal(upstream.length, 0, 'Anthropic is never called');
  };
  test('a tool result with rows', async () => {
    await refused(body({ messages: toolRound(JSON.stringify({ table: 'sets_igym', count: 2, rows: [{ id: 1, note: SENTINEL }] })) }));
  });
  test('a tool result that is not a summary shape (extra keys, strings, arrays, text)', async () => {
    for (const c of [
      JSON.stringify({ value: 3, note: SENTINEL }),
      JSON.stringify({ value: SENTINEL }),
      JSON.stringify([{ note: SENTINEL }]),
      `note: ${SENTINEL}`,
      JSON.stringify({ value: 3, table: 'sets_igym', columns: ['note'] }),
    ]) await refused(body({ messages: toolRound(c) }));
  });
  test('an error result carrying JSON or a long text', async () => {
    await refused(body({ messages: toolRound(JSON.stringify({ rows: [SENTINEL] }), { error: true }) }));
    await refused(body({ messages: toolRound(`Error: ${'x'.repeat(500)}`, { error: true }) }));
  });
  test('rows inside the summary (as a list, or as extra fields)', async () => {
    const s1 = summary(); s1[0].tables[0].rows = [{ note: SENTINEL }];
    await refused(body({ summary: s1 }));
    const s2 = summary(); s2[0].tables[0].values = [SENTINEL];
    await refused(body({ summary: s2 }));
    const s3 = summary(); s3[0].sample = [{ note: SENTINEL }];
    await refused(body({ summary: s3 }));
    const s4 = summary(); s4[0].tables[0].columns.push({ note: SENTINEL });
    await refused(body({ summary: s4 }));
  });
  test('document, image or search blocks in messages', async () => {
    await refused(body({ messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'text', data: SENTINEL } }] }] }));
  });
  test('summary-shaped results pass: aggregate, navigate, list_tools, needs_own_key, short errors', async () => {
    for (const [c, name, error] of [
      [JSON.stringify({ value: 30, table: 'sets_igym' }), 'igym__count_sets'],
      [JSON.stringify({ value: null }), 'igym__count_sets'],
      [JSON.stringify({ interface: 'igym', tools: [{ name: 'igym__count_sets', description: 'How many sets there are' }] }), 'onebase__list_tools'],
      [JSON.stringify({ shown: true }), 'onebase__needs_own_key'],
      ['The person denied this action. Do not try it again in this message.', 'igym__count_sets', true],
    ]) {
      upstream = [];
      const res = await call(body({ messages: toolRound(c, { name, error }) }));
      assert.equal(res.status, 200, c);
      assert.equal(upstream.length, 1);
    }
  });
  test('a result must fit its own tool: a list_tools shape under an aggregate call is refused', async () => {
    await refused(body({ messages: toolRound(JSON.stringify({ interface: 'igym', tools: [] })) }));
  });
});

describe('write tools are refused (D8)', () => {
  test('a tool definition with any op but the summary ops', async () => {
    assert.deepEqual(FREE_OPS, ['aggregate', 'navigate', 'list_tools', 'needs_own_key', 'build', 'edit', 'compare']);
    for (const op of ['insert', 'update', 'delete', 'query', undefined, 'write']) {
      const t = tools(); t.push({ name: 'igym__add_set', op, description: 'Add a set', input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false } });
      const res = await call(body({ tools: t }));
      assert.equal(res.status, 400, String(op));
      assert.equal(await err(res), 'tool_not_allowed');
    }
    assert.equal(upstream.length, 0);
  });
  test('the builder hand-off tools are refused', async () => {
    const t = tools(); t.push({ name: 'onebase__build_interface', op: 'list_tools', description: 'Build', input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false } });
    assert.equal(await err(await call(body({ tools: t }))), 'tool_not_allowed');
  });
  test('raw JSON Schema beyond the pinned subset is refused', async () => {
    const t = tools(); t[2].input_schema.properties.x = { type: 'string', pattern: '.*' };
    assert.equal(await err(await call(body({ tools: t }))), 'bad_request');
  });
  test('the reply keeps only text and calls to offered tools', () => {
    const out = filterReply({ content: [
      { type: 'thinking', thinking: 'secret plan' },
      { type: 'text', text: 'Counting.' },
      { type: 'tool_use', id: 't1', name: 'igym__delete_sets', input: { exercise: 'Bench' } },
      { type: 'tool_use', id: 't2', name: 'igym__count_sets', input: {} },
      { type: 'server_tool_use', id: 't3', name: 'web_search', input: {} },
    ], stop_reason: 'tool_use', usage: { input_tokens: 5, cache_read_input_tokens: 5, output_tokens: 2 } }, tools());
    assert.deepEqual(out.content, [{ type: 'text', text: 'Counting.' }, { type: 'tool_use', id: 't2', name: 'igym__count_sets', input: {} }]);
    assert.equal(out.stop_reason, 'tool_use');
    assert.deepEqual(out.usage, { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 5 });
    const only = filterReply({ content: [{ type: 'tool_use', id: 't1', name: 'igym__delete_sets', input: {} }], stop_reason: 'tool_use' }, tools());
    assert.deepEqual(only.content, []);
    assert.equal(only.stop_reason, 'end_turn', 'no offered tool call left, so the loop ends');
  });
  test('end to end: an upstream call to a write tool never reaches the app', async () => {
    reply.data = { content: [{ type: 'tool_use', id: 't1', name: 'igym__delete_sets', input: {} }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 3 } };
    const out = await (await call(body())).json();
    assert.deepEqual(out.content, []);
    assert.equal(out.stop_reason, 'end_turn');
  });
});

describe('sizes and steps', () => {
  test('body over 64 KB is refused', async () => {
    const big = body({ messages: [{ role: 'user', content: 'x'.repeat(1900) }] });
    big.summary = Array.from({ length: 40 }, (_, i) => ({ ...summary()[0], id: `i${i}`, about: 'a'.repeat(120), tables: Array.from({ length: 12 }, () => ({ ...summary()[0].tables[0], columns: Array.from({ length: 30 }, () => 'c'.repeat(150)) })) }));
    assert.ok(JSON.stringify(big).length > CHAT_MAX_BODY);
    const res = await call(big);
    assert.equal(res.status, 413);
  });
  test('typed text over 2000 characters, too many messages, or too many tools are refused', async () => {
    assert.equal(await err(await call(body({ messages: [{ role: 'user', content: 'x'.repeat(2001) }] }))), 'bad_request');
    const many = []; for (let i = 0; i < 25; i++) many.push({ role: i % 2 ? 'assistant' : 'user', content: 'hi' });
    assert.equal(await err(await call(body({ messages: many }))), 'bad_request');
    const t = Array.from({ length: 25 }, (_, i) => ({ ...tools()[2], name: `igym__c${i}` }));
    assert.equal(await err(await call(body({ tools: t }))), 'bad_request');
  });
  test(`at most ${CHAT_MAX_STEPS} model requests per typed message`, async () => {
    const msgs = [{ role: 'user', content: 'How many sets?' }];
    for (let i = 0; i < CHAT_MAX_STEPS; i++) {
      msgs.push({ role: 'assistant', content: [{ type: 'tool_use', id: `tu_${i}`, name: 'igym__count_sets', input: {} }] });
      msgs.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: `tu_${i}`, content: '{"value":1}' }] });
    }
    const res = await call(body({ messages: msgs }));
    assert.equal(res.status, 429);
    assert.equal(await err(res), 'step_cap');
    assert.equal(upstream.length, 0);
    assert.equal(usage.size, 0, 'nothing counted');
    const ok = await call(body({ messages: msgs.slice(0, -2) }));
    assert.equal(ok.status, 200);
  });
  test('a tool result without its tool call is refused', async () => {
    const m = toolRound('{"value":1}'); m[2].content[0].tool_use_id = 'other';
    assert.equal(await err(await call(body({ messages: m }))), 'bad_request');
  });
});

describe('cap and ledger (same as builds)', () => {
  const dev = async () => usage.get(`${DAY}|device|${await saltedHash('dev-1', 'salt')}`);
  test('one typed message counts once; its tool steps are costed but not counted again; cost uses the Haiku price', async () => {
    await call(body());
    reply.data.usage = { input_tokens: 2500, output_tokens: 20 };
    await call(body({ messages: toolRound('{"value":30,"table":"sets_igym"}') }));
    const d = await dev();
    const ip = usage.get(`${DAY}|ip|${await saltedHash('1.2.3.4', 'salt')}`);
    const g = usage.get(`${DAY}|global|global`);
    const cost = (2000 * HAIKU.in + 40 * HAIKU.out) / 1e6 + (2500 * HAIKU.in + 20 * HAIKU.out) / 1e6;
    for (const r of [d, ip, g]) {
      assert.equal(r.chat_count, 1); assert.equal(r.new_count, 0); assert.equal(r.edit_count, 0);
      assert.equal(r.input_tokens, 4500); assert.equal(r.output_tokens, 60);
      assert.ok(Math.abs(r.cost_usd - cost) < 1e-12);
    }
    const line = logs.find((l) => l.kind === 'chat' && l.status === 200);
    assert.equal(line.model, 'claude-haiku-5-5');
    assert.ok(!JSON.stringify(logs).includes('How many sets'), 'prompts are never logged');
  });
  test('Haiku pricing lookup: no model_prices entry means model_not_allowed, before anything is counted', async () => {
    delete cfg.model_prices[CHAT_MODEL];
    const res = await call(body());
    assert.equal(res.status, 400);
    assert.equal(await err(res), 'model_not_allowed');
    assert.equal(usage.size, 0);
    assert.equal(upstream.length, 0);
    cfg.model_prices[CHAT_MODEL] = { in: 0, out: 0.5 };
    assert.equal(await err(await call(body())), 'model_not_allowed');
  });
  test('the per-device monthly cap stops chat with device_cap (shared with builds)', async () => {
    usage.set(`${DAY}|device|${await saltedHash('dev-1', 'salt')}`, { day: DAY, scope: 'device', subject: await saltedHash('dev-1', 'salt'), new_count: 5, edit_count: 0, chat_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0.3 });
    const res = await call(body());
    assert.equal(res.status, 429);
    assert.equal(await err(res), 'device_cap');
    assert.equal(upstream.length, 0);
  });
  test('global budget, kill switch and cap 0 apply to chat too', async () => {
    usage.set(`${DAY}|global|global`, { day: DAY, scope: 'global', subject: 'global', new_count: 0, edit_count: 0, chat_count: 0, input_tokens: 0, output_tokens: 0, cost_usd: 20 });
    assert.equal(await err(await call(body())), 'over_budget');
    usage.clear();
    cfg.ai_enabled = false;
    assert.equal(await err(await call(body())), 'paused');
    cfg.ai_enabled = true; cfg.monthly_cap_usd = 0;
    assert.equal(await err(await call(body())), 'paused');
    assert.equal(upstream.length, 0);
  });
  test(`${CHAT_PER_DAY} typed messages per device per day, then rate_limited (and the count is refunded)`, async () => {
    for (let i = 0; i < CHAT_PER_DAY; i++) assert.equal((await call(body())).status, 200);
    const res = await call(body());
    assert.equal(res.status, 429);
    assert.equal(await err(res), 'rate_limited');
    assert.equal((await dev()).chat_count, CHAT_PER_DAY);
    // A tool step of a message already counted still goes through.
    assert.equal((await call(body({ messages: toolRound('{"value":1}') }))).status, 200);
  });
  test('upstream failure refunds the count, records no cost, and never forwards the upstream body', async () => {
    reply.status = 500;
    const res = await call(body());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(!text.includes('ACCOUNT-SECRET'));
    const d = await dev();
    assert.equal(d.chat_count, 0);
    assert.equal(d.cost_usd, 0);
  });
  test('builds still count new and edit as before (chat stays 0)', async () => {
    await call({ kind: 'edit', system: BUILDER_SYSTEM, effort: 'low', device: 'dev-1', messages: [{ role: 'user', content: 'hi' }] });
    const d = await dev();
    assert.equal(d.edit_count, 1);
    assert.equal(d.chat_count, 0);
  });
});

describe('migration and function wiring', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261208_free_chat.sql', import.meta.url), 'utf8');
  test('the migration adds the Haiku price (0.10 in, 0.50 out per MTok) and nothing else in ops_config', () => {
    assert.match(sql, /'\{"claude-haiku-5-5":\{"in":0\.1,"out":0\.5\}\}'::jsonb/);
    const opsUpdates = sql.match(/update public\.ops_config[\s\S]*?;/g) || [];
    assert.equal(opsUpdates.length, 1);
    assert.doesNotMatch(opsUpdates[0], /cap|allowed_prompt_hashes|ai_enabled|turnstile|per_day/);
    assert.doesNotMatch(sql, /alter table public\.ops_config/);
  });
  test('the migration adds chat_count and p_chat to bump_usage', () => {
    assert.match(sql, /add column if not exists chat_count int not null default 0/);
    assert.match(sql, /p_chat int default 0/);
    assert.match(sql, /chat_count = u\.chat_count \+ excluded\.chat_count/);
  });
  test('index.ts sends p_chat only when non-zero, so builds work before the migration', () => {
    const ts = readFileSync(new URL('../../supabase/functions/ai/index.ts', import.meta.url), 'utf8');
    assert.match(ts, /\.\.\.\(a\.chat \? \{ p_chat: a\.chat \} : \{\}\)/);
  });
});

// ---------- 0.12: hand-off ops and compare on the free tier ----------
import { checkTools, checkToolResult, checkSummary, HANDOFF_STATUS } from '../../supabase/functions/_shared/chat.js';
import { freeBuiltinTools, freeCompareTool, fitCompareForFree, freeSummary, COMPARE_DESCRIPTION } from '../../js/free-chat.js';

const aSide = { interface: 'a1', slot: 'nights', date: 'day', value: 'hours', agg: 'avg' };
const bSide = { interface: 'b1', slot: 'sessions', date: 'at', value: 'volume', agg: 'sum' };
const compareOut = (n = 3) => ({
  ok: true, a: aSide, b: bSide, bucket: 'day', lag: 0, window: { from: '2026-11-01', to_before: '2026-12-01' }, pairs: n, r: 0.62, strength: 'strong', direction: 'positive',
  b_mean_when_a_high: 120.5, b_mean_when_a_low: 80, caveats: ['Few days of data.'],
  series: Array.from({ length: n }, (_, i) => ({ bucket: `2026-11-${String(i % 28 + 1).padStart(2, '0')}`, a: 7.5, b: 800.25 })),
});
const refused = (fn) => assert.throws(fn, (e) => ['rows_not_allowed', 'bad_request', 'tool_not_allowed'].includes(e.code));

describe('hand-off and compare ops (free tier)', () => {
  test('the free built-in tools pass the server tool check, compare description is short', () => {
    const tools = freeBuiltinTools(['a1', 'b1']);
    assert.deepEqual(checkTools(tools).map((t) => t.op).sort(), ['build', 'compare', 'edit', 'list_tools', 'needs_own_key']);
    assert.ok(COMPARE_DESCRIPTION.length <= 240);
    assert.ok(JSON.stringify(freeCompareTool().input_schema).length <= 2048);
  });
  test('hand-off and compare ops are allowed only under their own built-in names', () => {
    const t = (name, op) => [{ name, description: 'x', input_schema: { type: 'object', properties: {} }, op }];
    for (const [name, op] of [['onebase__build_interface', 'build'], ['onebase__edit_interface', 'edit'], ['onebase__compare', 'compare']]) assert.equal(checkTools(t(name, op)).length, 1);
    refused(() => checkTools(t('sneaky', 'build')));
    refused(() => checkTools(t('sneaky', 'compare')));
    refused(() => checkTools(t('onebase__compare', 'aggregate')));
    refused(() => checkTools(t('onebase__build_interface', 'edit')));
  });
  test('rows tools are still refused on the free tier', () => {
    for (const op of ['rows', 'recent', 'add', 'update', 'delete', 'write']) refused(() => checkTools([{ name: 'x', description: 'x', input_schema: { type: 'object', properties: {} }, op }]));
  });
  test('hand-off results are a status word and nothing else', () => {
    for (const status of HANDOFF_STATUS) { checkToolResult(JSON.stringify({ status }), 'build'); checkToolResult(JSON.stringify({ status }), 'edit'); }
    refused(() => checkToolResult(JSON.stringify({ status: 'handed_off', request: 'secret' }), 'build'));
    refused(() => checkToolResult(JSON.stringify({ status: 'rows: Alice' }), 'edit'));
    refused(() => checkToolResult(JSON.stringify({}), 'build'));
    refused(() => checkToolResult(JSON.stringify({ status: 'handed_off' }), 'aggregate'));
  });
  test('compare results: the exact aggregate shape, at the size cap, accepted; anything else refused', () => {
    checkToolResult(JSON.stringify(compareOut(0)), 'compare');
    const max = fitCompareForFree(compareOut(30));
    assert.ok(JSON.stringify(max).length <= 4000);
    checkToolResult(JSON.stringify(max), 'compare');
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), rows: [{ note: 'Alice' }] }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), caveats: ['line\nbreak'] }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), series: [{ bucket: '2026-11-01', a: 1, b: 2, note: 'x' }] }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), series: [{ bucket: 'Alice', a: 1, b: 2 }] }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), a: { ...aSide, value: 'Alice\nBob' } }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(2), r: 7 }), 'compare'));
    refused(() => checkToolResult(JSON.stringify({ ...compareOut(31), series: compareOut(31).series }), 'compare'));
    refused(() => checkToolResult(JSON.stringify(compareOut(2)), 'build'));
    refused(() => checkToolResult(JSON.stringify(compareOut(30)) + ' '.repeat(4000), 'compare'));
  });
  test('fitCompareForFree drops the oldest pairs to fit', () => {
    const big = compareOut(30);
    big.caveats = Array.from({ length: 6 }, () => 'c'.repeat(200));
    const fit = fitCompareForFree(big, 2500);
    assert.ok(JSON.stringify(fit).length <= 2500);
    assert.ok(fit.series.length < 30);
  });
  test('the on-screen flag is a boolean in the summary and shows in the summary block', () => {
    const s = freeSummary({ id: 'a1', name: 'A', tables: [], toolsOff: false }, [], { onScreen: true });
    assert.equal(s.onScreen, true);
    assert.equal(checkSummary([s])[0].onScreen, true);
    assert.match(summaryBlock([s]), /\[on screen\]/);
    assert.equal('onScreen' in freeSummary({ id: 'a1', name: 'A', tables: [], toolsOff: false }, []), false);
    assert.equal(checkSummary([{ ...s, onScreen: 'yes' }])[0].onScreen, false); // anything but true reads as false
  });
});

// 0.13.0: a chat reply carries this device's free-usage share AFTER its own cost (it is not streamed), and when it refills.
describe('chat: free usage share headers', () => {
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
