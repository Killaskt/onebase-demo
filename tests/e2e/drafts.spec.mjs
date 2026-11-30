// Saved New interface chats: leaving, reloading and reopening lose nothing (scripted agent, no key).
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

const MSG = 'form[data-form="chat"] [name="msg"]';
const PROMPT = 'Which bowling alley do I score best at?';
const SHOTS = '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad';

async function startChat(page, text = PROMPT) {
  await page.locator('button.btn.primary[data-act="new"]').click();
  await page.locator(MSG).fill(text);
  await page.locator('form[data-form="chat"] .send').click();
  await expect(page.locator('.msg.me .bubble').last()).toHaveText(text);
}

test('a chat survives leaving, install, reload and delete', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await expect(page.locator('.recent')).toHaveCount(0);

  // An empty chat leaves nothing behind.
  await page.locator('button.btn.primary[data-act="new"]').click();
  await page.locator('[data-act="back"]').click();
  await expect(page.locator('.recent')).toHaveCount(0);

  await startChat(page);
  await expect(page.locator('.draft .item-title')).toHaveText('Alley Leaderboard', { timeout: 15_000 });
  await page.locator('[data-act="back"]').click();

  const recent = page.locator('.recent');
  await expect(recent.locator('.row.item .item-title').first()).toHaveText('Alley Leaderboard');
  await expect(recent.locator('.item-sub').first()).toContainText('App ready to install');
  await page.screenshot({ path: `${SHOTS}/dr-home.png` });

  // Reopen: messages and the install button are back.
  await recent.locator('[data-act="draft-open"]').first().click();
  await expect(page.locator('.msg.me .bubble').last()).toHaveText(PROMPT);
  await expect(page.locator('.draft [data-act="draft-bind"]')).toBeVisible();
  await expect(page.locator(MSG)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/dr-chat.png` });

  // Reload inside the chat: it is restored.
  await page.reload();
  await expect(page.locator('.msg.me .bubble').last()).toHaveText(PROMPT);
  await expect(page.locator('.draft [data-act="draft-bind"]')).toBeVisible();

  // Install from the draft; it opens, and the chat keeps an installed mark.
  await page.locator('[data-act="draft-bind"]').click();
  await page.locator('[data-act="bind-allow"]').click();
  await expect(page.getByText('Alley Leaderboard installed')).toBeVisible();
  expect(await page.evaluate(async () => (await import('/js/db.js')).whenSaved())).toBe(true);
  await page.evaluate(() => localStorage.removeItem('onebase.ui')); // start from Home, not the resumed interface
  await page.reload();
  await expect(page.locator('.recent .item-sub').first()).toContainText('Installed as Alley Leaderboard');
  await page.locator('.recent [data-act="draft-open"]').first().click();
  await expect(page.locator('.draft [data-act="draft-bind"]')).toHaveCount(0);
  await expect(page.locator('.draft [data-act="open"]')).toHaveText('Open Alley Leaderboard');
  await page.locator('.draft [data-act="open"]').click();
  await expect(page.locator('.navbar, .iface-head, .iface-scroll').first()).toBeVisible();
  await expect(page.locator('.msg.me')).toHaveCount(0);

  // A second chat, then See all and delete.
  await page.evaluate(() => localStorage.removeItem('onebase.ui'));
  await page.reload();
  await startChat(page, 'Build me a workout tracker');
  await expect(page.locator('.draft')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-act="back"]').click();
  await expect(page.locator('.recent .row.item')).toHaveCount(3); // two chats + See all
  await page.locator('[data-act="drafts-all"]').click();
  await expect(page.locator('.sheet .row.item.split')).toHaveCount(2);
  await page.waitForTimeout(450); // let the sheet's slide-in finish
  await page.screenshot({ path: `${SHOTS}/dr-all.png` });
  await page.locator('.sheet [data-act="draft-del"]').first().click();
  await page.locator('.sheet [data-act="draft-del-yes"]').click();
  await expect(page.locator('.sheet .row.item.split')).toHaveCount(1);
  await page.locator('.sheet [data-act="draft-del"]').click();
  await page.locator('.sheet [data-act="draft-del-no"]').click();
  await expect(page.locator('.sheet .row.item.split')).toHaveCount(1);
  await page.locator('.sheet [data-act="draft-del"]').click();
  await page.locator('.sheet [data-act="draft-del-yes"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.recent')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('leaving while a reply is pending still saves the reply', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await startChat(page);
  await page.locator('[data-act="back"]').click(); // the scripted agent takes ~650 ms
  await expect(page.locator('.recent .item-sub').first()).toContainText('App ready to install', { timeout: 15_000 });
  await page.locator('.recent [data-act="draft-open"]').first().click();
  await expect(page.locator('.draft [data-act="draft-bind"]')).toBeVisible();
});
