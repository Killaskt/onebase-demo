// Gap log: things a user asked for that the spec vocabulary cannot do yet.
// Stored only on the device in the hidden _ob_gaps table. Nothing is uploaded.
//
// How js/app.js should use this:
//   - After askModel() returns, call `await recordGaps(out.gaps, ifaceName)` when out.gaps is
//     non-empty (ifaceName is the interface's name, or the name of the one being created).
//     It is safe to call with [] / undefined, and it creates the table itself if an older
//     database does not have it yet (the table is also in META_SQL, so new databases, restores
//     and ensureMeta() get it). Call it only while this tab is the writer.
//   - My Base (Reports): `listGaps()` returns rows newest first ({id, text, iface, at}); render them under
//     "Things OneBase couldn't do yet". The Copy button copies `gapsAsText()`; a Clear button
//     calls `await clearGaps()`.
//   - listGaps() and gapsAsText() only read, so they work in a read-only tab and return []/''
//     when the table does not exist.
import { query, run, batch } from './db.js';

export const GAPS_SQL = 'CREATE TABLE IF NOT EXISTS _ob_gaps (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT, iface TEXT, at TEXT)';

const MAX_LEN = 200;

// Clean one line from the model: single spaces, no list bullets, at most 200 characters.
const clean = (s) => String(s == null ? '' : s)
  .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, MAX_LEN);

// Stores each line with today's timestamp and the interface name. Identical text for the same
// interface is stored once (also within one call). Returns how many rows were added.
export async function recordGaps(lines, ifaceName = '') {
  const texts = [...new Set((Array.isArray(lines) ? lines : []).map(clean).filter(Boolean))];
  if (!texts.length) return 0;
  const iface = String(ifaceName || '');
  let added = 0;
  await batch((exec) => {
    exec(GAPS_SQL);
    const have = new Set(query('SELECT text FROM _ob_gaps WHERE iface = ?', [iface]).map((r) => r.text));
    const at = new Date().toISOString();
    for (const t of texts) {
      if (have.has(t)) continue;
      exec('INSERT INTO _ob_gaps (text, iface, at) VALUES (?, ?, ?)', [t, iface, at]);
      added++;
    }
  });
  return added;
}

// Newest first. [] when the table does not exist yet.
export function listGaps() {
  try {
    return query('SELECT id, text, iface, at FROM _ob_gaps ORDER BY id DESC');
  } catch {
    return [];
  }
}

export async function clearGaps() {
  await run(GAPS_SQL);
  await run('DELETE FROM _ob_gaps');
}

// Plain text for the Copy button: one "- text (interface, date)" line per gap.
export function gapsAsText() {
  const rows = listGaps();
  if (!rows.length) return '';
  const lines = rows.map((r) => `- ${r.text}${r.iface ? ` (${r.iface}, ${String(r.at || '').slice(0, 10)})` : ` (${String(r.at || '').slice(0, 10)})`}`);
  return `Things OneBase couldn't do yet:\n${lines.join('\n')}`;
}
