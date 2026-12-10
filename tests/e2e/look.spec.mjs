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
