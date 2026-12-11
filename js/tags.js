// Tags columns (Toolkit v2, 0.14.0): several labels per row, stored as a JSON array of strings in a text column
// ('["work","health"]'). Pure helpers shared by the validator, the renderer, My Base, import and export.
// Reading is tolerant: an existing text column bound to a tags slot may hold plain "work, health" text, or junk.

export const TAG_MAX_LEN = 40; // characters per tag
export const TAGS_MAX = 20; // tags per row

// A cell -> a clean list of tags: trimmed, no empties, no case-insensitive repeats (the first spelling wins), at most
// TAGS_MAX tags of at most TAG_MAX_LEN characters. Accepts a JSON array text, an array, plain "a, b" text, a number,
// null or anything else (junk gives []).
export function parseTags(cell) {
  if (cell === null || cell === undefined) return [];
  let items;
  if (Array.isArray(cell)) items = cell;
  else if (typeof cell === 'number' || typeof cell === 'boolean') items = Number.isFinite(cell) || typeof cell === 'boolean' ? [String(cell)] : [];
  else if (typeof cell === 'string') {
    const t = cell.trim();
    if (!t) return [];
    if (t.startsWith('[')) {
      try { const v = JSON.parse(t); items = Array.isArray(v) ? v : [t]; } catch { items = splitPlain(t); }
    } else items = splitPlain(t);
  } else return [];
  const out = [];
  const seen = new Set();
  for (const x of items) {
    if (!(typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x)))) continue;
    const tag = [...String(x).replace(/\s+/g, ' ').trim()].slice(0, TAG_MAX_LEN).join('');
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= TAGS_MAX) break;
  }
  return out;
}
const splitPlain = (t) => t.split(','); // the same separator as hasTagCond's plain-text fallback

// Tags -> the stored cell: a JSON array text, or null when there are none (so "empty" and "notEmpty" work).
export function formatTags(tags) {
  const clean = parseTags(Array.isArray(tags) ? tags : tags == null ? [] : tags);
  return clean.length ? JSON.stringify(clean) : null;
}

// Tags -> "a, b" (CSV export, search text, a one-line preview).
export const tagsText = (tags) => parseTags(tags).join(', ');

// Does the cell hold `tag` (case-insensitive)? The JS twin of hasTagCond.
export const cellHasTag = (cell, tag) => { const k = String(tag ?? '').trim().toLowerCase(); return !!k && parseTags(cell).some((t) => t.toLowerCase() === k); };

// SQL for "this row's tags column holds `value`" (where op "has", a filter chip). sql.js ships SQLite with JSON1
// (json_valid, json_type, json_each), checked by tests/unit/tags.test.mjs. A JSON array cell is searched with
// json_each; any other text (an existing column of plain "a, b" text) falls back to a comma-delimited LIKE.
// Matching is case-insensitive for ASCII letters (SQLite's lower()). `h` is render.js's helpers(iface).
export function hasTagCond(h, slot, col, value) {
  const c = h.C(slot, col);
  const tag = String(value ?? '').trim();
  const like = `%,${tag.toLowerCase().replace(/[\\%_]/g, '\\$&')},%`;
  return {
    sql: `(CASE WHEN json_valid(${c}) THEN (CASE WHEN json_type(${c}) = 'array' THEN EXISTS (SELECT 1 FROM json_each(${c}) WHERE lower(CAST(value AS TEXT)) = lower(?)) ELSE 0 END) ELSE (',' || replace(replace(lower(trim(${c})), ', ', ','), ' ,', ',') || ',') LIKE ? ESCAPE '\\' END)`,
    params: [tag, like],
  };
}

// Every tag used in `cells` (cell values, or rows with `key`), most used first, then A to Z (the first spelling wins).
// Feeds the chip suggestions of a tags field and the chips of a filter.
export function allTags(cells, key = null) {
  const count = new Map();
  const name = new Map();
  for (const r of cells || []) {
    const cell = key == null ? r : r && r[key];
    for (const t of parseTags(cell)) {
      const k = t.toLowerCase();
      if (!name.has(k)) name.set(k, t);
      count.set(k, (count.get(k) || 0) + 1);
    }
  }
  return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || (a < b ? -1 : a > b ? 1 : 0)).map((k) => name.get(k));
}
