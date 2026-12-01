// supabase/functions/feedback/handler.js with fake db and storage.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { handleFeedback } from '../../supabase/functions/feedback/handler.js';

const ORIGIN = 'https://killaskt.github.io';
const UUID = '3f2b8a52-1c4d-4e7a-9b0e-5d6c7a8b9c01';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const SECRET = 'MY-PRIVATE-NOTE-TEXT';

function setup({ cfg = { feedback_enabled: true, feedback_per_ip_per_day: 20 }, env = {}, uploadError, insertError } = {}) {
  const s = { uploads: [], rows: [], logs: [], counts: {}, bumps: [] };
  const deps = {
    db: {
      config: async () => cfg,
      bump: async (day, scope, subject, n) => {
        s.bumps.push({ day, scope, subject, n });
        const k = `${day}|${scope}|${subject}`;
        s.counts[k] = (s.counts[k] || 0) + n;
        return s.counts[k];
      },
      insert: async (row) => { s.rows.push(row); return { error: insertError || null }; },
    },
    storage: {
      upload: async (path, bytes, type) => { s.uploads.push({ path, bytes, type }); return { error: uploadError || null }; },
    },
    env: { ONEBASE_HASH_SALT: 'salt', ...env },
    now: () => new Date('2026-12-01T10:00:00Z'),
    log: (l) => s.logs.push(l),
  };
  return { s, deps };
}
const body = (o = {}) => ({ id: UUID, kind: 'bug', note: SECRET, app_version: '0.2.1', interface_name: 'Gym', screen: 'home', context: { tab: 'home' }, device: { language: 'en' }, images: [], ...o });
const req = (b, { origin = ORIGIN, method = 'POST', ip = '1.2.3.4', headers = {}, raw } = {}) => new Request('https://x.test/functions/v1/feedback', {
  method,
  headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(origin ? { origin } : {}), ...headers },
  body: method === 'POST' ? (raw != null ? raw : JSON.stringify(b)) : undefined,
});
const run = async (b, opts, setupOpts) => {
  const { s, deps } = setup(setupOpts);
  const res = await handleFeedback(req(b, opts), deps);
  return { s, res, j: await res.json().catch(() => null) };
};

describe('feedback handler', () => {
  test('valid report with pictures: uploads to dated paths and inserts the row', async () => {
    const { s, res, j } = await run(body({ images: [JPEG, JPEG] }));
    assert.equal(res.status, 200);
    assert.deepEqual(j, { ok: true, id: UUID });
    assert.deepEqual(s.uploads.map((u) => u.path), [`2026-12-01/${UUID}-1.jpg`, `2026-12-01/${UUID}-2.jpg`]);
    assert.ok(s.uploads.every((u) => u.type === 'image/jpeg' && u.bytes[0] === 0xff && u.bytes[1] === 0xd8));
    assert.equal(s.rows.length, 1);
    assert.equal(s.rows[0].id, UUID);
    assert.equal(s.rows[0].kind, 'bug');
    assert.equal(s.rows[0].note, SECRET);
    assert.equal(s.rows[0].interface_name, 'Gym');
    assert.deepEqual(s.rows[0].image_paths, s.uploads.map((u) => u.path));
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  });
  test('rate limit counts under a salted hash, never the raw ip', async () => {
    const { s } = await run(body());
    assert.equal(s.bumps[0].scope, 'feedback_ip');
    assert.equal(s.bumps[0].day, '2026-12-01');
    assert.match(s.bumps[0].subject, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(s).includes('1.2.3.4'));
  });
  test('bad input is rejected with 400 or 413 and nothing is stored', async () => {
    const cases = [
      [body({ kind: 'nope' }), 400], [body({ id: 'not-a-uuid' }), 400], [body({ note: '' }), 400], [body({ note: '   ' }), 400],
      [body({ note: 'x'.repeat(4001) }), 400], [body({ context: [] }), 400], [body({ images: [JPEG, JPEG, JPEG, JPEG] }), 400],
      [body({ images: [Buffer.from('GIF89a-not-jpeg').toString('base64')] }), 400], [body({ images: ['%%%not base64'] }), 400],
      [body({ images: [Buffer.from([0xff, 0xd8, 0xff, ...new Uint8Array(5 * 1024 * 1024 + 10)]).toString('base64')] }), 413],
      [body({ context: { blob: 'x'.repeat(200001) } }), 413],
    ];
    for (const [b, status] of cases) {
      const { s, res, j } = await run(b);
      assert.equal(res.status, status, JSON.stringify(j));
      assert.ok(['bad_request', 'too_large'].includes(j.error.code));
      assert.equal(s.rows.length + s.uploads.length + s.bumps.length, 0);
    }
    const bad = await run(null, { raw: '{not json' });
    assert.equal(bad.res.status, 400);
    const big = await run(null, { raw: 'x'.repeat(16 * 1024 * 1024 + 1) });
    assert.equal(big.res.status, 413);
    const notJson = await run(body(), { headers: { 'content-type': 'text/plain' } });
    assert.equal(notJson.res.status, 400);
    const get = await handleFeedback(req(null, { method: 'GET' }), setup().deps);
    assert.equal(get.status, 405);
  });
  test('paused: 503', async () => {
    const { s, res, j } = await run(body(), {}, { cfg: { feedback_enabled: false, feedback_per_ip_per_day: 20 } });
    assert.equal(res.status, 503);
    assert.equal(j.error.code, 'paused');
    assert.equal(s.rows.length, 0);
  });
  test('rate limited after the daily number, per ip', async () => {
    const { s, deps } = setup({ cfg: { feedback_enabled: true, feedback_per_ip_per_day: 2 } });
    const send = (ip) => handleFeedback(req(body(), { ip }), deps);
    assert.equal((await send('9.9.9.9')).status, 200);
    assert.equal((await send('9.9.9.9')).status, 200);
    const third = await send('9.9.9.9');
    assert.equal(third.status, 429);
    assert.equal((await third.json()).error.code, 'rate_limited');
    assert.equal((await send('8.8.8.8')).status, 200);
    assert.equal(s.rows.length, 3);
  });
  test('duplicate picture or duplicate id still succeeds', async () => {
    const a = await run(body({ images: [JPEG] }), {}, { uploadError: { statusCode: '409', message: 'The resource already exists' } });
    assert.equal(a.res.status, 200);
    assert.deepEqual(a.s.rows[0].image_paths, [`2026-12-01/${UUID}-1.jpg`]);
    const b = await run(body(), {}, { insertError: { code: '23505', message: 'duplicate key' } });
    assert.equal(b.res.status, 200);
    assert.deepEqual(b.j, { ok: true, id: UUID });
  });
  test('other storage or insert errors are 502 and say nothing of the content', async () => {
    const a = await run(body({ images: [JPEG] }), {}, { uploadError: { statusCode: '500', message: 'boom' } });
    assert.equal(a.res.status, 502);
    const b = await run(body(), {}, { insertError: { code: '42501', message: 'denied' } });
    assert.equal(b.res.status, 502);
    assert.equal(b.j.error.code, 'upstream');
  });
  test('origins: unknown is 403, preflight works, no Origin needs ONEBASE_ALLOW_NO_ORIGIN=1', async () => {
    const evil = await run(body(), { origin: 'https://evil.example' });
    assert.equal(evil.res.status, 403);
    assert.equal(evil.j.error.code, 'forbidden_origin');
    assert.equal(evil.s.rows.length, 0);
    const none = await run(body(), { origin: '' });
    assert.equal(none.res.status, 403);
    const noneOk = await run(body(), { origin: '' }, { env: { ONEBASE_ALLOW_NO_ORIGIN: '1' } });
    assert.equal(noneOk.res.status, 200);
    const pre = await handleFeedback(req(null, { method: 'OPTIONS' }), setup().deps);
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
    const preEvil = await handleFeedback(req(null, { method: 'OPTIONS', origin: 'https://evil.example' }), setup().deps);
    assert.equal(preEvil.status, 403);
  });
  test('logs hold only id, status and timing, never note or context', async () => {
    const { s } = await run(body({ images: [JPEG], context: { tab: 'PRIVATE-CONTEXT' } }));
    const bad = await run(body({ kind: 'nope', context: { tab: 'PRIVATE-CONTEXT' } }));
    const all = [...s.logs, ...bad.s.logs].join('\n');
    assert.ok(s.logs.length > 0);
    assert.ok(!all.includes(SECRET));
    assert.ok(!all.includes('PRIVATE-CONTEXT'));
    assert.match(s.logs[0], new RegExp(`id=${UUID} status=200`));
  });
});
