// Phone screenshots of scored specs (dev only; used by tests/eval/score.mjs --shots). Starts tests/serve.mjs on a free
// port, installs each spec into a fresh page with sample rows (as the e2e tests install specs), opens it and saves the
// home screen in light and dark, then a contact sheet of every app in light mode. The server is always stopped.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleRows, seedOrder } from './score-lib.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROWS_PER_TABLE = 6;

const portFree = (port) => new Promise((resolve) => {
  const srv = net.createServer().once('error', () => resolve(false)).once('listening', () => srv.close(() => resolve(true)));
  srv.listen(port, '127.0.0.1');
});

async function freePort(start) {
  for (let p = start; p < start + 50; p++) if (await portFree(p)) return p;
  throw new Error(`no free port from ${start}`);
}

async function startServer(port) {
  const child = spawn(process.execPath, [path.join(ROOT, 'tests', 'serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  const stop = () => child.kill();
  process.once('exit', stop); // never leave the server behind, even on an unexpected exit
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start in 10s')), 10_000);
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited (${code})`)); });
      child.stdout.on('data', (b) => { if (String(b).includes('serving')) { clearTimeout(timer); resolve(); } });
    });
  } catch (e) {
    stop();
    throw e;
  }
  return child;
}

// Creates one table per need (eval_<slot>), fills it with sample rows (parents first, refs to their ids) and installs
// the spec bound to those tables. Runs in the page.
async function installInPage(page, id, spec, seeded) {
  await page.evaluate(async ({ id, spec, seeded }) => {
    const db = await import('/js/db.js');
    const table = (slot) => `eval_${slot}`;
    for (const { slot, columns } of seeded) db.createTable(table(slot), columns);
    await db.batch((exec) => {
      for (const { slot, columns, rows } of seeded) {
        const keys = columns.map((c) => c.key);
        for (const r of rows) exec(`INSERT INTO "${table(slot)}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => r[k] ?? null));
      }
      const bindings = Object.fromEntries(spec.needs.map((n) => [n.slot, { table: table(n.slot), access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', 0, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { id, spec, seeded });
}

// The sample tables for a spec: [{ slot, columns, rows }], parents before children, ids 1..n as SQLite assigns them.
export function seedPlan(spec, now = new Date()) {
  const refIds = {};
  return seedOrder(spec.needs).map((need) => {
    const rows = sampleRows(need, ROWS_PER_TABLE, { now, refIds });
    refIds[need.slot] = rows.map((_, i) => i + 1);
    return { slot: need.slot, columns: need.columns.map((c) => ({ key: c.key, kind: c.kind })), rows };
  });
}

// Waits for finite animations only (the agent button's idle particles loop forever).
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => a.effect && Number.isFinite(a.effect.getComputedTiming().endTime))
  .map((a) => a.finished.catch(() => {}))));

async function shootOne(browser, devices, base, { slug, spec }, shotsDir) {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: base, colorScheme: 'light', serviceWorkers: 'block' });
  context.setDefaultTimeout(20_000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/');
    await page.locator('.tile[data-id]').first().waitFor();
    const id = `eval-${slug}`;
    await installInPage(page, id, spec, seedPlan(spec));
    await page.reload();
    await page.locator(`.tile[data-id="${id}"]`).click();
    // Any home header (band, hero, compact) or the header-less gap (0.14.0 headers).
    await page.locator('.iface-head .large-title, .iface-head .tk-head-title, .tk-head-gap').first().waitFor({ state: 'attached' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await settle(page);
    const files = {};
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(150);
      await settle(page);
      files[scheme] = path.join(shotsDir, `${slug}-${scheme}.png`);
      await page.screenshot({ path: files[scheme] });
    }
    return { slug, ok: true, files, errors };
  } catch (e) {
    return { slug, ok: false, error: e.message.split('\n')[0], errors };
  } finally {
    await context.close();
  }
}

async function contactSheet(browser, shots, file, label) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  try {
    const tiles = shots.filter((s) => s.ok).map((s) => `<figure><img src="data:image/png;base64,${readFileSync(s.files.light).toString('base64')}"><figcaption>${s.slug}</figcaption></figure>`).join('');
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body{margin:0;padding:24px;background:#e9e7e1;font:600 16px system-ui,sans-serif;color:#222}
      h1{font-size:20px;margin:0 0 16px} .grid{display:grid;grid-template-columns:repeat(5,1fr);gap:20px}
      figure{margin:0} img{width:100%;border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.25);display:block}
      figcaption{text-align:center;margin-top:8px}</style>
      <h1>${label}: ${shots.filter((s) => s.ok).length} apps, home screen, light</h1><div class="grid">${tiles}</div>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await page.close();
  }
}

// specs: [{ slug, spec }] (valid specs only). Returns [{ slug, ok, files?, error?, errors }] and the sheet path.
export async function takeShots(specs, { dir, label, port = Number(process.env.PORT) || 8801, log = console.log } = {}) {
  const shotsDir = path.join(dir, 'shots');
  mkdirSync(shotsDir, { recursive: true });
  const { chromium, devices } = require('playwright');
  const usePort = await freePort(port);
  let server = null;
  let browser = null;
  try {
    server = await startServer(usePort);
    // As playwright.config.mjs: CHROME_PATH reuses an installed Chrome when Playwright's own browser is missing.
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : undefined);
    const base = `http://127.0.0.1:${usePort}/`;
    const shots = [];
    for (const s of specs) {
      const r = await shootOne(browser, devices, base, s, shotsDir);
      log(r.ok ? `shot ${s.slug}${r.errors.length ? ` (page errors: ${r.errors[0]})` : ''}` : `shot ${s.slug} FAILED: ${r.error}`);
      shots.push(r);
    }
    const sheet = path.join(shotsDir, `sheet-${label}.png`);
    if (shots.some((s) => s.ok)) await contactSheet(browser, shots, sheet, label);
    return { shots, sheet };
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill();
  }
}
