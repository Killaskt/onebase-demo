// My Base (0.13.0): the pure parts of the Base tab. No DOM, no database, no network: everything here takes plain values
// and returns plain values, so it is unit tested directly (tests/unit/my-base.test.mjs). The database side lives in
// js/base-data.js and the screens in js/app.js (docs/my-base.md).

const DAY_MS = 86400000;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmtCount = (n) => Number(n).toLocaleString('en-US');

// "sleep_nights" -> "Sleep nights". Table and column names are shown in words, never as identifiers.
export function tableLabel(name) {
  const s = String(name == null ? '' : name).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

// ---------- the usage card ----------

// "4 tables · 1,284 entries · biggest: Sets". counts: [{ table, n }].
export function usageLine(counts) {
  const list = Array.isArray(counts) ? counts : [];
  if (!list.length) return 'No tables yet';
  const total = list.reduce((s, x) => s + (Number(x.n) || 0), 0);
  const parts = [plural(list.length, 'table'), `${fmtCount(total)} ${total === 1 ? 'entry' : 'entries'}`];
  if (total > 0) {
    const big = list.reduce((a, b) => ((Number(b.n) || 0) > (Number(a.n) || 0) ? b : a));
    parts.push(`biggest: ${tableLabel(big.table)}`);
  }
  return parts.join(' · ');
}

// ---------- the 4-week activity grid ----------

const pad = (n) => String(n).padStart(2, '0');
// The local calendar day of a Date, as YYYY-MM-DD.
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// The local day an entry belongs to, from what a row stores: "2026-12-09", "2026-12-09T18:20:00Z", "2026-12-09 18:20",
// or epoch milliseconds. Anything else (text, empty, impossible dates) is null and simply not counted.
export function parseDay(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 1e11) return null; // only epoch milliseconds; small numbers are not dates
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : dayKey(d);
  }
  const s = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$)/.exec(s);
  if (!m) return null;
  const [, y, mo, da, hh, mi, , zone] = m;
  const check = new Date(Number(y), Number(mo) - 1, Number(da));
  if (check.getFullYear() !== Number(y) || check.getMonth() !== Number(mo) - 1 || check.getDate() !== Number(da)) return null;
  if (hh == null || !zone) return `${y}-${mo}-${da}`; // a date, or a local date and time: the written day
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? `${y}-${mo}-${da}` : dayKey(d);
}

// Entries added per day over the last `days` days (today included), oldest first.
// values: what the rows store (see parseDay); days outside the window are ignored.
// Returns { cells: [{ day, count, level 0-4 }], active, total, days }.
export function activityGrid(values, now = new Date(), days = 28) {
  const counts = new Map();
  for (const v of values || []) {
    const k = parseDay(v);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const day = dayKey(d);
    cells.push({ day, count: counts.get(day) || 0 });
  }
  const max = cells.reduce((m, c) => Math.max(m, c.count), 0);
  for (const c of cells) c.level = c.count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((c.count / max) * 4)));
  const active = cells.filter((c) => c.count > 0).length;
  return { cells, active, total: cells.reduce((s, c) => s + c.count, 0), days };
}
export const activityLine = (grid) => `active ${grid.active} of ${grid.days} days`;

// ---------- backups ----------

export const BACKUP_NUDGE_DAYS = 30;
const daysSince = (iso, now) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  // Whole local days between the two calendar dates, so "yesterday" means the day before today.
  const a = new Date(t);
  const from = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((to - from) / DAY_MS));
};

// "backed up today", "backed up yesterday", "backed up 3 days ago", "backed up 2 months ago", "not backed up yet".
export function backupAge(lastAt, now = new Date()) {
  const d = lastAt ? daysSince(lastAt, now) : null;
  if (d == null) return 'not backed up yet';
  if (d === 0) return 'backed up today';
  if (d === 1) return 'backed up yesterday';
  if (d < 60) return `backed up ${d} days ago`;
  const months = Math.floor(d / 30);
  return months < 24 ? `backed up ${months} months ago` : `backed up ${Math.floor(d / 365)} years ago`;
}

// The gentle nudge: the last backup is more than 30 days old, or there has never been one and there is real data.
export function needsBackupNudge({ lastAt = null, now = new Date(), realData = false } = {}) {
  const d = lastAt ? daysSince(lastAt, now) : null;
  if (d == null) return !!realData;
  return d > BACKUP_NUDGE_DAYS;
}
export function nudgeText({ lastAt = null, now = new Date() } = {}) {
  const d = lastAt ? daysSince(lastAt, now) : null;
  return d == null ? 'Your data is only on this phone. Keep a copy somewhere safe.' : `Your last backup was ${d} days ago. Make a fresh copy?`;
}

// "Real data" for the nudge: rows beyond the starter examples a fresh OneBase is seeded with.
// counts: [{ table, n }]; starter: { table: rows it starts with }.
export function hasRealData(counts, starter = {}) {
  return (counts || []).some((x) => (Number(x.n) || 0) > (Object.prototype.hasOwnProperty.call(starter, x.table) ? starter[x.table] : 0));
}

// ---------- AI usage on this phone ----------
// The ledger is { month: 'YYYY-MM' (UTC, the server's month), free: { usd, calls }, own: { usd, calls }, capped }.
// It is the phone's own count: free calls are what this phone sent to the free server, own calls what it sent to Anthropic
// with the person's key. `capped` is set when the free server said this month's free AI is used up (device_cap).

// The per-device monthly free budget the server enforces (ops_config.device_month_cap_usd, docs/ai-server.md). The app
// only uses it to turn its own count into a percentage; it is never shown as money.
export const FREE_MONTH_USD = 0.30;

export const monthKey = (now = new Date()) => `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`;
const emptyLedger = (now) => ({ month: monthKey(now), free: { usd: 0, calls: 0 }, own: { usd: 0, calls: 0 }, capped: false });
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

// This month's ledger: a stored one from an earlier month (or anything unreadable) starts over at zero.
export function currentLedger(stored, now = new Date()) {
  let s = stored;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
  if (!s || typeof s !== 'object' || s.month !== monthKey(now)) return emptyLedger(now);
  return {
    month: s.month,
    free: { usd: num(s.free && s.free.usd), calls: Math.floor(num(s.free && s.free.calls)) },
    own: { usd: num(s.own && s.own.usd), calls: Math.floor(num(s.own && s.own.calls)) },
    capped: s.capped === true,
  };
}
// One AI call. path: 'free' | 'own'; usd: its estimated cost.
export function addUsage(stored, { path, usd = 0, now = new Date() }) {
  const l = currentLedger(stored, now);
  const k = path === 'own' ? 'own' : 'free';
  l[k] = { usd: l[k].usd + num(usd), calls: l[k].calls + 1 };
  return l;
}
export function markCapped(stored, now = new Date()) { const l = currentLedger(stored, now); l.capped = true; return l; }

// The free plan card: { pct 0-100, line, status }. Never cents, dollar caps or daily counts.
export function freeUsage(ledger, capUsd = FREE_MONTH_USD) {
  const used = ledger && ledger.free ? num(ledger.free.usd) : 0;
  let pct = ledger && ledger.capped ? 100 : capUsd > 0 ? Math.min(100, Math.round((used / capUsd) * 100)) : 0;
  if (pct === 0 && used > 0) pct = 1; // something was used: never claim 0%
  const status = pct >= 100 ? 'Used up' : pct >= 75 ? 'Running low' : 'Plenty left';
  return { pct, line: `${pct}% of this month's free AI used`, status };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// When free AI refills: the first of next month, UTC (the server counts UTC calendar months).
export function refill(now = new Date()) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const days = Math.max(1, Math.ceil((next - now) / DAY_MS));
  const date = `${MONTHS[next.getUTCMonth()]} ${next.getUTCDate()}`;
  return { days, date, at: next, line: `Refills ${days === 1 ? 'tomorrow' : `in ${days} days`} · ${date}` };
}

// "$1.84"; a little over nothing is "under $0.01", so a used key never reads $0.00.
export function ownCost(usd) {
  const v = num(usd);
  if (v === 0) return '$0.00';
  if (v < 0.005) return 'under $0.01';
  return `$${v.toFixed(2)}`;
}

// "sk-ant-…a1F2": enough to recognise the key, never enough to use it.
export function maskKey(key) {
  const k = String(key || '');
  if (!k) return '';
  const head = k.startsWith('sk-ant-') ? 'sk-ant-' : k.slice(0, 3);
  return `${head}…${k.length > head.length + 4 ? k.slice(-4) : ''}`;
}

// ---------- Explore: tables that look alike ----------

// A table name without its copy markers and plural: "Expenses_2", "expense copy", "expenses" -> "expense".
export function baseName(name) {
  let s = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  s = s.replace(/\b(copy|old|new|backup|imported|import)\b/g, ' ').replace(/\s+\d+$/g, '').replace(/\s+/g, ' ').trim();
  if (s.endsWith('ies') && s.length > 4) s = `${s.slice(0, -3)}y`;
  else if (/(sses|xes|ches|shes)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !s.endsWith('ss') && s.length > 3) s = s.slice(0, -1);
  return s;
}

// Simple duplicate flags. tables: [{ name, columns: [{ name, kind }] }] (data columns, id left out).
// Two tables look alike when their names are the same apart from copy markers, numbers and plurals, or when they share at
// least 80% of their column names (with at least 2 columns each) and those shared columns hold the same kind of value.
// Returns Map(name -> [the names it looks like]).
export function findLookalikes(tables) {
  const list = (tables || []).filter((t) => t && t.name);
  const out = new Map();
  const add = (a, b) => { if (!out.has(a)) out.set(a, []); if (!out.get(a).includes(b)) out.get(a).push(b); };
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      let same = baseName(a.name) !== '' && baseName(a.name) === baseName(b.name);
      if (!same) {
        const ca = new Map((a.columns || []).map((c) => [String(c.name).toLowerCase(), c.kind]));
        const cb = new Map((b.columns || []).map((c) => [String(c.name).toLowerCase(), c.kind]));
        if (ca.size >= 2 && cb.size >= 2) {
          const shared = [...ca.keys()].filter((k) => cb.has(k));
          const union = new Set([...ca.keys(), ...cb.keys()]).size;
          same = shared.length / union >= 0.8 && shared.every((k) => ca.get(k) === cb.get(k));
        }
      }
      if (same) { add(a.name, b.name); add(b.name, a.name); }
    }
  }
  return out;
}
export const lookalikeText = (names) => (names && names.length ? `Looks a lot like ${names.map(tableLabel).join(', ')}` : '');

// ---------- editing rows ----------

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Columns that may never be edited: the table's primary key, and any column called id.
export const lockedColumn = (c) => !!(c && (c.pk || String(c.name).toLowerCase() === 'id'));

// The row-edit guard. info: PRAGMA table_info rows ({ name, type, pk }); changes: { column: new value as typed }.
// Returns { ok, values: { column: value to store }, error }. The id column, unknown columns and odd names are refused.
export function editGuard(info, changes) {
  const cols = new Map((info || []).map((c) => [c.name, c]));
  const values = {};
  for (const [name, raw] of Object.entries(changes || {})) {
    const c = cols.get(name);
    if (!c) return { ok: false, values: {}, error: `There is no field called ${tableLabel(name)}.` };
    if (lockedColumn(c)) return { ok: false, values: {}, error: 'The entry number can\'t be changed.' };
    if (!IDENT.test(name)) return { ok: false, values: {}, error: `The field ${name} can't be edited here.` };
    values[name] = coerce(c, raw);
    if (values[name] === INVALID) return { ok: false, values: {}, error: `${tableLabel(name)} needs a number.` };
  }
  if (!Object.keys(values).length) return { ok: false, values: {}, error: 'Nothing to save.' };
  return { ok: true, values, error: null };
}
const INVALID = Symbol('invalid');
// Text from a form field into what the column holds: empty clears it, number columns need a number.
function coerce(col, raw) {
  if (raw == null) return null;
  const s = String(raw);
  if (s.trim() === '') return null;
  const t = String(col.type || '').toUpperCase();
  if (/INT|REAL|NUM|FLOA|DOUB|DEC/.test(t) && !/BOOL/.test(t)) {
    const n = Number(s.trim().replace(/,/g, ''));
    return Number.isFinite(n) ? n : INVALID;
  }
  return s;
}

// The warning before deleting an entry other entries link to. links: [{ table, count }]. null when nothing links to it.
export function linkWarning(links) {
  const list = (links || []).filter((l) => l && Number(l.count) > 0);
  if (!list.length) return null;
  const total = list.reduce((s, l) => s + Number(l.count), 0);
  const where = list.map((l) => `${plural(Number(l.count), 'entry', 'entries')} in ${tableLabel(l.table)}`).join(' and ');
  return `${where} ${total === 1 ? 'points' : 'point'} to this one. ${total === 1 ? 'It stays' : 'They stay'}, but won't be linked to anything.`;
}

// ---------- the table view ----------

// Export CSV. Every cell is text from the database (untrusted): quoted when needed, and a cell that a spreadsheet would
// run as a formula (= + - @ at the start) gets a leading apostrophe.
export function toCsv(header, rows) {
  const cell = (v) => {
    if (v == null) return '';
    let s = typeof v === 'number' ? String(v) : String(v);
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n');
}

// The first day of a period, as YYYY-MM-DD (local; weeks start Monday, as everywhere in OneBase). 'all' is null.
export function periodStart(period, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  else if (period === 'month') d.setDate(1);
  else if (period === 'year') { d.setMonth(0); d.setDate(1); }
  else return null;
  return dayKey(d);
}
export const PERIODS = [['all', 'All time'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']];

// "Today", "Yesterday", "3 days ago", "12 Mar", "12 Mar 2025": when an entry was last added.
export function lastAddedText(day, now = new Date()) {
  if (!day) return 'nothing dated yet';
  const [y, m, d] = String(day).split('-').map(Number);
  const then = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const n = Math.round((today - then) / DAY_MS);
  if (n <= 0) return 'added today';
  if (n === 1) return 'added yesterday';
  if (n < 7) return `added ${n} days ago`;
  return `last added ${d} ${MONTHS[m - 1]}${y === now.getFullYear() ? '' : ` ${y}`}`;
}
