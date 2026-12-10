// S2 M1/M2: the app look and layout B. An app with spec.look draws in its colours with the header band and the lifted
// primary action; an app without one is unchanged; Home goes back to the plain look; a bad look is refused at install.
import { test, expect } from '@playwright/test';

const base = (look) => ({
  name: 'Lifts', icon: '🏋️', ...(look ? { look } : {}),
  needs: [{ slot: 'sets', access: 'write', columns: [{ key: 'exercise', kind: 'text' }, { key: 'reps', kind: 'number' }] }],
  screens: [
    { id: 'home', title: 'Lifts', blocks: [
      { type: 'button', label: 'Log a set', to: 'log', style: 'primary' },
      { type: 'list', slot: 'sets', title: 'Recent sets', cols: { title: 'exercise', value: 'reps' } }] },
    { id: 'log', title: 'Log', blocks: [{ type: 'form', slot: 'sets', submit: 'Save', fields: [{ col: 'exercise' }, { col: 'reps' }] }] },
  ],
});

async function install(page, id, spec) {
  await page.evaluate(async ({ id, spec }) => {
    const db = await import('/js/db.js');
    db.createTable(`t_${id}`, spec.needs[0].columns);
    db.run(`INSERT INTO t_${id} (exercise, reps) VALUES ('Bench', 5)`);
    const bindings = { sets: { table: `t_${id}`, access: 'write', columns: { exercise: 'exercise', reps: 'reps' } } };
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', 99, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { id, spec });
}

test('an app with a look: layout B, its colours, lifted action, plain again at Home', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page, 'ilook', base({ hue: 25, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' }));
  await install(page, 'iplain', base(null));
  await page.reload();

  await page.locator('.tile[data-id="ilook"]').click();
  const app = page.locator('#app');
  await expect(app).toHaveAttribute('data-look', '1');
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-sheet/);
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-sharp/);
  await expect(page.locator('.look-head .large-title')).toHaveText('Lifts');
  // The first primary button moved into the header and is not drawn twice.
  await expect(page.locator('.look-head .look-act')).toHaveText('Log a set');
  await expect(page.locator('.look-body .btn', { hasText: 'Log a set' })).toHaveCount(0);
  await expect(page.locator('.look-body .item-title', { hasText: 'Bench' })).toBeVisible();
  // Header colour is the look's, and the browser bar follows it.
  const head = await page.locator('.look-head').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(head).not.toBe('rgba(0, 0, 0, 0)');
  const bar = await page.locator('meta[name="theme-color"]').getAttribute('content');
  expect(bar).toMatch(/^#[0-9a-f]{6}$/);
  // Text inherits the look's ink, not the plain one.
  const ink = await page.locator('.look-body .item-title').first().evaluate((e) => getComputedStyle(e).color);
  expect(ink).not.toBe('rgb(27, 26, 23)');
  // The lifted action still works.
  await page.locator('.look-head .look-act').click();
  await expect(page.locator('.screen-title')).toHaveText('Log');
  await expect(app).toHaveAttribute('data-look', '1');

  // Home: plain look again.
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="back"]').click();
  await expect(page.locator('.tile[data-id="iplain"]')).toBeVisible();
  await expect(app).not.toHaveAttribute('data-look', /./);
  expect(await app.getAttribute('style')).toBeNull();

  // An app without a look: no band, the button stays in the body.
  await page.locator('.tile[data-id="iplain"]').click();
  await expect(page.locator('.look-head')).toHaveCount(0);
  await expect(page.locator('main .btn.primary', { hasText: 'Log a set' })).toBeVisible();
  await expect(app).not.toHaveAttribute('data-look', /./);
  expect(errors).toEqual([]);
});

test('a dark look stays dark in light mode, and calm follows dark mode', async ({ browser }) => {
  for (const [scheme, look, dark] of [['light', { hue: 190, mood: 'dark', surface: 'cards' }, true], ['dark', { hue: 150, mood: 'calm', surface: 'flat' }, true], ['light', { hue: 150, mood: 'calm' }, false]]) {
    const ctx = await browser.newContext({ colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('.tile[data-id]').first()).toBeVisible();
    await install(page, 'ilook', base(look));
    await page.reload();
    await page.locator('.tile[data-id="ilook"]').click();
    const bg = await page.locator('#app').evaluate((e) => getComputedStyle(e).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g).map(Number);
    expect((r + g + b) / 3 < 80, `${scheme} ${look.mood}: ${bg}`).toBe(dark);
    await ctx.close();
  }
});

// ---------- S2 M3: Home as Modules tiles ----------
const rgb = (s) => s.match(/\d+/g).slice(0, 3).map(Number);
const lum = ([r, g, b]) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(rgb(a)); const y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('Home: interfaces are tiles on a slab, with a row count; a tile opens its app; the add slot starts a new one', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page, 'iplain', base(null));
  await page.reload();
  const slab = page.locator('.slab');
  await expect(slab).toBeVisible();
  const tile = slab.locator('.tile[data-id="iplain"]');
  await expect(tile).toContainText('Lifts');
  await expect(tile.locator('.tile-val')).toHaveText('1'); // one row in its first table
  await expect(tile.locator('.tile-cap')).toHaveText('row');
  await expect(tile.locator('.tag')).toHaveText(['t_iplain']);
  // Two to a row, on the dark slab.
  const xs = await slab.locator('.tile[data-id]').evaluateAll((els) => els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(xs[1]).toBeGreaterThan(xs[0]);
  // Still here: the offline indicator. (0.13.0: the database summary moved from Home to My Base.)
  await expect(slab.locator('.slab-dev')).toContainText('On this device');
  await expect(page.locator('.db-card, .base-db')).toHaveCount(0);
  // The tile opens the app.
  await tile.click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Lifts');
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="back"]').click();
  // The add slot opens the new-interface flow.
  await page.locator('.slab .tile.slot[data-act="new"]').click();
  await expect(page.locator('textarea[name="msg"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Home: an app with a look gets a tinted tile that reads; one without keeps the neutral tile; dark mode works', async ({ browser }) => {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('.tile[data-id]').first()).toBeVisible();
    await install(page, 'ilook', base({ hue: 25, mood: 'calm' }));
    await install(page, 'iplain', base(null));
    await page.reload();
    const look = page.locator('.tile[data-id="ilook"]');
    const plain = page.locator('.tile[data-id="iplain"]');
    await expect(look).toHaveClass(/tinted/);
    await expect(plain).not.toHaveClass(/tinted/);
    expect(await plain.getAttribute('style')).toBeNull();
    const c = await look.evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, ink: getComputedStyle(e.querySelector('.tile-name')).color, ink2: getComputedStyle(e.querySelector('.tile-cap')).color }; });
    const n = await plain.evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, ink: getComputedStyle(e.querySelector('.tile-name')).color }; });
    expect(c.bg).not.toBe(n.bg);
    expect(ratio(c.ink, c.bg), `${scheme} tinted name`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c.ink2, c.bg), `${scheme} tinted caption`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(n.ink, n.bg), `${scheme} neutral name`).toBeGreaterThanOrEqual(4.5);
    // The slab is dark in light mode and a dark tone in dark mode; either way the foot text reads on it.
    const slab = await page.locator('.slab').evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, foot: getComputedStyle(e.querySelector('.slab-foot')).color }));
    expect(lum(rgb(slab.bg))).toBeLessThan(0.05);
    expect(ratio(slab.foot, slab.bg)).toBeGreaterThanOrEqual(4.5);
    await look.click();
    await expect(page.locator('#app')).toHaveAttribute('data-look', '1');
    await ctx.close();
  }
});

// ---------- S2 M4: the App look sheet ----------
const savedSpec = (page, id) => page.evaluate(async (id) => {
  const db = await import('/js/db.js');
  await db.whenSaved();
  const r = db.query('SELECT spec FROM _ob_interfaces WHERE id = ?', [id])[0];
  return { look: JSON.parse(r.spec).look ?? null, versions: db.query('SELECT note FROM _ob_versions WHERE iface = ? ORDER BY id', [id]).map((v) => v.note) };
}, id);
const headBg = (page) => page.locator('.look-head').evaluate((e) => getComputedStyle(e).backgroundColor);
async function openLookSheet(page, id) {
  await page.locator(`.tile[data-id="${id}"]`).click();
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="look-open"]').click();
  await expect(page.locator('.look-panel')).toBeVisible();
}

test('App look sheet: live preview, Cancel reverts, Save persists across a reload as a new version, Plain removes it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page, 'ilook', base({ hue: 25, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' }));
  await install(page, 'iplain', base(null));
  await page.reload();

  await openLookSheet(page, 'ilook');
  const sheet = page.locator('.look-panel');
  await expect(sheet.locator('.hue-sw')).toHaveCount(12);
  await expect(sheet.locator('.hue-sw.on')).toHaveCount(0); // hue 25 is between swatches
  await expect(sheet.locator('.hue-range')).toHaveValue('25');
  await expect(sheet.locator('.look-chip')).toHaveCount(6);
  await expect(sheet.locator('.seg-btn.on')).toHaveText(['Bold', 'One sheet', 'Sharp', 'Compact']);
  const before = await headBg(page);

  // Live preview: swatch, fine slider, and the segmented choices all re-draw the app behind the sheet.
  await sheet.locator('.hue-sw[data-hue="210"]').click();
  await expect.poll(() => headBg(page)).not.toBe(before);
  const blue = await headBg(page);
  await sheet.locator('.hue-range').fill('100');
  await expect.poll(() => headBg(page)).not.toBe(blue);
  await expect(sheet.locator('.hue-fine output')).toHaveText('100');
  await sheet.locator('.seg-btn', { hasText: 'Cards' }).click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-cards/);
  await sheet.locator('.seg-btn', { hasText: 'Soft' }).click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-soft/);
  await sheet.locator('.seg-btn', { hasText: 'Roomy' }).click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-roomy/);
  await sheet.locator('.seg-btn', { hasText: 'Calm' }).click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-calm/);
  await sheet.locator('.look-chip', { hasText: 'Night' }).click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-dark/);
  // Nothing is saved yet.
  expect((await savedSpec(page, 'ilook')).versions).toEqual(['Installed']);

  // Cancel restores the original look.
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.look-panel')).toHaveCount(0);
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-bold/);
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-sharp/);
  expect(await headBg(page)).toBe(before);
  expect(await savedSpec(page, 'ilook')).toMatchObject({ look: { hue: 25, mood: 'bold' }, versions: ['Installed'] });

  // Save: a new version, and it survives a reload.
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="look-open"]').click();
  await page.locator('.look-panel .hue-sw[data-hue="270"]').click();
  await page.locator('.look-panel .seg-btn', { hasText: 'Flat' }).click();
  await page.locator('.look-panel').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.look-panel')).toHaveCount(0);
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-flat/);
  const saved = await savedSpec(page, 'ilook');
  expect(saved.look).toEqual({ hue: 270, mood: 'bold', surface: 'flat', shape: 'sharp', density: 'compact' });
  expect(saved.versions).toEqual(['Installed', 'Changed the look']);
  const after = await headBg(page);
  await page.reload(); // the open app is still open after a reload
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-flat/);
  expect(await headBg(page)).toBe(after);

  // It is a real version: Undo from the drawer's history brings the old look back.
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="menu-history"]').click();
  await page.locator('.sheet [data-act="undo"]').click();
  await expect(page.locator('main.iface-scroll')).toHaveClass(/look-sheet/);
  expect((await savedSpec(page, 'ilook')).look).toMatchObject({ hue: 25 });
  await page.locator('.sheet [data-act="close-sheet"]').first().click();

  // Plain OneBase look removes spec.look (Save), as a version of its own.
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="look-open"]').click();
  await page.locator('.look-panel .look-plain').click();
  await expect(page.locator('.look-head')).toHaveCount(0); // previewed live
  await expect(page.locator('#app')).not.toHaveAttribute('data-look', /./);
  await page.locator('.look-panel').getByRole('button', { name: 'Save' }).click();
  const plain = await savedSpec(page, 'ilook');
  expect(plain.look).toBeNull();
  expect(plain.versions.at(-1)).toBe('Changed the look');
  await page.reload();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Lifts');
  await expect(page.locator('.look-head')).toHaveCount(0);
  await expect(page.locator('.drawer-row[data-act="look-open"]')).toHaveCount(0);

  // An app that never had a look can be given one.
  await page.locator('.edge-tab').click();
  await expect(page.locator('.drawer-row[data-act="look-open"] .dr-sub')).toHaveText('Plain OneBase look');
  await page.locator('.drawer-row[data-act="look-open"]').click();
  await expect(page.locator('.look-plain')).toHaveClass(/on/);
  await page.locator('.look-panel .look-chip', { hasText: 'Sky' }).click();
  await expect(page.locator('.look-head')).toBeVisible();
  await page.locator('.look-panel').getByRole('button', { name: 'Save' }).click();
  expect((await savedSpec(page, 'ilook')).look).toEqual({ hue: 240, mood: 'bold', surface: 'sheet', shape: 'soft', density: 'compact' });
  expect(errors).toEqual([]);
});

test('layout B lifts the screen\'s one primary button wherever it is, and none when there are two', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  const second = base({ hue: 20, mood: 'bold' });
  second.screens[0].blocks = [second.screens[0].blocks[1], second.screens[0].blocks[0]]; // list first, button second
  const two = base({ hue: 20, mood: 'bold' });
  two.screens[0].blocks.push({ type: 'button', label: 'Other', to: 'log', style: 'primary' });
  await install(page, 'isecond', second);
  await install(page, 'itwo', two);
  await page.reload();
  await page.locator('.tile[data-id="isecond"]').click();
  await expect(page.locator('.look-head .look-act')).toHaveText('Log a set');
  await expect(page.locator('.look-body .btn', { hasText: 'Log a set' })).toHaveCount(0);
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="back"]').click();
  await page.locator('.tile[data-id="itwo"]').click();
  await expect(page.locator('.look-head .look-act')).toHaveCount(0);
  await expect(page.locator('.look-body .btn.primary')).toHaveCount(2);
});
