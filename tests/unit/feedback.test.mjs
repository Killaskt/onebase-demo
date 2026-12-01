// js/feedback.js against fake-indexeddb and the vendored sql.js, with a mocked fetch.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { FEEDBACK_SQL, saveFeedback, listFeedback, deleteFeedback, pendingCount, isConfigured, syncFeedback, feedbackAsText, VERSION, inboxConsent, hasInboxConsent, setInboxConsent, INBOX_CONSENT_KEY, INBOX_CONSENT_VERSION } from '../../js/feedback.js';
import { META_SQL } from '../../js/seed.js';

async function boot() {
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const CTX = { interface: { id: 'i1', name: 'Gym' }, screen: 'history', device: { language: 'en' } };
const CFG = { endpoint: 'https://inbox.test/functions/v1/feedback' };

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  delete globalThis.__obFeedbackConfig;
  try { globalThis.localStorage.removeItem(INBOX_CONSENT_KEY); } catch { /* ignore */ }
  await boot();
});

const fakeFetch = (status = 200, code) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => (code ? { error: { code, message: 'x' } } : { ok: true }) };
  };
  fn.calls = calls;
  return fn;
};

describe('feedback store', () => {
  test('the table is part of the meta tables', () => {
    assert.ok(META_SQL.includes(FEEDBACK_SQL));
  });
  test('listing before the table exists is empty; saving creates it', async () => {
    assert.deepEqual(listFeedback(), []);
    assert.equal(pendingCount(), 0);
    const id = await saveFeedback({ kind: 'bug', note: '  It broke  ', images: [IMG, 'nope'], context: CTX });
    const rows = listFeedback();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, id);
    assert.equal(rows[0].kind, 'bug');
    assert.equal(rows[0].note, 'It broke');
    assert.equal(rows[0].status, 'pending');
    assert.deepEqual(rows[0].images, [IMG]);
    assert.equal(rows[0].context.interface.name, 'Gym');
    assert.equal(pendingCount(), 1);
  });
  test('unknown kinds become other, newest first, delete removes', async () => {
    const a = await saveFeedback({ kind: 'weird', note: 'a' });
    await saveFeedback({ kind: 'idea', note: 'b' });
    assert.equal(listFeedback()[0].note, 'b');
    assert.equal(listFeedback()[1].kind, 'other');
    await deleteFeedback(a);
    assert.deepEqual(listFeedback().map((r) => r.note), ['b']);
  });
  test('copy text lists kind, place and note', async () => {
    await saveFeedback({ kind: 'idea', note: 'Dark chart colours', images: [IMG], context: CTX });
    const t = feedbackAsText(listFeedback());
    assert.match(t, /\[idea\]/);
    assert.match(t, /Gym \/ history/);
    assert.match(t, /Dark chart colours/);
    assert.match(t, /1 picture/);
  });
});

describe('syncFeedback', () => {
  test('not configured: no fetch calls, rows stay pending', async () => {
    await saveFeedback({ kind: 'bug', note: 'x', images: [IMG] });
    assert.equal(isConfigured(), false);
    const f = fakeFetch();
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(f.calls.length, 0);
    assert.equal(r.skipped, true);
    assert.equal(listFeedback()[0].status, 'pending');
  });
  test('one POST with the report and base64 pictures; marks sent and drops image data', async () => {
    globalThis.__obFeedbackConfig = CFG;
    setInboxConsent(true);
    assert.equal(isConfigured(), true);
    const id = await saveFeedback({ kind: 'bug', note: 'Broken', images: [IMG, IMG], context: CTX });
    const f = fakeFetch();
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(r.sent, 1);
    assert.equal(f.calls.length, 1);
    const c = f.calls[0];
    assert.equal(c.url, CFG.endpoint);
    assert.equal(c.init.method, 'POST');
    assert.deepEqual(Object.keys(c.init.headers), ['Content-Type']);
    assert.equal(c.init.headers['Content-Type'], 'application/json');
    const body = JSON.parse(c.init.body);
    assert.equal(body.id, id);
    assert.equal(body.kind, 'bug');
    assert.equal(body.note, 'Broken');
    assert.equal(body.app_version, VERSION);
    assert.equal(body.interface_name, 'Gym');
    assert.equal(body.screen, 'history');
    assert.deepEqual(body.images, ['/9j/4AAQSkZJRg==', '/9j/4AAQSkZJRg==']);
    assert.deepEqual(body.device, { language: 'en' });
    assert.equal(body.context.interface.id, 'i1');
    const row = listFeedback()[0];
    assert.equal(row.status, 'sent');
    assert.deepEqual(row.images, []);
    assert.equal(row.note, 'Broken');
    assert.equal(pendingCount(), 0);
  });
  test('a failed upload marks failed, keeps images, and a retry can succeed', async () => {
    globalThis.__obFeedbackConfig = CFG;
    setInboxConsent(true);
    await saveFeedback({ kind: 'bug', note: 'n', images: [IMG] });
    const bad = fakeFetch(500);
    const r = await syncFeedback({ fetchImpl: bad });
    assert.equal(r.failed, 1);
    assert.equal(bad.calls.length, 1);
    let row = listFeedback()[0];
    assert.equal(row.status, 'failed');
    assert.match(row.error, /500/);
    assert.deepEqual(row.images, [IMG]);
    assert.equal(pendingCount(), 1);
    await syncFeedback({ fetchImpl: fakeFetch() });
    row = listFeedback()[0];
    assert.equal(row.status, 'sent');
  });
  test('server error codes become plain words, and rate limiting stops the run', async () => {
    globalThis.__obFeedbackConfig = CFG;
    setInboxConsent(true);
    await saveFeedback({ kind: 'bug', note: 'a' });
    await saveFeedback({ kind: 'bug', note: 'b' });
    const f = fakeFetch(429, 'rate_limited');
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(f.calls.length, 1);
    assert.equal(r.failed, 1);
    assert.equal(listFeedback().find((x) => x.status === 'failed').error, 'Too many reports today; it will retry tomorrow');
    const p = fakeFetch(503, 'paused');
    await syncFeedback({ fetchImpl: p });
    assert.match(listFeedback().find((x) => x.status === 'failed').error, /paused/);
  });
  test('the real endpoint is ignored outside a browser (automated runs)', () => {
    assert.equal(isConfigured(), false);
  });
  test('never throws, even when fetch rejects', async () => {
    globalThis.__obFeedbackConfig = CFG;
    setInboxConsent(true);
    await saveFeedback({ kind: 'idea', note: 'n' });
    const r = await syncFeedback({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
    assert.equal(r.failed, 1);
    assert.equal(listFeedback()[0].status, 'failed');
    assert.match(listFeedback()[0].error, /Failed to fetch/);
  });
});

describe('inbox consent', () => {
  test('default is off, and old or unversioned flags are not consent', () => {
    assert.equal(inboxConsent(), null);
    assert.equal(hasInboxConsent(), false);
    for (const v of ['1', 'true', 'granted', 'v1:1', 'yes', INBOX_CONSENT_VERSION]) {
      globalThis.localStorage.setItem(INBOX_CONSENT_KEY, v);
      assert.equal(inboxConsent(), null, v);
      assert.equal(hasInboxConsent(), false, v);
    }
  });
  test('setInboxConsent is remembered as v2 granted or denied', () => {
    setInboxConsent(true);
    assert.equal(inboxConsent(), 'granted');
    assert.equal(hasInboxConsent(), true);
    assert.equal(globalThis.localStorage.getItem(INBOX_CONSENT_KEY), `${INBOX_CONSENT_VERSION}:1`);
    setInboxConsent(false);
    assert.equal(inboxConsent(), 'denied');
    assert.equal(hasInboxConsent(), false);
    assert.equal(globalThis.localStorage.getItem(INBOX_CONSENT_KEY), `${INBOX_CONSENT_VERSION}:0`);
  });
  test('configured but no consent: no fetch calls, rows stay pending', async () => {
    globalThis.__obFeedbackConfig = CFG;
    await saveFeedback({ kind: 'bug', note: 'x', images: [IMG] });
    assert.equal(isConfigured(), true);
    assert.equal(hasInboxConsent(), false);
    const f = fakeFetch();
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(f.calls.length, 0);
    assert.equal(r.skipped, true);
    assert.equal(listFeedback()[0].status, 'pending');
  });
  test('denied consent: no upload even when configured', async () => {
    globalThis.__obFeedbackConfig = CFG;
    setInboxConsent(false);
    await saveFeedback({ kind: 'bug', note: 'x' });
    const f = fakeFetch();
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(f.calls.length, 0);
    assert.equal(r.skipped, true);
    assert.equal(listFeedback()[0].status, 'pending');
  });
  test('empty config: no upload even after consent is granted', async () => {
    setInboxConsent(true);
    await saveFeedback({ kind: 'bug', note: 'x' });
    assert.equal(isConfigured(), false);
    const f = fakeFetch();
    const r = await syncFeedback({ fetchImpl: f });
    assert.equal(f.calls.length, 0);
    assert.equal(r.skipped, true);
    assert.equal(listFeedback()[0].status, 'pending');
  });
});

// The version lives in js/version.js; the service worker cache name must carry the same number.
import { readFileSync as rfs } from 'node:fs';
import { VERSION as APP_VERSION } from '../../js/version.js';
test('version is 0.x.y and sw.js CACHE matches it', () => {
  assert.match(APP_VERSION, /^0\.\d+\.\d+$/);
  const sw = rfs(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes(`const CACHE = 'onebase-${APP_VERSION}'`));
  assert.ok(sw.includes("'js/version.js'"));
});
