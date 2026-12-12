// TEMPORARY (remove before launch): the owner-only "Refill free AI (testing)" button and the #tester device id dialog.
// Mocked fetch, no network. Screenshots: TESTER_SHOTS=<folder>.
import { test, expect } from '@playwright/test';

const FREE = 'https://free.test/functions/v1/ai';
const SHOTS = process.env.TESTER_SHOTS || '';
const nextMonth = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1)).toISOString().slice(0, 10); };
const hdr = (pct, extra = {}) => ({ 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-onebase-free-used, x-onebase-free-resets, x-onebase-tester', 'x-onebase-free-used': String(pct), 'x-onebase-free-resets': nextMonth(), ...extra });

async function setup(page) {
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  const sent = [];
  let refillStatus = 200;
  await page.route(FREE, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' } });
    sent.push(JSON.parse(route.request().postData() || '{}'));
    if (refillStatus === 403) return route.fulfill({ status: 403, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code: 'not_allowed', message: 'Not available.' } }) });
    return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', ...hdr(0, { 'x-onebase-tester': '1' }) }, body: '{"ok":true}' });
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  return { sent, deny: () => { refillStatus = 403; } };
}
const openBase = async (page) => { await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click(); await expect(page.locator('.base .large-title')).toHaveText('My Base'); };
// A free reply that carries the tester header, as the server sends to a listed device.
const freeReply = (page, pct, tester) => page.evaluate(async ([p, t, next]) => {
  const { noteFreeReply } = await import('/js/ai-usage.js');
  noteFreeReply({ headers: new Headers({ 'x-onebase-free-used': String(p), 'x-onebase-free-resets': next, ...(t ? { 'x-onebase-tester': '1' } : {}) }) });
}, [pct, tester, nextMonth()]);
const shot = async (page, name) => { if (SHOTS) { await page.addStyleTag({ content: '.tabbar,.agent-fab{visibility:hidden}' }); await page.locator('.base-ai').screenshot({ path: `${SHOTS}/${name}.png` }); } };

test('the refill button shows by default (0.18.3), shows for a tester, refills to 0% and toasts', async ({ page }) => {
  const { sent } = await setup(page);
  await freeReply(page, 62, false);
  await openBase(page);
  await expect(page.locator('.base-ai.free')).toContainText('62%');
  await expect(page.getByRole('button', { name: 'Refill free AI (testing)' })).toBeVisible();

  await freeReply(page, 62, true);
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openBase(page);
  const btn = page.getByRole('button', { name: 'Refill free AI (testing)' });
  await expect(btn).toBeVisible();
  await shot(page, 'light');
  await btn.click();
  await expect(page.locator('.toast')).toHaveText('Free AI refilled');
  await expect(page.locator('.base-ai.free .ai-big')).toContainText('0%');
  expect(sent).toHaveLength(1);
  expect(sent[0].kind).toBe('refill');
  expect(typeof sent[0].device).toBe('string');
  expect(sent[0].device.length).toBeGreaterThan(0);
  await expect(btn).toBeVisible();
  await expect(page.locator('.base-ai')).not.toContainText('$');
});

test('dark mode screenshot', async ({ page }) => {
  test.skip(!SHOTS, 'screenshots only');
  await page.emulateMedia({ colorScheme: 'dark' });
  await setup(page);
  await freeReply(page, 62, true);
  await openBase(page);
  await shot(page, 'dark');
});

test('a 403 removes the flag and hides the button until a tester reply', async ({ page }) => {
  const { deny } = await setup(page);
  await freeReply(page, 10, true);
  await openBase(page);
  deny();
  await page.getByRole('button', { name: 'Refill free AI (testing)' }).click();
  await expect(page.locator('.toast')).toHaveText('Refill isn\'t available on this device. Open the app with #tester to see its ID.');
  await expect(page.getByRole('button', { name: 'Refill free AI (testing)' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('onebase.tester'))).toBeNull();
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openBase(page);
  await expect(page.getByRole('button', { name: 'Refill free AI (testing)' })).toHaveCount(0);
  await freeReply(page, 10, true);
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openBase(page);
  await expect(page.getByRole('button', { name: 'Refill free AI (testing)' })).toBeVisible();
});

test('a network error toasts and keeps the button', async ({ page }) => {
  await setup(page);
  await freeReply(page, 10, true);
  await openBase(page);
  await page.unroute(FREE);
  await page.route(FREE, (r) => r.abort());
  await page.getByRole('button', { name: 'Refill free AI (testing)' }).click();
  await expect(page.locator('.toast')).toHaveText('Couldn\'t refill. Try again.');
  await expect(page.getByRole('button', { name: 'Refill free AI (testing)' })).toBeVisible();
});

test('#tester shows the device id dialog and clears the hash', async ({ page }) => {
  await page.goto('/#tester');
  const dlg = page.getByRole('dialog', { name: 'Device ID (for testing)' });
  await expect(dlg).toBeVisible();
  const id = await page.evaluate(() => localStorage.getItem('onebase.deviceId'));
  expect(id).toBeTruthy();
  await expect(dlg.locator('[data-tester-id]')).toHaveText(id);
  expect(new URL(page.url()).hash).toBe('');
  await expect(dlg.getByRole('button', { name: 'Copy' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('dialog', { name: 'Device ID (for testing)' })).toHaveCount(0);
});
