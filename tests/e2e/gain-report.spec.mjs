// Regression for a user report (0.5.0 "Gain Calculator"): an optional choice field ignored its column default, so saved
// stocks had no status and the "Holding" stats read 0; money calcs lost the currency format; a status badge dimmed the
// card as if it were finished. The spec is the one from the report.
import { test, expect } from '@playwright/test';

const SPEC = {"icon":"📈","name":"Gain Calculator","color":"#2f9e44","needs":[{"slot":"stocks","label":"Stocks","access":"delete","columns":[{"key":"ticker","kind":"text","label":"Ticker"},{"key":"shares","kind":"number","label":"Shares","default":1},{"key":"buy_price","kind":"number","label":"Buy price","format":"currency"},{"key":"target_price","kind":"number","label":"Target price","format":"currency"},{"key":"status","kind":"choice","label":"Status","default":"Holding","options":["Holding","Watching","Sold"]},{"key":"added_at","kind":"datetime","label":"Added"},{"key":"notes","kind":"text","label":"Notes"}]}],"screens":[{"id":"home","title":"Gain Calculator","blocks":[{"slot":"stocks","type":"stats","items":[{"agg":"count","label":"Holdings"},{"agg":"sum","col":"shares","label":"Shares held"}],"where":[{"op":"eq","col":"status","value":"Holding"}]},{"to":"add","type":"button","label":"Add a stock","style":"primary"},{"slot":"stocks","sort":{"col":"added_at","dir":"desc"},"type":"collection","empty":"Add a stock to start calculating","limit":50,"template":{"type":"card","badge":"$row.status","title":"$row.ticker","value":{"a":"shares","b":"target_price","calc":"product","label":"value at target"},"children":[{"type":"line","title":{"a":"target_price","b":"buy_price","calc":"diff","label":"gain per share"}},{"type":"line","children":[{"col":"target_price","max":1000000,"min":0,"step":1,"type":"stepper","label":"target"},{"col":"shares","max":1000000,"min":0,"step":1,"type":"stepper","label":"shares"}]},{"op":"delete","type":"action","label":"Remove","style":"link","target":"row","confirm":true}],"subtitle":{"a":"shares","b":"buy_price","calc":"product","label":"cost"}}},{"to":"manage","type":"button","label":"Manage holdings","style":"link"}]},{"id":"add","title":"Add a stock","blocks":[{"slot":"stocks","then":"back","type":"form","title":"New holding","fields":[{"col":"ticker","label":"Ticker","suggest":true,"placeholder":"AAPL"},{"col":"shares","min":0,"step":1,"label":"Shares"},{"col":"buy_price","label":"Buy price","placeholder":"288"},{"col":"target_price","label":"Target price","placeholder":"2592"},{"col":"status","label":"Status","optional":true},{"col":"added_at","label":"Added"},{"col":"notes","label":"Notes","optional":true}],"submit":"Save"},{"text":"An 800% gain means 9 times the price: target = buy price × 9.","type":"note"}]},{"id":"manage","title":"Holdings","blocks":[{"col":"status","slot":"stocks","type":"filter"},{"cols":["ticker","notes"],"slot":"stocks","type":"search","placeholder":"Search tickers"},{"cols":{"title":"ticker","value":"target_price","subtitle":"status"},"edit":true,"rule":true,"slot":"stocks","sort":{"col":"added_at","dir":"desc"},"type":"list","limit":50,"title":"All stocks"}]}],"minVersion":"0.5.0","description":"See cost, value at target and gain per share for stocks you own."};

test('the reported Gain Calculator: default status, money calcs and a plain status tag', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async (SPEC) => {
    const db = await import('/js/db.js');
    db.createTable('stocks', SPEC.needs[0].columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igain', JSON.stringify(SPEC), JSON.stringify({ stocks: { table: 'stocks', access: 'delete', columns: Object.fromEntries(SPEC.needs[0].columns.map((c) => [c.key, c.key])) } }), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['igain', JSON.stringify(SPEC), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, SPEC);
  await page.reload();
  await page.locator('.tile[data-id="igain"]').click();
  await page.getByRole('button', { name: 'Add a stock' }).click();
  await expect(page.locator('input[type="hidden"][name="status"]')).toHaveValue('Holding');
  const fill = (label, v) => page.locator('.field', { hasText: label }).locator('input').first().fill(v);
  await fill('Ticker', 'NVDA'); await fill('Shares', '10'); await fill('Buy price', '288'); await fill('Target price', '2592');
  await page.getByRole('button', { name: 'Save' }).click();

  const card = page.locator('article.tcard', { hasText: 'NVDA' });
  await expect(card).toBeVisible();
  await expect(page.locator('.stat', { hasText: 'Holdings' })).toContainText('1');
  await expect(card).toContainText('$2,880.00');
  await expect(card).toContainText('$25,920.00');
  await expect(card).toContainText('$2,304.00');
  await expect(card.locator('.tbadge')).toHaveClass(/tag/);
  await expect(card).not.toHaveClass(/has-badge/);
  expect(errors).toEqual([]);
});
