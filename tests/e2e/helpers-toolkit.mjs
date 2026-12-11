// Shared by toolkit-a.spec.mjs and the screenshot script: installs a showcase from tests/fixtures/toolkit-showcase.mjs.
import { showcases } from '../fixtures/toolkit-showcase.mjs';

export const SHOW = () => showcases(new Date());

export async function installShowcase(page, sc) {
  await page.evaluate(async ({ sc }) => {
    const db = await import('/js/db.js');
    const bindings = {};
    for (const need of sc.spec.needs) {
      const t = sc.tables.find((x) => x.name === sc.bindings[need.slot]);
      db.createTable(t.name, t.columns);
      const keys = t.columns.map((c) => c.key);
      for (const r of t.rows) db.run(`INSERT INTO "${t.name}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, r);
      bindings[need.slot] = { table: t.name, access: need.access, columns: Object.fromEntries(keys.map((k) => [k, k])) };
    }
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [sc.id, JSON.stringify(sc.spec), JSON.stringify(bindings), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [sc.id, JSON.stringify(sc.spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { sc });
}
