// Import anything (0.8.0, story S1): reading a CSV, TSV or JSON file, guessing what its columns mean, and turning
// rows into values for a table. Pure functions only: no DOM, no database, no network. js/import-store.js holds the
// fixed loader that writes rows; js/import-ai.js asks the AI for a better mapping.
//
// A mapping is DATA, never code (the loader that applies it is fixed):
//   { target: { interfaceId, table },
//     columns: { "Source Col": { to: "target_col", as: "number|text|date|bool", dateFormat?: "MDY|DMY|YMD" } | null } }
// validateMapping() checks it strictly against the target table's real columns before anything is written.

import { parseTags, formatTags } from './tags.js';
import { parseTime, parseWeekday } from './times.js';

export const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ROWS = 50000;
export const MAX_COLUMNS = 60;
export const AS_TYPES = ['number', 'text', 'date', 'bool'];
export const DATE_FORMATS = ['MDY', 'DMY', 'YMD'];
export const DATE_FORMAT_LABEL = { MDY: 'Month / Day / Year', DMY: 'Day / Month / Year', YMD: 'Year / Month / Day' };

// ---------- parsing ----------

const fail = (error) => ({ ok: false, error });
const BYTES = (s) => new TextEncoder().encode(s).length;
export const sizeMessage = (bytes) => `That is ${(bytes / 1048576).toFixed(1)} MB. OneBase reads files up to 10 MB or ${MAX_ROWS.toLocaleString('en-US')} rows. Try splitting it into smaller files.`;
export const rowsMessage = () => `That file has more than ${MAX_ROWS.toLocaleString('en-US')} rows. OneBase reads up to ${MAX_ROWS.toLocaleString('en-US')} rows at a time. Try splitting it into smaller files.`;

// RFC 4180 records: quoted fields, "" for a quote, line breaks inside quotes, CRLF / LF / lone CR. Lenient about a
// quote that never closes (the rest of the text is the field). Blank lines are skipped. Stops after `limit` records.
export function parseDelimited(text, delim = ',', limit = Infinity) {
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  const n = text.length;
  let inQuotes = false;
  let started = false; // the current record has any content (so a blank line is not a record)
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => {
    endField();
    if (started || row.length > 1 || row[0] !== '') rows.push(row);
    row = []; started = false;
  };
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { inQuotes = true; started = true; i++; continue; }
    if (c === delim) { endField(); started = true; i++; continue; }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      i++;
      endRow();
      if (rows.length >= limit) return rows;
      continue;
    }
    field += c; started = true; i++;
  }
  if (inQuotes || started || field !== '' || row.length) endRow();
  return rows;
}

// Pick , ; or tab: the one that gives the same, larger-than-one column count on the most of the first records.
export function detectDelimiter(text) {
  const head = text.slice(0, 65536);
  let best = ',';
  let bestScore = -1;
  for (const d of [',', '\t', ';']) {
    const recs = parseDelimited(head, d, 30);
    if (!recs.length) continue;
    const width = recs[0].length;
    if (width < 2) continue;
    const score = recs.filter((r) => r.length === width).length * 1000 + width;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

const cleanHeaders = (raw) => {
  const seen = new Map();
  return raw.map((h, i) => {
    let name = String(h == null ? '' : h).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) name = `Column ${i + 1}`;
    const k = name.toLowerCase();
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return n > 1 ? `${name} (${n})` : name;
  });
};

function fromRecords(records, format, delimiter) {
  if (!records.length) return fail('There is nothing in that file to import.');
  const width = records[0].length;
  if (width > MAX_COLUMNS) return fail(`That file has ${width} columns. OneBase reads up to ${MAX_COLUMNS}.`);
  const headers = cleanHeaders(records[0]);
  const rows = records.slice(1).map((r) => (r.length === width ? r : r.length > width ? r.slice(0, width) : [...r, ...Array(width - r.length).fill('')]));
  if (!rows.length) return fail('That file has column names but no rows.');
  return { ok: true, format, delimiter, headers, rows };
}

function fromJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { return fail('That looks like JSON, but it isn\'t valid JSON.'); }
  let list = data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const arrays = Object.entries(data).filter(([, v]) => Array.isArray(v));
    if (arrays.length !== 1) return fail(arrays.length ? 'That JSON has several lists. Use a file with one list of records.' : 'That JSON has no list of records. Use a list of objects, or an object with one list in it.');
    list = arrays[0][1];
  }
  if (!Array.isArray(list)) return fail('Use a JSON list of objects, or an object with one list in it.');
  if (list.length > MAX_ROWS) return fail(rowsMessage());
  if (!list.length) return fail('There is nothing in that file to import.');
  if (!list.every((o) => o && typeof o === 'object' && !Array.isArray(o))) return fail('Every item in the JSON list needs to be an object like {"name": "x", "count": 3}.');
  const keys = [];
  const seen = new Set();
  for (const o of list) {
    for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); keys.push(k); if (keys.length > MAX_COLUMNS) return fail(`That file has more than ${MAX_COLUMNS} fields. OneBase reads up to ${MAX_COLUMNS}.`); }
  }
  if (!keys.length) return fail('Those JSON objects have no fields.');
  const headers = cleanHeaders(keys);
  const cell = (v) => (v === undefined ? null : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
  return { ok: true, format: 'json', delimiter: null, headers, rows: list.map((o) => keys.map((k) => cell(o[k]))) };
}

// text: the file or pasted text. name: the file name (decides .tsv / .json when the text is not obvious).
export function parseSource(text, { name = '' } = {}) {
  if (typeof text !== 'string') return fail('Couldn\'t read that.');
  const bytes = BYTES(text);
  if (bytes > MAX_BYTES) return fail(sizeMessage(bytes));
  let t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  if (!t.trim()) return fail('There is nothing there to import.');
  const trimmed = t.trimStart();
  if (/\.json$/i.test(name) || trimmed[0] === '[' || trimmed[0] === '{') {
    const r = fromJson(trimmed);
    if (r.ok || /\.json$/i.test(name) || /^\s*[[{]\s*[[{"\]}]/.test(trimmed)) return r;
  }
  const delim = /\.tsv$/i.test(name) ? '\t' : detectDelimiter(t);
  const records = parseDelimited(t, delim, MAX_ROWS + 2);
  if (records.length > MAX_ROWS + 1) return fail(rowsMessage());
  return fromRecords(records, delim === '\t' ? 'tsv' : 'csv', delim);
}

// ---------- reading cells ----------

const isEmpty = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let t = v.trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/[\s $€£¥]/g, '');
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  if (!t || /[^0-9.,]/.test(t) || !/\d/.test(t)) return null;
  const c = t.lastIndexOf(',');
  const d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) {
    if (c > d) { if (!/^\d{1,3}(\.\d{3})*,\d+$/.test(t)) return null; t = t.replace(/\./g, '').replace(',', '.'); } else { if (!/^\d{1,3}(,\d{3})*\.\d+$/.test(t)) return null; t = t.replace(/,/g, ''); }
  } else if (c >= 0) {
    if (/^\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, ''); else if (/^\d+,\d+$/.test(t)) t = t.replace(',', '.'); else return null;
  } else if (t.split('.').length > 2) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); else return null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const BOOL_WORDS = { true: 1, t: 1, yes: 1, y: 1, false: 0, f: 0, no: 0, n: 0 };
const BOOL_LOOSE = { ...BOOL_WORDS, 1: 1, 0: 0, on: 1, off: 0, x: 1, '✓': 1 };
export function parseBool(v, loose = true) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v === 1 ? 1 : v === 0 ? 0 : null;
  if (typeof v !== 'string') return null;
  const k = v.trim().toLowerCase();
  const t = loose ? BOOL_LOOSE : BOOL_WORDS;
  return Object.prototype.hasOwnProperty.call(t, k) ? t[k] : null;
}

const validDay = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() && y >= 1000 && y <= 9999;
const year2 = (s) => (s.length === 2 ? (Number(s) < 70 ? 2000 : 1900) + Number(s) : Number(s));

// Every way a date string can be read: [{ fmt: 'MDY'|'DMY'|'YMD', y, m, d, hh, mi }]. A year-first or month-name date has
// one reading; a/b/year with both a and b up to 12 has two (MDY and DMY).
export function dateReadings(v) {
  if (typeof v !== 'string') return [];
  let s = v.trim();
  if (!s) return [];
  let hh = 0; let mi = 0;
  const tm = s.match(/[T\s]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([AaPp][Mm])?\s*(?:Z|[+-]\d{2}:?\d{2})?$/);
  if (tm) {
    hh = Number(tm[1]); mi = Number(tm[2]);
    if (tm[3]) { const pm = /p/i.test(tm[3]); if (hh < 1 || hh > 12) return []; hh = (hh % 12) + (pm ? 12 : 0); }
    if (hh > 23 || mi > 59) return [];
    s = s.slice(0, tm.index).trim();
  }
  const out = [];
  const push = (fmt, y, m, d) => { if (validDay(y, m, d)) out.push({ fmt, y, m, d, hh, mi, time: !!tm }); };
  let m = s.match(/^(\d{4})([/\-.])(\d{1,2})\2(\d{1,2})$/);
  if (m) { push('YMD', Number(m[1]), Number(m[3]), Number(m[4])); return out; }
  m = s.match(/^(\d{1,2})([/\-.])(\d{1,2})\2(\d{4}|\d{2})$/);
  if (m && (m[4].length === 4 || m[2] === '/')) {
    const y = year2(m[4]); const a = Number(m[1]); const b = Number(m[3]);
    push('MDY', y, a, b);
    if (a !== b) push('DMY', y, b, a);
    return out;
  }
  m = s.match(/^(\d{1,2})[ \-/.]([A-Za-z]{3,9})\.?[ \-/.,]+(\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) { push('DMY', Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1])); return out; }
  m = s.match(/^([A-Za-z]{3,9})\.?[ \-/.]+(\d{1,2})(?:st|nd|rd|th)?,?[ \-/.]+(\d{4})$/);
  if (m && MONTHS[m[1].toLowerCase()]) { push('MDY', Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2])); return out; }
  return out;
}

// A date as YYYY-MM-DD (or YYYY-MM-DDTHH:MM with withTime), reading a/b/year as `fmt` when it is ambiguous.
export function parseDate(v, fmt, withTime = false) {
  const rs = dateReadings(typeof v === 'string' ? v : v == null ? '' : String(v));
  if (!rs.length) return null;
  const r = rs.length === 1 ? rs[0] : rs.find((x) => x.fmt === fmt) || rs[0];
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const day = `${p(r.y, 4)}-${p(r.m)}-${p(r.d)}`;
  return withTime ? `${day}T${p(r.hh)}:${p(r.mi)}` : day;
}

// ---------- column types ----------

// -> [{ name, type: 'number'|'date'|'boolean'|'text', dateFormat: 'MDY'|'DMY'|'YMD'|null, ambiguous, filled, blank }]
// For dates, `dateFormat` is the reading every value agrees on; null with ambiguous: true when day and month could be either.
export function inferColumns(headers, rows) {
  return headers.map((name, ci) => {
    const vals = [];
    let blank = 0;
    for (const r of rows) { const v = r[ci]; if (isEmpty(v)) blank++; else vals.push(v); }
    const base = { name, dateFormat: null, ambiguous: false, filled: vals.length, blank };
    if (!vals.length) return { ...base, type: 'text' };
    if (vals.every((v) => typeof v === 'boolean' || (typeof v === 'string' && parseBool(v, false) !== null))) return { ...base, type: 'boolean' };
    if (vals.every((v) => typeof v === 'number' || (typeof v === 'string' && parseNumber(v) !== null && !/^[+-]?0\d/.test(v.trim()) && v.replace(/\D/g, '').length <= 15))) return { ...base, type: 'number' };
    if (vals.every((v) => typeof v === 'string')) {
      let fmts = new Set(DATE_FORMATS);
      let ok = true;
      for (const v of vals) {
        const rs = dateReadings(v);
        if (!rs.length) { ok = false; break; }
        const these = new Set(rs.map((x) => x.fmt));
        if (these.has('YMD') && these.size === 1) { fmts = new Set([...fmts].filter((f) => f === 'YMD')); continue; }
        if (these.has('MDY') || these.has('DMY')) fmts = new Set([...fmts].filter((f) => these.has(f)));
        if (!fmts.size) { ok = false; break; }
      }
      if (ok && fmts.size) {
        const list = [...fmts];
        return { ...base, type: 'date', dateFormat: list.length === 1 ? list[0] : null, ambiguous: list.length > 1 };
      }
    }
    return { ...base, type: 'text' };
  });
}

// ---------- target tables and mappings ----------

// A target (what the sheet and the AI are given): { interfaceId, name, table, columns: [{ name, kind }] }.
export const targetKey = (t) => `${t.interfaceId}:${t.table}`;
const KIND_AS = { number: 'number', date: 'date', datetime: 'date', boolean: 'bool', text: 'text', tags: 'text', time: 'text', weekday: 'text' };
export const asFor = (kind) => KIND_AS[kind] || 'text';
// Which `as` values a target column of this kind accepts.
export const AS_FOR_KIND = { number: ['number'], date: ['date'], datetime: ['date'], boolean: ['bool'], text: ['text', 'number', 'date', 'bool'], tags: ['text'], time: ['text'], weekday: ['text', 'number'] };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Strict check of a mapping against the source headers and the real target tables. Returns
// { ok, errors, mapping } where `mapping` is a clean copy with every source column present (unmapped ones null).
export function validateMapping(m, headers, targets) {
  const errors = [];
  const err = (e) => { if (errors.length < 6) errors.push(e); };
  if (!isObj(m)) return { ok: false, errors: ['The mapping is not an object.'], mapping: null };
  for (const k of Object.keys(m)) if (k !== 'target' && k !== 'columns') err(`Unknown field "${k}".`);
  const t = m.target;
  if (!isObj(t)) { err('Missing target.'); return { ok: false, errors, mapping: null }; }
  for (const k of Object.keys(t)) if (k !== 'interfaceId' && k !== 'table') err(`Unknown target field "${k}".`);
  const target = (targets || []).find((x) => x.interfaceId === t.interfaceId && x.table === t.table);
  if (!target) { err('That table is not one of your apps\' tables you can add to.'); return { ok: false, errors, mapping: null }; }
  if (!isObj(m.columns)) { err('Missing columns.'); return { ok: false, errors, mapping: null }; }
  const real = new Map(target.columns.map((c) => [c.name, c.kind]));
  const known = new Set(headers);
  const used = new Set();
  const clean = {};
  for (const h of headers) clean[h] = null;
  for (const [src, v] of Object.entries(m.columns)) {
    if (!known.has(src)) { err(`"${src}" is not a column of this file.`); continue; }
    if (v === null) continue;
    if (!isObj(v)) { err(`"${src}": use null or an object.`); continue; }
    for (const k of Object.keys(v)) if (k !== 'to' && k !== 'as' && k !== 'dateFormat') err(`"${src}": unknown field "${k}".`);
    if (typeof v.to !== 'string' || !real.has(v.to)) { err(`"${src}" maps to "${String(v.to)}", which is not a column of ${target.table}.`); continue; }
    if (used.has(v.to)) { err(`Two columns map to "${v.to}".`); continue; }
    if (!AS_TYPES.includes(v.as)) { err(`"${src}": "as" must be one of ${AS_TYPES.join(', ')}.`); continue; }
    if (!AS_FOR_KIND[real.get(v.to)].includes(v.as)) { err(`"${src}": ${v.as} doesn't fit ${v.to} (${real.get(v.to)}).`); continue; }
    if (v.dateFormat !== undefined && (v.as !== 'date' || !DATE_FORMATS.includes(v.dateFormat))) { err(`"${src}": dateFormat must be MDY, DMY or YMD and only goes with dates.`); continue; }
    used.add(v.to);
    clean[src] = { to: v.to, as: v.as, ...(v.as === 'date' ? { dateFormat: v.dateFormat || 'YMD' } : {}) };
  }
  if (!errors.length && !used.size) err('No column is mapped.');
  return errors.length ? { ok: false, errors, mapping: null } : { ok: true, errors: [], mapping: { target: { interfaceId: target.interfaceId, table: target.table }, columns: clean }, target };
}

// ---------- the device's guess ----------

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const stem = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const tokens = (s) => norm(s).split(' ').filter(Boolean).map(stem);
const SYNONYMS = [
  ['date', 'day', 'when', 'datetime', 'timestamp', 'time', 'posted', 'completed'],
  ['amount', 'value', 'total', 'price', 'cost', 'sum', 'debit', 'credit', 'spent'],
  ['description', 'memo', 'details', 'payee', 'merchant', 'narrative', 'note', 'comment'],
  ['title', 'name', 'book', 'exercise', 'item'],
  ['category', 'type', 'tag', 'group'],
  ['weight', 'kg', 'lbs', 'load'],
  ['rep', 'reps', 'repetition'],
  ['author', 'writer'],
  ['rating', 'stars', 'score'],
  ['mile', 'distance', 'km', 'mileage'],
  ['purpose', 'reason', 'why'],
].map((g) => g.map(stem));
const synonym = (a, b) => SYNONYMS.some((g) => g.includes(a) && g.includes(b));

// 0..1 how alike two column names are.
export function nameSimilarity(a, b) {
  const na = norm(a); const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb || na.replace(/ /g, '') === nb.replace(/ /g, '')) return 1;
  const ta = tokens(a); const tb = tokens(b);
  const shared = ta.filter((x) => tb.includes(x)).length;
  if (shared) return 0.55 + 0.4 * (shared / Math.max(ta.length, tb.length));
  if (ta.some((x) => tb.some((y) => synonym(x, y)))) return 0.6;
  const sa = ta.join(''); const sb = tb.join('');
  if (sa.length >= 3 && sb.length >= 3 && (sa.includes(sb) || sb.includes(sa))) return 0.5;
  return 0;
}

const TYPE_FIT = {
  number: { number: 1, text: 0.3, weekday: 0.3 },
  date: { date: 1, datetime: 1, text: 0.3 },
  boolean: { boolean: 1, text: 0.3, number: 0.2 },
  text: { text: 1, tags: 0.6, time: 0.6, weekday: 0.5 }, // 0.15.0: time (09:30, 9pm) and weekday (Mon, Monday) read in from text; 0.14.0: a text column ("a, b" or a JSON list) can fill a tags column when the names match
};
const typeFit = (srcType, kind) => (TYPE_FIT[srcType] && TYPE_FIT[srcType][kind]) || 0;
const MATCH_MIN = 0.45;

function bestPairs(cols, target) {
  const pairs = [];
  for (const c of cols) {
    for (const t of target.columns) {
      const fit = typeFit(c.type, t.kind);
      if (!fit) continue;
      const nm = nameSimilarity(c.name, t.name);
      // Same kind and no name overlap still counts a little for dates (a lone date column is nearly always the date).
      const score = nm * 0.75 + fit * 0.25 - (nm === 0 ? 0.25 : 0);
      const lone = nm === 0 && fit === 1 && c.type === 'date' && cols.filter((x) => x.type === 'date').length === 1 && target.columns.filter((x) => KIND_AS[x.kind] === 'date').length === 1;
      if (score >= MATCH_MIN || lone) pairs.push({ c, t, score: lone ? Math.max(score, MATCH_MIN) : score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedC = new Set(); const usedT = new Set(); const out = [];
  for (const p of pairs) { if (usedC.has(p.c.name) || usedT.has(p.t.name)) continue; usedC.add(p.c.name); usedT.add(p.t.name); out.push(p); }
  return out;
}

// Deterministic guess from names and types: the best target (or `prefer`, a target key, when given) and the column
// matches. Returns { mapping, targetKey, score } with mapping null when nothing fits.
export function guessMapping(headers, cols, targets, { prefer = null, defaultDateFormat = 'MDY' } = {}) {
  let best = null;
  for (const t of targets) {
    if (prefer && targetKey(t) !== prefer) continue;
    const pairs = bestPairs(cols, t);
    const score = pairs.reduce((a, p) => a + p.score, 0) - 0.02 * t.columns.length;
    if (pairs.length && (!best || score > best.score)) best = { t, pairs, score };
  }
  if (!best) return { mapping: null, targetKey: prefer || null, score: 0 };
  const columns = {};
  for (const h of headers) columns[h] = null;
  for (const { c, t } of best.pairs) {
    const as = asFor(t.kind);
    columns[c.name] = { to: t.name, as, ...(as === 'date' ? { dateFormat: c.dateFormat || defaultDateFormat } : {}) };
  }
  const mapping = { target: { interfaceId: best.t.interfaceId, table: best.t.table }, columns };
  const v = validateMapping(mapping, headers, targets);
  return v.ok ? { mapping: v.mapping, targetKey: targetKey(best.t), score: best.score } : { mapping: null, targetKey: prefer || null, score: 0 };
}

// An AI mapping may leave out dateFormat on a date column: fill it from what the file's own dates say, else the default.
export function fillDateFormats(m, cols, fallback = 'MDY') {
  if (!isObj(m) || !isObj(m.columns)) return m;
  const by = new Map(cols.map((c) => [c.name, c]));
  const columns = {};
  for (const [k, v] of Object.entries(m.columns)) {
    columns[k] = isObj(v) && v.as === 'date' && v.dateFormat === undefined ? { ...v, dateFormat: (by.get(k) && by.get(k).dateFormat) || fallback } : v;
  }
  return { ...m, columns };
}

// What a dropdown change does to a working mapping (keeps `as` right for the target column's kind).
export function setColumn(mapping, header, toName, target, { dateFormat } = {}) {
  const columns = { ...mapping.columns };
  if (!toName) columns[header] = null;
  else {
    for (const [h, v] of Object.entries(columns)) if (v && v.to === toName) columns[h] = null; // one source per target column
    const kind = (target.columns.find((c) => c.name === toName) || {}).kind;
    const as = asFor(kind);
    columns[header] = { to: toName, as, ...(as === 'date' ? { dateFormat: dateFormat || 'YMD' } : {}) };
  }
  return { target: mapping.target, columns };
}

// ---------- hashes ----------

// Two 53-bit string hashes (cyrb53) side by side: a 106-bit key, plenty for telling rows apart on a device. Not a security hash.
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ seed; let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
export const hashText = (s) => cyrb53(s, 0) + cyrb53(s, 7919);

// A mapping applies to files with these same columns (case and order ignored), into this target.
export const columnsSignature = (headers) => hashText([...headers].map((h) => String(h).trim().toLowerCase()).sort().join('\u0001'));
export const headerSignature = (headers, target) => hashText([...headers].map((h) => String(h).trim().toLowerCase()).sort().join('\u0001') + '\u0002' + target.interfaceId + ':' + target.table);

// One cell as it is compared: empty is '', numbers and numeric text read the same, text ignores case and spacing.
export function normCell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toPrecision(12))) : '';
  const s = String(v).trim().replace(/\s+/g, ' ').toLowerCase();
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s)) return String(Number(s));
  return s;
}
// The hash of one row's mapped values. `cols` must be the same list (any order) on both sides.
export function rowHash(cols, values) {
  const names = [...cols].sort();
  return hashText(names.map((c) => normCell(values[c])).join('\u0001'));
}

// ---------- applying a mapping ----------

// One source cell as the target column wants it. Returns undefined when the cell can't be read as `as` (a bad cell).
export function convertCell(v, as, dateFormat, kind) {
  if (isEmpty(v)) return null;
  // A tags column (0.14.0) stores a JSON list of labels; "a, b" and a JSON list both read in. Nothing readable gives null.
  if (kind === 'tags' && as === 'text') return formatTags(parseTags(Array.isArray(v) ? v : String(v)));
  // A time of day (0.15.0) is stored as HH:MM and a weekday as 1 to 7 (Monday first); a cell neither can read is a bad cell.
  if (kind === 'time') { const t = parseTime(Array.isArray(v) ? '' : v); return t === null ? undefined : t; }
  if (kind === 'weekday') { const d = parseWeekday(Array.isArray(v) ? '' : v); return d === null ? undefined : d; }
  if (as === 'text') return typeof v === 'string' ? v.trim() : String(v);
  if (as === 'number') { const n = parseNumber(v); return n === null ? undefined : n; }
  if (as === 'bool') { const b = parseBool(v); return b === null ? undefined : b; }
  if (as === 'date') { const d = parseDate(v, dateFormat, kind === 'datetime'); return d === null ? undefined : d; }
  return undefined;
}

// Convert every row with the mapping and drop duplicates. `existing` is a Set of row hashes already in the table.
// -> { cols, fresh: [{ values, hash }], duplicates, blank, badCells, hashes: Set }
export function prepareRows(parsed, mapping, target, existing = new Set()) {
  const kinds = new Map(target.columns.map((c) => [c.name, c.kind]));
  const plan = [];
  parsed.headers.forEach((h, i) => { const m = mapping.columns[h]; if (m) plan.push({ i, to: m.to, as: m.as, fmt: m.dateFormat, kind: kinds.get(m.to) }); });
  const cols = plan.map((p) => p.to);
  const seen = new Set(existing);
  const fresh = [];
  let duplicates = 0; let blank = 0; let badCells = 0;
  for (const r of parsed.rows) {
    const values = {};
    let any = false;
    for (const p of plan) {
      let v = convertCell(r[p.i], p.as, p.fmt, p.kind);
      if (v === undefined) { badCells++; v = null; }
      if (v !== null && v !== '') any = true;
      values[p.to] = v === '' ? null : v;
    }
    if (!any) { blank++; continue; }
    const hash = rowHash(cols, values);
    if (seen.has(hash)) { duplicates++; continue; }
    seen.add(hash);
    fresh.push({ values, hash });
  }
  return { cols, fresh, duplicates, blank, badCells };
}

// The default for ambiguous dates: month first for US-style locales, day first elsewhere.
export const localeDateFormat = (lang = '') => (/^en-(US|PH)$|^en$/i.test(lang) ? 'MDY' : /^(ja|zh|ko|hu|lt|sv)/i.test(lang) ? 'YMD' : 'DMY');

// A short plain description of the file, for the "New app from this file" hand-off to the builder.
export function describeForBuilder(fileName, cols) {
  const part = (c) => `${c.name} (${c.type === 'boolean' ? 'yes/no' : c.type})`;
  const name = String(fileName || 'this file').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'my data';
  return `An app to keep and look through my ${name} data. Each entry has: ${cols.slice(0, 20).map(part).join(', ')}.`;
}
