// Calculator block (0.5.1) at 390 px: defaults, live recompute with focus kept, values kept across navigation, save into a list, reset.
import { test, expect } from '@playwright/test';

const COLS = [
  { key: 'buy_price', kind: 'number', format: 'currency' }, { key: 'gain_pct', kind: 'number' },
  { key: 'worth', kind: 'number', format: 'currency' }, { key: 'at', kind: 'datetime', optional: true },
];
const CALC = {
  type: 'calculator', title: 'What if',
  inputs: [
    { key: 'buy', label: 'Buy price', kind: 'currency', default: 288 },
    { key: 'gain', label: 'Gain', kind: 'percent', default: 800 },
    { key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
  outputs: [
    { key: 'target', label: 'Price after gain', expr: 'buy * (1 + gain / 100)', format: 'currency' },
    { key: 'worth', label: 'Worth', expr: 'invested * (1 + gain / 100)', format: 'currency', big: true },
    { label: 'Profit', expr: 'worth - invested', format: 'currency' },
    { label: 'Shares', expr: 'invested / buy', format: 'number' }],
  save: { slot: 'scenarios', label: 'Save scenario', cols: { buy: 'buy_price', gain: 'gain_pct', worth: 'worth' } },
};
const SPEC = {
  name: 'Stock what-ifs', icon: '📈', color: '#2b8a3e', description: 'Calculator', minVersion: '0.5.1',
  needs: [{ slot: 'scenarios', label: 'Scenarios', access: 'write', columns: COLS }],
  screens: [
    { id: 'home', title: 'What if', blocks: [
      CALC,
      { type: 'list', slot: 'scenarios', title: 'Saved', limit: 20, cols: { title: 'worth', subtitle: 'gain_pct' } },
      { type: 'button', label: 'Other page', to: 'other', style: 'secondary' },
    ] },
    { id: 'other', title: 'Other', blocks: [{ type: 'note', text: 'Elsewhere' }] },
  ],
};
// A richer one for the screenshot: stepper, slider, whole, a note and a negative profit.
const SHOT_SPEC = JSON.parse(JSON.stringify(SPEC));
SHOT_SPEC.screens[0].blocks[0] = {
  ...CALC,
  inputs: [...CALC.inputs, { key: 'years', label: 'Years held', kind: 'whole', default: 5, control: 'stepper', min: 0, max: 40 }, { key: 'fee', label: 'Fee', kind: 'percent', default: 1.5, control: 'slider', min: 0, max: 5, step: 0.5 }],
  outputs: [...CALC.outputs.slice(0, 2).map((o) => (o.key === 'worth' ? { ...o, note: 'before fees' } : o)), { label: 'After fee', expr: 'worth * (1 - fee / 100)', format: 'currency' }, { label: 'Per year', expr: 'round((worth - invested) / years, 2)', format: 'currency' }],
};

const IID = 'icalc1';
async function setup(page, spec = SPEC) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ spec, IID }) => {
    try { localStorage.removeItem(`onebase.calc.${IID}`); } catch { /* ignore */ }
    const db = await import('/js/db.js');
    db.createTable('scenarios', spec.needs[0].columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [IID, JSON.stringify(spec), JSON.stringify({ scenarios: { table: 'scenarios', access: 'write', columns: Object.fromEntries(spec.needs[0].columns.map((c) => [c.key, c.key])) } }), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [IID, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { spec, IID });
  await page.reload();
  await page.locator(`.tile[data-id="${IID}"]`).click();
  await expect(page.locator('.calc')).toBeVisible();
}
const results = (page) => page.locator('[data-calc-out="home.0"]');
const field = (page, label) => page.getByLabel(label, { exact: true });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const dbq = (page, sql) => page.evaluate(async (sql) => { const db = await import('/js/db.js'); await db.whenSaved(); return db.query(sql); }, sql);

test('defaults compute: price after gain, worth, profit and shares', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const r = results(page);
  await expect(r).toContainText('Price after gain');
  await expect(r).toContainText('$2,592.00');
  await expect(r.locator('.calc-big-val')).toHaveText('$9,000.00');
  await expect(r).toContainText('$8,000.00');
  await expect(r).toContainText('3.47');
  await expect(r).toHaveAttribute('aria-live', 'polite');
  await expect(field(page, 'Buy price')).toHaveValue('288');
  await expect(field(page, 'Gain')).toHaveAttribute('inputmode', 'decimal');
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('typing recomputes live and the field keeps focus and caret', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const gain = field(page, 'Gain');
  await gain.click();
  await gain.fill('');
  await expect(results(page).locator('.calc-big-val')).toHaveText('—');
  await page.keyboard.type('100');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
  await expect(results(page)).toContainText('$1,000.00'); // profit
  await expect(gain).toBeFocused();
  await page.keyboard.press('Backspace'); // 10 -> worth 1,100
  await expect(results(page).locator('.calc-big-val')).toHaveText('$1,100.00');
  await expect(gain).toBeFocused();
  await expect(gain).toHaveValue('10');
  // same DOM node the whole time (no render)
  await page.evaluate(() => { document.querySelector('[data-key="gain"]').dataset.mark = 'same'; });
  await page.keyboard.type('0');
  await expect(gain).toHaveAttribute('data-mark', 'same');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
  // a division by zero shows a dash for that line only
  await field(page, 'Buy price').fill('0');
  await expect(results(page).locator('.calc-line', { hasText: 'Shares' })).toContainText('—');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
  expect(errors).toEqual([]);
});

test('values survive leaving the screen and coming back, and a reload', async ({ page }) => {
  await setup(page);
  await field(page, 'Gain').fill('100');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
  await page.getByRole('button', { name: 'Other page' }).click();
  await expect(page.getByText('Elsewhere')).toBeVisible();
  await page.locator('.nav-back').click();
  await expect(field(page, 'Gain')).toHaveValue('100');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
  await page.reload();
  if (await page.locator(`.tile[data-id="${IID}"]`).count()) await page.locator(`.tile[data-id="${IID}"]`).click();
  await expect(field(page, 'Gain')).toHaveValue('100');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,000.00');
});

test('Save scenario inserts one row that shows in the list; Reset restores the defaults', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await field(page, 'Gain').fill('100');
  await page.getByRole('button', { name: 'Save scenario' }).click();
  await expect(page.locator('.toast')).toContainText('Saved to scenarios');
  const rows = await dbq(page, 'SELECT buy_price, gain_pct, worth, at FROM scenarios');
  expect(rows).toEqual([{ buy_price: 288, gain_pct: 100, worth: 2000, at: null }]);
  await expect(page.locator('[data-bref="home.1"]')).toContainText('2,000');
  await expect(field(page, 'Gain')).toHaveValue('100'); // values stay after saving
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(field(page, 'Gain')).toHaveValue('800');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$9,000.00');
  await page.getByRole('button', { name: 'Save scenario' }).click();
  await expect.poll(async () => (await dbq(page, 'SELECT COUNT(*) AS n FROM scenarios'))[0].n).toBe(2);
  // a blank value refuses to save
  await field(page, 'Gain').fill('');
  await page.getByRole('button', { name: 'Save scenario' }).click();
  await expect(page.locator('.toast')).toContainText('Gain has no value yet');
  expect((await dbq(page, 'SELECT COUNT(*) AS n FROM scenarios'))[0].n).toBe(2);
  expect(errors).toEqual([]);
});

test('screenshot at 390 px (SHOT_DIR)', async ({ page }) => {
  test.skip(!process.env.SHOT_DIR, 'set SHOT_DIR to write a screenshot');
  await setup(page, SHOT_SPEC);
  await field(page, 'Gain').fill('150');
  await expect(results(page).locator('.calc-big-val')).toHaveText('$2,500.00');
  await expect(page.locator('.calc-step')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', { name: '+' }).first().isVisible().catch(() => {});
  await page.locator('.calc').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOT_DIR}/calc.png`, scale: 'css' });
});
