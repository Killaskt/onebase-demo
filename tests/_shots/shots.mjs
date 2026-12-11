// Not part of the test run: node tests/_shots/shots.mjs <port> <outdir>
import { chromium } from '@playwright/test';
import { SHOW, installShowcase } from '../e2e/helpers-toolkit.mjs';
const [port, out] = [process.argv[2], process.argv[3]];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
for (const scheme of ['light', 'dark']) for (const sc of SHOW()) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: Number(process.env.SHOT_W || 412), height: Number(process.env.SHOT_H || 915) }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: `http://127.0.0.1:${port}/` });
  const page = await ctx.newPage();
  await page.goto('/'); await page.locator('.tile[data-id]').first().waitFor();
  await installShowcase(page, sc); await page.reload();
  await page.locator(`.tile[data-id="${sc.id}"]`).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${sc.id}-${scheme}.png`, fullPage: true });
  if (sc.id === 'tk-journal') {
    await page.getByRole('button', { name: 'New entry' }).click(); await page.waitForTimeout(400);
    await page.locator('[data-tags-input]').fill('work, '); await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/${sc.id}-form-${scheme}.png`, fullPage: true });
  }
  if (sc.id === 'tk-garden') {
    await page.getByRole('button', { name: 'Add a plant' }).click(); await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${sc.id}-sheet-${scheme}.png`, fullPage: false });
  }
  await ctx.close();
}
await browser.close();
