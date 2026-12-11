// Phone screenshots and on-screen measurements of scored specs (dev only; used by tests/eval/score.mjs --shots).
// Starts tests/serve.mjs on a free port and, for each spec, in a fresh 390 px page with the clock fixed at "today":
//   1. installs it bound to tables filled with REALISTIC rows (tests/eval/seeds.mjs; `seed: 'sample'` for the old generic
//      rows), opens it and shoots home, then every tab, every screen one tap from those (pushed screens and sheets, the
//      main action's sheet among them), the first row's detail, the first matrix cell and the first row's edit sheet;
//   2. does it again with EMPTY tables and shoots home (the first-open state);
//   3. measures every shot (horizontal scroll, cut-off text, tap sizes, where the main action sits, how tall home is) for
//      the per-requirement scores in tests/eval/reqs-lib.mjs;
//   4. composes one contact sheet (JPG) per app and one overview of every app's home, filled and empty.
// The server is always stopped. No model call, no network beyond 127.0.0.1.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleRows, seedOrder } from './score-lib.mjs';
import { seedPlanFor, TODAY } from './seeds.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROWS_PER_TABLE = 6;
export const PHONE = { width: 390, height: 844 };
const MAX_PUSHED = 8; // screens opened from the tabs and home, per app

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

// Creates one table per need (eval_<slot>), fills it with the given rows (parents first, refs to their ids) and installs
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

// The sample tables for a spec: [{ slot, columns, rows, source }], parents before children, ids 1..n as SQLite assigns
// them. `seed` is 'realistic' (tests/eval/seeds.mjs, the default), 'sample' (the generic rows) or 'empty'.
export function seedPlan(spec, { slug = '', seed = 'realistic', today = TODAY } = {}) {
  if (seed === 'realistic') return seedPlanFor(slug, spec, { today });
  const now = new Date(`${today}T12:00:00`);
  const refIds = {};
  return seedOrder(spec.needs).map((need) => {
    const rows = seed === 'empty' ? [] : sampleRows(need, ROWS_PER_TABLE, { now, refIds });
    refIds[need.slot] = rows.map((_, i) => i + 1);
    return { slot: need.slot, columns: need.columns.map((c) => ({ key: c.key, kind: c.kind })), rows, source: seed === 'empty' ? 'empty' : 'generic', unmapped: [] };
  });
}

// Waits for finite animations only (the agent button's idle particles loop forever).
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => a.effect && Number.isFinite(a.effect.getComputedTiming().endTime))
  .map((a) => a.finished.catch(() => {}))));

// What is on the screen right now, measured in the page (a sheet if one is open, else the app's scroller). Pure data out.
function measureInPage() {
  const innerW = window.innerWidth;
  const innerH = window.innerHeight;
  const sheet = document.querySelector('.sheet');
  const main = document.querySelector('main.scroll');
  const root = sheet || main || document.body;
  const text = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
  const rectOf = (e) => e.getBoundingClientRect();
  const shown = (e) => { const r = rectOf(e); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0; };
  // The shell's own controls (agent button, tab bar, back button, sheet footer) are not the built app's.
  const skip = (e) => !!e.closest('.agent-fab, .fab-dots, .fab-ring, .fnav, .screen-head, .sheet-actions, .grabber, .scrim, .edge-tab');
  // Inside a deliberate sideways scroller (a board, a scroller block): its overflow is the design.
  const inSideScroller = (e) => { for (let p = e.parentElement; p && p !== root; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true; } return false; };
  // SVG parts (chart paths, rings) are drawn by the chart, not laid out: only the <svg> box itself counts.
  const all = [...root.querySelectorAll('*')].filter((e) => !skip(e) && !e.ownerSVGElement && shown(e));
  const round = (n) => Math.round(n * 10) / 10;

  // sideways scroll
  const sideways = [];
  if (document.documentElement.scrollWidth > innerW + 1) sideways.push(`page is ${document.documentElement.scrollWidth}px wide`);
  if (main && main.scrollWidth > main.clientWidth + 1) sideways.push(`screen scrolls sideways (${main.scrollWidth}px)`);
  for (const e of all) {
    const r = rectOf(e);
    if ((r.right > innerW + 1 || r.left < -1) && !inSideScroller(e) && getComputedStyle(e).position !== 'fixed') {
      sideways.push(`${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? `.${e.className.split(' ')[0]}` : ''} reaches ${round(r.right)}px`);
      if (sideways.length >= 6) break;
    }
  }

  // text cut off, spilling out of its box, or squeezed to a sliver
  const cut = [];
  const squeezed = [];
  for (const e of all) {
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    if (own.length < 3) continue;
    const cs = getComputedStyle(e);
    const r = rectOf(e);
    if (own.length >= 6 && r.width < 28) squeezed.push({ text: own.slice(0, 30), width: round(r.width) });
    const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== 'none';
    const intended = /\bclamp[12]?\b/.test(String(e.className)); // a long note previewed on purpose
    if (e.scrollWidth > e.clientWidth + 1 && !inSideScroller(e)) {
      const clipped = cs.overflowX !== 'visible';
      cut.push({ text: own.slice(0, 40), kind: clipped ? 'clipped' : 'spills', ratio: round(clipped ? e.clientWidth / e.scrollWidth : 1), intended });
    } else if (clamp && e.scrollHeight > e.clientHeight + 1) {
      cut.push({ text: own.slice(0, 40), kind: 'clamped', ratio: round(e.clientHeight / e.scrollHeight), intended });
    }
  }

  // tap targets: controls a finger presses (the agent button is the shell's, not the app's)
  const small = [];
  let controls = 0;
  for (const e of all) {
    const native = e.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=checkbox]');
    if (!native && !(e.dataset.act && getComputedStyle(e).cursor === 'pointer')) continue;
    if (!native && e.closest('button, a, [role=button]')) continue; // part of a bigger control
    if (e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) continue;
    controls++;
    const r = rectOf(e);
    if (Math.min(r.width, r.height) < 44) {
      // A cell of a dense grid (matrix, habit grid, calendar): how many cells sit on its row, for the req-8 exemption in reqs-lib.mjs.
      const cell = e.matches('.tk-mx-cell, .tk-cal-day, [role=gridcell]') ? e.parentElement && [...e.parentElement.querySelectorAll('.tk-mx-cell, .tk-cal-day, [role=gridcell]')].filter((c) => Math.abs(rectOf(c).top - r.top) < 2).length : 0;
      small.push({ label: (text(e) || e.getAttribute('aria-label') || e.getAttribute('name') || e.tagName.toLowerCase()).slice(0, 30), width: round(r.width), height: round(r.height), act: e.dataset.act || '', ...(cell ? { gridCols: cell } : {}) });
    }
  }

  // where the main action sits (in screen coordinates at scroll 0) and how much the screen holds
  const scroller = sheet ? sheet.querySelector('.tk-sheet-body') || sheet : main;
  const yOf = (e) => round(rectOf(e).top + (!sheet && main ? main.scrollTop : 0));
  const primaries = [...root.querySelectorAll('.btn.primary, button.primary, .look-act, .tact.primary')].filter((e) => shown(e) && !skip(e) && !e.closest('.sheet-actions') && e.dataset.to !== 'back')
    .map((e) => ({ text: text(e).slice(0, 30), y: yOf(e), h: round(rectOf(e).height), act: e.dataset.act || '' }));
  const submits = [...root.querySelectorAll('button[type=submit], .form-foot .btn')].filter((e) => shown(e) && !skip(e))
    .map((e) => ({ text: text(e).slice(0, 30), y: yOf(e), h: round(rectOf(e).height) }));
  const taps = [...root.querySelectorAll('[data-act="matrix-add"], [data-act="matrix-tap"], [data-act="calendar-add"]')].filter(shown).map((e) => ({ act: e.dataset.act, y: yOf(e) }));
  let contentH = 0;
  if (main && !sheet) {
    const mt = rectOf(main).top;
    for (const e of main.querySelectorAll('*')) { if (!shown(e) || skip(e) || e.closest('.fnav')) continue; const b = rectOf(e).bottom - mt + main.scrollTop; if (b > contentH) contentH = b; }
  }
  return {
    innerW, innerH, sheet: !!sheet,
    title: text(sheet ? (sheet.querySelector('h2') || sheet) : (document.querySelector('.screen-title, .large-title, .tk-head-title') || document.body)).slice(0, 40),
    sideways, cut, squeezed, small, controls,
    primaries, submits, taps,
    scrollH: scroller ? scroller.scrollHeight : document.documentElement.scrollHeight, contentH: Math.round(contentH),
    empties: [...root.querySelectorAll('.empty')].filter(shown).map((e) => text(e).slice(0, 80)),
    tabs: [...document.querySelectorAll('.iface-tab')].filter(shown).map((e) => ({ screen: e.dataset.screen, label: text(e).slice(0, 20), w: round(rectOf(e).width), h: round(rectOf(e).height) })),
    forms: root.querySelectorAll('form').length,
  };
}

const vis = (loc) => loc.filter({ visible: true }).first();

async function shootApp(browser, devices, base, { slug, spec }, outDir, { seed, today, dark }) {
  const appDir = path.join(outDir, 'shots', slug);
  mkdirSync(appDir, { recursive: true });
  const homeId = spec.screens && spec.screens[0] ? spec.screens[0].id : 'home';
  const sheetIds = new Set((spec.screens || []).filter((s) => s && s.present === 'sheet').map((s) => s.id));
  const newPage = async () => {
    const context = await browser.newContext({ ...devices['Pixel 7'], viewport: PHONE, screen: PHONE, deviceScaleFactor: 1, baseURL: base, colorScheme: 'light', serviceWorkers: 'block' });
    context.setDefaultTimeout(8_000);
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(`${today}T09:00:00`));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
  };
  const open = async (page, seeded) => {
    const id = `eval-${slug}`;
    await page.goto('/');
    await page.locator('.tile[data-id]').first().waitFor();
    await installInPage(page, id, spec, seeded);
    await page.reload();
    await page.locator(`.tile[data-id="${id}"]`).click();
    await page.locator('main.scroll.iface-scroll').first().waitFor({ state: 'attached' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(500);
    await settle(page);
  };
  const result = { slug, ok: false, source: null, unmapped: [], screens: [], empty: null, errors: [], tabs: [] };
  let session = null;
  try {
    // ---- 1. filled ----
    session = await newPage();
    const { page } = session;
    const plan = seedPlan(spec, { slug, seed, today });
    result.source = plan.every((p) => p.source === 'realistic') ? 'realistic' : plan.some((p) => p.source === 'realistic') ? 'partly realistic' : plan[0] ? plan[0].source : 'none';
    result.unmapped = plan.flatMap((p) => (p.unmapped || []).map((k) => `${p.slot}.${k}`));
    await open(page, plan);
    const shot = async (name, kind, { scroll = 0 } = {}) => {
      await page.waitForTimeout(250);
      await settle(page);
      const m = await page.evaluate(measureInPage);
      const file = path.join(appDir, `${String(result.screens.length).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file });
      const entry = { name, kind, file, m, more: [] };
      result.screens.push(entry);
      // further pages of the screen's scroller (the app scrolls inside main.scroll)
      for (let p = 1; p <= scroll; p++) {
        const moved = await page.evaluate(() => { const e = document.querySelector('.sheet .tk-sheet-body') || document.querySelector('main.scroll'); if (!e) return false; const before = e.scrollTop; e.scrollTop = before + e.clientHeight - 140; return e.scrollTop > before + 20; });
        if (!moved) break;
        await page.waitForTimeout(200);
        const g = file.replace(/\.png$/, `~${p + 1}.png`);
        await page.screenshot({ path: g });
        entry.more.push(g);
      }
      if (entry.more.length) await page.evaluate(() => { const e = document.querySelector('.sheet .tk-sheet-body') || document.querySelector('main.scroll'); if (e) e.scrollTop = 0; });
      return entry;
    };
    const back = async () => {
      for (let i = 0; i < 4; i++) {
        const b = vis(page.locator('[data-act="go"][data-to="back"], [data-act="close-sheet"]'));
        if (!(await b.count())) break;
        await b.click().catch(() => {});
        await page.waitForTimeout(350);
      }
      await settle(page);
    };
    const seen = new Set([homeId]);
    const home = await shot('home', 'home', { scroll: 2 });
    if (dark) {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(150);
      home.darkFile = path.join(appDir, 'home-dark.png');
      await page.screenshot({ path: home.darkFile });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(150);
    }
    // the screens one tap from the one we are on (pushed screens, sheets), not counting back
    const pushedFrom = async (label) => {
      const targets = await page.locator('[data-act="go"]:not([data-to="back"])').evaluateAll((els) => [...new Set(els.filter((e) => e.offsetParent !== null).map((e) => e.dataset.to))]);
      for (const to of targets) {
        if (seen.has(to) || result.screens.length >= MAX_PUSHED + 6) continue;
        seen.add(to);
        const el = vis(page.locator(`[data-act="go"][data-to="${to}"]`));
        if (!(await el.count())) continue;
        await el.click().catch(() => {});
        await page.waitForTimeout(400);
        await shot(`${label}-go-${to}`, sheetIds.has(to) ? 'sheet' : 'pushed', { scroll: 1 });
        await back();
      }
    };
    await pushedFrom('home');
    // tabs
    const tabs = await page.locator('.iface-tab').evaluateAll((els) => els.map((e) => e.dataset.screen));
    result.tabs = tabs;
    for (const s of tabs) {
      if (s === homeId) continue;
      await vis(page.locator(`.iface-tab[data-screen="${s}"]`)).click().catch(() => {});
      await page.waitForTimeout(400);
      seen.add(s);
      await shot(`tab-${s}`, 'tab', { scroll: 2 });
      await pushedFrom(`tab-${s}`);
    }
    if (tabs.length) { await vis(page.locator(`.iface-tab[data-screen="${tabs[0]}"]`)).click().catch(() => {}); await page.waitForTimeout(300); }
    // a row opened for detail, a matrix cell, a row's edit sheet
    const row = vis(page.locator('[data-act="open-row"]'));
    if (await row.count()) {
      const to = await row.getAttribute('data-to');
      await row.click().catch(() => {});
      await page.waitForTimeout(400);
      await shot(`row-${to}`, sheetIds.has(to) ? 'sheet' : 'pushed', { scroll: 1 });
      await back();
    }
    const cell = vis(page.locator('[data-act="matrix-add"]'));
    if (await cell.count()) {
      await cell.click().catch(() => {});
      await page.waitForTimeout(400);
      if (await page.locator('.sheet').count()) await shot('matrix-add', 'sheet');
      await back();
    }
    const edit = vis(page.locator('[data-act="edit-row"]'));
    if (await edit.count()) {
      await edit.click().catch(() => {});
      await page.waitForTimeout(400);
      if (await page.locator('.sheet').count()) await shot('edit-row', 'sheet');
      await back();
    }
    result.errors.push(...session.errors);
    await session.context.close();
    session = null;

    // ---- 2. empty (the first open) ----
    session = await newPage();
    await open(session.page, seedPlan(spec, { slug, seed: 'empty', today }));
    const page2 = session.page;
    await settle(page2);
    const m = await page2.evaluate(measureInPage);
    const file = path.join(appDir, 'empty-home.png');
    await page2.screenshot({ path: file });
    result.empty = { name: 'empty home', kind: 'empty', file, m, more: [] };
    result.errors.push(...session.errors);
    result.ok = true;
  } catch (e) {
    result.error = e.message.split('\n')[0];
  } finally {
    if (session) await session.context.close().catch(() => {});
  }
  return result;
}

// ---- contact sheets (composed in a page, so the repo needs no image library) ----

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataUri = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;

async function composeSheet(browser, file, { title, tiles, columns, tileWidth }) {
  const page = await browser.newPage({ viewport: { width: columns * (tileWidth + 18) + 36, height: 800 } });
  try {
    const html = tiles.map((t) => `<figure><img src="${dataUri(t.file)}"><figcaption>${esc(t.label)}</figcaption></figure>`).join('');
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body{margin:0;padding:18px;background:#e9e7e1;font:600 14px system-ui,sans-serif;color:#222}
      h1{font-size:18px;margin:0 0 14px} .grid{display:grid;grid-template-columns:repeat(${columns},${tileWidth}px);gap:18px;align-items:start}
      figure{margin:0} img{width:100%;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.25);display:block;background:#fff}
      figcaption{text-align:center;margin-top:6px;font-size:12px;font-weight:500;line-height:1.3}</style>
      <h1>${esc(title)}</h1><div class="grid">${html}</div>`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 82 });
  } finally {
    await page.close();
  }
}

// Every frame of an app, in the order a person meets it: first open (empty), home with rows (and the scroll after it),
// then the tabs, the screens one tap away, the sheets.
export function framesOf(r) {
  const out = [];
  if (r.empty) out.push({ label: 'first open (no rows)', file: r.empty.file });
  for (const s of r.screens) {
    out.push({ label: s.name === 'home' ? 'home (with rows)' : s.name, file: s.file });
    s.more.forEach((f, i) => out.push({ label: `${s.name} (scroll ${i + 2})`, file: f }));
  }
  return out;
}

// specs: [{ slug, spec }] (valid specs only). Options: dir (the run), out (where shots/ goes; default dir), label,
// seed ('realistic' default | 'sample'), today (default seeds.TODAY), dark (also a dark home shot).
// Returns { shots: [{ slug, ok, ... }], sheet (the overview), sheets: { slug: file } }.
export async function takeShots(specs, { dir, out = dir, label, seed = 'realistic', today = TODAY, dark = false, port = Number(process.env.PORT) || 8801, log = console.log } = {}) {
  mkdirSync(path.join(out, 'shots'), { recursive: true });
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
    const sheets = {};
    for (const s of specs) {
      // The server is checked before each app and once more after a failure: a dead server must not quietly cost every
      // later app its shots.
      if (server.exitCode !== null) server = await startServer(usePort);
      let r = await shootApp(browser, devices, base, s, out, { seed, today, dark });
      if (!r.ok) {
        if (server.exitCode !== null) server = await startServer(usePort);
        log(`shot ${s.slug} failed (${r.error}); trying once more`);
        r = await shootApp(browser, devices, base, s, out, { seed, today, dark });
      }
      log(r.ok ? `shot ${s.slug}: ${r.screens.length} screens + empty home, rows ${r.source}${r.errors.length ? ` (page errors: ${r.errors[0]})` : ''}` : `shot ${s.slug} FAILED: ${r.error}`);
      if (r.ok) {
        const file = path.join(out, 'shots', `sheet-${s.slug}.jpg`);
        await composeSheet(browser, file, { title: `${label || ''} ${s.slug}: ${r.screens.length} screens, rows ${r.source}, 390 px, ${today}`.trim(), tiles: framesOf(r), columns: 6, tileWidth: 230 });
        sheets[s.slug] = file;
      }
      shots.push(r);
    }
    const sheet = path.join(out, 'shots', `overview-${label || 'run'}.jpg`);
    const ok = shots.filter((r) => r.ok);
    if (ok.length) {
      const tiles = ok.flatMap((r) => [{ label: `${r.slug}: first open`, file: r.empty.file }, { label: `${r.slug}: with rows`, file: r.screens[0].file }]);
      await composeSheet(browser, sheet, { title: `${label || 'run'}: ${ok.length} apps, first open | with rows, 390 px, ${today}`, tiles, columns: 10, tileWidth: 190 });
    }
    return { shots, sheet, sheets };
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill();
  }
}
