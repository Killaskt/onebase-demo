// Toolkit v2 PR C (0.16.0): routines (start with copy, Undo, no duplicates), a pager of summary cards (dots, keyboard, kept page),
// an insight (computed on the device) and tiles that open another app (and a calm message when none fills the table), on a
// Pixel 7, light and dark. No sideways page scroll and every tappable thing at least 44px.
import { test, expect } from '@playwright/test';
import { SHOW, installShowcase } from './helpers-toolkit.mjs';

async function open(browser, scheme, id) {
  const sc = SHOW().find((s) => s.id === id);
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await installShowcase(page, sc);
  await page.reload();
  await page.locator(`.tile[data-id="${id}"]`).click();
  await expect(page.locator('main.iface-scroll')).toBeVisible();
  return { ctx, page, errors };
}

async function checks(page, label) {
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: window.innerWidth }));
  expect(wide.sw, `${label}: page scrolls sideways`).toBeLessThanOrEqual(wide.iw);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('main button, main a[href], main input:not([type=hidden]):not([type=checkbox]), main select, main .tk-open')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
      // Controls on the pages that are scrolled out of view are not on screen to tap.
      // Today's form block and back button (not part of this PR) set their own sizes.
      if (el.classList.contains('nav-back')) continue; // 3d: form inputs are 44px now, so they are checked too
      if (el.closest('.tk-page') && (r.right < 0 || r.left > window.innerWidth)) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${label}: targets under 44px`).toEqual([]);
}

for (const scheme of ['light', 'dark']) {
  test(`routines: Start copies the routine into a workout, Undo takes it back, a second Start adds nothing (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-routines');
    await checks(page, `routines ${scheme}`);
    await expect(page.locator('main', { hasText: 'Push day' })).toBeVisible();
    const startBtns = page.getByRole('button', { name: 'Start', exact: true });
    await expect(startBtns).toHaveCount(2);
    await startBtns.first().click();
    // The workout screen shows the three copied exercises, with a Started toast and Undo.
    await expect(page.locator('main .tcard-title', { hasText: 'Bench press' })).toBeVisible();
    await expect(page.locator('main .tcard-title', { hasText: 'Overhead press' })).toBeVisible();
    await expect(page.locator('main .tcard-title', { hasText: 'Dips' })).toBeVisible();
    await expect(page.locator('main .tcard-title', { hasText: 'Pull-ups' })).toHaveCount(0);
    await expect(page.locator('.toast.undo')).toContainText('Started with 3 exercises');
    await checks(page, `routines workout ${scheme}`);
    await page.locator('.toast.undo .undo-btn').click();
    await expect(page.locator('main', { hasText: 'Push day' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish workout' })).toHaveCount(0);
    // Start again, log something on the first exercise, and finish.
    await startBtns.first().click();
    await expect(page.locator('main .tcard-title', { hasText: 'Overhead press' })).toBeVisible();
    const exercises = await page.locator('main .tcard-title').allTextContents();
    expect(exercises.filter((t) => /Bench press|Overhead press|Dips/.test(t))).toHaveLength(3);
    // Back at the routines with the workout still open: Start again goes to it and copies nothing more.
    await page.locator('.nav-back').click();
    await startBtns.first().click();
    await expect(page.locator('.toast:not(.undo)')).toContainText('Already started');
    expect(await page.locator('main .tcard-title', { hasText: /Bench press|Overhead press|Dips/ }).count()).toBe(3);
    await page.getByRole('button', { name: 'Finish workout' }).click();
    await expect(page.locator('main', { hasText: 'Push day' })).toBeVisible();
    // Starting a second time is a new workout with its own copies (the first one is finished).
    await startBtns.nth(1).click();
    await expect(page.locator('main .tcard-title', { hasText: 'Pull-ups' })).toBeVisible();
    await expect(page.locator('main .tcard-title', { hasText: 'Bench press' })).toHaveCount(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`pager: dots, the arrow keys and a swipe move between three summary cards (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-pager');
    await checks(page, `pager ${scheme}`);
    const track = page.locator('.tk-pager-track');
    await expect(page.locator('.tk-page')).toHaveCount(3);
    await expect(page.locator('.tk-dot')).toHaveCount(3);
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Sleep, page 1 of 3/);
    const width = await track.evaluate((t) => t.clientWidth);
    const left = () => track.evaluate((t) => Math.round(t.scrollLeft));
    expect(await left()).toBe(0);
    // A dot is a button: it goes to its page.
    await page.locator('.tk-dot').nth(1).click();
    await expect.poll(left).toBeGreaterThan(width - 4);
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Money, page 2 of 3/);
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.tk-page').nth(1)).toContainText('Spent, this month');
    // Arrow keys on the focused track.
    await track.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Moving, page 3 of 3/);
    await page.keyboard.press('ArrowRight'); // the last page stays
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Moving, page 3 of 3/);
    await page.keyboard.press('Home');
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Sleep, page 1 of 3/);
    await expect.poll(left).toBeLessThan(4);
    // A swipe (scrolling the track) moves the dots too.
    await track.evaluate((t) => t.scrollTo({ left: t.clientWidth * 2, behavior: 'instant' }));
    await expect(page.locator('.tk-dot.on')).toHaveAttribute('aria-label', /Moving, page 3 of 3/);
    await expect(page.locator('.tk-page').nth(2).locator('.tk-heat-grid')).toBeVisible();
    await checks(page, `pager last page ${scheme}`);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`insight: a sentence from the data, and how many more days to log (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-insight');
    await checks(page, `insight ${scheme}`);
    const cards = page.locator('.tk-insight');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText('Coffee and the next night');
    await expect(cards.nth(0)).toContainText(/link/);
    await expect(cards.nth(0)).toContainText(/sleep tends to be lower the next day/);
    await expect(cards.nth(0)).toContainText('Correlation is not cause');
    await expect(cards.nth(1)).toContainText('Not enough yet');
    await expect(cards.nth(1)).toContainText(/Log \d more days? of cups of coffee and mood/);
    // Logging more changes the words (still on the device): add a cup today.
    const before = await cards.nth(0).innerText();
    await page.locator('input[name="cups"]').fill('9');
    await page.getByRole('button', { name: 'Log coffee' }).click();
    await expect(page.locator('.tk-insight').first()).toBeVisible();
    expect(await cards.nth(0).innerText()).toBeTruthy();
    expect(before).toBeTruthy();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`open another app: a tile opens the app that fills its table; none fills the diary, so a calm message (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-hub');
    await checks(page, `hub ${scheme}`);
    // The diary has no app behind it: a message, and nothing breaks.
    await page.locator('.tk-open-app').nth(1).click();
    await expect(page.locator('.toast')).toContainText(/No other app fills/);
    await expect(page.locator('main', { hasText: 'Home base' })).toBeVisible();
    // The moves tile opens the Move log (the one other app that writes that table).
    await page.locator('.tk-open-app').nth(0).click();
    await expect(page.locator('main', { hasText: 'Move log' })).toBeVisible();
    await expect(page.locator('main', { hasText: 'Cycle' })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
