// Free agent chat on the device (0.7.2): routing (own key / free / scripted), the request the app sends, the tools
// it offers, error fallbacks, and spy tests proving no row value ever leaves on the free path. The free server is
// the real handler (supabase/functions/ai/handler.js) with a fake Anthropic behind it. No network, no spend.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { setNow } from '../../js/render.js';
import { availableTools, toolDefinition, previewTool, executeTool, interfaceSummary, splitName, refusal } from '../../js/tools.js';
import { runChat, CHAT_MODEL, HISTORY_MAX } from '../../js/chat.js';
import {
  chatPath, freeChatBody, freeChatRequest, freeBuiltinTools, freeToolDefinition, freeSummary, isFreeTool, FREE_TRANSPORT,
  FREE_CHAT_SYSTEM, FREE_ERRORS, FREE_OPS, OWN_KEY_LINE, FREE_CHAT_LINE, freeChatPromptHash,
} from '../../js/free-chat.js';
import { handleAi } from '../../supabase/functions/ai/handler.js';
import { checkChatRequest, checkTools } from '../../supabase/functions/_shared/chat.js';
import { sha256Hex } from '../../supabase/functions/_shared/http.js';
import { seedGym, SENTINEL, INJECTION } from '../fixtures/chat-tools.mjs';

const ENDPOINT = 'https://free.test/functions/v1/ai';
const ORIGIN = 'http://localhost:8765';

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  localStorage.clear();
  setNow('2026-11-20T12:00:00');
  globalThis.__obAiConfig = { endpoint: ENDPOINT };
});
afterEach(() => { setNow(null); delete globalThis.__obAiConfig; });

// What the app's free host does (js/app.js agentCall with free = true), without the DOM.
function freeHost(ifaces, { consent = async () => true } = {}) {
  const cards = []; const notes = [];
  return {
    cards, notes,
    summary: () => ifaces().map((i) => freeSummary(interfaceSummary(i), availableTools(i))),
    tools: () => [...freeBuiltinTools(ifaces().map((i) => i.id)), ...ifaces().flatMap((i) => availableTools(i).filter(isFreeTool).map((t) => freeToolDefinition(toolDefinition(t), t)))].slice(0, 24),
    async call(name, input) {
      if (name === 'onebase__needs_own_key') { notes.push(OWN_KEY_LINE); return { content: JSON.stringify({ shown: true }) }; }
      if (name === 'onebase__list_tools') {
        const i = ifaces().find((x) => x.id === input.interface);
        return { content: JSON.stringify({ interface: i.id, tools: availableTools(i).filter(isFreeTool).map((t) => ({ name: t.qualified, description: t.description })) }) };
      }
      const sp = splitName(name);
      const iface = sp && ifaces().find((i) => i.id === sp.iface);
      const tool = iface && availableTools(iface).find((t) => t.name === sp.tool);
      if (!tool) return { content: 'Unknown tool.', isError: true };
      if (!isFreeTool(tool)) { notes.push(OWN_KEY_LINE); return { content: 'Needs the person\'s own key: free chat gets summaries only.', isError: true }; }
      const pv = previewTool(iface, tool, input, { path: 'server' });
      if (pv.error) return { content: `Error: ${pv.error}`, isError: true };
      cards.push(pv);
      if (!(await consent(pv))) return { content: 'The person denied this action. Do not try it again in this message.', isError: true };
      const r = executeTool(iface, tool, pv, { path: 'server' });
      return { content: r.content, summary: r.summary };
    },
  };
}

// The real free server in front of a scripted fake Anthropic. Records what the app sent and what went upstream.
async function freeServer(script, { cfg: over = {} } = {}) {
  const sent = []; const upstream = [];
  const cfg = {
    ai_enabled: true, ai_model: 'claude-sonnet-5-5', ai_max_tokens: 16000, monthly_cap_usd: 20, daily_cap_usd: null,
    price_in_per_mtok: 2, price_out_per_mtok: 10, model_prices: { 'claude-haiku-5-5': { in: 0.1, out: 0.5 } },
    device_new_per_day: 10, device_edit_per_day: 40, ip_multiplier: 3, device_month_cap_usd: 0.3,
    allowed_prompt_hashes: [await sha256Hex(FREE_CHAT_SYSTEM)], turnstile_required: false, ...over,
  };
  const rows = new Map();
  const dbx = {
    async getConfig() { return cfg; },
    async monthCost(day, scope = 'global', subject = 'global') { return [...rows.values()].filter((r) => r.scope === scope && r.subject === subject).reduce((a, r) => a + r.cost_usd, 0); },
    async getUsage(day, scope, subject) { return rows.get(`${day}|${scope}|${subject}`) || null; },
    async bump(a) {
      const k = `${a.day}|${a.scope}|${a.subject}`;
      const r = rows.get(k) || { scope: a.scope, subject: a.subject, new_count: 0, edit_count: 0, chat_count: 0, cost_usd: 0 };
      r.new_count += a.new; r.edit_count += a.edit; r.chat_count += a.chat; r.cost_usd += a.cost; rows.set(k, r); return { ...r };
    },
  };
  const anthropic = async (url, init) => {
    const b = JSON.parse(init.body);
    upstream.push({ body: b, raw: init.body });
    const out = script[Math.min(upstream.length - 1, script.length - 1)](b);
    return new Response(JSON.stringify({ content: out.content, stop_reason: out.stop_reason || 'end_turn', usage: { input_tokens: 900, output_tokens: 20 } }), { status: 200 });
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (url !== ENDPOINT) throw new Error(`unexpected request to ${url}`);
    sent.push({ body: JSON.parse(init.body), raw: init.body });
    return handleAi(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: init.body }),
      { db: dbx, env: { ANTHROPIC_API_KEY: 'sk-ant-server', ONEBASE_HASH_SALT: 's' }, fetch: anthropic, now: () => new Date('2026-12-08T10:00:00Z'), log: () => {} });
  };
  return { sent, upstream, rows, cfg, restore: () => { globalThis.fetch = realFetch; } };
}
const say = (text) => () => ({ content: [{ type: 'text', text }] });
const use = (name, input = {}) => () => ({ content: [{ type: 'tool_use', id: `tu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const loadIfaces = () => db.query('SELECT * FROM _ob_interfaces ORDER BY position').map((r) => ({ id: r.id, spec: JSON.parse(r.spec), bindings: JSON.parse(r.bindings), source: r.source }));
const leaks = (text) => [SENTINEL, INJECTION, 'note 1 ', 'secret-'].filter((s) => text.includes(s));

describe('routing', () => {
  test('own key -> own; no key and free AI on -> free; otherwise scripted', () => {
    assert.equal(chatPath({ key: 'sk-ant-x', serverOn: true }), 'own');
    assert.equal(chatPath({ key: 'sk-ant-x', serverOn: false }), 'own');
    assert.equal(chatPath({ key: '', serverOn: true }), 'free');
    assert.equal(chatPath({ key: '', serverOn: true, down: true }), 'scripted', 'turned down this session (cap, paused, not deployed)');
    assert.equal(chatPath({ key: '', serverOn: false }), 'scripted');
  });
  test('the free transport posts to the free endpoint only, never to api.anthropic.com', async () => {
    seedGym({ n: 3 });
    const srv = await freeServer([say('You have 3 sets.')]);
    try {
      const out = await runChat({ messages: [], userText: 'How many sets?', host: freeHost(loadIfaces), transport: FREE_TRANSPORT });
      assert.equal(out.reply, 'You have 3 sets.');
      assert.equal(srv.sent.length, 1);
    } finally { srv.restore(); }
  });
  test('no endpoint (free AI off) is a fallback error, nothing sent', async () => {
    globalThis.__obAiConfig = { endpoint: '' };
    await assert.rejects(freeChatRequest({}), (e) => e.fallback === true);
  });
});

describe('the free request', () => {
  test('kind chat, Haiku, low effort, the fixed prompt, a structured summary; the server accepts it', async () => {
    const g = seedGym({ n: 5 });
    const host = freeHost(() => [g]);
    const b = freeChatBody({ summary: host.summary(), messages: [{ role: 'user', content: 'hi' }], tools: host.tools() });
    assert.equal(b.kind, 'chat');
    assert.equal(b.model, CHAT_MODEL);
    assert.equal(b.effort, 'low');
    assert.equal(b.system, FREE_CHAT_SYSTEM);
    assert.ok(b.device);
    assert.deepEqual(b.summary[0].tables.find((t) => t.slot === 'sets').rows, 5);
    assert.doesNotThrow(() => checkChatRequest(b));
    assert.equal(typeof (await freeChatPromptHash()), 'string');
  });
  test('summary tools (aggregate, navigate) plus list_tools, needs_own_key, the build and edit hand-off and compare; never a row tool', () => {
    const g = seedGym({ n: 1 });
    const defs = freeHost(() => [g]).tools();
    assert.deepEqual(FREE_OPS, ['aggregate', 'navigate']);
    assert.deepEqual(defs.map((d) => d.name).sort(), ['igym__count_sets', 'igym__open_history', 'igym__week_volume', 'onebase__build_interface', 'onebase__compare', 'onebase__edit_interface', 'onebase__list_tools', 'onebase__needs_own_key']);
    assert.ok(defs.every((d) => ['aggregate', 'navigate', 'list_tools', 'needs_own_key', 'build', 'edit', 'compare'].includes(d.op)));
    assert.doesNotThrow(() => checkTools(defs));
  });
  test('the summary names summary tools and counts the ones that need the person\'s own key', () => {
    const g = seedGym({ n: 1 });
    const s = freeSummary(interfaceSummary(g), availableTools(g));
    assert.deepEqual(s.tools.sort(), ['igym__count_sets', 'igym__open_history', 'igym__week_volume']);
    assert.equal(s.ownKeyTools, 6);
    const off = freeSummary(interfaceSummary(g, { enabled: false }), []);
    assert.deepEqual(off.tools, []); assert.equal(off.toolsOff, true);
  });
  test('history is trimmed and typed text is clipped to the server limit', () => {
    const msgs = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(i === 29 ? 1 : 2500) }));
    msgs.push({ role: 'user', content: 'y'.repeat(2500) });
    const b = freeChatBody({ summary: [], messages: msgs, tools: freeBuiltinTools([]) });
    assert.ok(b.messages.length <= HISTORY_MAX);
    assert.ok(b.messages.filter((m) => m.role === 'user').every((m) => m.content.length <= 2000));
  });
  test('copy: free chat says it sees summaries only; the own-key line says what a key adds', () => {
    assert.match(FREE_CHAT_LINE, /summaries only/);
    assert.match(FREE_CHAT_LINE, /can't read or change your rows/);
    assert.match(OWN_KEY_LINE, /^Add your own key to let the agent read or change rows\./);
  });
});

describe('spy: no row value ever leaves on the free path', () => {
  test('a summary answer with an aggregate: only names, counts and the number go out (to the server and to Anthropic)', async () => {
    seedGym({ n: 30 });
    const srv = await freeServer([use('igym__count_sets'), say('You have logged 30 sets.')]);
    try {
      const host = freeHost(loadIfaces);
      const out = await runChat({ messages: [], userText: 'How many sets have I logged?', host, transport: FREE_TRANSPORT });
      assert.equal(out.reply, 'You have logged 30 sets.');
      assert.equal(host.cards.length, 1, 'the read still asks first');
      const all = [...srv.sent, ...srv.upstream].map((x) => x.raw).join('\n');
      assert.deepEqual(leaks(all), []);
      assert.match(srv.sent[1].raw, /\{\\"value\\":30,\\"table\\":\\"sets_igym\\"\}/);
      assert.equal(srv.upstream.length, 2);
      assert.equal(srv.upstream[0].body.model, 'claude-haiku-5-5');
    } finally { srv.restore(); }
  });
  test('a row read: the model is not offered it; if called anyway it is refused with the own-key message and nothing is read', async () => {
    seedGym({ n: 30 });
    const g = loadIfaces()[0];
    const tool = availableTools(g).find((t) => t.name === 'recent_sets');
    assert.match(refusal(tool, 'server'), /own key/);
    assert.throws(() => executeTool(g, tool, { values: {} }, { path: 'server' }), /own key/);
    const host = freeHost(loadIfaces);
    const r = await host.call('igym__recent_sets', {});
    assert.equal(r.isError, true);
    assert.deepEqual(leaks(r.content), []);
    assert.deepEqual(host.notes, [OWN_KEY_LINE]);
    assert.equal(host.cards.length, 0, 'no consent card, nothing run');
  });
  test('the model asks for rows: needs_own_key shows the message; the request after it carries no rows', async () => {
    seedGym({ n: 30 });
    const srv = await freeServer([use('onebase__needs_own_key', { want: 'read_rows' }), say('Add your own key to see your sets.')]);
    try {
      const host = freeHost(loadIfaces);
      const out = await runChat({ messages: [], userText: 'Show my last sets', host, transport: FREE_TRANSPORT });
      assert.equal(out.reply, 'Add your own key to see your sets.');
      assert.deepEqual(host.notes, [OWN_KEY_LINE]);
      assert.deepEqual(leaks([...srv.sent, ...srv.upstream].map((x) => x.raw).join('\n')), []);
    } finally { srv.restore(); }
  });
  test('a write: the model is not offered it; if the reply names one the server drops it, and the host refuses it', async () => {
    seedGym({ n: 3 });
    const srv = await freeServer([use('igym__delete_sets', { exercise: 'Bench' })]);
    try {
      const host = freeHost(loadIfaces);
      const out = await runChat({ messages: [], userText: 'Delete my bench sets', host, transport: FREE_TRANSPORT });
      assert.equal(out.steps, 1, 'the call never reached the app, so the loop ended');
      assert.equal(db.rowCount('sets_igym'), 3, 'nothing deleted');
      const r = await host.call('igym__delete_sets', { exercise: 'Bench' });
      assert.equal(r.isError, true);
      assert.equal(db.rowCount('sets_igym'), 3);
      assert.deepEqual(host.notes, [OWN_KEY_LINE]);
    } finally { srv.restore(); }
  });
  test('even a tampered host that sends rows is refused by the server before Anthropic', async () => {
    seedGym({ n: 3 });
    const srv = await freeServer([use('igym__count_sets'), say('x')]);
    try {
      const host = freeHost(loadIfaces);
      host.call = async () => ({ content: JSON.stringify({ rows: [{ note: SENTINEL }] }) });
      await assert.rejects(runChat({ messages: [], userText: 'How many?', host, transport: FREE_TRANSPORT }), (e) => e.code === 'rows_not_allowed' && e.fallback === true);
      assert.equal(srv.upstream.length, 1, 'only the first step reached Anthropic');
      assert.deepEqual(leaks(srv.upstream.map((x) => x.raw).join('\n')), []);
    } finally { srv.restore(); }
  });
});

describe('errors and fallback', () => {
  test('cap, budget, paused and not-deployed codes fall back to scripted replies; others are retryable errors', () => {
    for (const c of ['device_cap', 'rate_limited', 'over_budget', 'paused', 'prompt_not_allowed', 'model_not_allowed', 'bad_request', 'tool_not_allowed']) assert.equal(FREE_ERRORS[c].fallback, true, c);
    assert.equal(FREE_ERRORS.step_cap.fallback, false);
    assert.match(FREE_ERRORS.device_cap.text, /used up\. Add your own key/);
  });
  test('device cap from the real server: fallback error with the cap message', async () => {
    seedGym({ n: 3 });
    const srv = await freeServer([say('x')], { cfg: { device_month_cap_usd: 0.000001 } });
    try {
      const host = freeHost(loadIfaces);
      await runChat({ messages: [], userText: 'hi', host, transport: FREE_TRANSPORT });
      await assert.rejects(runChat({ messages: [], userText: 'hi', host, transport: FREE_TRANSPORT }), (e) => e.code === 'device_cap' && e.fallback && /used up/.test(e.message));
    } finally { srv.restore(); }
  });
  test('an older server without kind chat (400 Invalid kind) falls back', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'bad_request', message: 'Invalid kind.' } }), { status: 400 });
    try { await assert.rejects(freeChatRequest({ kind: 'chat' }), (e) => e.fallback === true && e.code === 'bad_request'); } finally { globalThis.fetch = realFetch; }
  });
  test('a network failure is a retryable error (no fallback)', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    try { await assert.rejects(freeChatRequest({ kind: 'chat' }), (e) => e.fallback === false && /Couldn't reach free AI/.test(e.message)); } finally { globalThis.fetch = realFetch; }
  });
});
