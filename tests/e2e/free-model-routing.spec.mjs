// Free model routing, with the free server mocked (no network, no spend; nothing reaches a real model or the feedback inbox).
// New apps are built with Sonnet; edits to an existing app start on Haiku and are redone once on Sonnet when the answer
// fails the guard (js/edit-guard.js). The Free button's note and the summary line above the reply say which model did the work.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const MSG = 'form[data-form="chat"] [name="msg"]';
const PICKER = 'Free: Sonnet builds new apps; Haiku makes changes (Sonnet re-checks if one looks off). Add your key to pick any model.';
const NEW_SPEC = {
  name: 'Stock What-If', icon: '📈', color: '#2f9e44', description: 'Work out what a stock is worth.', minVersion: '0.5.1',
  needs: [],
  blocks: [{ type: 'calculator', inputs: [{ key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
    outputs: [{ label: 'Worth', expr: 'invested * 2', format: 'currency', big: true }] }],
};
const fenced = (spec, pre) => `${pre}\n\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;

// Records every request; `answer(body, n)` returns { text, delay? } for it.
async function mocks(page, answer) {
  const seen = { free: [], api: [] };
  await page.route(API, (route) => { seen.api.push(route.request().url()); return route.abort(); });
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    seen.free.push(body);
    const { text, delay = 0 } = answer(body, seen.free.length);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) });
  });
  return seen;
}

async function start(page) {
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; localStorage.setItem('onebase.aiConsent', '2'); }, FREE);
}
async function openEditChat(page) {
  await page.goto('/');
  await page.locator('.tile[data-id]', { hasText: 'Bowling Log' }).click();
  await page.locator('[data-act="drawer"]').click();
  await page.locator('[data-act="agent-open"]').click();
  const sheet = page.locator('.sheet.agent-chat');
  await expect(sheet).toBeVisible();
  return sheet;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

async function sendEdit(sheet, text) {
  await sheet.locator(MSG).fill(text);
  await sheet.locator('form[data-form="chat"] .send').click();
}

// The installed Bowling Log's spec, found by name.
const bowling = async (page, wait = true) => {
  if (wait) await expect(page.locator('.tile[data-id]', { hasText: 'Bowling Log' })).toBeVisible();
  return page.evaluate(async () => {
  const db = await import('/js/db.js');
  const row = db.query('SELECT spec FROM _ob_interfaces').map((r) => JSON.parse(r.spec)).find((s) => s.name === 'Bowling Log');
  return row;
  });
};

test('free edit: Haiku answers well, it is applied, one request on Haiku, the card says Made with Haiku', async ({ page }) => {
  await start(page);
  await page.goto('/');
  const base = await bowling(page);
  const good = clone(base);
  good.screens[0].blocks.push({ type: 'note', text: 'Tip: log a game right after you finish it.' });
  const seen = await mocks(page, () => ({ text: fenced(good, 'Added a tip.') }));
  const sheet = await openEditChat(page);
  await expect(sheet.locator('.model-pick')).toHaveText('Free');
  await sheet.locator('.model-pick').click(); // Minimal chat: the explanation shows on tap
  await expect(sheet.locator('.model-note')).toHaveText(PICKER);
  await sendEdit(sheet, 'Add a tip about logging games');
  const card = sheet.locator('.changes');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator('.turn-sum .turn-text').last()).toHaveText('Changed with Haiku'); // the model note moved to the summary line
  expect(seen.free).toHaveLength(1);
  expect(seen.free[0].kind).toBe('edit');
  expect(seen.free[0].model).toBe('claude-haiku-5-5');
  expect(seen.api).toEqual([]);
  await expect(card.locator('.changes-head')).toContainText('What changed');
});

test('free edit that drops a block: redone once on Sonnet, its result is applied, the card says so', async ({ page }) => {
  await start(page);
  await page.goto('/');
  const base = await bowling(page);
  const bad = clone(base);
  bad.screens[0].blocks = bad.screens[0].blocks.filter((b) => b.type !== 'list'); // loses the recent games list nobody asked to lose
  const good = clone(base);
  good.screens[0].blocks.push({ type: 'note', text: 'Tip: log a game right after you finish it.' });
  const seen = await mocks(page, (body) => (body.model === 'claude-haiku-5-5'
    ? { text: fenced(bad, 'Added a tip.') }
    : { text: fenced(good, 'Added a tip, kept your list.'), delay: 1200 }));
  const sheet = await openEditChat(page);
  await sendEdit(sheet, 'Add a tip about logging games');
  await expect(sheet.locator('.status .label')).toHaveText('Double-checking this change…', { timeout: 10_000 });
  const card = sheet.locator('.changes');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator('.turn-sum .turn-text').last()).toHaveText('Redone with Sonnet after a check');
  expect(seen.free.map((b) => b.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
  expect(seen.free[1].kind).toBe('edit');
  expect(seen.free[1].messages).toEqual(seen.free[0].messages);
  // The applied spec is Sonnet's: it still has the list.
  const now = await bowling(page, false);
  expect(now.screens[0].blocks.some((b) => b.type === 'list')).toBe(true);
  expect(now.screens[0].blocks.some((b) => b.type === 'note')).toBe(true);
  expect(seen.api).toEqual([]);
});

test('a new app is built with Sonnet', async ({ page }) => {
  await start(page);
  const seen = await mocks(page, () => ({ text: `<brief>Shape: calculator.</brief>Built Stock What-If.\n\n\`\`\`json\n${JSON.stringify(NEW_SPEC)}\n\`\`\`` }));
  await page.goto('/');
  await page.locator('.tile[data-act="new"]').click();
  await page.locator('.model-pick').click();
  await expect(page.locator('.model-note')).toHaveText(PICKER);
  await page.locator(MSG).fill('an app to simply calculate stock what ifs');
  await page.locator('form[data-form="chat"] .send').click();
  await expect(page.locator('.draft .item-title')).toHaveText('Stock What-If', { timeout: 15_000 });
  expect(seen.free).toHaveLength(1);
  expect(seen.free[0].kind).toBe('new');
  expect(seen.free[0].model).toBe('claude-sonnet-5-5');
});

test('the free picker line names Sonnet for building and Haiku for changes; with a key it is a model menu', async ({ page }) => {
  await start(page);
  await page.goto('/');
  await page.locator('.tile[data-act="new"]').click();
  await page.locator('.model-pick').click();
  const line = page.locator('.model-note');
  await expect(line).toContainText('Sonnet builds new apps');
  await expect(line).toContainText('Haiku makes changes');
  await expect(line).toContainText('Sonnet re-checks');
  await expect(line).toContainText('Add your key to pick any model');
  await page.evaluate(() => localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'));
  await page.reload();
  await page.locator('.tile[data-act="new"]').click();
  await expect(page.locator('select[data-change="model"]')).toBeVisible();
});
