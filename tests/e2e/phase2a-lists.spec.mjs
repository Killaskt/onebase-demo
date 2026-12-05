// Phase 2a (0.5.0) section C at 390 px: drag reorder (mouse and touch), Move up / Move down by keyboard, new rows at the end,
// the search block (focus and caret kept while typing), and share as text (share sheet, clipboard fallback).
import { test, expect } from '@playwright/test';

const COLS = [
  { key: 'title', kind: 'text' }, { key: 'author', kind: 'text' }, { key: 'pos', kind: 'number', whole: true },
  { key: 'read_on', kind: 'date' }, { key: 'took', kind: 'duration' },
];
const SPEC = {
  name: 'Shelf', icon: '📚', color: '#2b8a3e', description: 'Phase 2a lists', minVersion: '0.5.0',
  needs: [{ slot: 'books', label: 'Books', access: 'write', columns: COLS }],
  screens: [{ id: 'home', title: 'Shelf', blocks: [
    { type: 'search', slot: 'books', cols: ['title', 'author'], placeholder: 'Search books' },
    { type: 'stats', slot: 'books', items: [{ agg: 'count', label: 'Shown' }] },
    { type: 'list', slot: 'books', title: 'Books', reorder: 'pos', edit: true, limit: 60, cols: { title: 'title', subtitle: 'author' },
      share: { line: '{read_on} · {title} · {took}', date: 'ddd D MMM', title: 'Books' } },
    { type: 'form', slot: 'books', title: 'Add', fields: [{ col: 'title' }, { col: 'author' }, { col: 'read_on' }, { col: 'took' }] },
  ] }],
};
const BOOKS = [
  ['Dune', 'Herbert', '2026-12-05', 1800], ['Emma', 'Austen', '2026-12-03', 5025], ['Ulysses', 'Joyce', '2026-11-30', 600],
  ['Kim', 'Kipling', '2026-11-29', 90], ['Beloved', 'Morrison', '2026-11-28', 3600],
];
const TITLES = BOOKS.map((b) => b[0]);
const FORM = 'form[data-form="home.3"]';
const dbRows = (page) => page.evaluate(async () => { const db = await import('/js/db.js'); await db.whenSaved(); return db.query('SELECT title, pos FROM books ORDER BY pos, rowid'); });
const dbOrder = async (page) => (await dbRows(page)).map((r) => r.title);
const shown = (page) => page.locator('[data-reorder] .rrow .item-title').allTextContents();

async function setup(page, { many = 0 } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ SPEC, BOOKS, many }) => {
    const db = await import('/js/db.js');
    db.createTable('books', SPEC.needs[0].columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['ishelf', JSON.stringify(SPEC), JSON.stringify({ books: { table: 'books', access: 'write', columns: Object.fromEntries(SPEC.needs[0].columns.map((c) => [c.key, c.key])) } }), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['ishelf', JSON.stringify(SPEC), 'Installed', new Date().toISOString()]);
      BOOKS.forEach((b, i) => exec('INSERT INTO books (title, author, pos, read_on, took) VALUES (?, ?, ?, ?, ?)', [b[0], b[1], i + 1, b[2], b[3]]));
      for (let i = 0; i < many; i++) exec('INSERT INTO books (title, author, pos, read_on, took) VALUES (?, ?, ?, ?, ?)', [`Extra ${i + 1}`, 'Anon', BOOKS.length + i + 1, '2026-11-01', 60]);
    });
    await db.whenSaved();
  }, { SPEC, BOOKS, many });
  await page.reload();
  await expect(page.locator('.tile[data-id="ishelf"], .iface-scroll').first()).toBeVisible();
  if (await page.locator('.tile[data-id="ishelf"]').count()) await page.locator('.tile[data-id="ishelf"]').click();
  await expect(page.locator('[data-reorder]')).toBeVisible();
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const handle = (page, title) => page.locator('.rrow', { hasText: title }).locator('[data-handle]');
const centre = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test('rows have a grab handle of at least 44 px, and no overflow at 390 px', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  expect(await shown(page)).toEqual(TITLES);
  for (const t of TITLES) {
    const b = await handle(page, t).boundingBox();
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('drag the third row\'s handle above the first with the mouse: rows slide, then positions are written once', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const from = await centre(handle(page, 'Ulysses'));
  const first = await page.locator('.rrow', { hasText: 'Dune' }).boundingBox();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 20, { steps: 4 });
  // mid-drag: the dragged row is lifted and no render() has replaced the list
  await expect(page.locator('.rrow.dragging')).toHaveCount(1);
  await page.evaluate(() => { document.querySelector('[data-reorder]').dataset.mark = 'same'; });
  await page.mouse.move(from.x, first.y + 6, { steps: 12 });
  const lifted = await page.locator('.rrow.dragging').evaluate((el) => getComputedStyle(el).transform);
  expect(lifted).not.toBe('none');
  // the first two rows have slid down to open a gap
  const dune = await page.locator('.rrow', { hasText: 'Dune' }).evaluate((el) => getComputedStyle(el).transform);
  expect(dune).not.toBe('none');
  await expect(page.locator('[data-reorder]')).toHaveAttribute('data-mark', 'same');
  await page.mouse.up();
  await expect(page.locator('.rrow.dragging')).toHaveCount(0);
  await expect.poll(() => shown(page)).toEqual(['Ulysses', 'Dune', 'Emma', 'Kim', 'Beloved']);
  expect(await dbRows(page)).toEqual([['Ulysses', 1], ['Dune', 2], ['Emma', 3], ['Kim', 4], ['Beloved', 5]].map(([title, pos]) => ({ title, pos })));
  await expect(page.locator('.sheet')).toHaveCount(0); // lifting the finger on a handle opens nothing
  await page.reload();
  await expect(page.locator('[data-reorder]')).toBeVisible();
  expect(await shown(page)).toEqual(['Ulysses', 'Dune', 'Emma', 'Kim', 'Beloved']);
  expect(errors).toEqual([]);
});

test('dragging a row down to the end, and dropping it where it started changes nothing', async ({ page }) => {
  await setup(page);
  let p = await centre(handle(page, 'Dune'));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 8, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  expect(await dbOrder(page)).toEqual(TITLES);
  expect(await shown(page)).toEqual(TITLES);
  p = await centre(handle(page, 'Dune'));
  const last = await page.locator('.rrow', { hasText: 'Beloved' }).boundingBox();
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, last.y + last.height - 4, { steps: 14 });
  await page.mouse.up();
  await expect.poll(() => shown(page)).toEqual(['Emma', 'Ulysses', 'Kim', 'Beloved', 'Dune']);
  expect(await dbOrder(page)).toEqual(['Emma', 'Ulysses', 'Kim', 'Beloved', 'Dune']);
});

test('a touch drag on the handle (pointer events, touch-action: none) reorders; the rest of the list still scrolls', async ({ page }) => {
  await setup(page, { many: 30 });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await expect(handle(page, 'Ulysses')).toHaveCSS('touch-action', 'none');
  const p = await centre(handle(page, 'Ulysses'));
  const first = await page.locator('.rrow', { hasText: 'Dune' }).boundingBox();
  await touch('touchStart', p.x, p.y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', p.x, p.y + ((first.y + 6 - p.y) * i) / 10);
  await expect(page.locator('.rrow.dragging')).toHaveCount(1);
  await touch('touchEnd');
  await expect.poll(() => shown(page).then((s) => s.slice(0, 3))).toEqual(['Ulysses', 'Dune', 'Emma']);
  expect((await dbOrder(page)).slice(0, 3)).toEqual(['Ulysses', 'Dune', 'Emma']);
  // a swipe on the row body (not the handle) scrolls the page instead of dragging
  const y0 = await page.locator('.iface-scroll').evaluate((el) => el.scrollTop);
  const body = await centre(page.locator('.rrow', { hasText: 'Kim' }).locator('.item-main'));
  await touch('touchStart', body.x, body.y);
  for (let i = 1; i <= 12; i++) { await touch('touchMove', body.x, body.y - i * 25); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await expect.poll(() => page.locator('.iface-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(y0 + 50);
  await expect(page.locator('.rrow.dragging')).toHaveCount(0);
});

test('holding a handle near the bottom edge auto-scrolls the list', async ({ page }) => {
  await setup(page, { many: 30 });
  const sc = page.locator('.iface-scroll');
  const p = await centre(handle(page, 'Dune'));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 100, { steps: 5 });
  await page.mouse.move(p.x, 836, { steps: 5 });
  await expect.poll(() => sc.evaluate((el) => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(300);
  await page.mouse.up();
  await expect.poll(async () => (await dbOrder(page)).indexOf('Dune')).toBeGreaterThan(8);
  expect((await dbRows(page)).map((r) => r.pos)).toEqual(Array.from({ length: 35 }, (_, i) => i + 1));
});

test('Move up / Move down are reached with Tab, announced, and persist', async ({ page }) => {
  await setup(page);
  const row = (t) => page.locator('.rrow', { hasText: t });
  // not on screen until they take focus
  const moves = row('Dune').locator('.rmoves');
  expect((await moves.boundingBox()).width).toBeLessThanOrEqual(2);
  await page.locator('.search-input').focus();
  let label = '';
  for (let i = 0; i < 8 && !label.startsWith('Move'); i++) {
    await page.keyboard.press('Tab');
    label = (await page.evaluate(() => document.activeElement.getAttribute('aria-label') || '')) || '';
  }
  expect(label).toBe('Move Dune down'); // Move up is disabled on the first row, so Tab skips it
  expect((await moves.boundingBox()).width).toBeGreaterThan(80); // revealed while focused
  expect((await page.locator(':focus').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page)).toEqual(['Emma', 'Dune', 'Ulysses', 'Kim', 'Beloved']);
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Move Dune down'); // focus stays with the row
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page)).toEqual(['Emma', 'Ulysses', 'Dune', 'Kim', 'Beloved']);
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Move Dune up');
  await page.keyboard.press('Space');
  await expect.poll(() => shown(page)).toEqual(['Emma', 'Dune', 'Ulysses', 'Kim', 'Beloved']);
  expect(await dbOrder(page)).toEqual(['Emma', 'Dune', 'Ulysses', 'Kim', 'Beloved']);
  expect((await dbRows(page)).map((r) => r.pos)).toEqual([1, 2, 3, 4, 5]);
  await page.reload();
  await expect(page.locator('[data-reorder]')).toBeVisible();
  expect(await shown(page)).toEqual(['Emma', 'Dune', 'Ulysses', 'Kim', 'Beloved']);
  await expect(page.getByRole('group', { name: /^Reorder Dune/ })).toHaveCount(1);
  // a last row cannot move down; the last Move down is disabled
  await expect(row('Beloved').locator('.rmove[data-dir="1"]')).toBeDisabled();
});

test('a new row lands at the end of the order', async ({ page }) => {
  await setup(page);
  await handle(page, 'Dune').scrollIntoViewIfNeeded();
  await page.locator(`${FORM} input[name="title"]`).fill('Zorba');
  await page.locator(`${FORM} input[name="author"]`).fill('Kazantzakis');
  await page.locator(`${FORM} input[name="read_on"]`).fill('2026-12-04');
  await page.locator(`${FORM} input[name="took"]`).fill('45');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(() => shown(page)).toEqual([...TITLES, 'Zorba']);
  const rows = await dbRows(page);
  expect(rows[rows.length - 1]).toEqual({ title: 'Zorba', pos: 6 });
});

test('search filters the list and the stat while the box keeps focus and caret; clear resets', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const input = page.locator('.search-input');
  const stat = page.locator('.stat-value').first();
  await expect(stat).toHaveText('5');
  await expect(page.locator('.search-clear')).toBeHidden();
  expect((await input.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await input.click();
  await input.evaluate((el) => { el.dataset.same = 'yes'; });
  await page.keyboard.type('ULYS', { delay: 40 }); // case-insensitive, four characters
  await expect.poll(() => shown(page)).toEqual(['Ulysses']);
  await expect(stat).toHaveText('1');
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('data-same', 'yes'); // the box itself was never replaced
  expect(await input.evaluate((el) => [el.selectionStart, el.selectionEnd, el.value])).toEqual([4, 4, 'ULYS']);
  await expect(page.locator('.search-clear')).toBeVisible();
  // caret in the middle stays put while results update
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('E', { delay: 40 });
  await expect.poll(() => shown(page)).toEqual([]);
  await expect(page.locator('[data-reorder] .empty')).toHaveText('No matches.');
  await expect(stat).toHaveText('0');
  expect(await input.evaluate((el) => [document.activeElement === el, el.selectionStart, el.value])).toEqual([true, 3, 'ULEYS']);
  await page.keyboard.press('Backspace');
  await expect.poll(() => shown(page)).toEqual(['Ulysses']);
  // the author column is searched too; the text survives a re-render but not a restart
  await input.fill('kip');
  await expect.poll(() => shown(page)).toEqual(['Kim']);
  await page.locator(`${FORM} input[name="title"]`).fill('Kipps');
  await page.locator(`${FORM} input[name="author"]`).fill('Wells');
  await page.locator(`${FORM} input[name="read_on"]`).fill('2026-12-04');
  await page.locator(`${FORM} input[name="took"]`).fill('45');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(() => shown(page)).toEqual(['Kim', 'Kipps']);
  await expect(input).toHaveValue('kip');
  await page.locator('.search-clear').click();
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect.poll(() => shown(page)).toEqual([...TITLES, 'Kipps']);
  await expect(stat).toHaveText('6');
  await expect(page.locator('.search-clear')).toBeHidden();
  await input.fill('emma');
  await expect.poll(() => shown(page)).toEqual(['Emma']);
  await page.reload();
  await expect(page.locator('[data-reorder]')).toBeVisible();
  await expect(page.locator('.search-input')).toHaveValue('');
  expect((await shown(page)).length).toBe(6);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

const EXPECTED = ['Books', 'Sat 5 Dec · Dune · 30:00', 'Thu 3 Dec · Emma · 1:23:45', 'Mon 30 Nov · Ulysses · 10:00', 'Sun 29 Nov · Kim · 1:30', 'Sat 28 Nov · Beloved · 1:00:00'];

test('Share falls back to the clipboard when there is no share sheet, and toasts Copied', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await setup(page);
  const btn = page.getByRole('button', { name: 'Share Books as text' });
  expect((await btn.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await btn.click();
  await expect(page.locator('.toast')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(EXPECTED.join('\n'));
  // only the rows the list shows right now: a search narrows the text
  await page.locator('.search-input').fill('joyce');
  await expect.poll(() => shown(page)).toEqual(['Ulysses']);
  await btn.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Books\nMon 30 Nov · Ulysses · 10:00');
  // and in the new order
  await page.locator('.search-clear').click();
  await page.locator('.rrow', { hasText: 'Kim' }).locator('.rmove[data-dir="-1"]').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page)).toEqual(['Dune', 'Emma', 'Kim', 'Ulysses', 'Beloved']);
  await btn.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(['Books', EXPECTED[1], EXPECTED[2], EXPECTED[4], EXPECTED[3], EXPECTED[5]].join('\n'));
});

test('Share hands the text to navigator.share when it exists; closing the sheet does nothing; a failure copies instead', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    window.__shared = [];
    window.__mode = 'ok';
    navigator.share = (data) => {
      window.__shared.push(data);
      if (window.__mode === 'abort') return Promise.reject(new DOMException('closed', 'AbortError'));
      if (window.__mode === 'fail') return Promise.reject(new DOMException('no', 'NotAllowedError'));
      return Promise.resolve();
    };
  });
  await setup(page);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  await page.evaluate(() => navigator.clipboard.writeText('untouched'));
  const btn = page.getByRole('button', { name: 'Share Books as text' });
  await btn.click();
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  expect(await page.evaluate(() => window.__shared[0])).toEqual({ title: 'Books', text: EXPECTED.join('\n') });
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched');
  await page.evaluate(() => { window.__mode = 'abort'; });
  await btn.click();
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(2);
  await page.waitForTimeout(150);
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched');
  await page.evaluate(() => { window.__mode = 'fail'; });
  await btn.click();
  await expect(page.locator('.toast')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(EXPECTED.join('\n'));
});

// Screenshots for a visual check of the look (not part of the suite unless P2A_SHOTS names a folder).
test('screenshots', async ({ page }) => {
  test.skip(!process.env.P2A_SHOTS, 'set P2A_SHOTS to a folder to take them');
  await setup(page);
  const p = await centre(handle(page, 'Ulysses'));
  const first = await page.locator('.rrow', { hasText: 'Dune' }).boundingBox();
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, first.y - 4, { steps: 10 });
  await page.waitForTimeout(300);
  if (process.env.P2A_DEBUG) console.log(JSON.stringify(await page.locator('.rrow').evaluateAll((els) => els.map((e) => [e.textContent.trim().slice(0, 8), e.className, e.style.transform, Math.round(e.getBoundingClientRect().top)]))));
  await page.screenshot({ path: `${process.env.P2A_SHOTS}/p2a-reorder.png` });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.locator('.search-input').fill('e');
  await page.waitForTimeout(300);
  await page.locator('.rrow', { hasText: 'Emma' }).locator('.rmove[data-dir="1"]').focus();
  await page.screenshot({ path: `${process.env.P2A_SHOTS}/p2a-search.png` });
});
