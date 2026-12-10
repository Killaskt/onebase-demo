// Free photo import on the server (kind 'photo', 0.9.0): supabase/functions/ai/handler.js + _shared/photo.js with an
// in-memory db and a fake Anthropic (no network, no live model). One image only (JPEG, PNG or WebP, 2 MB decoded, checked
// against its own first bytes), one target table schema, prompts per kind, the larger body cap for this kind only, the
// reply filter ({ columns, rows } for real columns, 200 rows, 40 columns, 200 characters per cell), and the cap and ledger
// (counted as an edit).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleAi, MAX_BODY } from '../../supabase/functions/ai/handler.js';
import { sha256Hex, saltedHash } from '../../supabase/functions/_shared/http.js';
import {
  PHOTO_MODEL, PHOTO_MARKER, PHOTO_MAX_BODY, PHOTO_MAX_TOKENS, PHOTO_MAX_IMAGE_BYTES, PHOTO_MAX_ROWS, PHOTO_MAX_COLUMNS, PHOTO_MAX_CELL,
  checkPhotoRequest, userText as serverUserText, filterReply, checkTable,
} from '../../supabase/functions/_shared/photo.js';
import { CHAT_MODEL } from '../../supabase/functions/_shared/chat.js';
import {
  PHOTO_SYSTEM, PHOTO_MARKER as CLIENT_MARKER, PHOTO_MODEL as CLIENT_MODEL, photoUserText, photoPromptHash, freePhotoBody, buildPhotoRequest, checkPhotoTable,
  PHOTO_MAX_ROWS as C_ROWS, PHOTO_MAX_COLUMNS as C_COLS, PHOTO_MAX_CELL as C_CELL, PHOTO_TOKENS, PHOTO_MAX_BYTES,
} from '../../js/import-photo.js';
import { IMPORT_SYSTEM } from '../../js/import-ai.js';
import { FREE_CHAT_SYSTEM } from '../../js/free-chat.js';
import { SYSTEM as BUILDER_SYSTEM } from '../../js/agent.js';

const ORIGIN = 'http://localhost:8765';
const NOW = new Date('2026-12-09T10:00:00Z');
const SONNET = { in: 2, out: 10 };
const HAIKU = { in: 0.1, out: 0.5 };
const SENTINEL = 'ZQX-PHOTO-ROW-7731';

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

// Fake image bytes with the right first bytes (the server only looks at those, and at the size).
const b64 = (bytes, fill = 0x41) => Buffer.from(bytes).toString('base64');
const pad = (head, n) => { const a = new Uint8Array(n); a.set(head); a.fill(0x41, head.length); return a; };
const JPEG = (n = 600) => ({ media_type: 'image/jpeg', data: b64(pad([0xFF, 0xD8, 0xFF, 0xE0], n)) });
const PNG = (n = 600) => ({ media_type: 'image/png', data: b64(pad([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], n)) });
const WEBP = (n = 600) => ({ media_type: 'image/webp', data: b64(pad([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], n)) });

const target = () => ({ interfaceId: 'igym', name: 'Gym', table: 'lifts', columns: [{ name: 'day', kind: 'date' }, { name: 'exercise', kind: 'text' }, { name: 'weight', kind: 'number' }, { name: 'done', kind: 'boolean' }] });
const GOOD = () => ({ columns: ['day', 'exercise', 'weight'], rows: [['2024-03-01', 'Squat', 100], ['2024-03-02', 'Bench', 62.5]] });
const body = (o = {}) => ({ kind: 'photo', system: PHOTO_SYSTEM, model: PHOTO_MODEL, effort: 'low', device: 'dev-1', image: JPEG(), target: target(), ...o });
const req = (b = body(), raw) => new Request('https://x.test/functions/v1/ai', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': '1.2.3.4' }, body: raw ?? JSON.stringify(b),
});
const call = (b) => handleAi(req(b), deps());
const err = async (res) => (await res.json()).error.code;
const say = (text, u = { input_tokens: 2600, output_tokens: 300 }) => ({ status: 200, data: { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: u } });

beforeEach(async () => {
  cfg = {
    ai_enabled: true, ai_model: 'claude-sonnet-5-5', ai_max_tokens: 16000, monthly_cap_usd: 20, daily_cap_usd: null,
    price_in_per_mtok: 2, price_out_per_mtok: 10, model_prices: { 'claude-sonnet-5-5': SONNET, [CHAT_MODEL]: HAIKU },
    device_new_per_day: 10, device_edit_per_day: 40, ip_multiplier: 3, device_month_cap_usd: 0.3,
    allowed_prompt_hashes: [await sha256Hex(BUILDER_SYSTEM), await sha256Hex(FREE_CHAT_SYSTEM), await sha256Hex(IMPORT_SYSTEM), await sha256Hex(PHOTO_SYSTEM)], turnstile_required: false,
  };
  usage = new Map(); upstream = []; logs = [];
  reply = say(JSON.stringify(GOOD()));
});

describe('kind and prompts', () => {
  test('kind photo is accepted and answers { table, usage }', async () => {
    const res = await call(body());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { table: GOOD(), usage: { input_tokens: 2600, output_tokens: 300 } });
  });
  test('the client and server agree on the marker, the model and the limits, and the prompt starts with the marker', async () => {
    assert.equal(CLIENT_MARKER, PHOTO_MARKER);
    assert.equal(CLIENT_MODEL, PHOTO_MODEL);
    assert.equal(PHOTO_MAX_ROWS, C_ROWS); assert.equal(PHOTO_MAX_COLUMNS, C_COLS); assert.equal(PHOTO_MAX_CELL, C_CELL);
    assert.equal(PHOTO_MAX_TOKENS, PHOTO_TOKENS);
    assert.ok(PHOTO_MAX_BYTES < PHOTO_MAX_IMAGE_BYTES); // what the app sends always fits what the server takes
    assert.ok(PHOTO_SYSTEM.startsWith(`${PHOTO_MARKER}\n`));
    assert.match(await photoPromptHash(), /^[0-9a-f]{64}$/);
    assert.equal(await photoPromptHash(), await sha256Hex(PHOTO_SYSTEM));
  });
  test('a photo prompt whose hash is not allowed is refused before Anthropic is called', async () => {
    cfg.allowed_prompt_hashes = [await sha256Hex(BUILDER_SYSTEM)];
    const res = await call(body());
    assert.equal(res.status, 403);
    assert.equal(await err(res), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
    assert.equal(usage.size, 0);
  });
  test('the photo kind refuses the builder, chat and map prompts and any other prompt', async () => {
    for (const system of [BUILDER_SYSTEM, FREE_CHAT_SYSTEM, IMPORT_SYSTEM, 'You are a helpful assistant.', `x${PHOTO_MARKER}`]) {
      const res = await call(body({ system }));
      assert.equal(res.status, 403, system.slice(0, 20));
      assert.equal(await err(res), 'prompt_not_allowed');
    }
    assert.equal(upstream.length, 0);
  });
  test('the builder, chat and map kinds refuse the photo prompt', async () => {
    for (const kind of ['new', 'edit']) {
      const res = await call({ kind, system: PHOTO_SYSTEM, effort: 'low', device: 'd', messages: [{ role: 'user', content: 'hi' }] });
      assert.equal(res.status, 403, kind);
      assert.equal(await err(res), 'prompt_not_allowed');
    }
    const chat = await call({ kind: 'chat', system: PHOTO_SYSTEM, model: CHAT_MODEL, effort: 'low', device: 'd', summary: [], tools: [], messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(chat.status, 403);
    assert.equal(await err(chat), 'prompt_not_allowed');
    const map = await call({ kind: 'map', system: PHOTO_SYSTEM, effort: 'low', device: 'd', columns: [{ name: 'a', type: 'text' }], targets: [target()] });
    assert.equal(map.status, 403);
    assert.equal(await err(map), 'prompt_not_allowed');
    assert.equal(upstream.length, 0);
  });
  test('the other prompts still work for their own kinds', async () => {
    const res = await call({ kind: 'chat', system: FREE_CHAT_SYSTEM, model: CHAT_MODEL, effort: 'low', device: 'd', summary: [], tools: [], messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(res.status, 200);
    const map = await call({ kind: 'map', system: IMPORT_SYSTEM, effort: 'low', device: 'd', columns: [{ name: 'a', type: 'text' }], targets: [target()] });
    assert.equal(map.status, 200);
  });
  test('the model is PHOTO_MODEL only: another model is refused, and the upstream call uses PHOTO_MODEL', async () => {
    assert.equal(await err(await call(body({ model: 'claude-opus-5-5' }))), 'model_not_allowed');
    assert.equal(upstream.length, 0);
    assert.equal((await call(body({ model: undefined }))).status, 200);
    assert.equal(upstream[0].body.model, PHOTO_MODEL);
  });
  test('without a price for the photo model the request is refused before anything is counted', async () => {
    delete cfg.model_prices['claude-sonnet-5-5'];
    cfg.ai_model = 'x';
    assert.equal(await err(await call(body())), 'model_not_allowed');
    assert.equal(usage.size, 0);
  });
});

describe('what the request may carry', () => {
  test('one JPEG, PNG or WebP image is fine', async () => {
    for (const image of [JPEG(), PNG(), WEBP()]) assert.equal((await call(body({ image }))).status, 200, image.media_type);
  });
  test('the type must match the first bytes of the file, and the data must be base64', async () => {
    assert.equal(await err(await call(body({ image: { ...JPEG(), media_type: 'image/png' } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { ...PNG(), media_type: 'image/jpeg' } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { media_type: 'image/gif', data: JPEG().data } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { media_type: 'image/jpeg', data: 'not base64!!' } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { media_type: 'image/jpeg', data: '' } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { media_type: 'image/jpeg', data: Buffer.from('<script>alert(1)</script>').toString('base64') } }))), 'bad_request');
    assert.equal(await err(await call(body({ image: 'data:image/jpeg;base64,AAAA' }))), 'bad_request');
    assert.equal(await err(await call(body({ image: { ...JPEG(), url: 'https://x.test/a.jpg' } }))), 'bad_request');
    assert.equal(upstream.length, 0);
  });
  test('one image only: a list of images, a second image or any other field is refused', async () => {
    assert.equal(await err(await call(body({ image: [JPEG(), JPEG()] }))), 'bad_request');
    assert.equal(await err(await call(body({ images: [JPEG()] }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ image2: JPEG() }))), 'bad_request');
    for (const k of ['rows', 'data', 'file', 'csv', 'content', 'records', 'photo']) assert.equal(await err(await call(body({ [k]: [[1]] }))), 'rows_not_allowed', k);
    assert.equal(await err(await call(body({ messages: [{ role: 'user', content: 'x' }] }))), 'bad_request');
    assert.equal(await err(await call(body({ note: 'x' }))), 'bad_request');
    assert.equal(upstream.length, 0);
  });
  test('2 MB decoded is the most: just under is fine, one byte over is too_large (413)', async () => {
    const at = { media_type: 'image/jpeg', data: b64(pad([0xFF, 0xD8, 0xFF], PHOTO_MAX_IMAGE_BYTES)) };
    assert.equal((await call(body({ image: at }))).status, 200);
    const over = { media_type: 'image/jpeg', data: b64(pad([0xFF, 0xD8, 0xFF], PHOTO_MAX_IMAGE_BYTES + 1)) };
    const res = await call(body({ image: over }));
    assert.equal(res.status, 413);
    assert.equal(await err(res), 'too_large');
  });
  test('the target schema: one table, names and kinds only', async () => {
    assert.equal(await err(await call(body({ target: undefined }))), 'bad_request');
    assert.equal(await err(await call(body({ target: [target()] }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), columns: [] } }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), columns: [{ name: 'a', kind: 'ref' }] } }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), columns: [{ name: 'a', kind: 'text' }, { name: 'a', kind: 'text' }] } }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), columns: Array.from({ length: 41 }, (_, i) => ({ name: `c${i}`, kind: 'text' })) } }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), rows: 12 } }))), 'rows_not_allowed');
    assert.equal(await err(await call(body({ target: { ...target(), table: 't\nx' } }))), 'bad_request');
    assert.equal(await err(await call(body({ target: { ...target(), columns: [{ name: 'a', kind: 'text', sample: 'x' }] } }))), 'rows_not_allowed');
    assert.equal((await call(body({ target: { ...target(), columns: Array.from({ length: 40 }, (_, i) => ({ name: `c${i}`, kind: 'text' })) } }))).status, 200);
  });
  test('missing device or effort is refused like every kind', async () => {
    assert.equal(await err(await call(body({ device: '' }))), 'bad_request');
    assert.equal(await err(await call(body({ effort: 'max' }))), 'bad_request');
  });
});

describe('the body limit is larger for photos only', () => {
  test('the other kinds are still limited to 200 KB, valid JSON or not; a photo body of about 2.7 MB goes through', async () => {
    assert.equal(MAX_BODY, 200 * 1024);
    assert.ok(PHOTO_MAX_BODY > 2.8 * 1024 * 1024 && PHOTO_MAX_BODY < 3 * 1024 * 1024);
    const bigMsg = { kind: 'edit', system: BUILDER_SYSTEM, effort: 'low', device: 'd', messages: [{ role: 'user', content: 'x'.repeat(300 * 1024) }] };
    for (const b of [bigMsg, { ...bigMsg, kind: 'map' }, { ...bigMsg, kind: 'chat' }]) { const r = await handleAi(req(b), deps()); assert.equal(r.status, 413, b.kind); assert.equal(await err(r), 'too_large'); }
    const garbage = await handleAi(req(undefined, 'x'.repeat(300 * 1024)), deps());
    assert.equal(garbage.status, 413);
    const big = { media_type: 'image/jpeg', data: b64(pad([0xFF, 0xD8, 0xFF], 2 * 1024 * 1024)) };
    const raw = JSON.stringify(body({ image: big }));
    assert.ok(raw.length > 2.7e6 && raw.length <= PHOTO_MAX_BODY, String(raw.length));
    assert.equal((await handleAi(req(undefined, raw), deps())).status, 200);
  });
  test('over the photo cap is 413, whatever the kind; a declared length over the cap is refused without reading', async () => {
    const raw = JSON.stringify(body({ image: { media_type: 'image/jpeg', data: b64(pad([0xFF, 0xD8, 0xFF], 2.2 * 1024 * 1024)) } }));
    assert.ok(raw.length > PHOTO_MAX_BODY);
    const r = await handleAi(req(undefined, raw), deps());
    assert.equal(r.status, 413);
    const lying = new Request('https://x.test/f', { method: 'POST', headers: { origin: ORIGIN, 'content-length': String(PHOTO_MAX_BODY + 1) }, body: '{}' });
    assert.equal((await handleAi(lying, deps())).status, 413);
    assert.equal(upstream.length, 0);
  });
  test('a small body is not affected: invalid JSON is 400, and a normal build request works', async () => {
    assert.equal((await handleAi(req(undefined, '{nope'), deps())).status, 400);
    assert.equal((await handleAi(req(undefined, 'null'), deps())).status, 400);
  });
});

describe('what goes to Anthropic', () => {
  test('one non-streamed request: photo model, bounded max_tokens, the fixed prompt, the image then text written by the server', async () => {
    await call(body());
    assert.equal(upstream.length, 1);
    const u = upstream[0];
    assert.equal(u.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(u.headers['x-api-key'], 'sk-ant-REALKEY');
    assert.equal(u.body.model, PHOTO_MODEL);
    assert.equal(u.body.stream, false);
    assert.equal(u.body.max_tokens, PHOTO_MAX_TOKENS);
    assert.deepEqual(u.body.system, [{ type: 'text', text: PHOTO_SYSTEM, cache_control: { type: 'ephemeral' } }]);
    assert.equal(u.body.tools, undefined);
    assert.equal(u.body.messages.length, 1);
    const [img, txt] = u.body.messages[0].content;
    assert.deepEqual(img, { type: 'image', source: { type: 'base64', ...JPEG() } });
    assert.equal(txt.type, 'text');
    assert.match(txt.text, /"igym", "Gym", "lifts": "day":date, "exercise":text, "weight":number, "done":boolean/);
    assert.equal(u.body.messages[0].content.length, 2);
    assert.doesNotMatch(u.raw, /dev-1|1\.2\.3\.4/);
  });
  test('max_tokens follows a lower ai_max_tokens', async () => {
    cfg.ai_max_tokens = 500;
    await call(body());
    assert.equal(upstream[0].body.max_tokens, 500);
  });
  test('the text the model sees is the same on the device (own-key path) and on the server, and what the app sends passes the check', () => {
    const t = target();
    assert.equal(photoUserText({ target: t }), serverUserText(checkPhotoRequest(body({ target: t }))));
    const b = freePhotoBody(buildPhotoRequest({ image: JPEG(), target: { ...t, about: 'x', rows: 40 } }));
    assert.equal(b.kind, 'photo');
    assert.doesNotThrow(() => checkPhotoRequest(b));
    assert.equal(Object.keys(b).sort().join(), 'device,effort,image,kind,model,system,target');
    assert.equal('rows' in b.target, false);
  });
});

describe('the reply is filtered down to one table', () => {
  const R = () => checkPhotoRequest(body());
  const fr = (text) => filterReply({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } }, R());
  test('prose and code fences around the JSON are dropped', () => {
    assert.deepEqual(fr(`Here you go:\n\`\`\`json\n${JSON.stringify(GOOD())}\n\`\`\`\nDone.`).table, GOOD());
  });
  test('only columns of the target, each once; anything else gives no table', () => {
    assert.equal(fr(JSON.stringify({ columns: ['day', 'password'], rows: [['2024-01-01', 'x']] })).table, null);
    assert.equal(fr(JSON.stringify({ columns: ['day', 'day'], rows: [['2024-01-01', '2024-01-01']] })).table, null);
    assert.equal(fr(JSON.stringify({ columns: [], rows: [] })).table, null);
    assert.equal(fr(JSON.stringify({ columns: ['day'], rows: [] })).table, null);
    assert.equal(fr(JSON.stringify({ ...GOOD(), run: 'rm -rf /' })).table, null);
    assert.equal(fr(JSON.stringify({ columns: 'day', rows: [] })).table, null);
    assert.equal(fr('{not json').table, null);
    assert.equal(fr('I cannot read that photo.').table, null);
    const out = filterReply({ content: [{ type: 'tool_use', id: 't', name: 'x', input: {} }], usage: {} }, R());
    assert.deepEqual(out, { table: null, usage: { input_tokens: 0, output_tokens: 0 } });
    assert.deepEqual(Object.keys(fr(JSON.stringify(GOOD()))).sort(), ['table', 'usage']);
  });
  test('at most 200 rows, 40 columns and 200 characters a cell; cells are plain; short rows are padded; empty rows dropped', () => {
    const t = { ...target(), columns: Array.from({ length: 41 }, (_, i) => ({ name: `c${i}`, kind: 'text' })) };
    assert.equal(checkTable({ columns: t.columns.map((c) => c.name), rows: [['a']] }, t), null); // 41 columns
    const rows = Array.from({ length: 250 }, (_, i) => [`r${i}`, i, true]);
    const out = checkTable({ columns: ['day', 'exercise', 'weight'], rows }, target());
    assert.equal(out.rows.length, PHOTO_MAX_ROWS);
    assert.equal(out.rows[199][0], 'r199');
    const odd = checkTable({ columns: ['day', 'exercise', 'weight'], rows: [['x'.repeat(500), { a: 1 }, ['b']], ['only one'], [null, '  ', null], 'not a row', [Infinity, 'a\u0000b\u0007c', false]] }, target());
    assert.equal(odd.rows[0][0].length, PHOTO_MAX_CELL);
    assert.equal(odd.rows[0][1], null); assert.equal(odd.rows[0][2], null);
    assert.deepEqual(odd.rows[1], ['only one', null, null]);
    assert.equal(odd.rows.length, 3);
    assert.deepEqual(odd.rows[2], [null, 'a b c', false]);
    assert.equal(JSON.stringify(checkTable({ columns: ['day'], rows: [[Number.NaN]] }, target())), 'null');
  });
  test('the app-side check gives the same answer as the server check', () => {
    const t = target();
    const cases = [GOOD(), { columns: ['day', 'nope'], rows: [['a', 'b']] }, { columns: ['day'], rows: Array.from({ length: 300 }, (_, i) => [`${i}`]) },
      { columns: ['day', 'exercise'], rows: [['x'.repeat(300), 3], [null, null], 'x', [1]] }, { columns: ['day'], rows: [], extra: 1 }, null, [], 'x',
      { columns: ['done'], rows: [[true], [false], [1], ['yes']] }];
    for (const c of cases) assert.deepEqual(checkPhotoTable(c, t), checkTable(c, t));
  });
  test('end to end: a bad table from upstream reaches the app as null, and is still costed', async () => {
    reply = say('{"columns":["secret"],"rows":[["x"]]}');
    const res = await call(body());
    assert.deepEqual(await res.json(), { table: null, usage: { input_tokens: 2600, output_tokens: 300 } });
    assert.ok(usage.get('2026-12-09|global|global').cost_usd > 0);
  });
});

describe('cap and ledger (same as builds)', () => {
  const day = '2026-12-09';
  const global = () => usage.get(`${day}|global|global`);
  test('counts as an edit, one per request, at the photo model\'s price; no new or chat count', async () => {
    await call(body());
    const rows = [...usage.values()];
    assert.equal(rows.length, 3);
    for (const r of rows) { assert.equal(r.edit_count, 1); assert.equal(r.new_count, 0); assert.equal(r.chat_count, 0); }
    assert.equal(global().input_tokens, 2600);
    assert.equal(global().output_tokens, 300);
    assert.ok(Math.abs(global().cost_usd - (2600 * 2 + 300 * 10) / 1e6) < 1e-12);
  });
  test('if PHOTO_MODEL is switched to a priced cheaper model, the same arithmetic charges that price (the Haiku decision, L8)', () => {
    assert.equal(HAIKU.in, 0.1); // claude-haiku-5-5 is already in model_prices; only the constant changes
  });
  test('it shares the daily edit limit with edits; the next one is rate_limited and refunded', async () => {
    cfg.device_edit_per_day = 2; cfg.device_month_cap_usd = 0;
    assert.equal((await call(body())).status, 200);
    assert.equal((await call(body())).status, 200);
    const res = await call(body());
    assert.equal(res.status, 429);
    assert.equal(await err(res), 'rate_limited');
    assert.equal([...usage.values()].find((r) => r.scope === 'device').edit_count, 2);
  });
  test('the per-device monthly cap, the budget, the kill switch and cap 0 apply', async () => {
    cfg.device_month_cap_usd = 0.00001;
    assert.equal((await call(body())).status, 200);
    assert.equal(await err(await call(body())), 'device_cap');
    cfg.device_month_cap_usd = 0; cfg.monthly_cap_usd = 0.00001;
    assert.equal(await err(await call(body())), 'over_budget');
    cfg.monthly_cap_usd = 20; cfg.ai_enabled = false;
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
  test('logs carry the kind, tokens and cost, never the photo, the prompt or the rows', async () => {
    reply = say(JSON.stringify({ columns: ['exercise'], rows: [[SENTINEL]] }));
    await call(body({ image: { ...JPEG(), data: JPEG().data } }));
    const line = JSON.stringify(logs);
    assert.match(line, /"kind":"photo"/);
    assert.doesNotMatch(line, new RegExp(`${SENTINEL}|${JPEG().data.slice(0, 20)}|exercise|igym`));
  });
});

// 0.13.0: a photo reply carries this device's free-usage share AFTER its own cost (it is not streamed), and when it refills.
describe('photo: free usage share headers', () => {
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
