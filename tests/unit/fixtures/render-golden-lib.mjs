// Shared by make-render-golden.mjs (writes the fixture) and toolkit-regression.test.mjs (compares against it).
// Renders every screen of every gallery and seed spec against a fresh in-memory database with a few deterministic
// rows per table (refs valid, the newest flow row left open) and a pinned clock, so the HTML is byte-for-byte stable.
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../../js/db.js';
import { renderScreen, setNow } from '../../../js/render.js';
import { screensOf } from '../../../js/spec.js';
import * as seed from '../../../js/seed.js';
import { GALLERY } from '../../../js/gallery.js';
import { LEGACY } from '../../fixtures/legacy-specs.mjs';

export const GOLDEN_NOW = new Date(2025, 5, 18, 10, 30, 0); // Wed 18 Jun 2025, 10:30 local
export const ROWS_PER_TABLE = 3;

// Every spec to cover: the frozen legacy specs (the five hand-written ones and the 0.5.1-era gallery, under their old keys),
// then the current CATALOG (v18-<key>), the current GALLERY, then named exports of seed.js that have screens.
export function goldenSpecs() {
  const out = [];
  const seen = new Set();
  const add = (key, spec) => {
    if (!spec || typeof spec !== 'object' || seen.has(spec)) return;
    seen.add(spec);
    let k = key; let i = 2;
    while (out.some((x) => x.key === k)) k = `${key}-${i++}`;
    out.push({ key: k, spec });
  };
  for (const l of LEGACY) add(l.key, l.spec);
  for (const c of seed.CATALOG) add(`v18-${c.key}`, c.spec);
  for (const g of GALLERY) add(g.key, g.spec);
  for (const [name, v] of Object.entries(seed)) if (v && typeof v === 'object' && !Array.isArray(v) && (Array.isArray(v.screens) || Array.isArray(v.blocks))) add(name, v);
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
// A deterministic cell value for row i (1-based) of a column.
function cellValue(c, i, slot) {
  switch (c.kind) {
    case 'date': return `2025-06-${pad(10 + i * 2)}`;
    case 'datetime': return `2025-06-${pad(10 + i * 2)}T${pad(7 + i)}:${pad(5 * i)}`;
    case 'number': return c.whole ? i * 3 : i * 3 + 0.5;
    case 'duration': return 600 * i + 30;
    case 'boolean': return i % 2;
    case 'choice': return Array.isArray(c.options) && c.options.length ? c.options[(i - 1) % c.options.length] : `opt ${i}`;
    case 'ref': return i; // the parent table always has ROWS_PER_TABLE rows; row i points at parent row i
    default: return `${slot} ${c.key} ${i}`;
  }
}
const SQL_TYPE = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', duration: 'INTEGER', boolean: 'BOOLEAN', ref: 'INTEGER', choice: 'TEXT', text: 'TEXT' };
const tableName = (key, slot) => `g_${key.replace(/[^A-Za-z0-9_]/g, '_')}__${slot}`;

export async function freshDb() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}

// Creates and fills the tables of one spec; returns its bindings.
export function seedSpec(key, spec) {
  const bindings = {};
  db.batch((exec) => {
    for (const need of spec.needs || []) {
      const t = tableName(key, need.slot);
      const cols = need.columns.map((c) => `"${c.key}" ${SQL_TYPE[c.kind] || 'TEXT'}`);
      exec(`DROP TABLE IF EXISTS "${t}"`);
      exec(`CREATE TABLE "${t}" (id INTEGER PRIMARY KEY AUTOINCREMENT${cols.length ? `, ${cols.join(', ')}` : ''})`);
      for (let i = 1; i <= ROWS_PER_TABLE; i++) {
        const vals = need.columns.map((c) => {
          // A flow's last row stays open (no end), so flow screens draw their active state.
          if (need.flow && c.key === need.flow.end && i === ROWS_PER_TABLE) return null;
          return cellValue(c, i, need.slot);
        });
        if (!need.columns.length) continue;
        exec(`INSERT INTO "${t}" (${need.columns.map((c) => `"${c.key}"`).join(', ')}) VALUES (${vals.map(() => '?').join(', ')})`, vals);
      }
      const columns = {};
      for (const c of need.columns) columns[c.key] = c.key;
      bindings[need.slot] = { table: t, columns, access: need.access };
    }
  });
  return bindings;
}

// `new Date()` with no arguments (and Date.now) read the pinned clock while fn runs: some formatters use the real clock.
export function withPinnedClock(now, fn) {
  const Real = globalThis.Date;
  const fixed = now.getTime();
  class PinnedDate extends Real {
    constructor(...a) { if (a.length) super(...a); else super(fixed); }
    static now() { return fixed; }
  }
  globalThis.Date = PinnedDate;
  setNow(now);
  try { return fn(); } finally { globalThis.Date = Real; setNow(null); }
}

// { "<key>/<screenId>": html } for every screen of every golden spec. Needs an open database (freshDb).
export function renderAllGolden() {
  const out = {};
  for (const { key, spec } of goldenSpecs()) {
    const bindings = seedSpec(key, spec);
    const iface = { id: key, spec, bindings };
    withPinnedClock(GOLDEN_NOW, () => {
      for (const sc of screensOf(spec)) {
        let html;
        try { html = renderScreen(iface, sc.id, { row: 1 }); } catch (e) { html = `THROWS: ${e && e.message}`; }
        out[`${key}/${sc.id}`] = html;
      }
    });
  }
  return out;
}
