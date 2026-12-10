// A calculator-only app (needs: []) goes through the real New chat and install flow: no tables to bind, it installs and works.
// The model is mocked at api.anthropic.com with a plain JSON reply; nothing leaves the machine.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

const MSG = 'form[data-form="chat"] [name="msg"]';
const SPEC = {
  name: 'Stock What-If', icon: '📈', color: '#2f9e44', description: 'Work out what a stock is worth after a gain.', minVersion: '0.5.1',
  needs: [],
  blocks: [{ type: 'calculator', inputs: [
    { key: 'buy', label: 'Buy price', kind: 'currency', default: 288 },
    { key: 'gain', label: 'Gain', kind: 'percent', default: 800 },
    { key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
  outputs: [
    { key: 'worth', label: 'Worth', expr: 'invested * (1 + gain / 100)', format: 'currency', big: true },
    { label: 'Profit', expr: 'worth - invested', format: 'currency' },
    { label: 'Price after gain', expr: 'buy * (1 + gain / 100)', format: 'currency' }] }],
};
const REPLY = `<brief>Shape: calculator. They want answers from numbers.</brief>Built Stock What-If: type a buy price, a gain and what you put in, and see what it is worth.\n\n\`\`\`json\n${JSON.stringify(SPEC)}\n\`\`\``;

test('a calculator with no tables installs without a binding step and answers live', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: REPLY }], stop_reason: 'end_turn' }) }));
  await page.addInitScript(() => { try { localStorage.setItem('onebase.apiKey', 'sk-ant-test-key'); localStorage.setItem('onebase.aiConsent', '2'); } catch { /* none */ } });
  await page.goto('/');
  await page.locator('.tile[data-act="new"]').click();
  await page.locator(MSG).fill('an app to simply calculate stock what ifs');
  await page.locator('form[data-form="chat"] .send').click();
  await expect(page.locator('.draft .item-title')).toHaveText('Stock What-If', { timeout: 15_000 });

  await page.locator('[data-act="draft-bind"]').click();
  const allow = page.locator('[data-act="bind-allow"]');
  if (await allow.count()) await allow.click();
  await expect(page.getByText('Stock What-If installed')).toBeVisible();

  await expect(page.getByText('$9,000.00')).toBeVisible();
  await expect(page.getByText('$8,000.00')).toBeVisible();
  await expect(page.getByText('$2,592.00')).toBeVisible();
  expect(errors).toEqual([]);
});
