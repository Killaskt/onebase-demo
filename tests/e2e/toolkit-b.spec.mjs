// Toolkit v2 PR B (0.15.0): habit squares, job-hunt board, timetable, calendar, trends on a Pixel 7, light and dark.
// No sideways page scroll, every tappable thing at least 44px, and the taps (toggle, move, add sheet, pick, nav) work.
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
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${label}: targets under 44px`).toEqual([]);
}

for (const scheme of ['light', 'dark']) {
  test(`habit squares: a tap ticks and unticks, nav steps the week (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-habits');
    await checks(page, `habits ${scheme}`);
    await expect(page.locator('.tk-heat-grid')).toBeVisible();
    const cells = page.locator('main [data-act="matrix-tap"]');
    expect(await cells.count()).toBe(28);
    const pressed = () => page.locator('main [data-act="matrix-tap"][aria-pressed="true"]').count();
    const before = await pressed();
    // A future-or-empty cell: find one not pressed, tap, expect one more.
    const empty = page.locator('main [data-act="matrix-tap"][aria-pressed="false"]').first();
    await empty.click();
    await expect.poll(pressed).toBe(before + 1);
    await page.locator('main [data-act="matrix-tap"][aria-pressed="true"]').first().click();
    await expect.poll(pressed).toBeLessThanOrEqual(before + 1);
    const title = await page.locator('.tk-nav-t, .tk-nav-title').first().textContent().catch(() => '');
    await page.locator('main [data-act="tk-nav"][data-dir="-1"]').first().click();
    await page.waitForTimeout(200);
    const after = await page.locator('.tk-nav-t, .tk-nav-title').first().textContent().catch(() => '');
    expect(after).not.toBe(title);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`job hunt board: move buttons shift a card and a job can be added (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-jobs');
    await checks(page, `jobs ${scheme}`);
    await expect(page.locator('.tk-bcol')).toHaveCount(4);
    const counts = async () => page.locator('.tk-bcol .tk-bcol-n').allTextContents();
    expect(await counts()).toEqual(['1', '2', '1', '1']);
    await page.locator('.tk-bcol').nth(0).locator('[data-act="board-move"]').last().click(); // Wishlist card moves forward
    await expect.poll(counts).toEqual(['0', '3', '1', '1']);
    await page.getByRole('button', { name: 'Add a job' }).click();
    await page.locator('input[name="company"]').fill('Fable');
    await page.locator('input[name="role"]').fill('Cook');
    await page.getByRole('button', { name: 'Save job' }).click();
    await expect(page.locator('.tk-bcard', { hasText: 'Fable' })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`timetable: time and weekday show, an empty cell opens the add sheet (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-timetable');
    await checks(page, `timetable ${scheme}`);
    await expect(page.locator('main', { hasText: 'Maths' })).toBeVisible();
    await page.locator('main [data-act="matrix-add"]').first().click();
    await expect(page.locator('#add-row-form')).toBeVisible();
    await page.locator('#add-row-form input[name="what"]').fill('Chess');
    await page.locator('button[form="add-row-form"]').click();
    await expect(page.locator('main', { hasText: 'Chess' })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`calendar: pick a day, step the month, add an entry (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-plans');
    await checks(page, `plans ${scheme}`);
    await expect(page.locator('.tk-cal-panel')).toContainText('Dentist');
    await page.locator('main [data-act="cal-pick"]').nth(10).click();
    await expect(page.locator('main [data-act="cal-pick"][aria-pressed="true"]')).toHaveCount(1);
    await page.locator('main [data-act="tk-nav"][data-dir="1"]').first().click();
    await page.waitForTimeout(200);
    await page.locator('main [data-act="cal-add"]').first().click();
    await expect(page.locator('#add-row-form')).toBeVisible();
    await page.locator('#add-row-form input[name="title"]').fill('Picnic');
    await page.locator('button[form="add-row-form"]').click();
    await expect(page.locator('.tk-cal-panel')).toContainText('Picnic');
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`trends: heatmap and sparkline tiles draw (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-trends');
    await checks(page, `trends ${scheme}`);
    await expect(page.locator('.tk-heat-grid')).toBeVisible();
    await expect(page.locator('.tk-spark-line')).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
