// The minimal agent chat (docs/unified-agent.md "Chat look"): the header (Agent, the location dropdown, Chats, Close; no
// "+"), the Chats panel, inline permission cards that shrink to one line, Ask first / Allow all, one summary line per
// turn, message actions on long-press or focus, the slim draft line, the compact build card, the one-line What changed,
// the suggestions row, the Detailed / Minimal setting and the sheet growing out of the agent button. The model and the
// free server are stubbed: nothing reaches the network.
import { test, expect } from '@playwright/test';
import { checkChatRequest } from '../../supabase/functions/_shared/chat.js';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const MSG = 'form[data-form="chat"] [name="msg"]';
const SEND = 'form[data-form="chat"] .send';
const SHOTS = process.env.CHAT_SHOTS && process.env.CHAT_SHOTS !== '1' ? process.env.CHAT_SHOTS : '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/unified-v2';

const GYM = {
  name: 'Money Log', icon: '💸', description: 'What I spend', minVersion: '0.7.0',
  needs: [{ slot: 'spend', access: 'delete', columns: [{ key: 'item', kind: 'text' }, { key: 'amount', kind: 'number' }] }],
  screens: [{ id: 'home', title: 'Spending', blocks: [{ type: 'list', slot: 'spend', title: 'Spending', cols: { title: 'item', value: 'amount' } }] }],
  tools: [
    { name: 'total', description: 'Total spent', op: 'aggregate', slot: 'spend', agg: 'sum', col: 'amount' },
    { name: 'add_entry', description: 'Add an entry', op: 'insert', slot: 'spend', params: { item: { kind: 'text' }, amount: { kind: 'number', min: 0, max: 100000 } } },
    { name: 'delete_item', description: 'Delete entries by item', op: 'delete', slot: 'spend', params: { item: { kind: 'text' } }, where: [{ col: 'item', op: 'eq', param: 'item' }] },
  ],
};
const calc = (name, mult) => ({
  name, icon: '📈', color: '#2f9e44', description: `Work out ${name}.`, minVersion: '0.5.1', needs: [],
  blocks: [{ type: 'calculator', inputs: [{ key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
    outputs: [{ label: 'Worth', expr: `invested * ${mult}`, format: 'currency', big: true }] }],
});
const STOCK = calc('Stock What-If', 2);
const fenced = (spec, pre = '<brief>Shape: calculator. Answers from numbers.</brief>Built it. Enter an amount to see what it would be worth.') => `${pre}\n\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;

const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
let seq = 0;
const use = (name, input = {}) => ({ content: [{ type: 'tool_use', id: `tu${++seq}`, name, input }], stop_reason: 'tool_use' });

// Stubs the chat (own key: api.anthropic.com; free: the free server) with `chat` replies in order, and the builder with
// `build(body)`. Every free chat request is also checked with the real server validator.
async function setup(page, { key = false, chat = [], build = () => fenced(STOCK), theme = null, rows = 3, reduced = false } = {}) {
  const seen = { chat: [], build: [], invalid: 0 };
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; localStorage.setItem('onebase.aiConsent', '2'); }, FREE);
  if (key) await page.addInitScript(() => localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'));
  if (theme) await page.addInitScript((t) => localStorage.setItem('onebase.theme', t), theme);
  if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  const reply = (route, r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: r.content, stop_reason: r.stop_reason, usage: { input_tokens: 10, output_tokens: 5 } }) });
  const next = () => chat[Math.min(seen.chat.length - 1, chat.length - 1)] || say('Okay.');
  await page.route(API, async (route) => {
    const body = route.request().postDataJSON();
    if (body.tools) { seen.chat.push({ body }); return reply(route, next()); }
    seen.build.push(body);
    return reply(route, { content: [{ type: 'text', text: build(body, seen.build.length) }], stop_reason: 'end_turn' });
  });
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    if (body.kind === 'chat') {
      try { checkChatRequest(body); } catch { seen.invalid++; }
      seen.chat.push({ body });
      return reply(route, next());
    }
    seen.build.push(body);
    return reply(route, { content: [{ type: 'text', text: build(body, seen.build.length) }], stop_reason: 'end_turn' });
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ spec, rows }) => {
    const db = await import('/js/db.js');
    db.batch((exec) => {
      exec('CREATE TABLE expense_spend (id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT, amount REAL)');
      for (let i = 1; i <= rows; i++) exec('INSERT INTO expense_spend (item, amount) VALUES (?, ?)', [i % 2 ? 'Lunch' : 'Coffee', i * 4]);
      const bindings = { spend: { table: 'expense_spend', access: 'delete', columns: { item: 'item', amount: 'amount' } } };
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iexp', JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, 'bowling']);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iexp', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { spec: GYM, rows });
  await page.reload();
  await expect(page.locator('.tile[data-id="iexp"]')).toBeVisible();
  return seen;
}
const sheet = (page) => page.locator('.sheet.agent-chat');
async function open(page) {
  await page.locator('.agent-fab').click();
  await expect(sheet(page)).toBeVisible();
  return sheet(page);
}
async function send(page, text) {
  await sheet(page).locator(MSG).fill(text);
  await sheet(page).locator(SEND).click();
}
const rowCount = (page) => page.evaluate(async () => (await import('/js/db.js')).rowCount('expense_spend'));
const lastReply = (page) => sheet(page).locator('.msg.them .bubble').last();

test('header: Agent, the location pill and Chats; no "+", no subtitle, no scene line, no top cards; the button hides', async ({ page }) => {
  await setup(page);
  const dlg = await open(page);
  const head = dlg.locator('.agent-chat-head');
  await expect(head.locator('h2')).toHaveText('Agent');
  await expect(head.locator('.loc-pill')).toHaveText('Home');
  await expect(head.getByRole('button', { name: 'Chats' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(dlg.locator('[data-act="agent-new"], [aria-label="New chat"]')).toHaveCount(0);
  await expect(dlg).not.toContainText('Your assistant for every interface');
  await expect(dlg.locator('.agent-scene, .agent-bar, [data-act="agent-always"], .agent-tools-btn')).toHaveCount(0);
  // The free privacy banner is now one grey line under the box, with the old text behind ⓘ.
  await expect(dlg.locator('.agent-foot')).toHaveText('Free · rows never leave your phone');
  await expect(dlg.locator('.privacy')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'About privacy' }).click();
  await expect(dlg.locator('.privacy')).toContainText('Free chat sees summaries only');
  // Empty state on Home: one line, and the suggestions row above the box.
  await expect(dlg.locator('.agent-empty')).toHaveText('Ask about your apps, or describe a new one.');
  await expect(dlg.locator('.composer-wrap .chips .chip')).toHaveCount(4);
  // Options row: Free (with the model note on tap), Ask first, ⋯; the old model line above the box is gone.
  await expect(dlg.locator('.agent-opts .model-pick')).toHaveText('Free');
  await dlg.locator('.agent-opts .model-pick').click();
  await expect(dlg.locator('.model-note')).toContainText('Sonnet builds new apps; Haiku makes changes');
  await expect(dlg.getByRole('switch', { name: 'Allow all without asking' })).toHaveText('Ask first');
  // The agent button is hidden while the sheet is open, so it can never cover Send.
  await expect(page.locator('.agent-fab')).toBeHidden();
});

test('the sheet grows out of the agent button, is usable at once, and folds back; reduced motion only fades', async ({ page }) => {
  await setup(page);
  await page.locator('.agent-fab').click();
  const clip = await page.evaluate(() => {
    const el = document.querySelector('.sheet.agent-chat');
    return el.getAnimations().some((a) => a.effect.getKeyframes().some((k) => k.clipPath && k.clipPath.startsWith('inset(')));
  });
  expect(clip).toBe(true);
  await expect(sheet(page)).not.toHaveClass(/\benter\b/); // no rise: it grows from the button
  // Usable straight away (well inside 150 ms): the close button takes the tap while the morph still runs.
  const t0 = Date.now();
  await sheet(page).locator('.agent-chat-close').click({ timeout: 1000 });
  expect(Date.now() - t0).toBeLessThan(1000);
  await expect(sheet(page)).toHaveCount(0);
  // Closing: a plain panel folds back into the button, then goes away.
  await expect(page.locator('.sheet-ghost')).toHaveCount(1);
  await expect(page.locator('.sheet-ghost')).toHaveCount(0, { timeout: 2000 });
  await expect(page.locator('.agent-fab')).toBeFocused();
  // The New interface tile keeps the normal rise.
  await page.locator('.tile[data-act="new"]').click();
  await expect(sheet(page)).toHaveClass(/\benter\b/);
});

test('reduced motion: no morph, a simple fade', async ({ page }) => {
  await setup(page, { reduced: true });
  await page.locator('.agent-fab').click();
  const anims = await page.evaluate(() => document.querySelector('.sheet.agent-chat').getAnimations().map((a) => (a.animationName || '') + JSON.stringify(a.effect.getKeyframes())));
  expect(anims.some((a) => /clipPath|clip-path/.test(a))).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sheet.agent-chat')).animationName)).toBe('fade');
});

test('inline permission: Allow collapses to one line and the action runs; Deny changes nothing', async ({ page }) => {
  await setup(page, { key: true, chat: [use('iexp__add_entry', { item: 'Lunch', amount: 12 }), say('Added a $12 lunch.'), use('iexp__delete_item', { item: 'Coffee' }), say('Okay, I left them.')] });
  const dlg = await open(page);
  await send(page, 'Add a $12 lunch for today');
  const card = dlg.locator('.consent-card');
  await expect(card.locator('.cc-title')).toHaveText('Add 1 entry to Money Log?');
  await expect(card.locator('.cc-detail')).toHaveText('item Lunch · amount 12');
  await expect(card.locator('.cc-actions .btn')).toHaveText(['Allow', 'Deny']);
  await expect(card.locator('[data-act="consent-allow"]')).toBeFocused();
  expect(await rowCount(page)).toBe(3);
  await card.locator('[data-act="consent-allow"]').click();
  await expect(lastReply(page)).toHaveText('Added a $12 lunch.');
  expect(await rowCount(page)).toBe(4);
  await expect(dlg.locator('.consent-card')).toHaveCount(0); // the card shrank
  // One summary line above the reply; the change keeps its own line with Undo.
  const sum = dlg.locator('.turn-sum').last();
  await expect(sum.locator('summary')).toHaveText('Changed 1 entry · Haiku');
  await expect(dlg.locator('.agent-action').last()).toContainText('Added a row to expense_spend');
  await expect(dlg.locator('.agent-action').last().getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(sum.locator('.cc-line')).toBeHidden();
  await sum.locator('summary').click();
  await expect(sum.locator('.cc-line')).toHaveText('Allowed · add 1 entry to Money Log');

  await send(page, 'Delete my coffees');
  const del = dlg.locator('.consent-card.danger');
  await expect(del.locator('.cc-title')).toHaveText('Delete 1 entry from Money Log?');
  await del.locator('[data-act="consent-deny"]').click();
  await expect(lastReply(page)).toHaveText('Okay, I left them.');
  expect(await rowCount(page)).toBe(4);
  await expect(dlg.locator('.turn-sum').last().locator('summary')).toHaveText('Denied 1 · Haiku');
  await dlg.locator('.turn-sum').last().locator('summary').click();
  await expect(dlg.locator('.turn-sum').last().locator('.cc-line')).toHaveText('Denied · delete 1 entry from Money Log');
});

test('Allow all: no card, everything runs (deletes too), every change has Undo; the mode is kept per chat and for new chats', async ({ page }) => {
  await setup(page, { key: true, chat: [use('iexp__add_entry', { item: 'Taxi', amount: 30 }), say('Added.'), use('iexp__delete_item', { item: 'Coffee' }), say('Deleted.'), say('Hi.')] });
  const dlg = await open(page);
  const perm = dlg.getByRole('switch', { name: 'Allow all without asking' });
  await expect(perm).toHaveAttribute('aria-checked', 'false');
  await perm.click();
  await expect(perm).toHaveAttribute('aria-checked', 'true');
  await expect(perm).toHaveText('Allow all');
  await expect(dlg.locator('.agent-foot')).toContainText('Allow all is on');
  await send(page, 'Add a $30 taxi');
  await expect(lastReply(page)).toHaveText('Added.');
  await expect(dlg.locator('.consent-card')).toHaveCount(0);
  expect(await rowCount(page)).toBe(4);
  await send(page, 'Delete my coffees');
  await expect(lastReply(page)).toHaveText('Deleted.');
  await expect(dlg.locator('.consent-card')).toHaveCount(0);
  expect(await rowCount(page)).toBe(3);
  // Undo both.
  await dlg.locator('.agent-action').last().getByRole('button', { name: 'Undo' }).click();
  expect(await rowCount(page)).toBe(4);
  await dlg.locator('.agent-action').first().getByRole('button', { name: 'Undo' }).click();
  expect(await rowCount(page)).toBe(3);
  // A new chat starts with the last mode used; the earlier chat keeps its own.
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await dlg.locator('[data-act="agent-chat-new"]').click();
  await expect(perm).toHaveAttribute('aria-checked', 'true');
  await perm.click();
  await expect(perm).toHaveAttribute('aria-checked', 'false');
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await dlg.locator('.chat-row', { hasText: 'Add a $30 taxi' }).click();
  await expect(perm).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('onebase.agentPerm'))).toBe('ask');
});

test('Chats: New chat keeps the old one; the panel lists it (and drafts) newest first and reopens it, also after a reload', async ({ page }) => {
  const seen = await setup(page, { chat: [say('You have 4 apps.'), say('Sure, a tip splitter is easy.')] });
  const dlg = await open(page);
  await send(page, 'What do I have?');
  await expect(lastReply(page)).toHaveText('You have 4 apps.');
  await dlg.getByRole('button', { name: 'Chats' }).click();
  const panel = dlg.locator('.agent-panel');
  await expect(panel.locator('.panel-head h3')).toHaveText('Chats');
  await expect(panel.locator('.chat-row').first()).toContainText('New chat');
  await expect(panel.locator('.chat-row[aria-current="true"]')).toContainText('What do I have?');
  await panel.locator('[data-act="agent-chat-new"]').click();
  await expect(dlg.locator('.msg')).toHaveCount(0);
  await send(page, 'Can you split tips?');
  await expect(lastReply(page)).toContainText('tip splitter');
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await expect(panel.locator('.chat-row[data-kind="question"] .item-title')).toHaveText(['Can you split tips?', 'What do I have?']);
  await panel.locator('.chat-row', { hasText: 'What do I have?' }).click();
  await expect(dlg.locator('.agent-panel')).toHaveCount(0);
  await expect(dlg.locator('.msg.me .bubble')).toHaveText(['What do I have?']);
  await expect(lastReply(page)).toHaveText('You have 4 apps.');
  // Back arrow returns to the chat.
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await panel.getByRole('button', { name: 'Back to the chat' }).click();
  await expect(dlg.locator('.agent-panel')).toHaveCount(0);
  // Kept on this device across a reload; the reopened chat keeps its history for the model.
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await open(page);
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await expect(panel.locator('.chat-row[data-kind="question"]')).toHaveCount(2);
  await panel.locator('.chat-row', { hasText: 'Can you split tips?' }).click();
  await send(page, 'and for 3 people?');
  await expect.poll(() => seen.chat.length).toBe(3);
  const msgs = seen.chat[2].body.messages;
  expect(msgs[0].content).toBe('Can you split tips?');
  expect(msgs.at(-1).content).toBe('and for 3 people?');
  expect(seen.invalid).toBe(0);
});

test('location dropdown: going into an app moves the app there and scopes the next message; Home goes back', async ({ page }) => {
  const seen = await setup(page, { chat: [say('Money Log has 3 entries.'), say('You have 4 apps.')] });
  const dlg = await open(page);
  const pill = dlg.locator('.loc-pill');
  await pill.click();
  const menu = dlg.locator('.loc-menu');
  await expect(menu.getByRole('menuitemradio', { name: 'Home' })).toHaveAttribute('aria-checked', 'true');
  const names = await menu.getByRole('menuitemradio').allInnerTexts();
  expect(names[0].trim()).toBe('Home');
  expect(names.at(-1).trim()).toBe('New app');
  expect(names.map((n) => n.replace(/^\S+\s+/, '').trim())).toContain('Money Log');
  await menu.getByRole('menuitemradio', { name: 'Money Log' }).click();
  await expect(pill).toHaveText('in Money Log');
  await expect(dlg.locator('.loc-menu')).toHaveCount(0);
  await expect(dlg).toBeVisible(); // the conversation stays open
  // Behind the sheet the app is open (as tapping its tile does).
  expect(await page.evaluate(() => !!document.querySelector('.iface-scroll'))).toBe(true);
  await expect(dlg.locator('.agent-empty')).toHaveText('Ask about Money Log or describe a change.');
  await send(page, 'How many entries?');
  await expect(lastReply(page)).toHaveText('Money Log has 3 entries.');
  expect(seen.chat[0].body.summary.find((s) => s.id === 'iexp').onScreen).toBe(true);
  // Suggestions are still there after a reply, fitted to the app.
  await expect(dlg.locator('.composer-wrap .chips .chip').first()).toBeVisible();
  await expect(dlg.locator('.composer-wrap .chips')).toContainText('Add a chart to Money Log');
  await pill.click();
  await dlg.locator('.loc-menu').getByRole('menuitemradio', { name: 'Home' }).click();
  await expect(pill).toHaveText('Home');
  await expect(dlg.locator('.scene-line')).toHaveText('Now on Home');
  expect(await page.evaluate(() => !!document.querySelector('.iface-scroll'))).toBe(false);
  await send(page, 'What do I have?');
  await expect(lastReply(page)).toHaveText('You have 4 apps.');
  expect(seen.chat[1].body.summary.every((s) => !s.onScreen)).toBe(true);
  await expect(dlg.locator('.composer-wrap .chips .chip').first()).toBeVisible();
});

test('suggestions on Home stay after a chip is sent and answered; an open-ended one fills the box', async ({ page }) => {
  await setup(page, { chat: [say('You have 4 apps.')] });
  const dlg = await open(page);
  await dlg.locator('.composer-wrap .chips .chip', { hasText: 'What do I have?' }).click();
  await expect(lastReply(page)).toHaveText('You have 4 apps.');
  await expect(dlg.locator('.composer-wrap .chips .chip').first()).toBeVisible();
  await dlg.locator('.composer-wrap .chips .chip', { hasText: 'Compare two apps…' }).click();
  await expect(dlg.locator(MSG)).toHaveValue('Does my ');
  await expect(dlg.locator(MSG)).toBeFocused();
});

test('build: summary line folds the plan; compact card; slim draft line with ⋯ (Preview, Keep refining, Discard)', async ({ page }) => {
  await setup(page, { chat: [use('onebase__build_interface', { request: 'a stock what-if calculator' })] });
  const dlg = await open(page);
  await send(page, 'An app to simply calculate stock what-ifs');
  const card = dlg.locator('.consent-card');
  await expect(card.locator('.cc-title')).toHaveText('Build a new app?');
  await expect(card.locator('.cc-detail')).toHaveText('“a stock what-if calculator”');
  await card.locator('[data-act="consent-allow"]').click();
  const build = dlg.locator('.build-msg').last();
  await expect(build.locator('.build-row .item-title')).toHaveText('Stock What-If', { timeout: 15_000 });
  await expect(build.locator('.build-row .item-sub')).toHaveText('1 screen · no tables');
  await expect(build.locator('.build-row [data-act="preview"]')).toHaveText('Preview ›');
  const sum = build.locator('.turn-sum');
  await expect(sum.locator('summary')).toHaveText('Planned · built · checked');
  await expect(sum.locator('.plan-body')).toBeHidden();
  await sum.locator('summary').click();
  await expect(sum.locator('.plan-h')).toHaveText('How I thought about this');
  await expect(sum.locator('.plan-body')).toContainText('Shape: calculator');
  // The slim pinned line.
  const pin = dlg.locator('.pin-draft');
  await expect(pin).toContainText('Stock What-If');
  await expect(pin.locator('.pin-sub')).toHaveText('· not saved');
  await expect(pin.locator('[data-act="draft-bind"]')).toHaveText('Save');
  await expect(pin.locator('[data-act="draft-discard"]')).toHaveCount(0);
  await pin.getByRole('button', { name: 'More for Stock What-If' }).click();
  await expect(pin.getByRole('menuitem')).toHaveText(['Preview', 'Keep refining', 'Discard']);
  await pin.getByRole('menuitem', { name: 'Preview' }).click();
  await expect(page.locator('.preview-full')).toBeVisible();
  await page.locator('[data-act="preview-close"]').click();
  await pin.getByRole('button', { name: 'More for Stock What-If' }).click();
  await pin.getByRole('menuitem', { name: 'Keep refining' }).click();
  await expect(dlg.locator('.loc-pill')).toHaveText('New app');
  await pin.getByRole('button', { name: 'More for Stock What-If' }).click();
  await expect(pin.getByRole('menuitem')).toHaveText(['Preview', 'Discard']);
  await pin.getByRole('menuitem', { name: 'Discard' }).click();
  await expect(pin).toContainText('Discard Stock What-If?');
  await pin.getByRole('button', { name: 'Keep it' }).click();
  await expect(pin).toContainText('· not saved');
});

test('edit: one line of What changed with Undo; the model note is the summary line; suggestions stay after it', async ({ page }) => {
  let target;
  await setup(page, { chat: [use('onebase__edit_interface', { interface: 'iexp', request: 'add a note field' }), say('Done.')], build: () => fenced(target, 'Added a note field.') });
  target = JSON.parse(JSON.stringify(GYM));
  target.screens[0].blocks.push({ type: 'note', text: 'Write a note for big spends.' });
  target.screens[0].title = 'Spend';
  const dlg = await open(page);
  await dlg.locator('.loc-pill').click();
  await dlg.locator('.loc-menu').getByRole('menuitemradio', { name: 'Money Log' }).click();
  await send(page, 'add a note field');
  await dlg.locator('.consent-card [data-act="consent-allow"]').click();
  const build = dlg.locator('.build-msg').last();
  await expect(build.locator('.changes')).toBeVisible({ timeout: 15_000 });
  await expect(build.locator('.turn-sum .turn-text')).toHaveText('Changed with Haiku');
  await expect(build.locator('.changes-d summary')).toContainText('(+1 more)');
  await expect(build.locator('.changes li')).toHaveCount(2);
  await expect(build.locator('.changes li').first()).toBeHidden();
  await build.locator('.changes-d summary').click();
  await expect(build.locator('.changes li').first()).toBeVisible();
  await expect(dlg.locator('.composer-wrap .chips .chip').first()).toBeVisible();
  await build.getByRole('button', { name: 'Undo' }).click();
  await expect(dlg.locator('.msg.them .bubble').last()).toContainText('Undid');
});

test('message actions are hidden until long-press (touch) or focus (keyboard)', async ({ page }) => {
  await setup(page, { chat: [say('You have 4 apps.')] });
  const dlg = await open(page);
  await send(page, 'What do I have?');
  await expect(lastReply(page)).toHaveText('You have 4 apps.');
  const me = dlg.locator('.msg.me').last();
  const acts = me.locator('.msg-actions');
  await expect(acts).toHaveCSS('opacity', '0');
  await expect(acts).toHaveCSS('pointer-events', 'none');
  // Long-press with a finger shows them.
  await me.locator('.bubble').dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
  await expect(me).toHaveClass(/show-actions/, { timeout: 2000 });
  await expect(acts).toHaveCSS('opacity', '1');
  await me.locator('.bubble').dispatchEvent('pointerup', { pointerType: 'touch' });
  await acts.getByRole('button', { name: 'Edit message' }).click();
  await expect(dlg.locator(MSG)).toHaveValue('What do I have?');
  // Keyboard: the buttons are in the tab order and show while focused.
  const copy = dlg.locator('.msg.them').last().getByRole('button', { name: 'Copy message' });
  await copy.focus();
  await expect(dlg.locator('.msg.them').last().locator('.msg-actions')).toHaveCSS('opacity', '1');
});

test('Agent details: Minimal shows "Worked for Ns", the reply and Undo; Detailed is the default', async ({ page }) => {
  await setup(page, { key: true, chat: [use('iexp__add_entry', { item: 'Tea', amount: 3 }), say('Added tea.')] });
  const dlg = await open(page);
  await dlg.getByRole('button', { name: 'Chat settings' }).click();
  const menu = dlg.locator('.opts-menu');
  await expect(menu.getByRole('menuitemradio', { name: /Detailed/ })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitemradio', { name: /Minimal/ }).click();
  expect(await page.evaluate(() => localStorage.getItem('onebase.agentDetail'))).toBe('minimal');
  await dlg.getByRole('switch', { name: 'Allow all without asking' }).click();
  await send(page, 'Add a $3 tea');
  await expect(lastReply(page)).toHaveText('Added tea.');
  const sum = dlg.locator('.turn-sum').last();
  await expect(sum.locator('summary')).toHaveText(/^Worked for \d+s$/);
  await expect(dlg.locator('.agent-action')).toBeHidden(); // inside the summary
  await expect(dlg.locator('.turn-row').last().getByRole('button', { name: 'Undo' })).toBeVisible();
  await dlg.locator('.turn-row').last().getByRole('button', { name: 'Undo' }).click();
  expect(await rowCount(page)).toBe(3);
  // Back to Detailed: the same turn shows what happened.
  await dlg.getByRole('button', { name: 'Chat settings' }).click();
  await dlg.locator('.opts-menu').getByRole('menuitemradio', { name: /Detailed/ }).click();
  await expect(dlg.locator('.turn-sum').last().locator('summary')).toHaveText('Changed 1 entry · Haiku');
  // Interface tools moved into the settings menu.
  await dlg.getByRole('button', { name: 'Chat settings' }).click();
  await dlg.locator('.opts-menu').getByRole('menuitem', { name: 'Interface tools' }).click();
  await expect(dlg.locator('.agent-panel h3')).toHaveText('Interface tools');
  await expect(dlg.locator('[data-act="agent-tool-switch"][data-id="iexp"]')).toHaveAttribute('aria-checked', 'true');
});

// Screenshots at 390x844 @2x, light and dark (look at them before shipping). Opt-in: CHAT_SHOTS=1 or a folder.
for (const theme of ['light', 'dark']) {
  test.describe(() => {
    test.use({ deviceScaleFactor: 2 });
    test(`screenshots (${theme})`, async ({ page }) => {
      test.skip(!process.env.CHAT_SHOTS, 'set CHAT_SHOTS to take them');
      test.setTimeout(120_000);
      const dir = SHOTS;
      const shot = (name) => page.screenshot({ path: `${dir}/${name}-${theme}.png` });
      let target;
      await setup(page, {
        theme,
        chat: [use('iexp__total'), say('You spent $24 in Money Log so far, about $8 an entry.'), use('onebase__build_interface', { request: 'a stock what-if calculator' }), use('onebase__edit_interface', { interface: 'iexp', request: 'add a note field' }), say('Done.')],
        build: (body, n) => (n === 1 ? fenced(STOCK) : fenced(target, 'Added a note field.')),
      });
      target = JSON.parse(JSON.stringify(GYM));
      target.screens[0].blocks.push({ type: 'note', text: 'Write a note for big spends.' });
      const dlg = await open(page);
      await page.waitForTimeout(450);
      await shot('1-empty-home');
      await send(page, 'How much did I spend?');
      await expect(dlg.locator('.consent-card')).toBeVisible();
      await shot('3-permission-card');
      await dlg.locator('[data-act="consent-allow"]').click();
      await expect(lastReply(page)).toContainText('You spent');
      await shot('2-question-summary');
      await dlg.locator('.turn-sum summary').last().click();
      await shot('4-permission-line');
      await dlg.locator('.turn-sum summary').last().click();
      await dlg.getByRole('switch', { name: 'Allow all without asking' }).click();
      await shot('5-allow-all');
      await send(page, 'An app to simply calculate stock what-ifs');
      await expect(dlg.locator('.build-row')).toBeVisible({ timeout: 15_000 });
      await shot('6-build-pin-card');
      await dlg.locator('.loc-pill').click();
      await shot('9-location-dropdown');
      await dlg.locator('.loc-menu').getByRole('menuitemradio', { name: 'Money Log' }).click();
      await send(page, 'add a note field');
      await expect(dlg.locator('.build-msg .changes')).toBeVisible({ timeout: 15_000 });
      await shot('7-edit-what-changed');
      await dlg.getByRole('button', { name: 'Chats' }).click();
      await shot('8-chats-panel');
    });
  });
}

test('a fresh Home chat shows the app idea cards; a tap starts a build; none inside an app', async ({ page }) => {
  const seen = await setup(page);
  const dlg = await open(page);
  // Free: the ideas that work without a key, under the one empty line.
  await expect(dlg.locator('.agent-empty')).toBeVisible();
  await expect(dlg.locator('.starter')).toHaveCount(2);
  await dlg.locator('.starter', { hasText: 'Workout log' }).click();
  await expect(dlg.locator('.loc-pill')).toHaveText('New app');
  await expect.poll(() => seen.build.length).toBe(1);
  await expect(dlg.locator('.starter')).toHaveCount(0);
  await expect(dlg.locator('.msg.me').first()).toContainText('Build me a workout tracker');
});

test('idea cards with a key: all six on Home, a tap fills the box in a build chat; inside an app there are none', async ({ page }) => {
  const seen = await setup(page, { key: true });
  let dlg = await open(page);
  await expect(dlg.locator('.starter')).toHaveCount(6);
  await dlg.locator('.starter', { hasText: 'Plant care' }).click();
  await expect(dlg.locator('.loc-pill')).toHaveText('New app');
  await expect(dlg.locator(MSG)).toHaveValue(/Keep track of my plants/);
  expect(seen.build.length + seen.chat.length).toBe(0);
  await dlg.getByRole('button', { name: 'Close' }).click();
  await page.locator('.tile[data-id="iexp"]').click();
  dlg = await open(page);
  await dlg.getByRole('button', { name: 'Chats' }).click();
  await dlg.getByRole('button', { name: /New chat/ }).click();
  await expect(dlg.locator('.loc-pill')).toHaveText('in Money Log');
  await expect(dlg.locator('.starter')).toHaveCount(0);
});
