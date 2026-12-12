// The interface store on the phone: the same bookkeeping tables the web keeps (_ob_interfaces, _ob_versions) read and
// written with the same SQL as js/app.js (loadInterfaces, installInterface). First open seeds the starter apps exactly
// like the web's first run (js/seed.js: no choice needed, the starters are installed together with their sample data).
// Plain JS (not TS) so the node tests can import it.
import { query, batch, useDatabase, setWritable } from './db.js';
import { seed, isSeeded, ensureMeta, CATALOG } from '../../js/seed.js';
import { ensureOriginColumn } from '../../js/tools.js';
import { ensureImportTables } from '../../js/import-store.js';

const CATALOG_KEYS = new Set(CATALOG.map((c) => c.key));

/** Every installed interface: { id, spec, bindings, chat, source, origin }. A row that cannot be read is skipped. */
export function loadInterfaces() {
  const out = [];
  for (const r of query('SELECT * FROM _ob_interfaces ORDER BY position')) {
    try { out.push({ id: r.id, spec: JSON.parse(r.spec), bindings: JSON.parse(r.bindings), chat: JSON.parse(r.chat || '[]'), source: r.source, origin: r.origin || null }); } catch { /* unreadable: ignore */ }
  }
  return out;
}
export const getInterface = (id) => loadInterfaces().find((i) => i.id === id) || null;

/** Same as the web's installInterface: a row in _ob_interfaces and the first version. Returns the new id. */
export function installInterface(spec, bindings, chat, source) {
  const id = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pos = (query('SELECT MAX(position) AS p FROM _ob_interfaces')[0].p || 0) + 1;
  ensureOriginColumn();
  const origin = source && CATALOG_KEYS.has(source) ? 'built-in' : 'built';
  batch((exec) => {
    exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source, origin) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, JSON.stringify(spec), JSON.stringify(bindings), JSON.stringify(chat || []), pos, source || null, origin]);
    exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
  });
  return id;
}

/**
 * Open the store on a connection (expo-sqlite's openDatabaseSync result, or the node test wrapper). A database that has
 * never been set up gets the web's first run (bookkeeping tables and the starter apps with sample data); an older one just
 * gets any missing bookkeeping tables and columns. Safe to call again.
 * @returns {{ fresh: boolean, interfaces: number }}
 */
export function openStore(conn) {
  useDatabase(conn);
  setWritable(true);
  const fresh = !isSeeded();
  if (fresh) seed(installInterface); else ensureMeta();
  ensureOriginColumn();
  try { ensureImportTables(); } catch (e) { console.error('import tables', e); }
  return { fresh, interfaces: loadInterfaces().length };
}
