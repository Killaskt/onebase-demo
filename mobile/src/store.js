// The interface store on the phone: the same bookkeeping tables the web keeps (_ob_interfaces, _ob_versions) read and
// written with the same SQL as js/app.js (loadInterfaces, installInterface). First open seeds the starter apps exactly
// like the web's first run (js/seed.js: no choice needed, the starters are installed together with their sample data).
// Plain JS (not TS) so the node tests can import it.
import { query, batch, run, useDatabase, setWritable, userTables, createTable } from './db.js';
import { seed, isSeeded, ensureMeta, CATALOG } from '../../js/seed.js';
import { ensureOriginColumn } from '../../js/tools.js';
import { ensureImportTables } from '../../js/import-store.js';
import { ensureConnector } from '../../js/connectors.js';
import { HEALTH } from '../../js/connector-health.js';
import { NATIVE_APPS, bindingsFor } from '../../js/native-apps.js';

// The phone's own key-value bookkeeping (not in the web build): what first run has done. Lives in the database, so it
// goes with the person's data (backup, restore) and not with the app install.
const META_SQL = 'CREATE TABLE IF NOT EXISTS _ob_meta (key TEXT PRIMARY KEY, value TEXT)';
export function getMeta(key) { const r = query('SELECT value FROM _ob_meta WHERE key = ?', [key])[0]; return r ? r.value : null; }
export function setMeta(key, value) { return run('INSERT INTO _ob_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(value)]); }

const CATALOG_KEYS = new Set([...CATALOG.map((c) => c.key), ...Object.values(NATIVE_APPS).map((a) => a.key)]);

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

/** Has the person finished first run (goal, data, app)? Read from the database. */
export const firstRunDone = () => getMeta('first_run') === 'done';

/**
 * First run, screen 3: install the ready-made app for a goal and mark first run done. No AI call, no network.
 * 'fitness' and 'money' install one app on empty tables (fitness on the Apple Health tables, money on the Spend Log's);
 * anything else ('other') installs the starter apps with their sample data, as the web's first run does.
 * Safe to call twice: the app is not installed a second time. Returns the app's id, or null when it opened the starters.
 * @param {'fitness'|'money'|'other'} goal
 * @param {string} [data] how the person will bring data ('type' | 'health' | 'file'); kept for later screens
 * @returns {string|null}
 */
export function finishFirstRun(goal, data) {
  let id = null;
  const app = NATIVE_APPS[goal];
  if (app) {
    const have = loadInterfaces().find((i) => i.source === app.key);
    if (have) id = have.id;
    else {
      if (goal === 'fitness') ensureConnector(HEALTH);
      else {
        const t = new Set(userTables().map((n) => n.toLowerCase()));
        for (const tbl of app.tables) if (!t.has(tbl.name.toLowerCase())) createTable(tbl.name, tbl.columns);
      }
      id = installInterface(app.spec, bindingsFor(app.spec), [], app.key);
    }
  } else if (!loadInterfaces().length) {
    seed(installInterface);
  }
  setMeta('first_run_goal', goal);
  if (data) setMeta('first_run_data', data);
  setMeta('first_run', 'done');
  return id;
}

/**
 * Open the store on a connection (expo-sqlite's openDatabaseSync result, or the node test wrapper). The bookkeeping tables
 * are created if missing. A database that has never been set up has NO apps yet: first run (src/app/welcome.tsx) installs
 * the person's first one with finishFirstRun(). A database that already has apps but no first-run mark (a phone that
 * opened an earlier build) counts as finished. Safe to call again.
 * @returns {{ fresh: boolean, interfaces: number, firstRun: boolean }} firstRun: true while first run is still to do
 */
export function openStore(conn) {
  useDatabase(conn);
  setWritable(true);
  const fresh = !isSeeded();
  ensureMeta();
  run(META_SQL);
  ensureOriginColumn();
  try { ensureImportTables(); } catch (e) { console.error('import tables', e); }
  const interfaces = loadInterfaces().length;
  if (getMeta('first_run') === null && interfaces > 0) setMeta('first_run', 'done');
  return { fresh, interfaces, firstRun: !firstRunDone() };
}
