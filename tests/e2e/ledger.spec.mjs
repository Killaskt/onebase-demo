// The Ledger look: Light / Dark / System appearance (persisted, applied before first paint,
// following prefers-color-scheme), and smoke checks that Home, the Training Log overview,
// the docked log-a-set sheet and the drawer render. No network beyond the local server.
import { test, expect } from '@playwright/test';
import { FLAT_TRAINING } from '../fixtures/flat-training.mjs';

test.use({ viewport: { width: 390, height: 844 } });

const PAPER = { light: '#F4F2EC', dark: '#1C1A16' };
const BG = { light: 'rgb(244, 242, 236)', dark: 'rgb(28, 26, 22)' };

async function themeState(page) {
  return page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    pref: document.documentElement.getAttribute('data-theme-pref'),
    stored: localStorage.getItem('onebase.theme'),
    metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => ({ content: m.getAttribute('content'), media: m.getAttribute('media') })),
    bg: getComputedStyle(document.body).backgroundColor,
  }));
}

async function openHome(page) {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}

async function installTraining(page) {
  await page.locator('[data-act="tab"][data-tab="market"]').click();
  await page.locator('[data-act="get"][data-key="gen-routines"]').click();
  const sheet = page.locator('.sheet');
  const selects = sheet.locator('select[data-change="bind-table"]');
  for (let i = 0; i < await selects.count(); i++) await selects.nth(i).selectOption('__new__');
  await sheet.locator('[data-act="bind-allow"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Training');
}

test('System is the default and follows prefers-color-scheme, live', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openHome(page);
  let s = await themeState(page);
  expect(s).toMatchObject({ theme: 'light', pref: 'system', stored: null, bg: BG.light });
  expect(s.metas).toEqual([{ content: PAPER.light, media: null }]);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(async () => (await themeState(page)).theme).toBe('dark');
  s = await themeState(page);
  expect(s.bg).toBe(BG.dark);
  expect(s.metas).toEqual([{ content: PAPER.dark, media: null }]);

  // A fresh load in a dark OS starts dark.
  await page.reload();
  expect((await themeState(page)).theme).toBe('dark');
});

test('Light / Dark / System in My Base > Appearance: persisted, applied before first paint, and wins over the OS', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await openHome(page);
  await openAppearance(page);
  const group = page.getByRole('radiogroup', { name: 'Appearance' });
  await expect(group.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');

  await group.getByRole('radio', { name: 'Dark' }).click();
  await expect(group.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  let s = await themeState(page);
  expect(s).toMatchObject({ theme: 'dark', pref: 'dark', stored: 'dark', bg: BG.dark });
  expect(s.metas).toEqual([{ content: PAPER.dark, media: null }]);

  // Reload: dark is on <html> before the app boots (theme.js runs in <head>), even with a light OS.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      window.__themeAtDcl = document.documentElement.getAttribute('data-theme');
      window.__bgAtDcl = getComputedStyle(document.body).backgroundColor;
    });
  });
  await page.reload();
  expect(await page.evaluate(() => window.__themeAtDcl)).toBe('dark');
  expect(await page.evaluate(() => window.__bgAtDcl)).toBe(BG.dark);
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();

  // Light wins over a dark OS.
  await page.emulateMedia({ colorScheme: 'dark' });
  await openAppearance(page);
  await page.getByRole('radio', { name: 'Light' }).click();
  s = await themeState(page);
  expect(s).toMatchObject({ theme: 'light', pref: 'light', stored: 'light', bg: BG.light });
  await page.reload();
  expect((await themeState(page)).theme).toBe('light');

  // Back to System: the stored choice is cleared and the OS (dark) applies.
  await openAppearance(page);
  await page.getByRole('radio', { name: 'System' }).click();
  s = await themeState(page);
  expect(s).toMatchObject({ theme: 'dark', pref: 'system', stored: null });
  expect(errors).toEqual([]);
});

test('Home: brand from CSS, interface cards with their tables, no database card (it is on My Base), local fonts only', async ({ page }) => {
  const foreign = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1:')) foreign.push(r.url()); });
  await openHome(page);
  // The wordmark and the address come from --brand-name / --brand-url (one place to rename).
  const after = (sel) => page.locator(sel).evaluate((el) => getComputedStyle(el, '::after').content);
  await expect.poll(() => after('.topbar .brand')).toBe('"OneBase"');
  await expect.poll(() => after('.app-version .app-url')).toBe('"killaskt.github.io/onebase-demo"');
  await expect(page.locator('.home .large-title')).toHaveText(/^Good (morning|afternoon|evening)$/);
  const bowling = page.locator('.tile[data-id]', { hasText: 'Bowling Log' });
  await expect(bowling.locator('.tag')).toHaveText(['games']);
  await expect(page.locator('.tile.new[data-act="new"]')).toBeVisible();
  await expect(page.locator('button.btn.primary[data-act="new"]')).toHaveCount(0); // one New interface, not two
  // 0.13.0: the database card left Home; the same summary (file, size, biggest table) is on My Base.
  await expect(page.locator('.db-card, .base-db')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('600 16px "Instrument Sans"') && document.fonts.check('16px "Geist Mono"'))).toBe(true);
  const fam = await page.locator('.home .large-title').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(fam).toContain('Instrument Sans');
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  const db = page.locator('.base-db');
  await expect(db).toContainText('onebase.sqlite');
  await expect(db.locator('.db-size')).toHaveText(/\d+ (B|KB|MB)/);
  await expect(db).toContainText('biggest: Games');
  expect(foreign).toEqual([]);
});

// The flat (0.4.0) Training Log, installed straight into the database: the Marketplace Training Log
// is card-style since 0.4.1, but the docked log sheet still exists for forms that log into a flow.
// 0.13.0: Appearance moved from a card on the My Data tab to the Appearance row (a sheet) on the Base tab.
async function openAppearance(page) {
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('[data-act="base-appearance"]').click();
}

async function installFlatTraining(page) {
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    const kinds = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', ref: 'INTEGER', boolean: 'BOOLEAN' };
    db.batch((exec) => {
      for (const n of spec.needs) exec(`CREATE TABLE ${n.slot} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${n.columns.map((c) => `${c.key} ${kinds[c.kind]}`).join(', ')})`);
      const bindings = Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
      const pos = (db.query('SELECT MAX(position) AS p FROM _ob_interfaces')[0].p || 0) + 1;
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iflat', JSON.stringify(spec), JSON.stringify(bindings), '[]', pos, 'training']);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iflat', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, FLAT_TRAINING);
  await page.reload();
  await page.locator('.tile[data-id="iflat"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Training');
}

test('Training Log (flat 0.4.0 shape): overview, docked log sheet with steppers and pre-filled values, Home resume, drawer', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openHome(page);
  await installFlatTraining(page);

  // Overview.
  await expect(page.locator('.iface-head .date-cap')).toHaveText(/^[A-Za-z]{3} \d{1,2} [A-Za-z]{3,4} · Week \d{1,2}$/);
  await expect(page.locator('.stat-value').first()).toHaveText('0');
  await expect(page.locator('[data-act="flow-start"]')).toBeVisible();
  await expect(page.locator('.iface-tab')).toHaveCount(3);

  // Log a set: the form is a sheet docked below the scroller, with 56 px steppers.
  await page.locator('[data-act="flow-start"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await expect(page.locator('.screen-head .flow-live')).toContainText(/\d+ min/);
  const dock = page.locator('.dock form.log-form');
  await expect(dock).toBeVisible();
  await expect(page.locator('.iface-scroll form.log-form')).toHaveCount(0);
  const steps = dock.locator('button.step');
  await expect(steps).toHaveCount(4); // reps and weight, down and up
  const box = await steps.first().boundingBox();
  expect(Math.round(box.width)).toBe(56);
  expect(Math.round(box.height)).toBe(56);
  const sheetBox = await page.locator('.dock').boundingBox();
  expect(sheetBox.y + sheetBox.height).toBeGreaterThan(830); // sits on the bottom edge

  await dock.locator('[name="exercise"]').fill('Bench press');
  await dock.locator('[name="reps"]').fill('5');
  await dock.locator('[name="weight"]').fill('85');
  await dock.getByRole('button', { name: 'Weight up by 0.5' }).click();
  await dock.getByRole('button', { name: 'Weight up by 0.5' }).click();
  await expect(dock.locator('[name="weight"]')).toHaveValue('86');
  await dock.getByRole('button', { name: 'Reps down by 1' }).click();
  await expect(dock.locator('[name="reps"]')).toHaveValue('4');
  await dock.getByRole('button', { name: 'Reps up by 1' }).click();
  await dock.locator('button[type="submit"]').click();
  await expect(page.locator('.toast')).toHaveText('Saved to sets');
  await expect(page.locator('.item')).toHaveCount(1);
  // Pre-filled from the set just logged: the next identical set is one tap.
  await expect(dock.locator('[name="exercise"]')).toHaveValue('Bench press');
  await expect(dock.locator('[name="reps"]')).toHaveValue('5');
  await expect(dock.locator('[name="weight"]')).toHaveValue('86');
  // A stepper change survives the re-render that follows the save.
  await dock.getByRole('button', { name: 'Weight up by 0.5' }).click();
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 5000 });
  await expect(dock.locator('[name="weight"]')).toHaveValue('86.5');
  await dock.locator('button[type="submit"]').click();
  await expect(page.locator('.item')).toHaveCount(2);
  await expect(page.locator('.item-value').first()).toHaveText('86.5');

  // Home while the workout is open: amber icon and a Resume bar that goes back to it.
  await page.locator('[data-act="drawer"]').click();
  await page.locator('.drawer [data-act="back"]').click();
  await expect(page.locator('.tile[data-id]', { hasText: 'Training Log' }).locator('.iface-ico.live')).toHaveCount(1);
  const resume = page.locator('.resume-bar');
  await expect(resume).toContainText('Training Log in progress');
  await resume.click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await expect(page.locator('.item')).toHaveCount(2);

  // Drawer.
  await page.locator('[data-act="drawer"]').click();
  const drawer = page.locator('.drawer');
  await expect(drawer.locator('.drawer-head h2')).toHaveText('Training Log');
  await expect(drawer.locator('.drawer-head p')).toHaveText(/^v1 · edited /);
  await expect(drawer.getByText('Edit with agent')).toBeVisible();
  await expect(drawer.getByRole('button', { name: /Data & bindings/ })).toContainText('sessions, sets · read, write & delete');
  await expect(drawer.getByRole('button', { name: /Version history/ })).toContainText('1 version');
  await expect(drawer.locator('.picker')).toContainText('Claude (Anthropic)');
  await expect(drawer).toContainText('?? of ?? builds left this month · cap TBD');
  await expect(drawer.getByRole('radiogroup', { name: 'Appearance' })).toBeVisible();
  await expect(drawer.locator('.drawer-uninstall')).toContainText('Your 3 rows stay in your database');

  // The drawer's appearance control works and persists too.
  await drawer.getByRole('radio', { name: 'Dark' }).click();
  expect((await themeState(page)).theme).toBe('dark');
  await expect(page.locator('.drawer').getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('onebase.theme'))).toBe('dark');
  expect(errors).toEqual([]);
});
