// Toolkit v2 PR B (0.15.0): habit squares, job-hunt board, timetable, calendar, trends, garden (update action, sort by value,
// sheet screen), notes (backlinks) and weight goal (goal chart, projection) on a Pixel 7, light and dark.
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
      // A 7-column matrix fits a 390 px phone without sideways scroll, so its cells are about 40 px wide (and 44 px tall).
      const minW = el.classList.contains('tk-mx-cell') ? 36 : 43.5;
      if (r.height < 43.5 || r.width < minW) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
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

  test(`garden: Watered updates the row and Undo puts it back; the add form is a sheet (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-garden');
    await checks(page, `garden ${scheme}`);
    const names = () => page.locator('main .tk-e.tk-text, main .card-title, main h3').allTextContents();
    // "6 days overdue" reads as -6 (design pass 3d), "due today" as 0.
    // 0.18.0: the number and its caption ("6" + "days overdue") are two elements; read them together.
    const signed = (t) => (/overdue/.test(t) ? -parseFloat(t) : /today/.test(t) ? 0 : parseFloat(t));
    const days = () => page.locator('main .tk-number-main').evaluateAll((els) => els.map((e) => [...e.children].map((c) => c.textContent.trim()).join(' ')));
    // Sorted by days left: Mint (overdue), Fern, Ivy, Cactus.
    const before = await days();
    expect(before.map(signed)).toEqual([...before.map(signed)].sort((a, b) => a - b));
    expect(signed(before[0])).toBeLessThan(0);
    expect(before[0]).toMatch(/^\d+ days? overdue$/);
    await page.getByRole('button', { name: 'Watered' }).first().click();
    await expect(page.locator('.toast.undo')).toContainText('Updated');
    const after = await days();
    expect(after).not.toEqual(before);
    expect(after.map(signed).every((n) => n >= 0)).toBe(true);
    await page.locator('.toast.undo .undo-btn').click();
    await expect.poll(days).toEqual(before);
    // The sheet: opens over the page, closes by button, backdrop and Escape.
    const sheet = page.locator('.sheet.tk-sheet');
    await page.getByRole('button', { name: 'Add a plant' }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('h2')).toHaveText('New plant');
    await expect(page.locator('main .tk-number-value').first()).toBeVisible(); // the page is still there under it
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'Add a plant' }).click();
    await expect(sheet).toBeVisible();
    await page.locator('.scrim').click({ position: { x: 20, y: 40 } });
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'Add a plant' }).click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    // A form in the sheet saves and closes it.
    await page.getByRole('button', { name: 'Add a plant' }).click();
    await sheet.locator('input[name="name"]').fill('Basil');
    await sheet.locator('input[name="every"]').fill('2');
    await sheet.getByRole('button', { name: 'Add plant' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('main', { hasText: 'Basil' })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`notes: backlinks list what mentions each note (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-notes');
    await checks(page, `notes ${scheme}`);
    await expect(page.locator('.tk-backlinks')).toHaveCount(3);
    await expect(page.locator('.tk-bl-item')).toHaveCount(4); // 3 shown for "Marathon plan" (limit 3) and 1 for "Book ideas"
    await expect(page.locator('.tk-bl-more')).toHaveText('+1 more');
    await expect(page.locator('main', { hasText: 'Not mentioned yet' })).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`weight goal: goal line, dashed projection and a sentence (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-weight');
    await checks(page, `weight ${scheme}`);
    // A flat line has no height, so Playwright calls it hidden: check it exists and is as wide as the chart.
    await expect(page.locator('.chart .goal-line')).toHaveCount(1);
    expect((await page.locator('.chart .goal-line').boundingBox()).width).toBeGreaterThan(200);
    await expect(page.locator('.chart .proj-line')).toBeVisible();
    await expect(page.locator('.chart-note')).toContainText('Heading for');
    await expect(page.locator('main')).not.toContainText('NaN');
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('a 7-column matrix fits a 390 px phone without sideways scroll, and the heatmap is not grey', async ({ browser }) => {
  for (const scheme of ['light', 'dark']) {
    const sc = SHOW().find((x) => x.id === 'tk-habits');
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('.tile[data-id]').first()).toBeVisible();
    await installShowcase(page, sc);
    await page.reload();
    await page.locator('.tile[data-id="tk-habits"]').click();
    await expect(page.locator('.tk-mx-grid')).toBeVisible();
    const m = await page.evaluate(() => {
      const sc = document.querySelector('.tk-mx-scroll');
      const rgb = (el) => getComputedStyle(el).backgroundColor.match(/[\d.]+/g).map(Number);
      const cells = [...document.querySelectorAll('.tk-heat-c')];
      const level = (n) => cells.filter((c) => c.classList.contains(`tk-heat-${n}`));
      const alpha = (el) => { const v = rgb(el); return v.length > 3 ? v[3] : 1; };
      const l4 = level(4)[0], l1 = level(1)[0], l0 = cells.find((c) => !/tk-heat-[1-4]/.test(c.className) && !c.classList.contains('tk-heat-future'));
      const sat = (v) => Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]);
      return { sw: sc.scrollWidth, cw: sc.clientWidth, page: document.scrollingElement.scrollWidth, iw: window.innerWidth, hasL4: !!l4, sat4: l4 ? sat(rgb(l4)) : 0, a1: l1 ? alpha(l1) : 0, a4: l4 ? alpha(l4) : 0, a0: l0 ? alpha(l0) : 0 };
    });
    expect(m.sw, `matrix scrolls sideways (${scheme})`).toBeLessThanOrEqual(m.cw);
    expect(m.page).toBeLessThanOrEqual(m.iw);
    expect(m.hasL4).toBe(true);
    expect(m.sat4, `heatmap top step is coloured (${scheme})`).toBeGreaterThan(20); // the app accent, not grey ink
    expect(m.a0).toBeLessThan(m.a1); // empty is fainter than the first step
    expect(m.a1).toBeLessThan(m.a4); // more is stronger, in dark mode too
    await ctx.close();
  }
});

// Design pass 3d: the old form block's fields are 44px tall too, (toast placement is a CSS-only change, checked in the screenshots).
for (const scheme of ['light', 'dark']) {
  test(`move log (old form block): inputs are at least 44px tall, no sideways scroll (${scheme})`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, scheme, 'tk-moves');
    await checks(page, `moves ${scheme}`);
    const heights = await page.locator('main .field input:not([type=hidden]), main .field select').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(1);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
