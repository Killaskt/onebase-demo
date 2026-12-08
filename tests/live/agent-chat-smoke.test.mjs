// Opt-in live smoke test for the agent chat: ONE real request through the own-key chat path (runChat), where the model
// should call one interface tool. The tool runs locally against a fake database; no second request is made.
// Skipped unless ANTHROPIC_API_KEY is set. Never run it in CI or in a loop.
// Hard limits (do not raise): at most 1 request, max_tokens capped at 150, effort low.
// The key is never printed; only status, the tool picked and token usage are reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { runChat, CHAT_MODEL } from '../../js/chat.js';
import { seedGym, testHost } from '../fixtures/chat-tools.mjs';

const MAX_CALLS = 1;
const MAX_TOKENS = 150;
const KEY = process.env.ANTHROPIC_API_KEY;

test('live: one chat request with one tool call', { skip: !KEY && 'ANTHROPIC_API_KEY not set', timeout: 130_000 }, async (t) => {
  assert.ok(!process.env.CI, 'the live test must not run in CI');
  globalThis.indexedDB = new IDBFactory(); db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  const g = seedGym({ n: 3 });
  const realFetch = globalThis.fetch;
  let calls = 0; let status = null; let model = null;
  globalThis.fetch = async (url, init) => {
    calls += 1;
    if (calls > MAX_CALLS) throw new Error(`live test call cap (${MAX_CALLS}) reached; refusing another request`);
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const body = JSON.parse(init.body);
    model = body.model;
    body.max_tokens = Math.min(body.max_tokens, MAX_TOKENS);
    body.output_config = { ...(body.output_config || {}), effort: 'low' };
    const res = await realFetch(url, { ...init, body: JSON.stringify(body) });
    status = res.status;
    if (!res.ok) t.diagnostic(`error body: ${(await res.clone().text()).slice(0, 300)}`);
    return res;
  };
  const host = testHost(() => [g]);
  try {
    const out = await runChat({ messages: [], userText: 'How many sets have I logged? Use the tool.', host, key: KEY, maxSteps: 1 });
    const u = out.usage[0] || {};
    const tool = out.messages[1].content.find((b) => b.type === 'tool_use');
    t.diagnostic(`HTTP ${status}; model ${model}; tool ${tool ? tool.name : '(none)'}; stopped ${out.stopped}`);
    t.diagnostic(`usage: input_tokens=${u.input_tokens ?? '?'} output_tokens=${u.output_tokens ?? '?'} cache_read=${u.cache_read_input_tokens ?? 0}`);
    t.diagnostic(`tool result: ${out.messages[2]?.content?.[0]?.content ?? '(none)'}`);
    assert.equal(status, 200);
    assert.equal(model, CHAT_MODEL);
    assert.ok(tool, 'the model called a tool');
    assert.match(tool.name, /^igym__/);
  } finally { globalThis.fetch = realFetch; }
  assert.equal(calls, 1);
});
