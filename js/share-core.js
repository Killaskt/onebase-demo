// Android share-to-OneBase (0.9.0, L6): the Web Share Target. manifest.webmanifest declares a POST (multipart) share
// target at ./share-target; sw.js catches that POST, keeps what was shared in IndexedDB (never sent anywhere) and answers 303
// to ./?share=1; the app then opens the import sheet with it (js/app.js handleShareLanding). iOS has no share target, so
// nothing changes there.
//
// This file is a CLASSIC script on purpose: sw.js loads it with importScripts(), the page and the Node tests import it as a
// module (it has no exports; it puts one object, OneBaseShare, on the global). Everything here is pure or takes its storage
// as an argument, so the service worker's handler can be tested without a service worker.
(function (root) {
  const SHARE_PATH = 'share-target'; // relative to the scope, same as share_target.action in the manifest
  const DB_NAME = 'onebase-share';
  const STORE = 'shares';
  const MAX_FILE_BYTES = 25 * 1024 * 1024; // a bigger file is dropped (the import itself reads up to 10 MB of text, photos are shrunk)
  const MAX_AGE_MS = 60 * 60 * 1000; // a share nobody opened within an hour is forgotten
  const MAX_FILES = 5;
  const DATA_TYPES = ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/json', 'text/json', 'text/tab-separated-values', 'text/plain'];
  const DATA_EXT = /\.(csv|tsv|json|txt)$/i;

  const extOk = (name) => DATA_EXT.test(String(name || ''));
  // What a shared file is: 'photo' (any image), 'data' (CSV, TSV, JSON or plain text) or null (not something OneBase reads).
  function classifyFile(f) {
    const type = String((f && f.type) || '').toLowerCase().split(';')[0].trim();
    if (type.startsWith('image/')) return 'photo';
    if (DATA_TYPES.includes(type) || extOk(f && f.name)) return 'data';
    // Android often calls a .csv "application/vnd.ms-excel" or "application/octet-stream"; the name decides.
    return null;
  }

  // The one thing to import from a share: { kind: 'photo'|'file'|'text'|'none', file?, text?, name?, why? }.
  // A readable file wins over text; a bare link is not data.
  function classifyShare(rec) {
    const files = (rec && Array.isArray(rec.files) ? rec.files : []);
    for (const f of files) {
      const k = classifyFile(f);
      if (k === 'photo') return { kind: 'photo', file: f, name: f.name };
      if (k === 'data') return { kind: 'file', file: f, name: f.name };
    }
    const text = String((rec && (rec.text || '')) || '').trim() || (files.length ? '' : String((rec && rec.title) || '').trim());
    if (text) {
      if (/^https?:\/\/\S+$/i.test(text)) return { kind: 'none', why: 'link' };
      return { kind: 'text', text, name: 'Shared text' };
    }
    return { kind: 'none', why: files.length || (rec && rec.skipped) ? 'unsupported' : 'empty' };
  }

  // Is this request the share target's POST?
  function isShareRequest(request, scope) {
    if (!request || request.method !== 'POST') return false;
    try {
      const u = new URL(request.url);
      const s = new URL(scope);
      return u.origin === s.origin && u.pathname === new URL(SHARE_PATH, s).pathname;
    } catch { return false; }
  }

  // The multipart form -> a record that can be stored: { title, text, files: [{ name, type, size, blob }], skipped }.
  function readShareForm(form) {
    const str = (k) => { const v = form.get(k); return typeof v === 'string' ? v.slice(0, 200000) : ''; };
    const files = []; let skipped = 0;
    for (const f of form.getAll('file')) {
      if (!f || typeof f === 'string') continue;
      if (files.length >= MAX_FILES || f.size > MAX_FILE_BYTES) { skipped++; continue; }
      files.push({ name: String(f.name || '').slice(0, 200), type: String(f.type || ''), size: f.size, blob: f });
    }
    return { title: str('title'), text: str('text'), files, skipped };
  }

  // The service worker's whole job for the POST: read the form, keep it, redirect to the app. Never throws; on any problem the
  // app opens anyway (?share=0) and says it could not read the share. `save(record)` is where it is kept.
  async function handleSharePost(request, { save, scope, now = () => Date.now() }) {
    let where = './?share=1';
    try {
      const rec = readShareForm(await request.formData());
      rec.at = now();
      await save(rec);
    } catch { where = './?share=0'; }
    return Response.redirect(new URL(where, scope).href, 303);
  }

  // ---------- where a share is kept (IndexedDB; the service worker writes, the page reads) ----------
  const idb = () => root.indexedDB;
  function openDb() {
    return new Promise((resolve, reject) => {
      const r = idb().open(DB_NAME, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('share store'));
    });
  }
  const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  async function saveShare(rec) {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear(); // only the latest share matters
      tx.objectStore(STORE).add(rec);
      await done(tx);
    } finally { db.close(); }
  }
  // The latest share that is still fresh, removed from the store. null when there is none.
  async function takeShare({ now = Date.now(), maxAge = MAX_AGE_MS } = {}) {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const all = await new Promise((resolve, reject) => { const q = tx.objectStore(STORE).getAll(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
      tx.objectStore(STORE).clear();
      await done(tx);
      const rec = all.sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      return rec && now - (rec.at || 0) <= maxAge ? rec : null;
    } finally { db.close(); }
  }

  root.OneBaseShare = { SHARE_PATH, MAX_FILE_BYTES, MAX_AGE_MS, MAX_FILES, classifyFile, classifyShare, isShareRequest, readShareForm, handleSharePost, saveShare, takeShare };
}(typeof self !== 'undefined' ? self : globalThis));
