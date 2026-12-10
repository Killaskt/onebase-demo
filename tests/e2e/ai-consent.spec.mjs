// The one-time AI disclosure (0.7.3), with the free server and Anthropic both mocked (no network, no spend).
// A fresh device is asked before the first AI call; "Not now" sends nothing and falls back to the scripted replies;
// "Continue" lets the request through and the question is not asked again; Settings can take the OK back.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const MSG = 'form[data-form="chat"] [name="msg"]';
const SPEC = {
  name: 'Stock What-If', icon: '📈', color: '#2f9e44', description: 'Work out what a stock is worth.', minVersion: '0.5.1',
  needs: [],
  blocks: [{ type: 'calculator', inputs: [{ key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
    outputs: [{ label: 'Worth', expr: 'invested * 2', format: 'currency', big: true }] }],
};
const BUILD = `<brief>Shape: calculator.</brief>Built Stock What-If.\n\n\`\`\`json\n${JSON.stringify(SPEC)}\n\`\`\``;

// Mocks both destinations and records every request that reaches them.
async function mocks(page, { text = BUILD } = {}) {
  const seen = { free: [], api: [] };
  await page.route(FREE, (route) => {
    seen.free.push(route.request().postData());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) });
  });
  await page.route(API, (route) => {
    seen.api.push(route.request().postData());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: 'Mock reply from Claude.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) });
  });
  return seen;
}
const dialog = (page) => page.getByRole('dialog', { name: 'Before you use AI' });

test('free building: asks first on a fresh device; Not now sends nothing; Continue sends, and it asks only once', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  const seen = await mocks(page);
  await page.goto('/');
  await page.locator('.tile[data-act="new"]').click();

  // First AI action: the dialog, with the copy, the right semantics, and focus inside it.
  await page.locator('.starter', { hasText: 'Workout log' }).click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  await expect(dlg).toBeFocused();
  await expect(dlg).toContainText("Anthropic's Claude");
  await expect(dlg).toContainText("OneBase doesn't store your prompts on its server");
  await expect(dlg).toContainText('straight from your device to Anthropic');
  await expect(dlg.getByRole('button', { name: 'Continue' })).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Not now' })).toBeVisible();
  expect(seen.free).toHaveLength(0);

  // Escape is Not now: nothing is sent, and the scripted reply answers.
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.msg.them .bubble').last()).toContainText('Training Log', { timeout: 15_000 });
  expect(seen.free).toHaveLength(0);
  expect(seen.api).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('onebase.aiConsent'))).toBeNull();

  // Declining does not stick: the next attempt asks again. Continue lets the request through.
  await page.locator(MSG).fill('an app to simply calculate stock what ifs');
  await page.locator('form[data-form="chat"] .send').click();
  await expect(dlg).toBeVisible();
  expect(seen.free).toHaveLength(0);
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.draft .item-title')).toHaveText('Stock What-If', { timeout: 15_000 });
  // The scripted Training Log is already the draft, so this message is an edit of it: Haiku first, and because the
  // calculator replaces everything in the draft the guard sends it once to Sonnet (see js/edit-guard.js).
  expect(seen.free).toHaveLength(2);
  expect(seen.free.map((b) => JSON.parse(b).model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
  expect(seen.api).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('onebase.aiConsent'))).toBe('2');

  // A second AI action goes straight through.
  await page.locator(MSG).fill('make the worth three times');
  await page.locator('form[data-form="chat"] .send').click();
  await expect(page.locator('.msg.them .bubble').last()).toBeVisible();
  await expect.poll(() => seen.free.length).toBe(3); // one more request: Haiku's edit of the calculator is fine, no retry
  await expect(dlg).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('own key: chat asks first; Not now sends nothing to Anthropic; Continue goes straight to Anthropic', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'));
  const seen = await mocks(page);
  await page.goto('/');
  await page.locator('.agent-fab').click();
  const chat = page.locator('.sheet.agent-chat');
  const box = chat.locator('form[data-chat="agent"] textarea');
  await box.fill('Which interfaces do I have?');
  await chat.locator('form[data-chat="agent"] .send').click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Not now' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(chat).toBeVisible(); // back in the chat
  await expect(chat.locator('.msg.them .bubble').last()).toContainText('Scripted');
  expect(seen.api).toHaveLength(0);

  await chat.locator('form[data-chat="agent"] textarea').fill('Which interfaces do I have?');
  await chat.locator('form[data-chat="agent"] .send').click();
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect(chat.locator('.msg.them .bubble').last()).toContainText('Mock reply from Claude.', { timeout: 15_000 });
  expect(seen.api).toHaveLength(1);
  expect(seen.free).toHaveLength(0);

  await chat.locator('form[data-chat="agent"] textarea').fill('And again?');
  await chat.locator('form[data-chat="agent"] .send').click();
  await expect.poll(() => seen.api.length).toBe(2);
  await expect(dlg).toHaveCount(0);
});

test('free chat: asks before the first summary goes to the server', async ({ page }) => {
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  const seen = await mocks(page, { text: 'You have no interfaces yet.' });
  await page.goto('/');
  await page.locator('.agent-fab').click();
  const chat = page.locator('.sheet.agent-chat');
  await chat.locator('form[data-chat="agent"] textarea').fill('What can you do?');
  await chat.locator('form[data-chat="agent"] .send').click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Not now' }).click();
  expect(seen.free).toHaveLength(0);
  await chat.locator('form[data-chat="agent"] textarea').fill('What can you do?');
  await chat.locator('form[data-chat="agent"] .send').click();
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect(chat.locator('.msg.them .bubble').last()).toContainText('You have no interfaces yet.', { timeout: 15_000 });
  expect(seen.free).toHaveLength(1);
  expect(seen.api).toHaveLength(0);
});

test('settings: the AI data sharing row shows On/Off, turning it off asks again, turning it on shows the copy', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'); localStorage.setItem('onebase.aiConsent', '2'); });
  const seen = await mocks(page);
  await page.goto('/');
  await page.locator('[data-act="key"]').first().click();
  const row = page.getByRole('switch', { name: /AI data sharing: On/ });
  await expect(row).toHaveAttribute('aria-checked', 'true');
  await row.click();
  await expect(page.getByRole('switch', { name: /AI data sharing: Off/ })).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => localStorage.getItem('onebase.aiConsent'))).toBeNull();
  await page.locator('.sheet [data-act="key-save"]').click();

  // The next AI use asks again.
  await page.locator('.agent-fab').click();
  const chat = page.locator('.sheet.agent-chat');
  await chat.locator('form[data-chat="agent"] textarea').fill('Hello');
  await chat.locator('form[data-chat="agent"] .send').click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Not now' }).click();
  expect(seen.api).toHaveLength(0);

  // Turning it back on from Settings shows the same copy, and Continue turns it on.
  await chat.locator('[data-act="close-sheet"]').first().click();
  await page.locator('[data-act="key"]').first().click();
  await page.getByRole('switch', { name: /AI data sharing: Off/ }).click();
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('switch', { name: /AI data sharing: On/ })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('onebase.aiConsent'))).toBe('2');
});

test('an older consent version is asked again; Reduce Motion drops the sheet animation; Tab stays inside the dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'); localStorage.setItem('onebase.aiConsent', '0'); });
  const seen = await mocks(page);
  await page.goto('/');
  await page.locator('.tile[data-act="new"]').click();
  await page.locator(MSG).fill('an app to simply calculate stock what ifs');
  await page.locator('form[data-form="chat"] .send').click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  expect(await dlg.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await page.keyboard.press('Tab');
  await expect(dlg.getByRole('button', { name: 'Not now' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dlg.getByRole('button', { name: 'Continue' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dlg.getByRole('button', { name: 'Not now' })).toBeFocused();
  expect(seen.api).toHaveLength(0);
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => seen.api.length).toBe(1);
});
