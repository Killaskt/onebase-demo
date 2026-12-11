// Slice 3: bottom tab bar, filter blocks (chips and periods), edit and delete rows (with linked rows).
// The spec is installed straight into the database, like flows.spec.mjs.
import { test, expect } from '@playwright/test';

const SPEC = {
  name: 'Gym', icon: '🏋️', color: '#2b8a3e', description: 'Slice 3 test',
  needs: [
    { slot: 'sessions', access: 'delete', columns: [{ key: 'at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
    { slot: 'sets', access: 'delete', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'area', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Today', blocks: [
      { type: 'stats', slot: 'sets', title: 'This week', range: { col: 'at', period: 'week' }, items: [{ agg: 'count', label: 'Sets' }, { agg: 'sum', col: 'reps', label: 'Reps' }] },
      { type: 'button', label: 'Session details', to: 'detail', style: 'link' }] },
    { id: 'history', title: 'History', blocks: [
      { type: 'filter', slot: 'sets', col: 'area' },
      { type: 'filter', slot: 'sets', col: 'at', periods: ['week', 'month', 'all'] },
      { type: 'stats', slot: 'sets', items: [{ agg: 'count', label: 'Sets' }, { agg: 'sum', col: 'reps', label: 'Reps' }] },
      { type: 'list', slot: 'sets', title: 'Sets', edit: true, limit: 20, cols: { title: 'area', subtitle: 'at', value: 'reps' } },
      { type: 'list', slot: 'sessions', title: 'Sessions', edit: true, open: 'detail', limit: 20, cols: { title: 'notes', value: 'at' } }] },
    { id: 'progress', title: 'Progress', blocks: [
      { type: 'chart', slot: 'sets', kind: 'bar', x: 'area', y: 'reps', groupBy: 'value', agg: 'sum', title: 'Reps by area', range: { col: 'at', period: 'last90' } }] },
    { id: 'detail', title: 'Session', blocks: [
      { type: 'list', slot: 'sessions', scope: 'row', edit: true, cols: { title: 'notes', value: 'at' } },
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ agg: 'count', label: 'Sets' }] }] },
  ],
  tabs: [{ screen: 'home', label: 'Today', icon: '🏠' }, { screen: 'history', label: 'History', icon: '🕘' }, { screen: 'progress', label: 'Progress', icon: '📈' }],
};

async function install(page) {
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    db.createTable('sessions', spec.needs[0].columns);
    db.createTable('sets', spec.needs[1].columns);
    const bindings = {
      sessions: { table: 'sessions', access: 'delete', columns: { at: 'at', notes: 'notes' } },
      sets: { table: 'sets', access: 'delete', columns: { session: 'session', area: 'area', reps: 'reps', at: 'at' } },
    };
    const p = (n) => String(n).padStart(2, '0');
    const iso = (d) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    const now = new Date();
    const old = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 45, 18, 0);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym3', JSON.stringify(spec), JSON.stringify(bindings), '[]', 99, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['igym3', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      exec('INSERT INTO sessions (at, notes) VALUES (?, ?)', [iso(now), 'Push day']);          // id 1: today, 3 sets
      exec('INSERT INTO sessions (at, notes) VALUES (?, ?)', [iso(old), 'Old day']);           // id 2: 45 days ago, 1 set
      exec('INSERT INTO sets (session, area, reps, at) VALUES (1, ?, 5, ?)', ['Legs', iso(now)]);
      exec('INSERT INTO sets (session, area, reps, at) VALUES (1, ?, 8, ?)', ['Arms', iso(now)]);
      exec('INSERT INTO sets (session, area, reps, at) VALUES (1, ?, 10, ?)', ['Legs', iso(now)]);
      exec('INSERT INTO sets (session, area, reps, at) VALUES (2, ?, 6, ?)', ['Legs', iso(old)]);
    });
    await db.whenSaved();
  }, SPEC);
}
const dbRows = (page) => page.evaluate(async () => {
  const db = await import('/js/db.js');
  return { sessions: db.query('SELECT id, notes FROM sessions ORDER BY id'), sets: db.query('SELECT id, session, area, reps FROM sets ORDER BY id') };
});
async function open(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page);
  await page.reload();
  await page.locator('.tile[data-id="igym3"]').click();
}
const tab = (page, label) => page.locator('.iface-tab', { hasText: label });
const setRows = (page) => page.locator('.block', { has: page.locator('h3', { hasText: 'Sets' }) }).locator('.item');
const stat = (page, n) => page.locator('.stat-value').nth(n);

test('tab bar: shown on tab screens, hidden on a pushed screen, switching, reload restores the tab', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);

  const bar = page.locator('.iface-tabs');
  await expect(bar).toBeVisible();
  await expect(page.locator('.iface-tab')).toHaveCount(3);
  await expect(tab(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.iface-head .large-title')).toHaveText('Today');
  await expect(page.locator('.screen-head')).toHaveCount(0);
  await expect(tab(page, 'History').locator('.iface-tab-ico')).toHaveText('🕘');
  // The tabs float in the glass pill 12px above the bottom edge, and the edge pill is not covered by it.
  const box = await bar.boundingBox();
  expect(Math.round(box.y + box.height)).toBe(844 - 12);
  await expect(page.locator('[data-act="drawer"]')).toBeVisible();

  // A pushed screen hides the bar and shows the back arrow.
  await page.locator('[data-act="go"][data-to="detail"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Session');
  await expect(bar).toHaveCount(0);
  await page.locator('.screen-head [data-act="go"][data-to="back"]').click();
  await expect(bar).toBeVisible();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Today');

  // Switching tabs replaces the stack: large title, no back arrow.
  await tab(page, 'History').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('History');
  await expect(tab(page, 'History')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.screen-head')).toHaveCount(0);
  await tab(page, 'Progress').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Progress');
  await expect(page.locator('.bar-row')).toHaveCount(2); // Legs and Arms, within the last 90 days

  // Reload restores the selected tab.
  await tab(page, 'History').click();
  expect(await page.evaluate(async () => (await import('/js/db.js')).whenSaved())).toBe(true);
  await page.reload();
  await expect(page.locator('.iface-head .large-title')).toHaveText('History');
  await expect(tab(page, 'History')).toHaveAttribute('aria-current', 'page');
  await expect(bar).toBeVisible();
  expect(errors).toEqual([]);
});

test('filters: chips filter the list and stats, the period control changes results, scroll is kept', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await tab(page, 'History').click();

  // Default: first period (Week) and All areas: the three sets of today.
  const periods = page.locator('.seg-btn');
  await expect(periods).toHaveText(['Week', 'Month', 'All']);
  await expect(periods.first()).toHaveClass(/on/);
  await expect(page.locator('.fchip')).toHaveText(['All', 'Arms', 'Legs']);
  await expect(setRows(page)).toHaveCount(3);
  await expect(stat(page, 0)).toHaveText('3');
  await expect(stat(page, 1)).toHaveText('23');

  // Period: All brings in the old set too.
  await periods.nth(2).click();
  await expect(setRows(page)).toHaveCount(4);
  await expect(stat(page, 0)).toHaveText('4');

  // Chip: Legs only (stats and list), combined with the period.
  await page.locator('.fchip', { hasText: 'Legs' }).click();
  await expect(page.locator('.fchip.on')).toHaveText('Legs');
  await expect(setRows(page)).toHaveCount(3);
  await expect(stat(page, 0)).toHaveText('3');
  await expect(stat(page, 1)).toHaveText('21');
  await periods.first().click();
  await expect(setRows(page)).toHaveCount(2);
  await expect(stat(page, 1)).toHaveText('15');
  // The sessions list belongs to another slot: untouched by the filters.
  await expect(page.locator('.block', { has: page.locator('h3', { hasText: 'Sessions' }) }).locator('.item')).toHaveCount(2);

  // "All" chip clears it again.
  await page.locator('.fchip', { hasText: 'All' }).click();
  await expect(setRows(page)).toHaveCount(3);

  // Changing a filter keeps the scroll position (short screen so the page scrolls).
  await page.setViewportSize({ width: 390, height: 430 });
  const sc = page.locator('.iface-scroll');
  await sc.evaluate((el) => { el.scrollTop = 30; });
  const before = await sc.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await page.locator('.fchip', { hasText: 'Arms' }).evaluate((el) => el.click());
  await expect(page.locator('.fchip.on')).toHaveText('Arms');
  expect(await sc.evaluate((el) => el.scrollTop)).toBe(before);

  // The selection is not written into the spec.
  const spec = await page.evaluate(async () => (await import('/js/db.js')).query("SELECT spec FROM _ob_interfaces WHERE id = 'igym3'")[0].spec);
  expect(JSON.parse(spec)).toEqual(SPEC);
  expect(errors).toEqual([]);
});

test('edit a row, delete a row, delete a session with its sets, delete from a detail screen', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await tab(page, 'History').click();
  await page.locator('.seg-btn', { hasText: 'All' }).click();
  await expect(setRows(page)).toHaveCount(4);

  // Edit: the sheet is pre-filled with one field per non-ref column (no session ref).
  await setRows(page).filter({ hasText: 'Arms' }).click();
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('input')).toHaveCount(3);
  await expect(sheet.locator('[name="session"]')).toHaveCount(0);
  await expect(sheet.locator('[name="area"]')).toHaveValue('Arms');
  await expect(sheet.locator('[name="reps"]')).toHaveValue('8');
  await expect(sheet.locator('[name="at"]')).toHaveAttribute('type', 'datetime-local');
  await expect(sheet.locator('[name="reps"]')).toHaveAttribute('type', 'number');

  // The sheet sits above the on-screen keyboard.
  await page.evaluate(() => { window.__obKeyboardSim = 1; document.documentElement.style.setProperty('--kb', '300px'); document.documentElement.setAttribute('data-kb', ''); });
  await expect.poll(async () => { const sb = await sheet.boundingBox(); return Math.round(sb.y + sb.height); }).toBeLessThanOrEqual(844 - 300 + 1);
  await page.evaluate(() => { document.documentElement.style.setProperty('--kb', '0px'); document.documentElement.removeAttribute('data-kb'); });

  await sheet.locator('[name="area"]').fill('Shoulders');
  await sheet.locator('[name="reps"]').fill('12');
  await sheet.locator('button[type="submit"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(setRows(page).filter({ hasText: 'Shoulders' })).toContainText('12');
  await expect(page.locator('.fchip', { hasText: 'Shoulders' })).toBeVisible();
  let rows = await dbRows(page);
  expect(rows.sets).toEqual([
    { id: 1, session: 1, area: 'Legs', reps: 5 }, { id: 2, session: 1, area: 'Shoulders', reps: 12 },
    { id: 3, session: 1, area: 'Legs', reps: 10 }, { id: 4, session: 2, area: 'Legs', reps: 6 }]);

  // Cancel does nothing; empty values are allowed and saved as NULL.
  await setRows(page).filter({ hasText: 'Shoulders' }).click();
  await sheet.locator('[name="reps"]').fill('');
  await sheet.locator('[data-act="close-sheet"]').click();
  expect((await dbRows(page)).sets[1].reps).toBe(12);
  await setRows(page).filter({ hasText: 'Shoulders' }).click();
  await sheet.locator('[name="reps"]').fill('');
  await sheet.locator('button[type="submit"]').click();
  expect((await dbRows(page)).sets[1].reps).toBeNull();

  // Delete a plain row: confirmation first, no linked-rows line, nothing deleted before the confirm.
  await setRows(page).filter({ hasText: 'Shoulders' }).click();
  await sheet.locator('[data-act="delete-row"]').click();
  await expect(sheet).toContainText('Delete this row?');
  await expect(sheet).not.toContainText('Also deletes');
  expect((await dbRows(page)).sets).toHaveLength(4);
  await sheet.locator('[data-act="cancel-delete"]').click();
  await expect(sheet.locator('[name="area"]')).toHaveValue('Shoulders');
  await sheet.locator('[data-act="delete-row"]').click();
  await sheet.locator('[data-act="confirm-delete-row"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(setRows(page)).toHaveCount(3);
  rows = await dbRows(page);
  expect(rows.sets.map((s) => s.id)).toEqual([1, 3, 4]);
  expect(rows.sessions).toHaveLength(2);

  // Delete a session that has sets: the pencil edits, the row itself still opens the detail.
  const sessions = page.locator('.block', { has: page.locator('h3', { hasText: 'Sessions' }) });
  await sessions.locator('.item', { hasText: 'Push day' }).locator('[aria-label="Edit row"]').click();
  await expect(sheet.locator('[name="notes"]')).toHaveValue('Push day');
  await sheet.locator('[data-act="delete-row"]').click();
  await expect(sheet).toContainText('Also deletes');
  await expect(sheet).toContainText('2 rows in sets');
  await sheet.locator('[data-act="confirm-delete-row"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  rows = await dbRows(page);
  expect(rows.sessions).toEqual([{ id: 2, notes: 'Old day' }]);
  expect(rows.sets).toEqual([{ id: 4, session: 2, area: 'Legs', reps: 6 }]);
  await expect(setRows(page)).toHaveCount(1);

  // Delete from a detail screen opened for that row: it pops back afterwards.
  await sessions.locator('.item', { hasText: 'Old day' }).locator('[data-act="open-row"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Session');
  await expect(page.locator('.stat-value')).toHaveText('1');
  await page.locator('.item[data-act="edit-row"], button.item[data-act="edit-row"]').click();
  await sheet.locator('[data-act="delete-row"]').click();
  await expect(sheet).toContainText('1 row in sets');
  await sheet.locator('[data-act="confirm-delete-row"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.screen-title')).toHaveCount(0);
  await expect(page.locator('.iface-head .large-title')).toHaveText('History');
  await expect(tab(page, 'History')).toHaveAttribute('aria-current', 'page');
  rows = await dbRows(page);
  expect(rows).toEqual({ sessions: [], sets: [] });
  expect(errors).toEqual([]);
});

test('the binding sheet says delete access can add, change and delete (in red)', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-act="tab"][data-tab="market"]').click();
  await page.locator('[data-act="get"][data-key="gen-routines"]').click();
  const line = page.locator('.access-line').first();
  await expect(line).toHaveText('Can add, change and delete rows');
  await expect(line).toHaveClass(/danger/);
});

test.describe('screenshots', () => {
  test.use({ deviceScaleFactor: 1 });
  test('tabs, edit sheet, delete confirmation, dark (set SHOT_DIR to save)', async ({ page }) => {
    const dir = process.env.SHOT_DIR;
    await open(page);
    await tab(page, 'History').click();
    await page.locator('.seg-btn', { hasText: 'All' }).click();
    await expect(setRows(page)).toHaveCount(4);
    if (dir) await page.screenshot({ path: `${dir}/s3-tabs.png` });
    await setRows(page).filter({ hasText: 'Arms' }).click();
    await expect(page.locator('.sheet.edit')).toBeVisible();
    await page.waitForTimeout(400);
    if (dir) await page.screenshot({ path: `${dir}/s3-edit.png` });
    await page.locator('.sheet.edit [data-act="close-sheet"]').click();
    const sessions = page.locator('.block', { has: page.locator('h3', { hasText: 'Sessions' }) });
    await sessions.locator('.item', { hasText: 'Push day' }).locator('[aria-label="Edit row"]').click();
    await page.locator('.sheet.edit [data-act="delete-row"]').click();
    await expect(page.locator('.sheet.edit')).toContainText('Also deletes');
    if (dir) await page.screenshot({ path: `${dir}/s3-delete.png` });
    await page.locator('.sheet.edit [data-act="cancel-delete"]').click();
    await page.locator('.sheet.edit [data-act="close-sheet"]').click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('.fchip', { hasText: 'Legs' }).click();
    await page.waitForTimeout(200);
    if (dir) await page.screenshot({ path: `${dir}/s3-dark.png` });
  });
});
