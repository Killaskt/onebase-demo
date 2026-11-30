// Saved "New interface" chats, so a conversation (and the app the agent generated from it) is
// never lost by leaving the screen, reloading or the app being closed. Stored only on the device
// in the hidden _ob_drafts table. No DOM here.
//
// js/app.js saves through saveDraft() while this tab is the writer; listDrafts()/getDraft() only
// read, so they work in a read-only tab and return []/null when the table does not exist yet.
import { query, run, batch } from './db.js';

export const DRAFTS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_drafts (id TEXT PRIMARY KEY, title TEXT, chat TEXT, spec TEXT, created_at TEXT, updated_at TEXT, installed_as TEXT)';

const TITLE_LEN = 40;

const hasUserMessage = (chat) => Array.isArray(chat) && chat.some((m) => m && m.role === 'user' && String(m.text || '').trim());

// The generated app's name, else the first thing the user asked for.
export function draftTitle(chat, spec) {
  if (spec && typeof spec.name === 'string' && spec.name.trim()) return spec.name.trim();
  const first = (Array.isArray(chat) ? chat : []).find((m) => m && m.role === 'user' && String(m.text || '').trim());
  const t = first ? String(first.text).replace(/\s+/g, ' ').trim() : '';
  return t.length > TITLE_LEN ? `${t.slice(0, TITLE_LEN - 1).trimEnd()}…` : t;
}

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const fromRow = (r) => ({
  id: r.id, title: r.title || '', chat: parse(r.chat) || [], spec: r.spec ? parse(r.spec) : null,
  created_at: r.created_at, updated_at: r.updated_at, installed_as: r.installed_as || null,
});

// Upsert. Nothing is stored when the chat has no user message. If the generated app changes,
// the "installed" mark is dropped (the new app has not been installed). Returns the id or null.
export async function saveDraft({ id, chat, spec }) {
  if (!id || !hasUserMessage(chat)) return null;
  const specJson = spec ? JSON.stringify(spec) : null;
  const chatJson = JSON.stringify(chat);
  const title = draftTitle(chat, spec);
  const now = new Date().toISOString();
  await batch((exec) => {
    exec(DRAFTS_SQL);
    const prev = query('SELECT spec, created_at, installed_as FROM _ob_drafts WHERE id = ?', [id])[0];
    const installed = prev && prev.spec === specJson ? prev.installed_as : null;
    exec('INSERT OR REPLACE INTO _ob_drafts (id, title, chat, spec, created_at, updated_at, installed_as) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, title, chatJson, specJson, prev ? prev.created_at : now, now, installed]);
  });
  return id;
}

// Newest updated first. [] when the table does not exist yet.
export function listDrafts() {
  try {
    return query('SELECT * FROM _ob_drafts ORDER BY updated_at DESC, rowid DESC').map(fromRow);
  } catch {
    return [];
  }
}

export function getDraft(id) {
  try {
    const r = query('SELECT * FROM _ob_drafts WHERE id = ?', [id])[0];
    return r ? fromRow(r) : null;
  } catch {
    return null;
  }
}

export async function deleteDraft(id) {
  await run(DRAFTS_SQL);
  await run('DELETE FROM _ob_drafts WHERE id = ?', [id]);
}

export async function markInstalled(id, ifaceId) {
  await run(DRAFTS_SQL);
  await run('UPDATE _ob_drafts SET installed_as = ? WHERE id = ?', [ifaceId || null, id]);
}

// "Just now", "5 min ago", "2 h ago", "Yesterday", "3 days ago", else the date.
export function relTime(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'Just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
