// Feedback inbox: notes and pictures people send from inside the app (no DOM code here).
// Saved first in the hidden _ob_feedback table on this device (works offline), then uploaded with
// one POST to the OneBase feedback function (js/feedback-config.js has its public URL; there is no
// key anywhere in the app) only when both are true: an endpoint is configured and the person has
// accepted the v2 inbox opt-in. Only the note, pictures and the context passed in are ever sent.
// Never rows from user tables.
//
// How js/app.js uses this:
//   - `await saveFeedback({ kind, note, images, context })` while this tab is the writer, then
//     `syncFeedback()` in the background (it never throws, and does nothing when not configured
//     or when inbox consent has not been granted).
//   - `listFeedback()` / `pendingCount()` / `isConfigured()` / `inboxConsent()` only read.
import { VERSION } from './version.js';
import { query, run, batch } from './db.js';
import { FEEDBACK } from './feedback-config.js';

// Keep in step with CACHE in sw.js.
export { VERSION };

export const FEEDBACK_SQL = 'CREATE TABLE IF NOT EXISTS _ob_feedback (id TEXT PRIMARY KEY, created_at TEXT, kind TEXT, note TEXT, context TEXT, images TEXT, status TEXT, remote_id TEXT, error TEXT)';

export const KINDS = ['bug', 'idea', 'other'];
export const MAX_IMAGES = 3;
const MAX_NOTE = 4000;

// Versioned so a previous "inbox was enabled" flag is not treated as consent.
export const INBOX_CONSENT_KEY = 'onebase.feedbackInboxConsent';
export const INBOX_CONSENT_VERSION = 'v2';

const readStore = (k) => {
  try { return globalThis.localStorage.getItem(k); } catch { return null; }
};
const writeStore = (k, v) => {
  try { globalThis.localStorage.setItem(k, v); } catch { /* storage unavailable */ }
};

// 'granted' | 'denied' | null (null = not asked, or an old/unknown value that must not count).
export function inboxConsent() {
  const raw = readStore(INBOX_CONSENT_KEY);
  if (raw === `${INBOX_CONSENT_VERSION}:1`) return 'granted';
  if (raw === `${INBOX_CONSENT_VERSION}:0`) return 'denied';
  return null;
}
export function hasInboxConsent() {
  return inboxConsent() === 'granted';
}
export function setInboxConsent(allowed) {
  writeStore(INBOX_CONSENT_KEY, allowed ? `${INBOX_CONSENT_VERSION}:1` : `${INBOX_CONSENT_VERSION}:0`);
}

const config = () => {
  const o = (typeof globalThis !== 'undefined' && globalThis.__obFeedbackConfig) || null;
  if (o) return { ...FEEDBACK, ...o };
  // Automated runs (tests in Node, browsers driven by a test tool) must never post to the real
  // inbox: the built-in config only applies in a real browser.
  const real = typeof document !== 'undefined' && typeof navigator !== 'undefined' && !navigator.webdriver;
  return real ? { ...FEEDBACK } : { ...FEEDBACK, endpoint: '' };
};
export function isConfigured() {
  return !!config().endpoint;
}

const uuid = () => {
  const c = globalThis.crypto;
  if (c && c.randomUUID) return c.randomUUID();
  const h = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${h(8)}-${h(4)}-4${h(3)}-a${h(3)}-${h(12)}`;
};

const parse = (s, fallback) => { try { const v = JSON.parse(s); return v == null ? fallback : v; } catch { return fallback; } };

export async function saveFeedback({ kind, note, images, context } = {}) {
  const id = uuid();
  const imgs = (Array.isArray(images) ? images : []).filter((x) => typeof x === 'string' && x.startsWith('data:')).slice(0, MAX_IMAGES);
  await batch((exec) => {
    exec(FEEDBACK_SQL);
    exec('INSERT INTO _ob_feedback (id, created_at, kind, note, context, images, status, remote_id, error) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)', [
      id, new Date().toISOString(), KINDS.includes(kind) ? kind : 'other', String(note == null ? '' : note).trim().slice(0, MAX_NOTE),
      JSON.stringify(context && typeof context === 'object' ? context : {}), JSON.stringify(imgs), 'pending',
    ]);
  });
  return id;
}

// Newest first. [] when the table does not exist yet. context and images are parsed.
export function listFeedback() {
  try {
    return query('SELECT * FROM _ob_feedback ORDER BY created_at DESC, rowid DESC').map((r) => ({
      ...r, context: parse(r.context, {}), images: parse(r.images, []),
    }));
  } catch {
    return [];
  }
}

export async function deleteFeedback(id) {
  try {
    await run(FEEDBACK_SQL);
    await run('DELETE FROM _ob_feedback WHERE id = ?', [String(id)]);
  } catch (e) { console.error(e); }
}

export function pendingCount() {
  try {
    return Number(query("SELECT COUNT(*) AS n FROM _ob_feedback WHERE status IN ('pending', 'failed')")[0].n) || 0;
  } catch {
    return 0;
  }
}

// The base64 part of a stored data URL (the stored pictures are JPEGs).
const toBase64 = (dataUrl) => String(dataUrl).slice(String(dataUrl).indexOf(',') + 1);

// What the person sees when the function says no, in plain words.
const SERVER_MESSAGES = {
  rate_limited: 'Too many reports today; it will retry tomorrow',
  paused: 'The feedback inbox is paused right now; it will retry later',
  forbidden_origin: 'The inbox does not accept reports from this site',
  too_large: 'That report or a picture was too large to send',
  bad_request: 'The inbox could not read this report',
  upstream: 'The inbox had a problem; it will retry later',
  server: 'The inbox had a problem; it will retry later',
};
// Errors after which the rest of the queue should not be tried in this run.
const STOP_CODES = ['rate_limited', 'paused', 'forbidden_origin'];

class SendError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

const clip = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, 300);

// The same thing a person would paste to the developer.
export function feedbackAsText(rows) {
  return (rows || []).map((r) => {
    const c = r.context || {};
    const where = [c.interface && c.interface.name, c.screen].filter(Boolean).join(' / ') || (c.tab || '');
    const n = (r.images || []).length;
    return `[${r.kind}] ${String(r.created_at || '').slice(0, 16).replace('T', ' ')}${where ? ` (${where})` : ''}${n ? ` [${n} picture${n === 1 ? '' : 's'} on this device]` : ''}\n${r.note}`;
  }).join('\n\n---\n\n');
}

let inFlight = null;

// Uploads every pending or failed entry. Resolves { sent, failed, skipped }; never rejects.
// Refuses to upload when the inbox is not configured or v2 consent has not been granted.
export function syncFeedback({ fetchImpl } = {}) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const res = { sent: 0, failed: 0, skipped: false };
    try {
      if (!isConfigured() || !hasInboxConsent()) { res.skipped = true; return res; }
      const f = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
      if (!f) { res.skipped = true; return res; }
      const c = config();
      const rows = listFeedback().filter((r) => r.status === 'pending' || r.status === 'failed').reverse();
      for (const r of rows) {
        try {
          const ctx = r.context || {};
          const body = {
            id: r.id, kind: r.kind, note: r.note, app_version: VERSION,
            interface_name: (ctx.interface && ctx.interface.name) || null, screen: ctx.screen || null,
            context: ctx, device: ctx.device || {}, images: r.images.map(toBase64),
          };
          const resp = await f(c.endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          });
          if (!resp.ok) {
            let code = '';
            try { const j = await resp.json(); code = (j && j.error && j.error.code) || ''; } catch { /* no body */ }
            throw new SendError(SERVER_MESSAGES[code] || `The inbox said no (${resp.status})`, code);
          }
          await run("UPDATE _ob_feedback SET status = 'sent', remote_id = ?, images = '[]', error = NULL WHERE id = ?", [r.id, r.id]);
          res.sent++;
        } catch (e) {
          res.failed++;
          const msg = e instanceof SendError ? e.message : (e && e.message) || e;
          try { await run("UPDATE _ob_feedback SET status = 'failed', error = ? WHERE id = ?", [clip(msg), r.id]); } catch { /* ignore */ }
          if (e instanceof SendError && STOP_CODES.includes(e.code)) break;
        }
      }
    } catch (e) {
      res.failed++;
      console.error(e);
    }
    return res;
  })();
  inFlight.finally(() => { inFlight = null; });
  return inFlight;
}
