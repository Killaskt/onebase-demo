// Feedback inbox: notes and pictures people send from inside the app (no DOM code here).
// Saved first in the hidden _ob_feedback table on this device (works offline), then uploaded to a
// Supabase project when js/feedback-config.js is filled in (see docs/feedback-setup.md).
// Only the note, pictures and the context passed in are ever sent. Never rows from user tables.
//
// How js/app.js uses this:
//   - `await saveFeedback({ kind, note, images, context })` while this tab is the writer, then
//     `syncFeedback()` in the background (it never throws and does nothing when not configured).
//   - `listFeedback()` / `pendingCount()` / `isConfigured()` only read.
import { VERSION } from './version.js';
import { query, run, batch } from './db.js';
import { FEEDBACK } from './feedback-config.js';

// Keep in step with CACHE in sw.js.
export { VERSION };

export const FEEDBACK_SQL = 'CREATE TABLE IF NOT EXISTS _ob_feedback (id TEXT PRIMARY KEY, created_at TEXT, kind TEXT, note TEXT, context TEXT, images TEXT, status TEXT, remote_id TEXT, error TEXT)';

export const KINDS = ['bug', 'idea', 'other'];
export const MAX_IMAGES = 3;
const MAX_NOTE = 4000;

const config = () => {
  const o = (typeof globalThis !== 'undefined' && globalThis.__obFeedbackConfig) || null;
  if (o) return { ...FEEDBACK, ...o };
  // Automated runs (tests in Node, browsers driven by a test tool) must never post to the real
  // inbox: the built-in config only applies in a real browser.
  const real = typeof document !== 'undefined' && typeof navigator !== 'undefined' && !navigator.webdriver;
  return real ? { ...FEEDBACK } : { ...FEEDBACK, url: '', anonKey: '' };
};
export function isConfigured() {
  const c = config();
  return !!(c.url && c.anonKey);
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

function toBytes(dataUrl) {
  const b64 = String(dataUrl).slice(String(dataUrl).indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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
export function syncFeedback({ fetchImpl } = {}) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const res = { sent: 0, failed: 0, skipped: false };
    try {
      if (!isConfigured()) { res.skipped = true; return res; }
      const f = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
      if (!f) { res.skipped = true; return res; }
      const c = config();
      const base = String(c.url).replace(/\/+$/, '');
      const auth = { apikey: c.anonKey, Authorization: `Bearer ${c.anonKey}` };
      const rows = listFeedback().filter((r) => r.status === 'pending' || r.status === 'failed').reverse();
      for (const r of rows) {
        try {
          const day = String(r.created_at || new Date().toISOString()).slice(0, 10);
          const paths = [];
          for (let n = 0; n < r.images.length; n++) {
            const path = `${day}/${r.id}-${n + 1}.jpg`;
            const up = await f(`${base}/storage/v1/object/${c.bucket}/${path}`, {
              method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: toBytes(r.images[n]),
            });
            // 409 or a "Duplicate" 400: an earlier attempt already stored this picture.
            if (!up.ok && up.status !== 409) throw new Error(`Picture upload failed (${up.status})`);
            paths.push(path);
          }
          const ctx = r.context || {};
          const row = {
            id: r.id, created_at: r.created_at, kind: r.kind, note: r.note, app_version: VERSION,
            interface_name: (ctx.interface && ctx.interface.name) || null, screen: ctx.screen || null,
            context: ctx, image_paths: paths, device: ctx.device || {},
          };
          const ins = await f(`${base}/rest/v1/${c.table}`, {
            method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row),
          });
          if (!ins.ok && ins.status !== 409) throw new Error(`Saving feedback failed (${ins.status})`);
          await run("UPDATE _ob_feedback SET status = 'sent', remote_id = ?, images = '[]', error = NULL WHERE id = ?", [r.id, r.id]);
          res.sent++;
        } catch (e) {
          res.failed++;
          try { await run("UPDATE _ob_feedback SET status = 'failed', error = ? WHERE id = ?", [clip(e && e.message || e), r.id]); } catch { /* ignore */ }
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
