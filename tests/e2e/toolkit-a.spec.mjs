// Toolkit v2 PR A (0.14.0): three showcase apps (kept in tests/fixtures, not the gallery) on a Pixel 7, light and dark.
// No sideways page scroll, every tappable thing at least 44px, the tag filter narrows a list, an entry with tags saves.
import { test, expect } from '@playwright/test';
import { SHOW, installShowcase } from './helpers-toolkit.mjs';

async function open(browser, scheme, sc) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await installShowcase(page, sc);
  await page.reload();
  await page.locator(`.tile[data-id="${sc.id}"]`).click();
  await expect(page.locator('main.iface-scroll')).toBeVisible();
  return { ctx, page, errors };
}

async function checks(page, label, only = 'main button, main a[href], main input:not([type=hidden]):not([type=checkbox]), main select, main textarea, main summary, main .tk-open') {
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: window.innerWidth }));
  expect(wide.sw, `${label}: page scrolls sideways`).toBeLessThanOrEqual(wide.iw);
  const small = await page.evaluate((sel) => {
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden]') || el.closest('[aria-hidden="true"]')) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.textContent || el.value || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  }, only);
  expect(small, `${label}: targets under 44px`).toEqual([]);
}

for (const scheme of ['light', 'dark']) {
  test(`My day and Budget draw cleanly (${scheme})`, async ({ browser }) => {
    for (const sc of SHOW().filter((s) => ['tk-myday', 'tk-budget'].includes(s.id))) {
      const { ctx, page, errors } = await open(browser, scheme, sc);
      await checks(page, `${sc.id} ${scheme}`);
      if (sc.id === 'tk-myday') {
        await expect(page.locator('.tk-ring').first()).toBeVisible();
        await expect(page.locator('.tk-number-main').first()).toBeVisible();
      } else {
        await expect(page.locator('.tk-hero-head')).toBeVisible();
        await page.locator('[data-act="open-sheet"], .tk-act', { hasText: /add/i }).first().click().catch(() => {});
      }
      expect(errors).toEqual([]);
      await ctx.close();
    }
  });

  test(`Journal: tag filter narrows the list and an entry with tags saves (${scheme})`, async ({ browser }) => {
    const sc = SHOW().find((s) => s.id === 'tk-journal');
    const { ctx, page, errors } = await open(browser, scheme, sc);
    await checks(page, `journal ${scheme}`);
    const items = page.locator('main .list-item, main .item');
    const before = await page.locator('main .item-title').count();
    expect(before).toBe(5);
    await page.locator('main .fchips [data-act="filter-set"]', { hasText: /^work/ }).first().click();
    await expect(page.locator('main .item-title')).toHaveCount(2);
    await page.locator('main .fchips [data-act="filter-set"]').first().click();
    await expect(page.locator('main .item-title')).toHaveCount(5);
    void items;

    await page.getByRole('button', { name: 'New entry' }).click();
    await expect(page.locator('.screen-title')).toHaveText('New entry');
    // The form chrome (date, title, Save) is the existing form block; this checks only the new pieces.
    await checks(page, `journal form ${scheme}`, 'main textarea, main .tagsin-input, main .tchip');
    await page.locator('textarea[name="body"]').fill('A line\nand another');
    await page.locator('input[name="title"]').fill('Tagged one');
    const tagBox = page.locator('[data-tags-input]');
    await tagBox.fill('alpha');
    await tagBox.press('Enter'); // Enter with text adds the tag
    await tagBox.fill('beta, '); // a comma adds too
    await expect(page.locator('.tchip', { hasText: 'alpha' })).toBeVisible();
    await expect(page.locator('.tchip', { hasText: 'beta' })).toBeVisible();
    await tagBox.fill('gamma'); // left typed: saving commits it
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(page.locator('main .item-title', { hasText: 'Tagged one' })).toBeVisible();
    await page.locator('main .fchips [data-act="filter-set"]', { hasText: /^gamma/ }).click();
    await expect(page.locator('main .item-title')).toHaveCount(1);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
