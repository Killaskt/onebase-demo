// The two chat surfaces (New interface screen and the agent sheet): textarea composer, clear,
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
  await page.evaluate((v) => document.documentElement.style.setProperty('--kb', v), `${px}px`);
  const bottom = await page.locator(`${scope} .composer-wrap`).evaluate((el) => el.getBoundingClientRect().bottom);
  const win = await page.evaluate(() => window.innerHeight);
  expect(win - bottom).toBeGreaterThanOrEqual(px - 1);
  await page.evaluate(() => document.documentElement.style.removeProperty('--kb'));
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

  // Draft survives a re-render (open and close the API key sheet).
  await msg.fill('half written thought');
  await page.locator('[data-act="key"]').first().click();
  await expect(page.locator('.sheet')).toBeVisible();
  await page.locator('.scrim').click({ position: { x: 200, y: 100 } });
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(msg).toHaveValue('half written thought');
  await expect(page.getByRole('button', { name: 'Clear message' })).toBeVisible();

  await aboveKeyboard(page, '.screen', 300);

  // Enter sends; the scripted agent answers.
  await msg.fill(PROMPT);
  await msg.press('Enter');
  await expect(page.locator('.msg.me .bubble').last()).toHaveText(PROMPT);
  await expect(msg).toHaveValue('');
  const reply = page.locator('.msg.them .bubble').last();
  await expect(reply).toContainText('Alley Leaderboard', { timeout: 15_000 });
  const replyText = await reply.innerText();

  // Copy puts the full message on the clipboard and shows the toast.
  await page.locator('.msg.them').last().getByRole('button', { name: 'Copy message' }).click();
  await expect(page.locator('.toast')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(replyText.trim());

  // Edit puts the last user message back in the composer without deleting history.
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
  const sheet = page.locator('.sheet.tall');
  const msg = sheet.locator(MSG);
  await expect(msg).toHaveJSProperty('tagName', 'TEXTAREA');

  await aboveKeyboard(page, '.sheet.tall', 300);
  // The header stays inside the window with the keyboard up.
  await page.evaluate(() => document.documentElement.style.setProperty('--kb', '300px'));
  expect((await sheet.locator('.version-bar').boundingBox()).y).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => document.documentElement.style.removeProperty('--kb'));

  const chip = sheet.locator('.chip').first();
  const text = (await chip.innerText()).trim();
  await chip.click();
  await expect(sheet.locator('.msg.me .bubble').last()).toHaveText(text);
  await expect(sheet.locator('.msg.them .bubble').last()).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator('.msg.them .bubble').last()).not.toHaveClass(/typing/);

  // Typing a free message still sends with Enter.
  await msg.fill('hello there');
  await msg.press('Enter');
  await expect(sheet.locator('.msg.me .bubble').last()).toHaveText('hello there');
  await expect(sheet.locator('.msg.them').last().getByRole('button', { name: 'Copy message' })).toBeVisible({ timeout: 15_000 });
});
