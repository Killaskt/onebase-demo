// The living agent button: idle particles, reduced motion, still opens the chat (click and Enter),
// haptics through a stubbed navigator.vibrate, the new shadows, and icon contrast in light and dark.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

async function openHome(page) {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}
const dotAnim = (page) => page.evaluate(() => [...document.querySelectorAll('.agent-fab .fab-dots i')].map((i) => getComputedStyle(i).animationName));

test('idle particles animate; accessible name is unchanged', async ({ page }) => {
  await openHome(page);
  const fab = page.locator('.agent-fab');
  await expect(fab).toHaveAttribute('aria-label', 'Agent chat');
  await expect(fab.locator('.fab-dots')).toHaveAttribute('aria-hidden', 'true');
  const names = await dotAnim(page);
  expect(names).toHaveLength(6);
  for (const n of names) expect(n).toBe('fab-drift');
});

test('reduced motion: no particles, no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page);
  for (const n of await dotAnim(page)) expect(n).toBe('none');
  await expect(page.locator('.agent-fab .fab-dots')).toBeHidden();
});

test('click and Enter still open the agent chat', async ({ page }) => {
  await openHome(page);
  await page.locator('.agent-fab').click();
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
  await page.locator('.agent-chat-close').click();
  await expect(page.locator('.sheet.agent-chat')).toHaveCount(0);
  await expect(page.locator('.agent-fab')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
});

test('vibrate is called on press and on release (power pattern); reduced motion keeps one light tap', async ({ page }) => {
  await page.addInitScript(() => { window.__v = []; navigator.vibrate = (p) => { window.__v.push(p); return true; }; });
  await openHome(page);
  const box = await page.locator('.agent-fab').boundingBox();
  await page.mouse.move(box.x + 28, box.y + 28);
  await page.mouse.down();
  expect(await page.evaluate(() => window.__v)).toEqual([10]);
  await expect(page.locator('.agent-fab')).toHaveClass(/is-pressed/);
  await page.mouse.up();
  expect(await page.evaluate(() => window.__v)).toEqual([10, [8, 30, 18]]);
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.__v.length = 0; });
  await page.locator('.agent-chat-close').click();
  const b2 = await page.locator('.agent-fab').boundingBox();
  await page.mouse.move(b2.x + 28, b2.y + 28);
  await page.mouse.down();
  await page.mouse.up();
  expect(await page.evaluate(() => window.__v)).toEqual([10]);
});

test('without the Vibration API nothing throws and the chat opens; one hidden switch at most', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'vibrate', { value: undefined, configurable: true }); });
  await openHome(page);
  await page.locator('.agent-fab').click();
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
  expect(errors).toEqual([]);
  const sw = page.locator('input[type="checkbox"][switch]');
  expect(await sw.count()).toBeLessThanOrEqual(1);
  if (await sw.count()) {
    await expect(sw).toHaveAttribute('aria-hidden', 'true');
    await expect(sw).toHaveAttribute('tabindex', '-1');
  }
});

test('pill and button have the new two-layer shadow and stronger edge', async ({ page }) => {
  await openHome(page);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(page.locator('.fpill')).toBeVisible();
    const s = await page.evaluate(() => ['.fpill', '.agent-fab'].map((q) => { const cs = getComputedStyle(document.querySelector(q)); return { sh: cs.boxShadow, edge: cs.borderTopColor }; }));
    for (const x of s) expect(x.sh.match(/rgba?\(/g).length).toBeGreaterThanOrEqual(2);
    expect(s[0].sh).toContain('0px 1px 2px');
    if (scheme === 'dark') expect(s[0].sh).toContain('inset');
    expect(s[0].edge).toMatch(/0\.(18|22)\)?$/);
  }
});

test('icon contrast on the button fill is at least 3:1 in light and dark', async ({ page }) => {
  await openHome(page);
  const lum = ([r, g, b]) => [r, g, b].map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const { icon, stops } = await page.evaluate(() => {
      const el = document.querySelector('.agent-fab');
      const probe = (v) => { const d = document.createElement('i'); d.style.color = `var(${v})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
      return { icon: getComputedStyle(el).color, stops: [probe('--fab-a'), probe('--fab-b')] };
    });
    const rgb = (c) => c.match(/\d+/g).slice(0, 3).map(Number);
    for (const st of stops) {
      const [a, b] = [lum(rgb(icon)), lum(rgb(st))].sort((x, y) => y - x);
      expect((a + 0.05) / (b + 0.05), scheme).toBeGreaterThanOrEqual(3);
    }
  }
});
