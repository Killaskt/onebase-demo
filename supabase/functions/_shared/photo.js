// Free photo import (kind: 'photo', 0.9.0, L5): the app sends ONE downscaled photo (a receipt, a handwritten log, a printed
// table) and the columns of the table the rows should go into. The model answers with a small table of rows, which is
// checked against that table's columns before it goes back. Modeled on map.js: plain JavaScript with Web APIs only, so it
// runs in Supabase's Deno runtime and in Node tests (tests/unit/server-photo.test.mjs).
//
// What the server accepts: exactly one image (base64 JPEG, PNG or WebP, at most 2 MB decoded, checked against the file's
// own first bytes), one target table (names and kinds only: no rows, no row counts) and nothing else. The photo is data:
// nothing the model reads in it is executed, and the reply is dropped unless it is a { columns, rows } table of plain
// cells for columns that exist in the target. Photos, prompts and rows are never logged or stored here.

// L8 decides whether Haiku ('claude-haiku-5-5', already priced in ops_config.model_prices) replaces this after the
// quality test (tests/eval/import-quality.mjs). To switch, change it here and PHOTO_MODEL in js/import-photo.js together.
export const PHOTO_MODEL = 'claude-sonnet-5-5';
// The photo system prompt must start with this line (and its SHA-256 must be in allowed_prompt_hashes). The builder, chat
// and map kinds refuse a prompt that starts with it, and the photo kind refuses every other prompt.
export const PHOTO_MARKER = 'OneBase photo import.';
// The one kind allowed a body this large (the handler's MAX_BODY is 200 KB for every other kind): 2 MB of image as base64
// is about 2.8 MB, plus a few KB for the prompt and the table schema.
export const PHOTO_MAX_BODY = Math.round(2.8 * 1024 * 1024) + 64 * 1024;
export const PHOTO_MAX_IMAGE_BYTES = 2 * 1024 * 1024; // decoded
export const PHOTO_MAX_TOKENS = 4096; // 200 rows of a few cells fit; never more than ai_max_tokens
export const PHOTO_MAX_ROWS = 200;
export const PHOTO_MAX_COLUMNS = 40;
export const PHOTO_MAX_CELL = 200;
export const PHOTO_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const TOP_KEYS = ['kind', 'system', 'model', 'effort', 'device', 'image', 'target'];
const KINDS = ['number', 'text', 'date', 'datetime', 'boolean'];

class PhotoError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const isPhotoError = (e) => e instanceof PhotoError;
const bad = (m) => { throw new PhotoError('bad_request', m); };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max, what) => {
  if (typeof v !== 'string' || !v || v.length > max || /[\r\n]/.test(v)) bad(`Invalid ${what}.`);
  return v;
};
const onlyKeys = (o, keys, what) => {
  for (const k of Object.keys(o)) {
    if (!keys.includes(k)) {
      if (/^(rows?|values?|data|records|items|samples?|file|content|text|csv|json|body|images?|photos?)$/i.test(k)) throw new PhotoError('rows_not_allowed', 'Free photo reading takes one photo and the table to fill, nothing else.');
      bad(`Unknown field ${what}.${k}.`);
    }
  }
};

// ---------- the request ----------

// The first bytes of the decoded image must say it is the type it claims to be.
function magicOk(type, b64) {
  let head;
  try { head = atob(b64.slice(0, 24)); } catch { return false; }
  const at = (i) => head.charCodeAt(i);
  if (type === 'image/jpeg') return head.length >= 3 && at(0) === 0xFF && at(1) === 0xD8 && at(2) === 0xFF;
  if (type === 'image/png') return head.length >= 8 && at(0) === 0x89 && head.slice(1, 4) === 'PNG' && at(4) === 0x0D && at(5) === 0x0A && at(6) === 0x1A && at(7) === 0x0A;
  if (type === 'image/webp') return head.length >= 12 && head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP';
  return false;
}

export function checkImage(image) {
  if (!isObj(image)) bad('Invalid image.');
  onlyKeys(image, ['media_type', 'data'], 'image');
  if (!PHOTO_MEDIA_TYPES.includes(image.media_type)) bad('The photo must be a JPEG, PNG or WebP image.');
  const data = image.data;
  if (typeof data !== 'string' || !data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) bad('Invalid image data.');
  const bytes = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  if (bytes > PHOTO_MAX_IMAGE_BYTES) throw new PhotoError('too_large', 'That photo is too large. Photos are sent at up to 2 MB.');
  if (bytes < 16 || !magicOk(image.media_type, data)) bad('That is not a valid image.');
  return { media_type: image.media_type, data };
}

// One table, names and kinds only (the same shape and limits as a map target).
export function checkTarget(t) {
  if (!isObj(t)) bad('Invalid target.');
  onlyKeys(t, ['interfaceId', 'name', 'table', 'columns'], 'target');
  if (!Array.isArray(t.columns) || !t.columns.length || t.columns.length > PHOTO_MAX_COLUMNS) bad('Invalid target columns.');
  const seen = new Set();
  return {
    interfaceId: str(t.interfaceId, 64, 'interface id'), name: str(t.name, 60, 'interface name'), table: str(t.table, 64, 'table'),
    columns: t.columns.map((c) => {
      if (!isObj(c)) bad('Invalid target column.');
      onlyKeys(c, ['name', 'kind'], 'target column');
      if (!KINDS.includes(c.kind)) bad('Invalid target column kind.');
      const name = str(c.name, 64, 'target column');
      if (seen.has(name)) bad('Duplicate target column.');
      seen.add(name);
      return { name, kind: c.kind };
    }),
  };
}

// The whole request body. Returns { image, target } or throws a PhotoError.
export function checkPhotoRequest(body) {
  if (typeof body.system !== 'string' || !body.system.startsWith(PHOTO_MARKER)) throw new PhotoError('prompt_not_allowed', 'This version of OneBase needs an update.');
  if (body.model != null && body.model !== PHOTO_MODEL) throw new PhotoError('model_not_allowed', `Free photo reading uses ${PHOTO_MODEL} only.`);
  onlyKeys(body, TOP_KEYS, 'request');
  return { image: checkImage(body.image), target: checkTarget(body.target) };
}

// The text part of the user message: written here from the checked target, never free text from the client.
// js/import-photo.js writes the same text for the own-key path (a unit test keeps the two identical).
export function userText({ target }) {
  return ['The table the rows go into (interfaceId, app, table, columns as name:kind):',
    `- ${JSON.stringify(target.interfaceId)}, ${JSON.stringify(target.name)}, ${JSON.stringify(target.table)}: ${target.columns.map((c) => `${JSON.stringify(c.name)}:${c.kind}`).join(', ')}`,
    '',
    'Read the photo and reply with the one JSON object only.'].join('\n');
}

// The Anthropic request body: one model, no streaming, low effort, bounded output, the one image first.
export function upstreamBody({ system, request }, maxTokens) {
  return {
    model: PHOTO_MODEL,
    max_tokens: Math.min(PHOTO_MAX_TOKENS, Number(maxTokens) || PHOTO_MAX_TOKENS),
    stream: false,
    output_config: { effort: 'low' },
    system,
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: request.image.media_type, data: request.image.data } },
      { type: 'text', text: userText(request) },
    ] }],
  };
}

// ---------- the reply ----------

// The first top-level JSON object in a piece of text (code fences and talk around it are ignored).
export function extractJson(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0; let inStr = false; let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}

// One cell: a string (control characters out, at most 200 characters), a finite number, a boolean or null. Anything else is null.
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
export function cleanCell(v) {
  if (typeof v === 'string') { const t = v.replace(CTRL, ' ').slice(0, PHOTO_MAX_CELL); return t; }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  return null;
}
const blank = (v) => v === null || (typeof v === 'string' && v.trim() === '');

// { columns: [names of the target's columns], rows: [[cell per column]] } or null. Strict: a column that is not in the
// target, a repeated column, more than 40 columns or anything but the two keys gives null. Rows beyond 200 are dropped,
// each row is made as long as `columns`, and rows with nothing in them are dropped.
export function checkTable(o, target) {
  if (!isObj(o)) return null;
  for (const k of Object.keys(o)) if (k !== 'columns' && k !== 'rows') return null;
  if (!Array.isArray(o.columns) || !o.columns.length || o.columns.length > PHOTO_MAX_COLUMNS || !Array.isArray(o.rows)) return null;
  const real = new Set(target.columns.map((c) => c.name));
  const seen = new Set();
  for (const c of o.columns) {
    if (typeof c !== 'string' || !real.has(c) || seen.has(c)) return null;
    seen.add(c);
  }
  const width = o.columns.length;
  const rows = [];
  for (const r of o.rows) {
    if (rows.length >= PHOTO_MAX_ROWS) break;
    if (!Array.isArray(r)) continue;
    const cells = Array.from({ length: width }, (_, i) => cleanCell(r[i]));
    if (cells.every(blank)) continue;
    rows.push(cells);
  }
  return rows.length ? { columns: [...o.columns], rows } : null;
}

// What goes back to the app: { table, usage }. `table` is null unless the reply held one JSON table that fits the target.
export function filterReply(data, request) {
  const text = (data && Array.isArray(data.content) ? data.content : []).filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  let table = null;
  try { table = checkTable(extractJson(text), request.target); } catch { table = null; }
  const u = (data && data.usage) || {};
  const tokIn = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  return { table, usage: { input_tokens: tokIn, output_tokens: u.output_tokens || 0 } };
}
