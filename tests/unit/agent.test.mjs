// agent.js with fetch mocked: key cleaning, request shape, reply parsing, error mapping.
// No network: every test replaces globalThis.fetch.
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getKey, setKey, askModel, getModel, setModel, MODELS, FREE_MODELS, FREE_FALLBACK, freeModelFor, modelLabel, PROMPT_BUDGET } from '../../js/agent.js';
import { validateSpec } from '../../js/spec.js';
import { lintSpec } from '../../js/lint.js';
import { trainingLog } from '../../js/seed.js';

const KEY_STORE = 'onebase.apiKey';
const FAKE = 'sk-ant-test-0000';
const realFetch = globalThis.fetch;
let calls;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const textReply = (text, extra = {}) => json({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text }], ...extra });
function mockFetch(...responses) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = responses[Math.min(calls.length, responses.length) - 1];
    return typeof r === 'function' ? r(url, init) : r.clone();
  };
}
const ask = (text = 'Track my car mileage for work trips', extra = {}) =>
  askModel({ chat: [{ role: 'user', text }], schema: [{ table: 'games', columns: [{ name: 'score', kind: 'number' }] }], ...extra });

const SPEC = {
  name: 'Mileage', needs: [{ slot: 'trips', access: 'write', columns: [{ key: 'date', kind: 'date' }, { key: 'miles', kind: 'number' }] }],
  // 0.18.0: a list with edit, so the spec meets the requirement checks (every stored row can be seen and fixed).
  blocks: [{ type: 'form', slot: 'trips', fields: [{ col: 'miles' }] }, { type: 'list', slot: 'trips', cols: { title: 'miles' }, sort: { col: 'date', dir: 'desc' }, edit: true }],
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const fenced = (spec, pre = 'Here you go.') => `${pre}\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;

beforeEach(() => { calls = []; localStorage.clear(); setKey(FAKE); });
afterEach(() => { globalThis.fetch = realFetch; });

describe('API key cleaning', () => {
  test('setKey strips spaces, line breaks and invisible characters', () => {
    setKey('  sk-ant-\u200Babc\u200C\u200D\u2060\uFEFF-1\u00A02\n\t ');
    assert.equal(localStorage.getItem(KEY_STORE), 'sk-ant-abc-12');
    assert.equal(getKey(), 'sk-ant-abc-12');
  });
  test('getKey cleans a dirty key saved by an older version', () => {
    localStorage.setItem(KEY_STORE, '\u200Bsk-ant-old \n');
    assert.equal(getKey(), 'sk-ant-old');
  });
  test('an empty or whitespace-only key removes the stored key', () => {
    setKey(' \u200B ');
    assert.equal(localStorage.getItem(KEY_STORE), null);
    assert.equal(getKey(), '');
  });
  test('a key with non-Latin-1 characters is rejected before any request', async () => {
    localStorage.setItem(KEY_STORE, 'sk-ant-abc\u2014def'); // em dash from a copy/paste
    mockFetch(textReply('unused'));
    await assert.rejects(ask(), /characters that can't be sent/);
    assert.equal(calls.length, 0);
  });
  test('a key with other non-ASCII characters is rejected too', async () => {
    localStorage.setItem(KEY_STORE, 'sk-ant-é');
    mockFetch(textReply('unused'));
    await assert.rejects(ask(), /characters that can't be sent/);
    assert.equal(calls.length, 0);
  });
});

describe('model pick', () => {
  afterEach(() => { localStorage.removeItem('onebase.model'); });
  test('defaults to Sonnet, switches for the next message, ignores unknown ids', async () => {
    assert.equal(getModel(), 'claude-sonnet-5-5');
    assert.deepEqual(MODELS.map((m) => m.id).sort(), ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5']);
    setModel('claude-opus-5-5');
    assert.equal(getModel(), 'claude-opus-5-5');
    setModel('gpt-whatever');
    assert.equal(getModel(), 'claude-opus-5-5');
    localStorage.setItem('onebase.model', 'tampered');
    assert.equal(getModel(), 'claude-sonnet-5-5');
    setModel('claude-haiku-5-5');
    mockFetch(textReply('Sure.'));
    await askModel({ chat: [{ role: 'user', text: 'hi' }], schema: [], currentSpec: SPEC });
    assert.equal(calls[0].body.model, 'claude-haiku-5-5');
  });
});

describe('request shape', () => {
  test('posts to the Messages API with browser-access headers and only schema plus chat', async () => {
    mockFetch(textReply('Sure.'));
    await askModel({
      chat: [{ role: 'agent', text: 'greeting' }, { role: 'user', text: 'first' }, { role: 'user', text: 'second' }],
      schema: [{ table: 'games', columns: [{ name: 'score', kind: 'number' }] }],
      currentSpec: SPEC,
    });
    assert.equal(calls.length, 1);
    const { url, init, body } = calls[0];
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['x-api-key'], FAKE);
    assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.ok(init.headers['anthropic-version']);
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(body.model, 'claude-sonnet-5-5', 'Sonnet is the default pick');
    assert.deepEqual(body.output_config, { effort: 'low' }, 'edits run at low effort');
    assert.equal(body.messages.length, 1, 'leading agent turn dropped, consecutive user turns merged');
    assert.equal(body.messages[0].role, 'user');
    assert.match(body.messages[0].content, /"table":"games"/);
    assert.match(body.messages[0].content, /current spec/);
    assert.match(body.messages[0].content, /first\n\nsecond$/);
  });
});

describe('system prompt', () => {
  test('teaches screens, buttons and form then, and the app-developer rules', async () => {
    mockFetch(textReply('Sure.'));
    await ask();
    const sys = calls[0].body.system;
    for (const word of ['"screens"', '"button"', '"then"', 'reachable', 'primary', 'Training Log', 'sessions', '<brief>', 'datetime', '"flow"', '"scope"', '"open"']) assert.ok(sys.includes(word), word);
    assert.doesNotMatch(sys, /single screen only/);
  });
  test('teaches tabs, where, range, filter and edit, and what to steer toward', async () => {
    mockFetch(textReply('Sure.'));
    await ask();
    const sys = calls[0].body.system;
    for (const word of ['"tabs"', '"where"', '"range"', '"filter"', '"edit"', '"periods"', '"last30"', '"gte"', '<gaps>']) assert.ok(sys.includes(word), word);
    // 0.18.0 stage 3: requirement 4 (never lost) says when tabs are needed: two or more places besides home.
    assert.match(sys, /with two or more places besides home there are tabs/);
    // 0.17.0 (Toolkit v2 PR D): the old fixed 21,500 cap became the explicit budget, at most 25% over the 0.16 prompt.
    assert.ok(sys.length <= PROMPT_BUDGET.system, `system prompt is ${sys.length} chars`);
    assert.doesNotMatch(sys, /tab bars? (is|are) not|cannot (filter|edit)/i);
  });
  test('teaches the 1a and 1b card vocabulary and the session design rule', async () => {
    mockFetch(textReply('Sure.'));
    await ask();
    const sys = calls[0].body.system;
    for (const word of ['"collection"', '"card"', '"line"', '"toggle"', '"stepper"', '"action"', '"boolean"', '"delete"', '$row', '$parent', '$open', '$now', '$last', '$group', '"groupBy"', '"groupTemplate"', '"when"', 'child', 'two refs']) assert.ok(sys.includes(word), word);
    // 0.18.0 stage 3: minVersion is no longer taught; the builder adds it before validating (addMinVersion), so it never costs a repair.
    assert.doesNotMatch(sys, /"minVersion"/);
    assert.match(sys, /hidden by when once finished/);
    assert.match(sys, /No flat list plus form where cards fit/);
    assert.match(sys, /what is stopping it/);
    assert.doesNotMatch(sys, /Things with parts get parent and child slots\.\s*Never say/);
  });
  // 0.17.0: the worked examples moved out of SYSTEM into the new-build request (picked per request, js/examples.js).
  test('its worked examples (in a new-build request) are valid specs', async () => {
    mockFetch(textReply('Sure.'));
    await ask('workout tracker');
    assert.ok(!/```json\n\{/.test(calls[0].body.system), 'SYSTEM carries no example spec');
    const blocks = [...calls[0].body.messages.at(-1).content.matchAll(/```json\n([\s\S]*?)\n```/g)];
    assert.ok(blocks.length >= 1);
    for (const m of blocks) assert.deepEqual(validateSpec(JSON.parse(m[1])), []);
  });
});

describe('system prompt example', () => {
  test('a workout request is shown the card-style Training Log (answer-first home), and it lints clean', async () => {
    mockFetch(textReply('Sure.'));
    await ask('workout tracker');
    const m = /```json\n([\s\S]*?)\n```/.exec(calls[0].body.messages.at(-1).content);
    const spec = JSON.parse(m[1]);
    assert.deepEqual(lintSpec(spec, { build: true }), []);
    assert.deepEqual(spec.needs, JSON.parse(JSON.stringify(trainingLog.needs)));
    assert.deepEqual(spec.screens.find((s) => s.id === 'active'), JSON.parse(JSON.stringify(trainingLog.screens.find((s) => s.id === 'active'))));
    assert.equal(spec.minVersion, '0.17.0');
    assert.deepEqual(spec.needs.map((n) => n.slot), ['workouts', 'exercises', 'sets']);
  });
});

describe('new interfaces: brief, recipes, effort, lint repair', () => {
  const GOOD = { // validates and lints clean
    name: 'Mileage', needs: [{ slot: 'trips', access: 'write', columns: [{ key: 'date', kind: 'date' }, { key: 'miles', kind: 'number' }] }],
    screens: [
      { id: 'home', title: 'Home', blocks: [{ type: 'button', label: 'Add', to: 'add', style: 'primary' }, { type: 'stats', slot: 'trips', items: [{ label: 'Trips', agg: 'count' }, { label: 'Miles', agg: 'sum', col: 'miles' }] }] },
      { id: 'add', title: 'Add', blocks: [{ type: 'form', slot: 'trips', then: 'back', fields: [{ col: 'date' }, { col: 'miles' }] }] },
      { id: 'all', title: 'All', blocks: [{ type: 'filter', slot: 'trips', col: 'date', periods: ['month', 'all'] }, { type: 'list', slot: 'trips', rule: true, edit: true, cols: { title: 'date', value: 'miles' }, sort: { col: 'date', dir: 'desc' }, limit: 50 }] },
      { id: 'prog', title: 'Progress', blocks: [{ type: 'chart', slot: 'trips', kind: 'line', x: 'date', y: 'miles' }] },
    ],
    tabs: [{ screen: 'home', label: 'Home', icon: '🏠' }, { screen: 'all', label: 'All', icon: '🕘' }, { screen: 'prog', label: 'Progress', icon: '📈' }],
  };
  test('a new interface runs at medium effort and gets the checklist and matching recipe in the last user message', async () => {
    mockFetch(textReply('Sure.'));
    await ask('workout tracker');
    assert.deepEqual(calls[0].body.output_config, { effort: 'medium' });
    const last = calls[0].body.messages.at(-1).content;
    assert.match(last, /Checklist for any app/);
    assert.match(last, /Domain notes: Workouts and strength training/);
    assert.match(last, /User message:\nworkout tracker$/);
    assert.ok(!/"rows"/.test(last));
  });
  test('an edit runs at low effort and gets no recipes', async () => {
    mockFetch(textReply('Sure.'));
    await ask('make it blue', { currentSpec: SPEC });
    assert.deepEqual(calls[0].body.output_config, { effort: 'low' });
    assert.ok(!/Domain notes|Checklist for any app/.test(calls[0].body.messages.at(-1).content));
  });
  test('the brief is stripped from the reply and returned separately', async () => {
    mockFetch(textReply(`<brief>for lifters; sessions and sets</brief>\n${fenced(GOOD, 'Built it. I assumed X.')}`));
    const out = await ask('workout tracker');
    assert.equal(out.reply, 'Built it. I assumed X.');
    assert.equal(out.brief, 'for lifters; sessions and sets');
    assert.deepEqual(out.spec, GOOD);
    assert.equal(calls.length, 1, 'clean spec needs no repair');
  });
  test('a brief sent on an edit is stripped too', async () => {
    mockFetch(textReply(`<brief>x</brief>Done.\n${fenced(GOOD, '')}`));
    const out = await ask('change it', { currentSpec: SPEC });
    assert.equal(out.reply, 'Done.');
  });
  test('a lint problem triggers the one repair call and the fixed spec is used', async () => {
    const flat = clone(GOOD);
    flat.screens[0].blocks[0].style = 'link';
    assert.ok(lintSpec(flat).length);
    mockFetch(textReply(fenced(flat, 'First.')), textReply(fenced(GOOD, 'Better.')));
    const out = await ask('track my miles');
    assert.equal(calls.length, 2);
    const last = calls[1].body.messages.at(-1).content;
    assert.match(last, /Quality problems to fix/);
    assert.match(last, /no primary button/);
    assert.deepEqual(out.spec, GOOD);
    assert.equal(out.reply, 'Better.');
  });
  test('if only lint problems remain after the repair the spec is still accepted', async () => {
    const flat = clone(GOOD);
    flat.screens[0].blocks[0].style = 'link';
    mockFetch(textReply(fenced(flat, 'Flat.')));
    const out = await ask('track my miles');
    assert.equal(calls.length, 2);
    assert.deepEqual(out.spec, flat);
  });
  test('a repair that breaks the spec falls back to the first spec that only had lint problems', async () => {
    const flat = clone(GOOD);
    flat.screens[0].blocks[0].style = 'link';
    mockFetch(textReply(fenced(flat, 'Flat.')), textReply('no json\n```json\n{bad\n```'));
    const out = await ask('track my miles');
    assert.deepEqual(out.spec, flat);
  });
});

describe('response parsing', () => {
  test('a question-only answer returns the text and no spec', async () => {
    mockFetch(textReply('You have one table.'));
    assert.deepEqual(await ask('What tables do I have?'), { reply: 'You have one table.', spec: null, gaps: [] });
  });
  test('a fenced JSON spec is extracted and the fence removed from the reply', async () => {
    mockFetch(textReply(fenced(SPEC, 'Built Mileage.')));
    const out = await ask();
    assert.equal(out.reply, 'Built Mileage.');
    assert.deepEqual(out.spec, SPEC);
    assert.equal(calls.length, 1);
  });
  test('a spec with no prose gets a default reply', async () => {
    mockFetch(textReply(fenced(SPEC, '')));
    assert.equal((await ask()).reply, 'Here is Mileage.');
  });
  test('an invalid spec gets one repair attempt that shows the validator errors', async () => {
    const bad = { ...SPEC, blocks: [{ type: 'map', slot: 'trips' }] };
    mockFetch(textReply(fenced(bad)), textReply(fenced(SPEC, 'Fixed.')));
    const out = await ask();
    assert.equal(calls.length, 2);
    const last = calls[1].body.messages.at(-1);
    assert.equal(last.role, 'user');
    assert.match(last.content, /rejected by the validator/);
    assert.match(last.content, /type must be one of/);
    assert.deepEqual(out, { reply: 'Fixed.', spec: SPEC, gaps: [] });
  });
  test('broken JSON on every try gives up after the first answer and two repairs, with a readable message and no spec', async () => {
    mockFetch(textReply('Oops\n```json\n{not json\n```'));
    const out = await ask();
    assert.equal(calls.length, 3, 'one build and at most 2 repair passes (0.18.0)');
    assert.equal(out.spec, null);
    assert.match(out.reply, /couldn't produce a valid interface for that \(The JSON did not parse/);
  });
  test('a refusal is reported', async () => {
    mockFetch(json({ stop_reason: 'refusal', content: [] }));
    await assert.rejects(ask(), /The model declined that request\./);
  });
  test('a 200 that is not JSON is reported', async () => {
    mockFetch(new Response('<html>proxy</html>', { status: 200 }));
    await assert.rejects(ask(), /Claude sent a reply OneBase couldn't read\. Try again\./);
  });
});

describe('error mapping', () => {
  test('401 says the key was rejected and includes the API detail', async () => {
    mockFetch(json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401));
    await assert.rejects(ask(), { message: 'Claude rejected the API key (401: invalid x-api-key). Check it in the key settings.' });
  });
  test('401 without a body still maps', async () => {
    mockFetch(new Response('', { status: 401 }));
    await assert.rejects(ask(), { message: 'Claude rejected the API key (401). Check it in the key settings.' });
  });
  test('429 is rate limited', async () => {
    mockFetch(json({ error: { message: 'slow down' } }, 429));
    await assert.rejects(ask(), /^Error: Rate limited\. Wait a moment and try again\.$/);
  });
  for (const status of [400, 404, 500, 529]) {
    test(`${status} shows the status and detail`, async () => {
      mockFetch(json({ error: { message: `detail ${status}` } }, status));
      await assert.rejects(ask(), { message: `Claude returned an error (${status}). detail ${status}` });
    });
  }
  test('a network TypeError says Claude could not be reached', async () => {
    mockFetch(() => { throw new TypeError('Failed to fetch'); });
    await assert.rejects(ask(), (e) => e.message.startsWith("Couldn't reach Claude: Failed to fetch. Check your connection"));
  });
  test('a header TypeError points at the key', async () => {
    mockFetch(() => { throw new TypeError("Failed to execute 'fetch': String contains non ISO-8859-1 code point."); });
    await assert.rejects(ask(), /Couldn't reach Claude: .*ISO-8859-1.*Remove it in the key settings and paste it again\./);
  });
  test('a body that fails mid-read counts as a network failure', async () => {
    mockFetch(() => ({ ok: true, status: 200, text: () => Promise.reject(new TypeError('network error')) }));
    await assert.rejects(ask(), /^Error: Couldn't reach Claude: network error\./);
  });
  test('no answer after 2 minutes times out and aborts the request', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let signal;
    mockFetch((url, init) => new Promise((resolve, reject) => {
      signal = init.signal;
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const p = ask();
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(119999);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    await assert.rejects(p, { message: "Couldn't reach Claude: no answer after 2 minutes. Check your connection and try again." });
    assert.equal(signal.aborted, true);
  });
});

describe('stopping a request', () => {
  const hang = () => (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })));
  });
  test('aborting the signal rejects with an AbortError, not a "couldn\'t reach" failure', async () => {
    mockFetch(hang());
    const ctl = new AbortController();
    const p = ask('Track my car mileage for work trips', { signal: ctl.signal });
    ctl.abort();
    await assert.rejects(p, (e) => e.name === 'AbortError' && !/reach/.test(e.message));
  });
  test('an already-aborted signal never calls fetch', async () => {
    mockFetch(textReply('hi'));
    const ctl = new AbortController();
    ctl.abort();
    await assert.rejects(ask('hi', { signal: ctl.signal }), { name: 'AbortError' });
    assert.equal(calls.length, 0);
  });
});

// ---------- streaming ----------

const enc = new TextEncoder();
const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`;
const textDelta = (index, text) => sse('content_block_delta', { index, delta: { type: 'text_delta', text } });
// A realistic Anthropic event stream for the given text pieces, as one string.
function streamBody(pieces, { stop = 'end_turn', thinking = true } = {}) {
  let out = sse('message_start', { message: { id: 'msg_1', role: 'assistant', content: [], stop_reason: null } });
  let i = 0;
  if (thinking) {
    out += sse('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } });
    out += sse('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'secret reasoning' } });
    out += sse('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'abc' } });
    out += sse('content_block_stop', { index: 0 });
    i = 1;
  }
  out += 'event: ping\ndata: {"type": "ping"}\n\n';
  out += sse('content_block_start', { index: i, content_block: { type: 'text', text: '' } });
  for (const p of pieces) out += textDelta(i, p);
  out += sse('content_block_stop', { index: i });
  out += sse('message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: 9 } });
  out += sse('message_stop', {});
  return out;
}
// Splits the bytes at the given offsets (default: awkward 7-byte chunks) and delivers them one by one.
function streamResponse(str, { size = 7, status = 200, gate = null } = {}) {
  const bytes = enc.encode(str);
  let pos = 0;
  const body = new ReadableStream({
    async pull(c) {
      if (gate) await gate(pos);
      if (pos >= bytes.length) { c.close(); return; }
      c.enqueue(bytes.slice(pos, pos + size));
      pos += size;
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}
const streamed = (pieces, opts, bodyOpts) => () => streamResponse(streamBody(pieces, bodyOpts), opts);

describe('streaming', () => {
  test('requests stream: true', async () => {
    mockFetch(streamed(['Hi.']));
    await ask('hello');
    assert.equal(calls[0].body.stream, true);
  });
  test('rebuilds the full text from chunks split mid-event and mid-character', async () => {
    const text = 'Costs €5 — café \u{1F600} done.';
    for (const size of [1, 2, 3, 5, 7, 64, 100000]) {
      calls = [];
      mockFetch(streamed(['Costs €5 ', '— café ', '\u{1F600} done.'], { size }));
      assert.equal((await ask('hello')).reply, text, `chunk size ${size}`);
    }
  });
  test('ignores thinking blocks, pings and unknown events', async () => {
    mockFetch(() => streamResponse(streamBody(['Only this.']) + 'event: mystery\ndata: {"type":"mystery"}\n\n'));
    assert.equal((await ask('hello')).reply, 'Only this.');
  });
  test('handles CRLF line endings', async () => {
    mockFetch(() => streamResponse(streamBody(['Windows.']).replace(/\n/g, '\r\n')));
    assert.equal((await ask('hello')).reply, 'Windows.');
  });
  test('a streamed spec is extracted like a plain one', async () => {
    mockFetch(streamed([`<brief>plan</brief>\nBuilt Mileage.\n`, '```json\n', JSON.stringify(SPEC), '\n```']));
    const out = await ask();
    assert.equal(out.reply, 'Built Mileage.');
    assert.equal(out.brief, 'plan');
    assert.deepEqual(out.spec, SPEC);
    assert.equal(calls.length, 1);
  });
  test('an error event rejects with the API message', async () => {
    const body = sse('message_start', { message: {} }) + sse('error', { error: { type: 'overloaded_error', message: 'Overloaded' } });
    mockFetch(() => streamResponse(body));
    await assert.rejects(ask(), { message: 'Claude returned an error (overloaded_error). Overloaded' });
  });
  test('a refusal stop reason is reported', async () => {
    mockFetch(streamed(['no'], {}, { stop: 'refusal' }));
    await assert.rejects(ask(), /The model declined that request\./);
  });
  test('a non-200 reply is still plain JSON and mapped as before', async () => {
    mockFetch(json({ error: { message: 'bad key' } }, 401));
    await assert.rejects(ask(), /rejected the API key \(401: bad key\)/);
  });
  test('a stream that dies mid-way counts as a network failure', async () => {
    mockFetch(() => new Response(new ReadableStream({
      start(c) { c.enqueue(enc.encode(sse('message_start', { message: {} }))); c.error(new TypeError('network error')); },
    }), { headers: { 'content-type': 'text/event-stream' } }));
    await assert.rejects(ask(), /^Error: Couldn't reach Claude: network error\./);
  });
  test('a plain JSON reply still works when streaming is not available', async () => {
    mockFetch(textReply('Plain.'));
    assert.equal((await ask()).reply, 'Plain.');
  });
  test('aborting during the stream rejects with an AbortError', async () => {
    const ctl = new AbortController();
    mockFetch(() => streamResponse(streamBody(['one ', 'two ', 'three ']), {
      size: 40,
      gate: async (pos) => { if (pos >= 200) { ctl.abort(); await new Promise((r) => setTimeout(r, 20)); } },
    }));
    await assert.rejects(ask('hello', { signal: ctl.signal }), (e) => e.name === 'AbortError' && !/reach/.test(e.message));
  });
  test('a stalled stream times out after two minutes without data', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let signal;
    mockFetch((url, init) => {
      signal = init.signal;
      return new Response(new ReadableStream({
        start(c) { c.enqueue(enc.encode(sse('message_start', { message: {} }))); init.signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); },
      }), { headers: { 'content-type': 'text/event-stream' } });
    });
    const p = ask();
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(120000);
    await assert.rejects(p, /no answer after 2 minutes/);
    assert.equal(signal.aborted, true);
  });
});

describe('progress stages', () => {
  const GOODSPEC = { ...SPEC };
  test('a new interface goes thinking, planning, writing, building, checking', async () => {
    const stages = [];
    mockFetch(streamed(['<bri', 'ef>for lifters', '</brief>\n', 'Built it.\n', '```json\n', JSON.stringify(GOODSPEC), '\n```']));
    await ask('workout tracker', { onProgress: (s) => stages.push(s) });
    assert.deepEqual(stages, ['thinking', 'planning', 'writing', 'building', 'checking']);
  });
  test('an edit streams writing, building, checking', async () => {
    const stages = [];
    mockFetch(streamed(['Done.\n', '```json\n', JSON.stringify(SPEC), '\n```']));
    await ask('change it', { currentSpec: SPEC, onProgress: (s) => stages.push(s) });
    assert.deepEqual(stages, ['thinking', 'writing', 'building', 'checking']);
  });
  test('the repair call reports fixing then checking', async () => {
    const stages = [];
    const bad = { ...SPEC, blocks: [{ type: 'map', slot: 'trips' }] };
    mockFetch(streamed([fenced(bad)]), streamed([fenced(SPEC, 'Fixed.')]));
    await ask('x', { onProgress: (s) => stages.push(s) });
    assert.deepEqual(stages.slice(-3), ['checking', 'fixing', 'checking']);
    assert.equal(calls.length, 2);
  });
  test('a plain JSON reply (no stream) still reports thinking then checking', async () => {
    const stages = [];
    mockFetch(textReply('Hello.'));
    await ask('hi', { onProgress: (s) => stages.push(s) });
    assert.deepEqual(stages, ['thinking', 'checking']);
  });
  test('a throwing progress callback never breaks the request', async () => {
    mockFetch(streamed(['Hello.']));
    assert.equal((await ask('hi', { onProgress: () => { throw new Error('ui'); } })).reply, 'Hello.');
  });
});

describe('gaps', () => {
  test('<gaps> lines are returned and the tag never reaches the reply', async () => {
    mockFetch(textReply(`Built it.\n<gaps>\n- A chart of two columns added together\n2. Push notifications\n</gaps>\n<next>\nAdd a chart\n</next>\n${fenced(SPEC, '')}`));
    const out = await ask();
    assert.equal(out.reply, 'Built it.');
    assert.deepEqual(out.gaps, ['A chart of two columns added together', 'Push notifications']);
    assert.deepEqual(out.suggestions, ['Add a chart']);
    assert.deepEqual(out.spec, SPEC);
    assert.ok(!/gaps/i.test(out.reply));
  });
  test('a missing <gaps> gives an empty list', async () => {
    mockFetch(textReply(fenced(SPEC, 'Built it.')));
    const out = await ask();
    assert.deepEqual(out.gaps, []);
    assert.equal(out.reply, 'Built it.');
  });
  test('an unclosed <gaps> is removed from the reply and its lines are kept', async () => {
    mockFetch(textReply(`Done.\n<gaps>\nVoice input\n${fenced(SPEC, '')}`));
    const out = await ask();
    assert.deepEqual(out.gaps, ['Voice input']);
    assert.equal(out.reply, 'Done.');
    assert.deepEqual(out.spec, SPEC);
    mockFetch(textReply('Hi.\n<gaps>\nSync across devices'));
    const q = await ask('hi');
    assert.equal(q.reply, 'Hi.');
    assert.deepEqual(q.gaps, ['Sync across devices']);
  });
  test('an empty <gaps> and long or repeated lines are tidied', async () => {
    mockFetch(textReply('Hi.\n<gaps></gaps>'));
    assert.deepEqual((await ask('hi')).gaps, []);
    mockFetch(textReply(`Hi.\n<gaps>\n${'x'.repeat(300)}\nSame\nSame\n</gaps>`));
    const g = (await ask('hi')).gaps;
    assert.equal(g.length, 2);
    assert.equal(g[0].length, 200);
  });
  test('gaps survive a repair round', async () => {
    const bad = { ...SPEC, blocks: [{ type: 'map', slot: 'trips' }] };
    mockFetch(textReply(`<gaps>\nOffline maps\n</gaps>\n${fenced(bad)}`), textReply(fenced(SPEC, 'Fixed.')));
    assert.deepEqual((await ask()).gaps, ['Offline maps']);
  });
});

describe('next steps and the brief', () => {
  test('<next> lines become suggestions and the tag never reaches the reply', async () => {
    mockFetch(textReply(`Built it.\n<next>\n- Add a notes field to each set\n2. Show total minutes per week\n• “Chart weight over time”\n\n</next>\n${'```json'}\n${JSON.stringify(SPEC)}\n${'```'}`));
    const out = await ask();
    assert.equal(out.reply, 'Built it.');
    assert.deepEqual(out.suggestions, ['Add a notes field to each set', 'Show total minutes per week', 'Chart weight over time']);
    assert.deepEqual(out.spec, SPEC);
    assert.ok(!/<\/?next>/.test(out.reply));
  });
  test('<next> at the end of a question-only answer', async () => {
    mockFetch(textReply('You have one table.\n<next>\nAdd a chart\nShow the newest first\n</next>'));
    const out = await ask('What tables do I have?');
    assert.equal(out.reply, 'You have one table.');
    assert.equal(out.suggestions.length, 2);
  });
  test('at most four suggestions; a missing or empty <next> gives none and no key', async () => {
    mockFetch(textReply('Hi.\n<next>\na\nb\nc\nd\ne\nf\n</next>'));
    assert.equal((await ask('hi')).suggestions.length, 4);
    mockFetch(textReply('Hi.\n<next></next>'));
    assert.deepEqual(await ask('hi'), { reply: 'Hi.', spec: null, gaps: [] });
    mockFetch(textReply('Hi.'));
    assert.deepEqual(await ask('hi'), { reply: 'Hi.', spec: null, gaps: [] });
  });
  test('an unclosed <next> tag is removed rather than shown', async () => {
    mockFetch(textReply('Hi there.\n<next>\nAdd more'));
    const out = await ask('hi');
    assert.ok(!/next/.test(out.reply));
  });
  test('the system prompt asks for <next>', async () => {
    mockFetch(textReply('Sure.'));
    await ask();
    assert.match(calls[0].body.system, /<next>/);
  });
  test('the brief and suggestions on earlier agent messages are never sent back', async () => {
    mockFetch(textReply('Sure.'));
    await askModel({
      chat: [
        { role: 'user', text: 'workout tracker' },
        { role: 'agent', text: 'Built it.', brief: 'SECRET-PLAN-TEXT', suggestions: ['SECRET-CHIP'], changes: ['SECRET-CHANGE'] },
        { role: 'user', text: 'add notes' },
      ],
      schema: [], currentSpec: SPEC,
    });
    const sent = JSON.stringify(calls[0].body.messages);
    assert.ok(!/SECRET/.test(sent));
    assert.match(sent, /Built it\./);
  });
  test('a repair keeps the brief and suggestions from the first answer', async () => {
    const bad = { ...SPEC, blocks: [{ type: 'map', slot: 'trips' }] };
    mockFetch(textReply(`<brief>the plan</brief>Try.\n<next>\nOne\nTwo\n</next>\n${fenced(bad, '')}`), textReply(fenced(SPEC, 'Fixed.')));
    const out = await ask();
    assert.equal(out.brief, 'the plan');
    assert.deepEqual(out.suggestions, ['One', 'Two']);
  });
});

describe('free AI through the OneBase server', () => {
  const ENDPOINT = 'https://fake.test/functions/v1/ai';
  const sseOf = (text) => new Response(
    `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })}\n\n` +
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
  const serverErr = (status, code) => json({ error: { code, message: 'x' } }, status);
  beforeEach(() => { localStorage.clear(); globalThis.__obAiConfig = { endpoint: ENDPOINT }; });
  afterEach(() => { delete globalThis.__obAiConfig; });

  test('no key and an endpoint: posts to the server with the contract body, no key header', async () => {
    mockFetch(() => sseOf(fenced(SPEC)));
    const out = await ask();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, ENDPOINT);
    assert.equal(calls[0].init.headers['x-api-key'], undefined);
    const b = calls[0].body;
    assert.deepEqual(Object.keys(b).sort(), ['device', 'effort', 'kind', 'messages', 'model', 'system']);
    assert.equal(b.kind, 'new'); assert.equal(b.effort, 'medium');
    assert.ok(b.system.includes('OneBase'));
    assert.ok(out.spec);
  });

  test('free building never uses the picked model: new apps are Sonnet, even if Opus was picked with a key earlier', async () => {
    localStorage.setItem('onebase.model', 'claude-opus-5-5');
    try {
      mockFetch(() => sseOf(fenced(SPEC)));
      await ask();
      assert.equal(calls[0].url, ENDPOINT);
      assert.equal(calls[0].body.model, freeModelFor('new'));
      assert.equal(calls[0].body.model, 'claude-sonnet-5-5');
    } finally { localStorage.removeItem('onebase.model'); }
  });

  test('freeModelFor: Sonnet builds new apps and makes edits (0.18.2), anything else is Sonnet; fallback is Sonnet', () => {
    assert.equal(freeModelFor('new'), 'claude-sonnet-5-5');
    assert.equal(freeModelFor('edit'), 'claude-sonnet-5-5');
    assert.equal(freeModelFor('chat'), 'claude-sonnet-5-5');
    assert.equal(FREE_MODELS.edit, 'claude-sonnet-5-5');
    assert.equal(FREE_FALLBACK, 'claude-sonnet-5-5');
    assert.equal(modelLabel('claude-haiku-5-5'), 'Haiku');
  });

  describe('free edits on Sonnet (default): the normal flow with repairs', () => {
    const withNote = () => { const s = clone(SPEC); s.needs[0].columns.push({ key: 'note', kind: 'text' }); s.blocks[0].fields.push({ col: 'note' }); return s; };
    test('goes straight to Sonnet, one request when good, labelled Sonnet, not redone', async () => {
      mockFetch(() => sseOf(fenced(withNote())));
      const out = await ask('Add a notes field', { currentSpec: clone(SPEC) });
      assert.equal(calls.length, 1);
      assert.equal(calls[0].body.model, 'claude-sonnet-5-5');
      assert.equal(calls[0].body.kind, 'edit');
      assert.equal(out.model, 'Sonnet');
      assert.ok(!out.redone);
    });
    test('an invalid answer gets the repair loop on Sonnet (no Haiku step, no "rechecking")', async () => {
      const stages = [];
      mockFetch(() => sseOf(fenced({ name: 'Bad' })), () => sseOf(fenced(withNote())));
      const out = await ask('Add a notes field', { currentSpec: clone(SPEC), onProgress: (s) => stages.push(s) });
      assert.deepEqual(calls.map((c) => c.body.model), ['claude-sonnet-5-5', 'claude-sonnet-5-5']);
      assert.ok(stages.includes('fixing'));
      assert.ok(!stages.includes('rechecking'));
      assert.equal(out.model, 'Sonnet');
      assert.ok(!out.redone);
    });
  });

  describe('free edits: Haiku first, one Sonnet retry (only when FREE_MODELS.edit is Haiku, as the eval scripts set it)', () => {
    let savedEdit;
    beforeEach(() => { savedEdit = FREE_MODELS.edit; FREE_MODELS.edit = 'claude-haiku-5-5'; });
    afterEach(() => { FREE_MODELS.edit = savedEdit; });
    const withNote = () => { const s = clone(SPEC); s.needs[0].columns.push({ key: 'note', kind: 'text' }); s.blocks[0].fields.push({ col: 'note' }); return s; };
    const dropsMiles = () => { const s = clone(SPEC); s.needs[0].columns = [{ key: 'date', kind: 'date' }]; s.blocks[0].fields = [{ col: 'date' }]; s.blocks[1].cols = { title: 'date' }; return s; };
    const edit = (text, extra = {}) => ask(text, { currentSpec: clone(SPEC), ...extra });

    test('a good Haiku edit is used as is: one request, on Haiku, named Haiku', async () => {
      mockFetch(() => sseOf(fenced(withNote())));
      const out = await edit('Add a notes field');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].body.model, 'claude-haiku-5-5');
      assert.equal(calls[0].body.kind, 'edit');
      assert.equal(out.model, 'Haiku');
      assert.ok(!out.redone);
      assert.ok(out.spec.needs[0].columns.some((c) => c.key === 'note'));
    });

    test('an edit that loses a column goes once to Sonnet with the same messages; its result is used', async () => {
      const stages = [];
      mockFetch(() => sseOf(fenced(dropsMiles())), () => sseOf(fenced(withNote())));
      const out = await edit('Add a notes field', { onProgress: (s) => stages.push(s) });
      assert.equal(calls.length, 2);
      assert.equal(calls[0].body.model, 'claude-haiku-5-5');
      assert.equal(calls[1].body.model, 'claude-sonnet-5-5');
      assert.deepEqual(calls[1].body.messages, calls[0].body.messages);
      assert.equal(out.model, 'Sonnet');
      assert.equal(out.redone, true);
      assert.ok(out.spec.needs[0].columns.some((c) => c.key === 'note'));
      assert.ok(stages.includes('rechecking'));
    });

    test('an unparsable or invalid Haiku answer falls back too', async () => {
      mockFetch(() => sseOf('Done.\n```json\n{ not json\n```'), () => sseOf(fenced(withNote())));
      assert.equal((await edit('Add a notes field')).redone, true);
      calls = [];
      mockFetch(() => sseOf(fenced({ name: 'Bad' })), () => sseOf(fenced(withNote())));
      const out = await edit('Add a notes field');
      assert.equal(calls.length, 2);
      assert.equal(out.model, 'Sonnet');
    });

    test('a plain answer with no spec stays with Haiku', async () => {
      mockFetch(() => sseOf('It tracks miles per trip.'));
      const out = await edit('What does this app track?');
      assert.equal(calls.length, 1);
      assert.equal(out.spec, null);
    });

    test('asking to remove something lets Haiku drop it: no retry', async () => {
      mockFetch(() => sseOf(fenced(dropsMiles())));
      const out = await edit('Remove the miles field');
      assert.equal(calls.length, 1);
      assert.equal(out.model, 'Haiku');
    });

    test('when Sonnet fails too, it gets its usual repairs (at most 2) and then the failure is reported', async () => {
      mockFetch(() => sseOf(fenced({ name: 'Bad' })));
      const out = await edit('Add a notes field');
      assert.equal(calls.length, 4);
      assert.deepEqual(calls.map((c) => c.body.model), ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5']);
      assert.equal(out.spec, null);
      assert.match(out.reply, /couldn't produce a valid interface/);
    });

    test('own key: the picked model makes the edit, no Haiku step, no retry, and it is named', async () => {
      setKey(FAKE);
      setModel('claude-opus-5-5');
      mockFetch(textReply(fenced(dropsMiles())));
      const out = await edit('Add a notes field');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
      assert.equal(calls[0].body.model, 'claude-opus-5-5');
      assert.equal(out.model, 'Opus');
    });
  });

  test('edits use kind edit and effort low; repair calls keep the kind', async () => {
    const bad = { name: 'Bad' };
    mockFetch(() => sseOf(fenced(bad)), () => sseOf(fenced(SPEC)));
    await ask('Add a notes field', { currentSpec: clone(SPEC) });
    assert.equal(calls.length, 2);
    for (const c of calls) { assert.equal(c.url, ENDPOINT); assert.equal(c.body.kind, 'edit'); assert.equal(c.body.effort, 'low'); }
  });

  test('with their own key the direct Anthropic path is unchanged', async () => {
    setKey(FAKE);
    mockFetch(textReply(fenced(SPEC)));
    await ask();
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[0].init.headers['x-api-key'], FAKE);
  });

  test('no key and no endpoint keeps the old failure', async () => {
    delete globalThis.__obAiConfig;
    mockFetch(textReply('unused'));
    await assert.rejects(ask());
    assert.equal(calls.length, 0);
  });

  test('server error codes map to user-facing messages', async () => {
    const want = {
      rate_limited: /Free builds are used up for today on this device/,
      over_budget: /Free building is paused for today/,
      paused: /AI building is paused right now\. Your apps and data work as normal/,
      prompt_not_allowed: /needs an update\. Reload the app/,
    };
    for (const [c, re] of Object.entries(want)) {
      mockFetch(() => serverErr(c === 'paused' ? 503 : c === 'prompt_not_allowed' ? 403 : 429, c));
      calls = [];
      await assert.rejects(ask(), re);
    }
  });

  test('a server 502 gets a generic message', async () => {
    mockFetch(() => serverErr(502, 'upstream'));
    await assert.rejects(ask(), /free AI service had a problem/);
  });

  test('the device id is created once and reused', async () => {
    mockFetch(() => sseOf('Just text, no spec.'), () => sseOf('Again.'));
    await ask(); await ask();
    const id = localStorage.getItem('onebase.deviceId');
    assert.ok(id && id.length >= 8);
    assert.equal(calls[0].body.device, id);
    assert.equal(calls[1].body.device, id);
  });

  test('abort works through the server path', async () => {
    const ctl = new AbortController();
    mockFetch((url, init) => new Promise((_, rej) => {
      init.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })));
      setTimeout(() => ctl.abort(), 5);
    }));
    await assert.rejects(ask('hi', { signal: ctl.signal }), (e) => e.name === 'AbortError');
  });

  test('progress stages still work through the server path', async () => {
    mockFetch(() => sseOf(`<brief>plan</brief>ok\n${fenced(SPEC)}`));
    const stages = [];
    await ask('x', { onProgress: (s) => stages.push(s) });
    assert.ok(stages.includes('building') || stages.includes('planning'));
  });

  test('promptHash is a sha256 hex string', async () => {
    const { promptHash } = await import('../../js/agent.js');
    assert.match(await promptHash(), /^[0-9a-f]{64}$/);
  });
});
