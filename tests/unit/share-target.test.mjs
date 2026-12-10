// Android share-to-OneBase (0.9.0, L6): the manifest share_target, the service worker's POST handler (js/share-core.js, run
// both directly and through the real sw.js in a sandbox), what is kept and for how long, and what a share is classified as.
// No browser, no network.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import '../../js/share-core.js';

const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const S = globalThis.OneBaseShare;
const SCOPE = 'https://killaskt.github.io/onebase-demo/';
const post = (parts, url = `${SCOPE}share-target`) => {
  const fd = new FormData();
  for (const [k, v] of parts) fd.append(k, v);
  return new Request(url, { method: 'POST', body: fd });
};
const csvFile = (name = 'strong.csv', body = 'Date,Weight\n2024-01-01,5\n', type = 'text/csv') => new File([body], name, { type });

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

describe('the manifest', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  test('a POST multipart share target inside the scope, with title, text and the file types OneBase reads', () => {
    const t = m.share_target;
    assert.equal(t.method, 'POST');
    assert.equal(t.enctype, 'multipart/form-data');
    assert.equal(new URL(t.action, `${SCOPE}`).pathname, new URL(S.SHARE_PATH, SCOPE).pathname);
    assert.equal(m.scope, './');
    assert.equal(t.params.title, 'title'); assert.equal(t.params.text, 'text');
    const f = t.params.files[0];
    assert.equal(f.name, 'file');
    for (const type of ['text/csv', 'application/json', 'text/tab-separated-values', 'text/plain', 'image/*']) assert.ok(f.accept.includes(type), type);
  });
});

describe('the POST handler', () => {
  test('keeps the shared file and text, then answers 303 to ./?share=1', async () => {
    let saved;
    const res = await S.handleSharePost(post([['title', 'Workouts'], ['text', 'hello'], ['file', csvFile()]]), { save: async (r) => { saved = r; }, scope: SCOPE, now: () => 1234 });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `${SCOPE}?share=1`);
    assert.equal(saved.title, 'Workouts'); assert.equal(saved.text, 'hello'); assert.equal(saved.at, 1234);
    assert.equal(saved.files.length, 1);
    assert.deepEqual([saved.files[0].name, saved.files[0].type, saved.files[0].size], ['strong.csv', 'text/csv', 25]);
    assert.equal(await saved.files[0].blob.text(), 'Date,Weight\n2024-01-01,5\n');
  });
  test('a share with only text works; a file too big or beyond five files is dropped and counted', async () => {
    let saved;
    await S.handleSharePost(post([['text', 'a,b\n1,2']]), { save: async (r) => { saved = r; }, scope: SCOPE });
    assert.deepEqual([saved.text.replace(/\r\n/g, '\n'), saved.files.length], ['a,b\n1,2', 0]); // multipart forms use CRLF; the CSV reader accepts both
    const many = Array.from({ length: 7 }, (_, i) => ['file', csvFile(`f${i}.csv`)]);
    await S.handleSharePost(post(many), { save: async (r) => { saved = r; }, scope: SCOPE });
    assert.equal(saved.files.length, S.MAX_FILES); assert.equal(saved.skipped, 2);
    const big = { size: S.MAX_FILE_BYTES + 1, name: 'x.csv', type: 'text/csv' };
    const rec = S.readShareForm({ get: () => null, getAll: () => [big, csvFile()] });
    assert.deepEqual([rec.files.length, rec.skipped], [1, 1]);
  });
  test('when it cannot keep the share or read the form, the app still opens (?share=0); it never throws', async () => {
    let res = await S.handleSharePost(post([['text', 'x']]), { save: async () => { throw new Error('disk full'); }, scope: SCOPE });
    assert.equal(res.status, 303); assert.equal(res.headers.get('location'), `${SCOPE}?share=0`);
    res = await S.handleSharePost(new Request(`${SCOPE}share-target`, { method: 'POST', body: 'not multipart', headers: { 'content-type': 'multipart/form-data; boundary=zzz' } }), { save: async () => {}, scope: SCOPE });
    assert.equal(res.headers.get('location'), `${SCOPE}?share=0`);
  });
  test('only a POST to the share path counts', () => {
    assert.equal(S.isShareRequest(post([]), SCOPE), true);
    assert.equal(S.isShareRequest(new Request(`${SCOPE}share-target`), SCOPE), false); // GET
    assert.equal(S.isShareRequest(post([], `${SCOPE}other`), SCOPE), false);
    assert.equal(S.isShareRequest(post([], 'https://evil.test/onebase-demo/share-target'), SCOPE), false);
    assert.equal(S.isShareRequest(post([], `${SCOPE}share-target?x=1`), SCOPE), true);
    assert.equal(S.isShareRequest(null, SCOPE), false);
  });
});

describe('what is kept', () => {
  test('save then take returns the file with its bytes, once; only the latest share is kept', async () => {
    await S.saveShare({ title: '', text: 'old', files: [], skipped: 0, at: 1000 });
    await S.saveShare({ title: 't', text: '', files: [{ name: 'a.csv', type: 'text/csv', size: 3, blob: new Blob(['a,b']) }], skipped: 0, at: 2000 });
    const got = await S.takeShare({ now: 3000 });
    assert.equal(got.files[0].name, 'a.csv');
    assert.equal(await got.files[0].blob.text(), 'a,b');
    assert.equal(await S.takeShare({ now: 3000 }), null);
  });
  test('a share nobody opened for an hour is forgotten, and nothing in the store reads as nothing', async () => {
    assert.equal(await S.takeShare(), null);
    await S.saveShare({ title: '', text: 'x', files: [], at: 0 });
    assert.equal(await S.takeShare({ now: S.MAX_AGE_MS + 1 }), null);
    assert.equal(await S.takeShare({ now: 0 }), null); // and it was cleared
  });
});

describe('what a share is', () => {
  const f = (name, type) => ({ name, type, size: 5, blob: new Blob(['x']) });
  test('images are photos; CSV, TSV, JSON and plain text are files; the name decides when the type is vague', () => {
    assert.equal(S.classifyFile({ name: 'a.jpg', type: 'image/jpeg' }), 'photo');
    assert.equal(S.classifyFile({ name: 'a.heic', type: 'image/heic' }), 'photo');
    for (const [n, t] of [['a.csv', 'text/csv'], ['a.json', 'application/json'], ['a.tsv', 'text/tab-separated-values'], ['a.txt', 'text/plain'], ['export.csv', 'application/vnd.ms-excel'], ['data.csv', 'application/octet-stream'], ['x.csv', 'text/csv; charset=utf-8']]) assert.equal(S.classifyFile({ name: n, type: t }), 'data', n);
    for (const [n, t] of [['a.pdf', 'application/pdf'], ['a.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], ['a.zip', 'application/zip'], ['', '']]) assert.equal(S.classifyFile({ name: n, type: t }), null, n);
  });
  test('a readable file wins over text; photo and file kinds carry the file', () => {
    assert.equal(S.classifyShare({ files: [f('a.csv', 'text/csv')], text: 'ignored' }).kind, 'file');
    assert.equal(S.classifyShare({ files: [f('a.pdf', 'application/pdf'), f('r.jpg', 'image/jpeg')] }).kind, 'photo');
    assert.equal(S.classifyShare({ files: [f('r.jpg', 'image/jpeg')] }).file.name, 'r.jpg');
  });
  test('text is data to import unless it is only a link; a title stands in when nothing else was shared', () => {
    assert.deepEqual(S.classifyShare({ text: 'a,b\n1,2' }), { kind: 'text', text: 'a,b\n1,2', name: 'Shared text' });
    assert.deepEqual(S.classifyShare({ text: 'https://docs.google.com/spreadsheets/d/abc' }), { kind: 'none', why: 'link' });
    assert.equal(S.classifyShare({ title: 'a,b\n1,2', text: '' }).kind, 'text');
    assert.equal(S.classifyShare({ files: [f('a.pdf', 'application/pdf')], text: 'x,y\n1,2' }).kind, 'text');
  });
  test('nothing usable says why', () => {
    assert.deepEqual(S.classifyShare({}), { kind: 'none', why: 'empty' });
    assert.deepEqual(S.classifyShare({ files: [f('a.pdf', 'application/pdf')] }), { kind: 'none', why: 'unsupported' });
    assert.deepEqual(S.classifyShare({ files: [], skipped: 1 }), { kind: 'none', why: 'unsupported' });
    assert.deepEqual(S.classifyShare(null), { kind: 'none', why: 'empty' });
  });
});

describe('sw.js, run for real in a sandbox', () => {
  function loadSw() {
    const listeners = {};
    const ctx = vm.createContext({ Request, Response, URL, Promise, console, indexedDB: globalThis.indexedDB, FormData, Blob, File, caches: { open: async () => ({ put() {}, addAll: async () => {} }), keys: async () => [], match: async () => null }, fetch: async () => new Response('net') });
    ctx.self = ctx;
    ctx.importScripts = (f) => vm.runInContext(read(f), ctx, { filename: f });
    ctx.addEventListener = (n, fn) => { listeners[n] = fn; };
    ctx.registration = { scope: SCOPE }; ctx.location = new URL(`${SCOPE}sw.js`);
    ctx.skipWaiting = () => {}; ctx.clients = { claim: async () => {} };
    vm.runInContext(read('sw.js'), ctx, { filename: 'sw.js' });
    return { ctx, listeners };
  }
  const fire = async (listeners, request) => { let p; listeners.fetch({ request, respondWith: (x) => { p = x; } }); return p ? p : null; };

  test('the share POST is answered with a 303 and the share is in the store for the app; the page can take it', async () => {
    const { listeners } = loadSw();
    const p = await fire(listeners, post([['file', csvFile('mine.csv', 'a,b\n1,2')], ['text', '']]));
    assert.ok(p, 'respondWith was called');
    const res = await p;
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `${SCOPE}?share=1`);
    const got = await S.takeShare();
    assert.equal(got.files[0].name, 'mine.csv');
    assert.equal(await got.files[0].blob.text(), 'a,b\n1,2');
  });
  test('ordinary requests are not touched: a GET is left to the normal handler, a POST elsewhere is ignored', async () => {
    const { listeners } = loadSw();
    assert.ok(await fire(listeners, new Request(`${SCOPE}index.html`)), 'GET handled by the cache logic');
    assert.equal(await fire(listeners, new Request(`${SCOPE}api`, { method: 'POST', body: 'x' })), null);
  });
  test('the service worker loads the shared file with importScripts and precaches it', () => {
    const sw = read('sw.js');
    assert.match(sw, /importScripts\('js\/share-core\.js'\)/);
    assert.match(sw, /'js\/share-core\.js',/);
    assert.match(sw, /'js\/import-photo\.js',/);
  });
});
