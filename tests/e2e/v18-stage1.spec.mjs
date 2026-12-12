// OneBase 0.18.0 stage 1 (Ranked fix 4, 5, 8, 9): the review's breakage at 390 px with realistic rows.
// Job Hunt follow-up rows keep their text readable, 3 stat tiles sit on one row, the words beside a number are small,
// the meal matrix wraps dish names and draws "+" only on today, budget rings show what is left, least left first.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const specOf = (name) => JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2/after-specs', `${name}.json`), 'utf8')).spec;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const D = (n) => ymd(ago(n));

const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && Number.isFinite(a.effect.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))));

async function open(browser, scheme, id, spec, rowsBySlot) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ id, spec, rowsBySlot }) => {
    const db = await import('/js/db.js');
    const table = (slot) => `v18_${slot}`;
    for (const n of spec.needs) db.createTable(table(n.slot), n.columns.map((c) => ({ key: c.key, kind: c.kind })));
    await db.batch((exec) => {
      for (const n of spec.needs) {
        const keys = n.columns.map((c) => c.key);
        for (const r of rowsBySlot[n.slot] || []) exec(`INSERT INTO "${table(n.slot)}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => r[k] ?? null));
      }
      const bindings = Object.fromEntries(spec.needs.map((n) => [n.slot, { table: table(n.slot), access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', 0, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { id, spec, rowsBySlot });
  await page.reload();
  await page.locator(`.tile[data-id="${id}"]`).click();
  await expect(page.locator('main.iface-scroll')).toBeVisible();
  await page.waitForTimeout(500);
  await settle(page);
  return { ctx, page, errors };
}

const APPS = [
  ['Spotify', 'Product Designer', 'Applied', 9, 0], ['Monzo', 'UX Designer', 'Applied', 12, 0], ['Figma', 'Product Designer', 'Interview', 15, 1],
  ['Deliveroo', 'Senior Designer', 'Applied', 3, 0], ['Canva', 'Design Lead', 'Offer', 25, 1], ['Wise', 'Product Designer', 'Rejected', 20, 1],
  ['Ocado', 'UX Researcher', 'Interview', 10, 1], ['BBC', 'Interaction Designer', 'Applied', 1, 0],
].map(([company, role, stage, d, f]) => ({ company, role, stage, applied_on: D(d), followed_up: f, notes: '' }));

for (const scheme of ['light', 'dark']) {
  test.describe(`${scheme} at 390 px`, () => {
    test('Job Hunt: the follow-up row keeps its text readable and the 3 stat tiles sit on one row', async ({ browser }) => {
      const { ctx, page, errors } = await open(browser, scheme, 'v18-job', specOf('job-hunt'), { applications: APPS });
      // 3 tiles on one row
      const tiles = await page.locator('main .tk-grid > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) }; }));
      expect(tiles.length).toBeGreaterThanOrEqual(3);
      expect(new Set(tiles.slice(0, 3).map((t) => t.top)).size, `tiles on one row: ${JSON.stringify(tiles)}`).toBe(1);
      expect(tiles[0].w).toBeGreaterThan(80);
      // the text stack of the follow-up row is not one letter per line
      const row = page.locator('main .tk-row', { hasText: 'Monzo' }).first();
      await expect(row).toBeVisible();
      const name = row.getByText('Monzo', { exact: true });
      const box = await name.boundingBox();
      expect(box.width, 'company name width').toBeGreaterThan(48);
      expect(box.height, 'company name stays on one line').toBeLessThan(30);
      const role = await row.getByText('UX Designer', { exact: true }).boundingBox();
      expect(role.height, 'role stays on at most two lines').toBeLessThan(45);
      // the row is not taller than a button and a title (no stretched white box)
      const rowBox = await row.boundingBox();
      expect(rowBox.height).toBeLessThan(110);
      const btn = await row.getByRole('button', { name: /followed up/i }).boundingBox();
      expect(btn.height, 'button not stretched').toBeLessThan(60);
      // nothing sideways
      const wide = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: window.innerWidth }));
      expect(wide.sw).toBeLessThanOrEqual(wide.iw);
      expect(errors).toEqual([]);
      await ctx.close();
    });

    test('a row with days_since reads "12" and a small "days ago", and "1 day ago" is singular', async ({ browser }) => {
      const spec = specOf('job-hunt');
      const walk = (n) => { if (n && typeof n === 'object') { if (n.type === 'number' && n.value && n.value.calc === 'days_left') { n.value = { calc: 'days_since', from: n.value.to }; delete n.unit; } Object.values(n).forEach(walk); } };
      walk(spec);
      const { ctx, page } = await open(browser, scheme, 'v18-job2', spec, { applications: APPS });
      const row = page.locator('main .tk-row', { hasText: 'Monzo' }).first();
      const val = row.locator('.tk-number-value');
      await expect(val).toHaveText('12');
      const cap = row.locator('.tk-number-cap');
      await expect(cap).toHaveText('days ago');
      const sizes = await page.evaluate(() => { const r = document.querySelector('.tk-row .tk-number-value'); const c = document.querySelector('.tk-row .tk-number-cap'); return [parseFloat(getComputedStyle(r).fontSize), parseFloat(getComputedStyle(c).fontSize)]; });
      expect(sizes[1], 'caption smaller than the number').toBeLessThan(sizes[0]);
      await expect(page.locator('main .tk-row', { hasText: 'BBC' }).first().locator('.tk-number-cap')).toHaveText('day ago');
      await ctx.close();
    });

    test('Budget: each ring shows what is left in the middle, the least left first', async ({ browser }) => {
      const cats = [['Rent', 1100], ['Groceries', 400], ['Transport', 150], ['Eating out', 200], ['Bills', 250], ['Fun', 150]];
      const spends = [[1, 1100, 3, 'December rent'], [2, 62.4, 1, 'Tesco'], [2, 48.1, 4, 'Lidl'], [2, 71.3, 8, 'Tesco'], [3, 32, 9, 'Oyster'], [3, 18.5, 2, 'Uber'], [4, 46, 3, 'Dinner'], [4, 14.5, 6, 'Pizza'], [5, 85, 7, 'Electric'], [5, 32, 5, 'Phone'], [6, 24, 5, 'Cinema'], [6, 159, 0, 'Gig tickets']];
      const now = new Date();
      const dayOfMonth = (n) => { const d = new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - n)); return ymd(d); };
      const { ctx, page } = await open(browser, scheme, 'v18-budget', specOf('budget-left'), {
        income: [{ amount: 3200, day: dayOfMonth(0) }],
        categories: cats.map(([name, limit]) => ({ name, limit })),
        spends: spends.map(([c, a, d, note]) => ({ category: c, amount: a, day: dayOfMonth(d), note })),
      });
      const rings = await page.locator('main .tk-ring').evaluateAll((els) => els.map((e) => ({ v: e.querySelector('.tk-ring-value').textContent.trim(), u: (e.querySelector('.tk-ring-unit') || {}).textContent, name: (e.closest('.tk-surface-card') || e.parentElement).innerText.replace(/\s+/g, ' ') })));
      expect(rings.length).toBeGreaterThanOrEqual(4);
      for (const r of rings) expect(r.u).toBe('left');
      const nums = rings.map((r) => Number(r.v.replace(/[^0-9.-]/g, '')) * (r.v.includes('-') ? 1 : 1));
      const sorted = [...nums].sort((a, b) => a - b);
      expect(nums, `least left first: ${JSON.stringify(rings.map((r) => r.v))}`).toEqual(sorted);
      await ctx.close();
    });

    test('Meal plan: dish names wrap, a + only on today, no empty weekend columns', async ({ browser }) => {
      const spec = specOf('meal-week');
      // the review's build put a "where" inside a stats item, which the validator now refuses: apply the repair (drop it)
      for (const sc of spec.screens) for (const b of sc.blocks) if (b.type === 'stats') for (const it of b.items) delete it.where;
      const now = new Date();
      const dow = (now.getDay() + 6) % 7;
      const weekDay = (i) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + i));
      const dishes = { Breakfast: ['Porridge', 'Eggs on toast', 'Yoghurt & granola', 'Porridge', 'Smoothie'], Lunch: ['Chicken wrap', 'Lentil soup', 'Leftover curry', 'Tuna salad', 'Falafel bowl'], Dinner: ['Chicken curry', 'Salmon & rice', 'Veg lasagne', 'Tacos', 'Stir fry'] };
      const meals = [];
      for (let i = 0; i < 5; i++) ['Breakfast', 'Lunch', 'Dinner'].forEach((m, j) => { if (i * 3 + j < 11) meals.push({ day: weekDay(i), meal: m, dish: dishes[m][i] }); });
      const { ctx, page } = await open(browser, scheme, 'v18-meals', spec, { meals, shopping: [] });
      const grid = page.locator('main .tk-mx-grid').first();
      await expect(grid).toBeVisible();
      const heads = await grid.locator('.tk-mx-colh').allInnerTexts();
      // Empty weekend columns are hidden, except today's (it holds the "+"): on a Saturday or Sunday that column stays.
      const todayName = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dow];
      expect(heads.length, `columns: ${heads.join(',')}`).toBe(dow <= 4 ? 5 : 6);
      const weekend = heads.join(' ').match(/Sat|Sun/g) || [];
      expect(weekend).toEqual(dow <= 4 ? [] : [todayName]);
      // dish text wraps to 2 lines: "Chicken curry" is shown with more than 6 letters, over at most 2 lines
      const p = grid.locator('.tk-text p', { hasText: 'Chicken curry' }).first();
      const info = await p.evaluate((e) => ({ clamp: getComputedStyle(e).webkitLineClamp, ws: getComputedStyle(e).whiteSpace, shown: e.textContent, h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight) }));
      expect(info.clamp).toBe('2');
      expect(info.ws).toBe('normal');
      expect(info.h / info.lh).toBeLessThanOrEqual(2.05);
      // the "+" shows only in today's column
      const plusCols = await grid.locator('[data-act="matrix-add"]').evaluateAll((els) => [...new Set(els.filter((e) => e.textContent.trim() === '+').map((e) => e.dataset.x))]);
      const todayIdx = Math.min(dow, 4);
      if (dow <= 4) expect(plusCols).toEqual([String(todayIdx)]);
      else expect(plusCols.length).toBeLessThanOrEqual(1);
      await ctx.close();
    });
  });
}
