// OneBase 0.18.0 polish: fixes from the Haiku/Sonnet/Opus comparison run, at 390 px with realistic rows.
// 1 a line with a subtitle and a days figure keeps the figure in its own centred column, one line of text each, normal font;
// 2 a money tile never wraps its figure (it scales down); 3 no table name beside a form button; 5 a board that scrolls says so.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const jobSpec = () => JSON.parse(readFileSync(path.join(ROOT, 'docs/toolkit-v2/v18-specs/sonnet-run1/job-hunt.json'), 'utf8')).spec;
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
  ['Spotify', 'Product Designer', 'Applied', 9], ['Monzo', 'UX Designer', 'Applied', 12], ['Figma', 'Product Designer', 'Interview', 15],
  ['Deliveroo', 'Senior Designer', 'Applied', 3], ['Canva', 'Design Lead', 'Offer', 25], ['Wise', 'Product Designer', 'Rejected', 20],
  ['Ocado', 'UX Researcher', 'Interview', 10], ['BBC', 'Interaction Designer', 'Applied', 1],
  ['Northwind Traders', 'Senior Staff Product Design Lead, Platform and Growth', 'Applied', 14],
].map(([company, role, stage, d]) => ({ company, role, stage, applied: D(d), followed_up: null, note: '' }));

const rect = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height, cy: (r.top + r.bottom) / 2 }; });
const overlap = (a, c) => a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5;

for (const scheme of ['light', 'dark']) {
  test.describe(`${scheme} at 390 px`, () => {
    test('Job Hunt follow-up: text stack, then the days figure in its own centred column, then the button; nothing overlaps', async ({ browser }) => {
      const { ctx, page, errors } = await open(browser, scheme, 'v18p-job', jobSpec(), { applications: APPS });
      for (const name of ['Monzo', 'Northwind Traders']) {
        const row = page.locator('main .tline', { hasText: name }).first();
        await expect(row).toBeVisible();
        const title = await rect(row.locator('.item-title'));
        const sub = await rect(row.locator('.item-sub'));
        const val = await rect(row.locator('.item-value'));
        const btn = await rect(row.locator('.tline-ctl'));
        const box = await rect(row);
        expect(overlap(title, sub), `${name}: title and subtitle apart`).toBe(false);
        for (const [n, r] of [['title', title], ['subtitle', sub]]) {
          expect(overlap(r, val), `${name}: ${n} does not overlap the days figure`).toBe(false);
          expect(overlap(r, btn), `${name}: ${n} does not overlap the button`).toBe(false);
          expect(r.h, `${name}: ${n} is one line`).toBeLessThan(26);
        }
        expect(overlap(val, btn), `${name}: figure and button apart`).toBe(false);
        expect(val.l, `${name}: the figure is to the right of the text`).toBeGreaterThanOrEqual(Math.max(title.r, sub.r) - 0.5);
        expect(Math.abs(val.cy - box.cy), `${name}: the figure is centred on the row`).toBeLessThan(3);
        expect(val.h, `${name}: the figure is one line`).toBeLessThan(26);
        const font = await row.locator('.item-value').evaluate((e) => getComputedStyle(e).fontFamily);
        expect(font, 'the figure uses the normal font').not.toMatch(/mono|monospace/i);
      }
      // a long role is cut with an ellipsis, not wrapped over its neighbours
      const long = page.locator('main .tline', { hasText: 'Northwind' }).first().locator('.item-sub');
      const cut = await long.evaluate((e) => ({ over: e.scrollWidth > e.clientWidth, ellipsis: getComputedStyle(e).textOverflow, ws: getComputedStyle(e).whiteSpace }));
      expect(cut).toEqual({ over: true, ellipsis: 'ellipsis', ws: 'nowrap' });
      const wide = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: window.innerWidth }));
      expect(wide.sw).toBeLessThanOrEqual(wide.iw);
      expect(errors).toEqual([]);
      await ctx.close();
    });

    test('Job Hunt All list: a value cell (the stage) uses the normal font', async ({ browser }) => {
      const { ctx, page } = await open(browser, scheme, 'v18p-job-all', jobSpec(), { applications: APPS });
      await page.getByRole('button', { name: /^All$/ }).last().click();
      const v = page.locator('main .item-value').first();
      await expect(v).toBeVisible();
      expect(await v.evaluate((e) => getComputedStyle(e).fontFamily)).not.toMatch(/mono|monospace/i);
      await ctx.close();
    });

    test('a money tile never wraps its figure: it scales down to fit, in 2 and 3 across', async ({ browser }) => {
      const money = (label, size) => ({ type: 'stack', surface: 'card', gap: 'sm', children: [{ type: 'number', label, size, format: 'currency', value: { agg: 'sum', of: 'spend', col: 'amount' } }] });
      const spec = {
        name: 'Money', icon: '💸', description: 'x', minVersion: '0.18.0',
        needs: [{ slot: 'spend', label: 'Spend', access: 'write', columns: [{ key: 'day', kind: 'date', label: 'Day' }, { key: 'amount', kind: 'number', label: 'Amount', format: 'currency' }] }],
        screens: [{ id: 'home', title: 'Money', blocks: [
          { type: 'grid', columns: 2, children: [money('Spent this week', 'lg'), money('Spent this month', 'lg'), money('Total', 'md'), { type: 'stack', surface: 'card', children: [{ type: 'number', label: 'Entries', value: { agg: 'count', of: 'spend' } }] }] },
          { type: 'grid', columns: 3, children: [money('Week', 'md'), money('Month', 'md'), money('Year', 'md')] },
        ] }],
      };
      const { ctx, page, errors } = await open(browser, scheme, 'v18p-money', spec, { spend: [{ day: D(1), amount: 136982.45 }, { day: D(2), amount: 12.5 }] });
      const vals = page.locator('main .tk-number-value');
      const n = await vals.count();
      expect(n).toBeGreaterThanOrEqual(7);
      for (let i = 0; i < n; i++) {
        const v = vals.nth(i);
        const m = await v.evaluate((e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); const box = e.closest('.tk-number').getBoundingClientRect(); return { text: e.textContent, fs: parseFloat(cs.fontSize), h: r.height, w: r.width, sw: e.scrollWidth, cw: e.clientWidth, boxW: box.width, lines: Math.round(r.height / parseFloat(cs.lineHeight)) }; });
        if (m.text.length < 5) continue;
        expect(m.lines, `"${m.text}" on one line`).toBe(1);
        expect(m.w, `"${m.text}" fits its tile`).toBeLessThanOrEqual(m.boxW + 1);
        expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
        expect(m.fs, `"${m.text}" is not shrunk below readable`).toBeGreaterThanOrEqual(14);
      }
      // the long one really was scaled down from its 38 px size
      const big = await page.locator('main .tk-size-lg .tk-number-value').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(big).toBeLessThan(38);
      expect(await page.locator('main .tk-number-value', { hasText: '$136,994.95' }).first().textContent()).toBe('$136,994.95');
      const wide = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, iw: window.innerWidth }));
      expect(wide.sw).toBeLessThanOrEqual(wide.iw);
      expect(errors).toEqual([]);
      await ctx.close();
    });

    test('a form shows no table name beside its button', async ({ browser }) => {
      const { ctx, page } = await open(browser, scheme, 'v18p-form', jobSpec(), { applications: APPS });
      await page.getByRole('button', { name: 'New application' }).click();
      await expect(page.getByRole('button', { name: 'Add application' })).toBeVisible();
      const text = await page.locator('body').innerText();
      expect(text).not.toMatch(/Writes to|Saves to|v18_applications/);
      await ctx.close();
    });

    test('a board that scrolls sideways peeks the next column and fades its edge, then drops the fade at the end', async ({ browser }) => {
      const { ctx, page } = await open(browser, scheme, 'v18p-board', jobSpec(), { applications: APPS });
      const cols = page.locator('main .tk-board-cols').first();
      await cols.scrollIntoViewIfNeeded();
      const m = await cols.evaluate((e) => ({ over: e.scrollWidth > e.clientWidth + 4, mask: getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage, right: getComputedStyle(e).getPropertyValue('--tk-fade-r').trim(), left: getComputedStyle(e).getPropertyValue('--tk-fade-l').trim() }));
      expect(m.over, 'the board has more columns than fit').toBe(true);
      const second = await rect(page.locator('main .tk-bcol').nth(1));
      expect(second.l, 'the next column starts on screen').toBeLessThan(390 - 24);
      expect(second.r, 'and runs off the edge').toBeGreaterThan(390);
      expect(m.mask).toMatch(/linear-gradient/);
      expect(m.right).toBe('28px');
      expect(m.left).toBe('0px');
      await cols.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
      await page.waitForTimeout(150);
      const end = await cols.evaluate((e) => ({ right: getComputedStyle(e).getPropertyValue('--tk-fade-r').trim(), left: getComputedStyle(e).getPropertyValue('--tk-fade-l').trim() }));
      expect(end.right).toBe('0px');
      expect(end.left).toBe('28px');
      await ctx.close();
    });
  });
}
