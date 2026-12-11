// Inside an interface the only OneBase UI is the edge tab. Everything else is in the drawer.
import { test, expect } from '@playwright/test';

test('immersive interface: edge tab, drawer, agent overlay, back to Home', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('.tile[data-id]', { hasText: 'Bowling Log' }).click();

  for (const sel of ['.flip', '.navbar', '.topbar', '.tabbar', '.foot-note']) await expect(page.locator(sel)).toHaveCount(0);
  const tab = page.locator('[data-act="drawer"]');
  await expect(tab).toBeVisible();
  await expect(tab).toHaveAttribute('aria-label', 'OneBase menu');
  await expect(page.locator('.iface-head .large-title')).toBeVisible();

  await tab.click();
  const drawer = page.locator('.drawer');
  await expect(drawer.getByText('Edit with agent')).toBeVisible();
  await expect(drawer.getByText('Home', { exact: true })).toBeVisible();
  await expect(drawer).toContainText('Deleting this interface keeps the data');

  await drawer.locator('[data-act="agent-open"]').click();
  const sheet = page.locator('.sheet.agent-chat'); // Edit with agent opens the one chat, scoped to this app
  await expect(sheet.locator('form[data-form="chat"] [name="msg"]')).toBeVisible();
  await expect(page.locator('.iface-scroll')).toBeAttached();

  await sheet.locator('[data-act="close-sheet"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.iface-scroll')).toBeVisible();

  await tab.click();
  await page.locator('.drawer [data-act="back"]').click();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await expect(page.locator('.tabbar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('reload resumes the open interface on the same screen', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();

  await page.locator('[data-act="tab"][data-tab="market"]').click();
  await page.locator('[data-act="get"][data-key="gen-routines"]').click();
  const sheet = page.locator('.sheet');
  // The Training Log from the Marketplace needs several tables: create them all.
  const selects = sheet.locator('select[data-change="bind-table"]');
  for (let i = 0; i < await selects.count(); i++) await selects.nth(i).selectOption('__new__');
  await sheet.locator('[data-act="bind-allow"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Training');

  // Training Log has a tab bar (slice 3): History is a tab, and a reload restores the selected tab.
  await page.locator('.iface-tab', { hasText: 'History' }).click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('History');
  expect(await page.evaluate(async () => (await import('/js/db.js')).whenSaved())).toBe(true);

  await page.reload();
  await expect(page.locator('.iface-head .large-title')).toHaveText('History');
  await expect(page.locator('.iface-tab.on')).toHaveText(/History/);
  await expect(page.locator('.tabbar')).toHaveCount(0);

  await page.locator('.iface-tab', { hasText: 'Training' }).click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Training');
  expect(errors).toEqual([]);
});
