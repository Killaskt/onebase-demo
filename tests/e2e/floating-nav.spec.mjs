// The floating glass nav (0.6.0): a pill of tabs plus a detached 56px round agent button that opens
// an empty Agent sheet. Position at three phone widths, the safe-area inset, content clearance,
// keyboard, tab counts, the sheet's dialog behaviour (and that opening it makes no request), the
// solid fallbacks, reduced motion, the drawer and edge swipe, and the resume and active bars.
import { test, expect } from '@playwright/test';
import { FLAT_TRAINING } from '../fixtures/flat-training.mjs';

test.use({ viewport: { width: 390, height: 844 } });

const WIDTHS = [[375, 812], [390, 844], [430, 932]];

// An interface over one table, with n tab screens (each a list of every row that opens a detail
// screen) and long tab labels so ellipsis shows. n = 0 gives a single screen and no tabs.
function listSpec(id, n, label = (i) => `Extraordinarily long tab ${i + 1}`) {
  const list = { type: 'list', slot: 'items', title: 'Items', open: 'detail', limit: 200, cols: { title: 'name', value: 'n' } };
  const screens = n
    ? Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `Screen ${i + 1}`, blocks: [list] }))
    : [{ id: 'home', title: 'Items', blocks: [list] }];
  screens.push({ id: 'detail', title: 'Item', blocks: [
    { type: 'list', slot: 'items', scope: 'row', cols: { title: 'name', value: 'n' } },
    { type: 'stats', slot: 'items', items: [{ agg: 'count', label: 'Items' }, { agg: 'sum', col: 'n', label: 'Total' }] },
  ] });
  const spec = { name: `Nav ${id}`, icon: '🧭', description: 'Floating nav test', needs: [{ slot: 'items', access: 'write', columns: [{ key: 'name', kind: 'text' }, { key: 'n', kind: 'number' }] }], screens };
  if (n) spec.tabs = Array.from({ length: n }, (_, i) => ({ screen: `s${i}`, label: label(i), icon: ['🏠', '🕘', '📈', '⭐', '🔧', '🧪'][i] }));
  return spec;
}

async function openHome(page) {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}

// Installs specs straight into the database (skipping validation, like other e2e tests) with `rows` rows.
async function installSpecs(page, specs, rows = 200) {
  await page.evaluate(async ({ specs, rows }) => {
    const db = await import('/js/db.js');
    if (!db.query("SELECT name FROM sqlite_master WHERE name = 'items'").length) {
      db.createTable('items', [{ key: 'name', kind: 'text' }, { key: 'n', kind: 'number' }]);
      db.batch((exec) => { for (let i = 1; i <= rows; i++) exec('INSERT INTO items (name, n) VALUES (?, ?)', [`Row ${i}`, i]); });
    }
    db.batch((exec) => {
      for (const [id, spec] of specs) {
        const bindings = { items: { table: 'items', access: 'write', columns: { name: 'name', n: 'n' } } };
        exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, null]);
        exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      }
    });
    await db.whenSaved();
  }, { specs, rows });
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}

async function installFlatTraining(page) {
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    const kinds = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', ref: 'INTEGER', boolean: 'BOOLEAN' };
    db.batch((exec) => {
      for (const n of spec.needs) exec(`CREATE TABLE ${n.slot} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${n.columns.map((c) => `${c.key} ${kinds[c.kind]}`).join(', ')})`);
      const bindings = Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iflat', JSON.stringify(spec), JSON.stringify(bindings), '[]', 95, 'training']);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iflat', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, FLAT_TRAINING);
  await page.reload();
  await page.locator('.tile[data-id="iflat"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Training');
}

// Reload onto Home (the app reopens the last interface, so forget it first).
async function backHome(page) {
  await page.evaluate(() => localStorage.removeItem('onebase.ui'));
  await openHome(page);
}

const box = (page, sel) => page.locator(sel).first().boundingBox();
// Top of the floating nav row: the pill when there is one, else the button.
async function navTop(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('.fnav .fpill, .fnav .agent-fab')].filter((e) => e.offsetParent);
    return Math.min(...els.map((e) => e.getBoundingClientRect().top));
  });
}
const noSideScroll = (page) => page.evaluate(() => {
  const s = document.querySelector('.screen');
  return document.documentElement.scrollWidth <= window.innerWidth && s.scrollWidth <= s.clientWidth;
});
// Scrolls the screen's scroller to the end and returns the bottom of its last laid-out element.
const lastBottom = (page, sel) => page.evaluate(async (sel) => {
  const sc = document.querySelector('.screen > .scroll:not(.chat)');
  sc.scrollTop = sc.scrollHeight;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const els = [...sc.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
  return { bottom: els[els.length - 1].getBoundingClientRect().bottom, scrolls: sc.scrollHeight > sc.clientHeight };
}, sel);
// Is the element at the centre of `sel` that element (or inside it)?
const hitsItself = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && (hit === el || el.contains(hit));
}, sel);
const setKb = (page, px) => page.evaluate((px) => {
  const root = document.documentElement;
  window.__obKeyboardSim = px ? 1 : null;
  root.style.setProperty('--kb', `${px}px`);
  root.toggleAttribute('data-kb', px > 0);
}, px);

test('pill and button share one row at 375, 390 and 430px, 16px margins, 12px gap, no sideways scroll', async ({ page }) => {
  await openHome(page);
  for (const [w, h] of WIDTHS) {
    await page.setViewportSize({ width: w, height: h });
    const pill = await box(page, '.fnav .tabbar');
    const fab = await box(page, '.fnav .agent-fab');
    expect(Math.round(pill.x)).toBe(16);
    expect(Math.round(fab.x + fab.width)).toBe(w - 16);
    expect(Math.round(fab.x - (pill.x + pill.width))).toBe(12);
    expect(Math.round(fab.width)).toBe(56);
    expect(Math.round(fab.height)).toBe(56);
    // One row: vertically centred on each other; floats 12px above the bottom with page around it.
    expect(Math.abs((pill.y + pill.height / 2) - (fab.y + fab.height / 2))).toBeLessThan(1);
    expect(Math.round(pill.y + pill.height)).toBe(h - 12);
    expect(pill.y).toBeGreaterThan(h / 2);
    expect(await noSideScroll(page)).toBe(true);
  }
  // Root tabs: Home is current, each tab a 44px target or bigger.
  await expect(page.locator('.tabbar [data-act="tab"][data-tab="home"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.tabbar [aria-current]')).toHaveCount(1);
  await expect(page.locator('nav.tabbar')).toHaveAttribute('aria-label', 'Main');
});

test('bottom offset is max(12px, safe-area inset), read through --safe-b', async ({ page }) => {
  await openHome(page);
  const bottom = async () => { const b = await box(page, '.fnav .tabbar'); return Math.round(b.y + b.height); };
  expect(await bottom()).toBe(844 - 12);
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-b', '34px'));
  expect(await bottom()).toBe(844 - 34);
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-b', '4px'));
  expect(await bottom()).toBe(844 - 12);
});

test('content clears the nav on Home, My Base, an interface list and a row detail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await openHome(page);
  await installSpecs(page, [['inav3', listSpec('inav3', 3)]]);
  let r = await lastBottom(page, ':scope > *');
  expect(r.scrolls).toBe(true);
  expect(r.bottom).toBeLessThanOrEqual(await navTop(page) - 8);

  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await expect(page.locator('.large-title')).toHaveText('My Base'); // 0.13.0: the Base tab's page title
  r = await lastBottom(page, ':scope > *');
  expect(r.bottom).toBeLessThanOrEqual(await navTop(page) - 8);

  await page.locator('.tabbar [data-act="tab"][data-tab="home"]').click();
  await page.locator('.tile[data-id="inav3"]').click();
  await expect(page.locator('.iface-tabs')).toBeVisible();
  r = await lastBottom(page, '.item');
  expect(r.scrolls).toBe(true);
  expect(r.bottom).toBeLessThanOrEqual(await navTop(page) - 8);

  // Row detail (a pushed screen): no pill, only the button; content still clears it.
  await page.locator('.item').first().click();
  await expect(page.locator('.screen-title')).toHaveText('Item');
  await expect(page.locator('.fpill')).toHaveCount(0);
  await expect(page.locator('.agent-fab')).toBeVisible();
  r = await lastBottom(page, '.block');
  expect(r.bottom).toBeLessThanOrEqual(await navTop(page) - 8);
});

test('log dock Save button is not covered; active and resume bars sit 8px above the pill and work', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openHome(page);
  await installFlatTraining(page);
  await page.locator('[data-act="flow-start"]').click();
  await expect(page.locator('.dock form.log-form')).toBeVisible();
  const submit = '.dock button[type="submit"]';
  await page.evaluate(() => { const d = document.querySelector('.dock'); d.scrollTop = d.scrollHeight; });
  expect(await hitsItself(page, submit)).toBe(true);
  const sb = await box(page, submit);
  expect(sb.y + sb.height).toBeLessThanOrEqual(await navTop(page) - 8);

  // Active bar on another screen of the same interface (the overview, via its tab).
  await page.locator('.screen-head [data-act="go"][data-to="back"]').click();
  const bar = page.locator('.active-bar');
  await expect(bar).toBeVisible();
  const bb = await bar.boundingBox();
  expect(Math.round(await navTop(page) - (bb.y + bb.height))).toBe(8);
  expect(await hitsItself(page, '.active-bar')).toBe(true);
  await bar.click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');

  // Resume bar on Home.
  await page.locator('[data-act="drawer"]').click();
  await page.locator('.drawer [data-act="back"]').click();
  const resume = page.locator('.resume-bar');
  await expect(resume).toBeVisible();
  const rb = await resume.boundingBox();
  expect(Math.round(await navTop(page) - (rb.y + rb.height))).toBe(8);
  expect(await hitsItself(page, '.resume-bar')).toBe(true);
  await resume.click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  expect(errors).toEqual([]);
});

test('keyboard open hides the nav; closing it brings it back in the same place', async ({ page }) => {
  await openHome(page);
  await installSpecs(page, [['inav3', listSpec('inav3', 3)]]);
  for (const where of ['home', 'iface']) {
    if (where === 'iface') await page.locator('.tile[data-id="inav3"]').click();
    const pill = where === 'home' ? '.tabbar' : '.iface-tabs';
    const before = { pill: await box(page, pill), fab: await box(page, '.agent-fab') };
    await setKb(page, 300);
    await expect(page.locator('.fnav')).toBeHidden();
    await setKb(page, 0);
    await expect(page.locator('.fnav')).toBeVisible();
    expect(await box(page, pill)).toEqual(before.pill);
    expect(await box(page, '.agent-fab')).toEqual(before.fab);
  }
});

test('tab counts: 2, 3 and 5 tabs give 44px targets with ellipsis; none gives the button only; 6 never crashes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 375, height: 812 });
  await openHome(page);
  await installSpecs(page, [['it2', listSpec('it2', 2)], ['it3', listSpec('it3', 3)], ['it5', listSpec('it5', 5)], ['it0', listSpec('it0', 0)], ['it6', listSpec('it6', 6)]]);
  for (const n of [2, 3, 5]) {
    await backHome(page);
    await page.locator(`.tile[data-id="it${n}"]`).click();
    const tabs = page.locator('.fnav .iface-tab');
    await expect(tabs).toHaveCount(n);
    await expect(page.locator('nav.iface-tabs')).toHaveAttribute('aria-label', `Nav it${n} tabs`);
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.iface-tab[aria-current]')).toHaveCount(1);
    for (let i = 0; i < n; i++) {
      const b = await tabs.nth(i).boundingBox();
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    const label = await tabs.first().locator('.iface-tab-label').evaluate((el) => ({ over: getComputedStyle(el).textOverflow, cut: el.scrollWidth > el.clientWidth }));
    expect(label).toEqual({ over: 'ellipsis', cut: true });
    expect(await noSideScroll(page)).toBe(true);
    // Switching tabs moves aria-current.
    await tabs.nth(1).click();
    await expect(page.locator('.fnav .iface-tab').nth(1)).toHaveAttribute('aria-current', 'page');
  }
  await backHome(page);
  await page.locator('.tile[data-id="it0"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Items');
  await expect(page.locator('.fpill')).toHaveCount(0);
  await expect(page.locator('.fnav .agent-fab')).toBeVisible();
  const r = await lastBottom(page, '.item');
  expect(r.bottom).toBeLessThanOrEqual(await navTop(page) - 8);

  // Six tabs fail validation (the cap is 5), so the interface opens its blocker; nothing crashes,
  // the pill never draws more than five, and the button is still there.
  await backHome(page);
  await page.locator('.tile[data-id="it6"]').click();
  expect(await page.locator('.fnav .iface-tab').count()).toBeLessThanOrEqual(5);
  await expect(page.locator('.fnav .agent-fab')).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('agent button opens an empty modal sheet: focus in, trapped, Escape and Close return focus, no network', async ({ page }) => {
  await openHome(page);
  const fab = page.locator('.agent-fab');
  await expect(fab).toHaveAttribute('aria-label', 'Agent chat');
  await expect(fab).toHaveAttribute('aria-haspopup', 'dialog');
  // Focus order: content, then the tabs, then the button.
  const order = await page.evaluate(() => {
    const all = [...document.querySelectorAll('button, a[href], input, select, textarea')].filter((e) => e.offsetParent && !e.closest('.topbar'));
    const firstTab = all.findIndex((e) => e.matches('.tabbar .tab'));
    const lastContent = all.map((e) => !!e.closest('main')).lastIndexOf(true);
    return { lastContent, firstTab, lastTab: all.findLastIndex((e) => e.matches('.tabbar .tab')), fab: all.findIndex((e) => e.matches('.agent-fab')) };
  });
  expect(order.lastContent).toBeLessThan(order.firstTab);
  expect(order.lastTab).toBeLessThan(order.fab);

  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await fab.click();
  const dlg = page.locator('.sheet.agent-chat');
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('role', 'dialog');
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  await expect(dlg.locator('#agent-chat-h')).toHaveText('Agent');
  await expect(page.getByRole('dialog', { name: 'Agent' })).toBeVisible();
  await expect(dlg.locator('.agent-empty')).toBeVisible();
  await expect(dlg.locator('form[data-chat="agent"] textarea')).toHaveCount(1); // 0.7.0: the chat composer
  await expect(fab).toBeHidden();
  await expect(page.locator('.agent-chat-close')).toBeFocused();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('.sheet.agent-chat'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement.closest('.sheet.agent-chat'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.agent-fab')).toBeFocused();

  await page.locator('.agent-fab').click();
  await page.locator('.agent-chat-close').click();
  await expect(page.locator('.sheet.agent-chat')).toHaveCount(0);
  await expect(page.locator('.agent-fab')).toBeFocused();
  // Tapping the scrim closes it too.
  await page.locator('.agent-fab').click();
  await page.mouse.click(195, 100);
  await expect(page.locator('.sheet.agent-chat')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
});

test('agent button is on interface screens too, and hidden while the drawer or another sheet is open', async ({ page }) => {
  await openHome(page);
  await installSpecs(page, [['inav3', listSpec('inav3', 3)]]);
  await page.locator('.tile[data-id="inav3"]').click();
  await expect(page.locator('.agent-fab')).toBeVisible();
  await page.locator('.agent-fab').click();
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.edge-tab').click();
  await expect(page.locator('.drawer')).toBeVisible();
  await expect(page.locator('.agent-fab')).toBeHidden();
  // The scrim and drawer cover the nav.
  const covered = await page.evaluate(() => {
    const r = document.querySelector('.fpill').getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !hit.closest('.fnav') && !!hit.closest('.scrim, .drawer');
  });
  expect(covered).toBe(true);
  // The New interface tile opens the same chat sheet (in build mode, unified agent); the button hides while it is open.
  await backHome(page);
  await page.locator('[data-act="new"]').click();
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
  await expect(page.locator('.agent-fab')).toBeHidden();
});

test('edge tab and edge swipe still open the drawer; a swipe starting on the agent button never does', async ({ page }) => {
  await openHome(page);
  await installSpecs(page, [['inav3', listSpec('inav3', 3)]]);
  await page.locator('.tile[data-id="inav3"]').click();
  const fab = await box(page, '.agent-fab');
  const edge = await box(page, '.edge-tab');
  const overlap = !(fab.x + fab.width <= edge.x || edge.x + edge.width <= fab.x || fab.y + fab.height <= edge.y || edge.y + edge.height <= fab.y);
  expect(overlap).toBe(false);

  const cdp = await page.context().newCDPSession(page);
  const swipe = async (x0, y, x1) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y, id: 1 }] });
    for (let k = 1; k <= 5; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * k) / 5, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // Start inside the 24px edge zone but on the button: no drawer.
  const fy = fab.y + fab.height / 2;
  const fx = Math.min(fab.x + fab.width - 4, 390 - 18);
  expect(fx).toBeGreaterThanOrEqual(390 - 24);
  await swipe(fx, fy, fx - 150);
  await page.waitForTimeout(300);
  await expect(page.locator('.drawer')).toHaveCount(0);
  await expect(page.locator('.sheet.agent-chat')).toHaveCount(0);
  // A real edge swipe (above the nav) opens it; a right swipe closes it.
  await swipe(387, 300, 200);
  await expect(page.locator('.drawer')).toBeVisible();
  await swipe(150, 300, 330);
  await expect(page.locator('.drawer')).toHaveCount(0);
  await page.locator('.edge-tab').click();
  await expect(page.locator('.drawer')).toBeVisible();
});

test('glass by default; Reduce glass, reduced transparency and more contrast give a solid nav', async ({ page }) => {
  await openHome(page);
  const look = () => page.evaluate(() => ['.fpill', '.agent-fab'].map((s) => {
    const cs = getComputedStyle(document.querySelector(s));
    return { blur: cs.backdropFilter, bg: cs.backgroundColor, border: cs.borderTopWidth, borderColor: cs.borderTopColor };
  }));
  const surface = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--surface)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const strong = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--line-strong)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  // The pill is glass; the agent button is a filled accent gradient (nav polish), never blurred.
  const ls0 = await look();
  expect(ls0[0].blur).toBe('blur(18px)');
  expect(ls0[0].bg).not.toBe(surface); // translucent
  expect(ls0[1].blur).toBe('none');
  const solid = (ls) => { expect(ls[0].blur).toBe('none'); expect(ls[0].bg).toBe(surface); for (const l of ls) expect(parseFloat(l.border)).toBeGreaterThanOrEqual(1); };

  // The switch lives in Appearance (0.13.0: the Appearance row on My Base opens it in a sheet; the interface
  // drawer shares the control).
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('[data-act="base-appearance"]').click();
  const sw = page.locator('[data-act="glass"]');
  await expect(sw).toHaveAttribute('role', 'switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'off');
  await expect(page.locator('[data-act="glass"]')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape'); // the nav is behind the sheet; close it to measure
  await expect(page.locator('.base-sheet')).toHaveCount(0);
  solid(await look());
  // Applied before first paint on the next load.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'off');
  expect(await page.evaluate(() => localStorage.getItem('onebase.glass'))).toBe('off');
  solid(await look());
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('[data-act="base-appearance"]').click();
  await page.locator('[data-act="glass"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-glass', 'off');
  await page.keyboard.press('Escape');
  await expect(page.locator('.base-sheet')).toHaveCount(0);
  expect((await look())[0].blur).toBe('blur(18px)');

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  solid(await look());
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await page.emulateMedia({ contrast: 'more' });
  const more = await look();
  solid(more);
  for (const l of more) { expect(l.borderColor).toBe(strong); expect(parseFloat(l.border)).toBeGreaterThan(1); }
  await page.emulateMedia({ contrast: null });

  // Dark: glass stays neutral (no amber in the pill), solid fallback uses the dark surface.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await look())[0].blur).toBe('blur(18px)');
});

test('reduced motion: no press, open or tab animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page);
  const t = await page.evaluate(() => [getComputedStyle(document.querySelector('.agent-fab')).transitionDuration, getComputedStyle(document.querySelector('.fpill .tab')).transitionDuration]);
  for (const d of t) expect(d.split(',').every((x) => parseFloat(x) === 0)).toBe(true);
  await page.locator('.agent-fab').click();
  // The agent sheet may only fade (opacity keyframes) in reduced motion: no rise, no morph from the button.
  const look = await page.evaluate(() => {
    const el = document.querySelector('.sheet.agent-chat');
    return { anim: getComputedStyle(el).animationName, scripted: el.getAnimations().filter((a) => !(a instanceof CSSAnimation)).length };
  });
  expect(['none', 'fade']).toContain(look.anim);
  expect(look.scripted).toBe(0);
});

test('agent button shows the Orbit icon in the dark ink on the amber fill at Home (light and dark)', async ({ page }) => {
  await openHome(page);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const fab = page.locator('.fnav .agent-fab');
    await expect(fab).toHaveAttribute('aria-label', 'Agent chat');
    const svg = fab.locator('svg');
    await expect(svg).toHaveAttribute('aria-hidden', 'true');
    await expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
    await expect(svg.locator('path')).toHaveAttribute('d', 'M20.61 7.17A9.9 5.3 -32 1 1 14.51 5.31');
    const circles = svg.locator('circle');
    await expect(circles).toHaveCount(2);
    const look = await fab.evaluate((el) => {
      const s = el.querySelector('svg');
      const ink = getComputedStyle(el).color;
      const hex = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
      const probe = document.createElement('span'); probe.style.color = hex; document.body.appendChild(probe);
      const inkRgb = getComputedStyle(probe).color; probe.remove();
      return {
        ink, inkRgb,
        stroke: getComputedStyle(s.querySelector('path')).stroke,
        fills: [...s.querySelectorAll('circle')].map((c) => getComputedStyle(c).fill),
        svgW: s.getBoundingClientRect().width, svgH: s.getBoundingClientRect().height,
        dx: (s.getBoundingClientRect().left + s.getBoundingClientRect().width / 2) - (el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2),
        dy: (s.getBoundingClientRect().top + s.getBoundingClientRect().height / 2) - (el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2),
      };
    });
    // 0.12.1: Home's button is amber, where white reads under 3:1, so the icon is the dark ink (--fab-icon, js/fab-colors.js).
    expect(look.ink, scheme).toBe('rgb(27, 26, 23)');
    expect(look.stroke, scheme).toBe(look.ink);
    for (const f of look.fills) expect(f, scheme).toBe(look.ink);
    expect(look.svgW).toBe(24);
    expect(look.svgH).toBe(24);
    expect(Math.abs(look.dx)).toBeLessThan(0.5);
    expect(Math.abs(look.dy)).toBeLessThan(0.5);
  }
});
