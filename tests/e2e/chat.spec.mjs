// The one chat sheet (opened by the New interface tile, Edit with agent and the agent button): textarea composer, clear,
// copy, draft survival across renders, scripted sessions, and keeping the box above the keyboard.
// Desktop Chromium with a fine pointer: Enter sends, Shift+Enter is a newline.
import { test, expect } from '@playwright/test';

test.use({
  viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1,
  permissions: ['clipboard-read', 'clipboard-write'],
});

const MSG = 'form[data-form="chat"] [name="msg"]';
const PROMPT = 'Which bowling alley do I score best at?';

async function aboveKeyboard(page, scope, px) {
  await page.waitForTimeout(450); // let the sheet's slide-in finish
  await page.evaluate((v) => { window.__obKeyboardSim = true; document.documentElement.style.setProperty('--kb', v); }, `${px}px`);
  const bottom = await page.locator(`${scope} .composer-wrap`).evaluate((el) => el.getBoundingClientRect().bottom);
  const win = await page.evaluate(() => window.innerHeight);
  expect(win - bottom).toBeGreaterThanOrEqual(px - 1);
  await page.evaluate(() => { window.__obKeyboardSim = null; document.documentElement.style.removeProperty('--kb'); });
}

test('new interface chat: multi-line, clear, send, copy, draft survives a render, keyboard inset', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.locator('[data-act="new"]').first().click();

  const msg = page.locator(MSG);
  await expect(msg).toHaveJSProperty('tagName', 'TEXTAREA');
  const send = page.locator('form[data-form="chat"] .send');
  await expect(send).toBeDisabled();
  const h1 = (await msg.boundingBox()).height;
  await msg.click();
  await page.keyboard.type('first line');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('second line');
  await expect(msg).toHaveValue('first line\nsecond line');
  expect((await msg.boundingBox()).height).toBeGreaterThan(h1 + 10);
  await expect(send).toBeEnabled();

  // Clear empties the box in one tap and keeps focus.
  const clear = page.getByRole('button', { name: 'Clear message' });
  await clear.click();
  await expect(msg).toHaveValue('');
  await expect(clear).toBeHidden();
  await expect(msg).toBeFocused();
  await expect(send).toBeDisabled();

  // Draft survives a re-render (the app re-renders when the connection drops).
  await msg.fill('half written thought');
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('.sheet.agent-chat')).toBeVisible();
  await expect(msg).toHaveValue('half written thought');
  await expect(page.getByRole('button', { name: 'Clear message' })).toBeVisible();

  await aboveKeyboard(page, '.sheet.agent-chat', 300);

  // Enter sends; the scripted agent answers.
  await msg.fill(PROMPT);
  await msg.press('Enter');
  await expect(page.locator('.msg.me .bubble').last()).toHaveText(PROMPT);
  await expect(msg).toHaveValue('');
  const reply = page.locator('.msg.them .bubble').last();
  await expect(reply).toContainText('Alley Leaderboard', { timeout: 15_000 });
  const replyText = await reply.innerText();

  // Copy puts the full message on the clipboard and shows the toast.
  await page.locator('.msg.them').last().hover(); // Minimal chat: message actions show on hover (pointer), long-press or focus
  await page.locator('.msg.them').last().getByRole('button', { name: 'Copy message' }).click();
  await expect(page.locator('.toast')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(replyText.trim());

  // Edit puts the last user message back in the composer without deleting history.
  await page.locator('.msg.me').last().hover();
  await page.getByRole('button', { name: 'Edit message' }).click();
  await expect(msg).toHaveValue(PROMPT);
  await expect(page.locator('.msg.me')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('stop: Stop aborts a running scripted reply and leaves the message', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-act="new"]').first().click();
  const msg = page.locator(MSG);
  await msg.fill(PROMPT);
  await page.locator('form[data-form="chat"] .send').click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('.stopped')).toHaveText('Stopped.');
  await expect(page.locator('.msg.me .bubble')).toHaveText(PROMPT);
  await page.waitForTimeout(900);
  await expect(page.locator('.msg.them .bubble')).toHaveCount(1); // only the welcome message
  await expect(page.locator('form[data-form="chat"] .send')).toBeDisabled(); // empty box
});

test('agent sheet in an installed interface: textarea, scripted edit applies, keyboard inset', async ({ page }) => {
  await page.goto('/');
  await page.locator('.tile[data-id]', { hasText: 'Bowling Scorer' }).click();
  await page.locator('[data-act="drawer"]').click();
  await page.locator('[data-act="agent-open"]').click();
  const sheet = page.locator('.sheet.agent-chat');
  const msg = sheet.locator(MSG);
  await expect(msg).toHaveJSProperty('tagName', 'TEXTAREA');

  await aboveKeyboard(page, '.sheet.agent-chat', 300);
  // The header stays inside the window with the keyboard up.
  await page.evaluate(() => { window.__obKeyboardSim = true; document.documentElement.style.setProperty('--kb', '300px'); });
  expect((await sheet.locator('.agent-chat-head').boundingBox()).y).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => { window.__obKeyboardSim = null; document.documentElement.style.removeProperty('--kb'); });

  const chip = sheet.locator('.chip').first();
  const text = (await chip.innerText()).trim();
  await chip.click();
  await expect(sheet.locator('.msg.me .bubble').last()).toHaveText(text);
  await expect(sheet.locator('.msg.them .bubble').last()).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator('.status')).toHaveCount(0, { timeout: 15_000 });

  // Typing a free message still sends with Enter.
  await msg.fill('hello there');
  await msg.press('Enter');
  await expect(sheet.locator('.msg.me .bubble').last()).toHaveText('hello there');
  await expect(sheet.locator('.msg.them').last().getByRole('button', { name: 'Copy message' })).toBeAttached({ timeout: 15_000 });
  await sheet.locator('.msg.them').last().hover(); // shown on hover (minimal chat)
  await expect(sheet.locator('.msg.them').last().getByRole('button', { name: 'Copy message' })).toBeVisible();
});

test('starter ideas: cards on an empty New interface chat, a tap sends the scripted prompt, they vanish', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-act="new"]').first().click();
  const cards = page.locator('.starter');
  await expect(cards.first()).toBeVisible();
  await expect(cards.first()).toContainText('Workout log');
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  await cards.first().click(); // no key: scripted, sends at once
  await expect(page.locator('.msg.me .bubble')).toHaveText('Build me a workout tracker');
  await expect(page.locator('.msg.them .bubble').last()).toContainText('Training Log', { timeout: 15_000 });
  await expect(cards).toHaveCount(0);
});

test('starter ideas with a key: all six, a tap fills the composer without sending', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'); localStorage.setItem('onebase.aiConsent', '2'); });
  await page.goto('/');
  await page.locator('[data-act="new"]').first().click();
  await expect(page.locator('.starter')).toHaveCount(6);
  await page.locator('.starter', { hasText: 'Plant care' }).click();
  await expect(page.locator(MSG)).toHaveValue(/plants/);
  await expect(page.locator(MSG)).toBeFocused();
  await expect(page.locator('.msg.me')).toHaveCount(0);
});

test('progress line shows while the agent works and is not a message bubble', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-act="new"]').first().click();
  await page.locator(MSG).fill(PROMPT);
  await page.locator(MSG).press('Enter');
  await expect(page.locator('.status .label')).toHaveText('Thinking…');
  await expect(page.locator('.status')).toHaveCount(0, { timeout: 15_000 });
});

test('a scripted edit shows the what-changed card and its Undo restores the previous version', async ({ page }) => {
  await page.goto('/');
  await page.locator('.tile[data-id]', { hasText: 'Bowling Scorer' }).click();
  await page.locator('[data-act="drawer"]').click();
  await page.locator('[data-act="agent-open"]').click();
  const sheet = page.locator('.sheet.agent-chat');
  const versionCount = () => page.evaluate(async () => { const db = await import('/js/db.js'); return db.query('SELECT COUNT(*) AS n FROM _ob_versions WHERE iface = (SELECT id FROM _ob_interfaces WHERE json_extract(spec, \'$.name\') = \'Bowling Scorer\')')[0].n; });
  const before = await versionCount();
  await sheet.locator('.chip', { hasText: 'Add a chart by' }).click();
  const card = sheet.locator('.changes');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('What changed');
  await expect(card.locator('li').first()).toContainText('added a chart');
  expect(await versionCount()).toBe(before + 1);
  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(sheet.locator('.msg.them .bubble').last()).toContainText('Undid');
  expect(await versionCount()).toBe(before);
  // The card is no longer the active one: it shows its version instead of Undo.
  await expect(card.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(card).toContainText('Version 2');
});

test('a message with a brief shows the collapsed "How I thought about this" disclosure', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    const id = db.query('SELECT id FROM _ob_interfaces LIMIT 1')[0].id;
    const chat = [
      { role: 'user', text: 'Make it better' },
      { role: 'agent', text: 'Done.', brief: 'For someone who bowls weekly.\n<b>not html</b> & more', suggestions: ['Add a chart of scores', 'Show my best game'] },
    ];
    db.run('UPDATE _ob_interfaces SET chat = ? WHERE id = ?', [JSON.stringify(chat), id]);
    await db.whenSaved();
  });
  await page.reload();
  await page.locator('.tile[data-id]').first().click();
  await page.locator('[data-act="drawer"]').click();
  await page.locator('[data-act="agent-open"]').click();
  // Minimal chat: the thinking sits inside the collapsed summary line above the reply.
  const plan = page.locator('.sheet.agent-chat details.turn-sum').last();
  await expect(plan).not.toHaveAttribute('open', '');
  await expect(plan.locator('.plan-h')).toBeHidden();
  await plan.locator('summary').click();
  await expect(plan.locator('.plan-h')).toHaveText('How I thought about this');
  await expect(plan.locator('.plan-body')).toContainText('For someone who bowls weekly.');
  await expect(plan.locator('.plan-body')).toContainText('<b>not html</b> & more');
  // Its next-step suggestions are the chips above the input.
  await expect(page.locator('.sheet.agent-chat .chips .chip[data-next]')).toHaveText(['Add a chart of scores', 'Show my best game']);
  await expect(page.locator('.sheet.agent-chat .msg.them .bubble').last()).not.toContainText('brief');
});
