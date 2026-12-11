// One agent, aware of where you are (docs/unified-agent.md): the agent button, the New interface tile and Edit with agent all
// open the same chat sheet. The free server is stubbed (nothing reaches a real model, the real feedback inbox, or the
// network); every chat request the app sends is also checked with the real server validator.
import { test, expect } from '@playwright/test';
import { checkChatRequest } from '../../supabase/functions/_shared/chat.js';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const MSG = 'form[data-form="chat"] [name="msg"]';
const SEND = 'form[data-form="chat"] .send';
const SHOTS = '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/unified';

const calc = (name, mult) => ({
  name, icon: '📈', color: '#2f9e44', description: `Work out ${name}.`, minVersion: '0.5.1', needs: [],
  blocks: [{ type: 'calculator', inputs: [{ key: 'invested', label: 'Amount invested', kind: 'currency', default: 1000 }],
    outputs: [{ label: 'Worth', expr: `invested * ${mult}`, format: 'currency', big: true }] }],
});
const STOCK = calc('Stock What-If', 2);
const TIPS = calc('Tip Split', 3);
const fenced = (spec, pre = '<brief>Shape: calculator. Answers from numbers.</brief>Built it.') => `${pre}\n\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;
const clone = (o) => JSON.parse(JSON.stringify(o));

const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
let seq = 0;
const use = (name, input = {}) => ({ content: [{ type: 'tool_use', id: `tu${++seq}`, name, input }], stop_reason: 'tool_use' });

// The stubbed free server: chat requests (kind 'chat') take the next reply of `chat`; builder requests (new, edit) are
// answered by `build(body)`. Everything is recorded.
async function stub(page, { chat = [], build = () => fenced(STOCK), delay = 0 } = {}) {
  const seen = { chat: [], build: [], api: [] };
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; localStorage.setItem('onebase.aiConsent', '2'); }, FREE);
  await page.route(API, (route) => { seen.api.push(route.request().url()); return route.abort(); });
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    if (body.kind === 'chat') {
      let valid = true;
      try { checkChatRequest(body); } catch { valid = false; }
      seen.chat.push({ body, valid });
      const r = chat[Math.min(seen.chat.length - 1, chat.length - 1)] || say('Okay.');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: r.content, stop_reason: r.stop_reason, usage: { input_tokens: 10, output_tokens: 5 } }) });
    }
    seen.build.push(body);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: build(body, seen.build.length) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) });
  });
  return seen;
}

const sheet = (page) => page.locator('.sheet.agent-chat');
async function say_(page, text) {
  await sheet(page).locator(MSG).fill(text);
  await sheet(page).locator(SEND).click();
}
const bowling = (page) => page.evaluate(async () => {
  const db = await import('/js/db.js');
  const r = db.query('SELECT id, spec FROM _ob_interfaces').map((x) => ({ id: x.id, spec: JSON.parse(x.spec) })).find((x) => x.spec.name === 'Bowling Log');
  return r;
});

test('(a) the New interface tile opens the shared chat in build mode; a build gives the build card; Save installs the app', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await stub(page, { delay: 700 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.locator('.tile[data-act="new"]').click();

  // The one chat sheet, in build mode: the starter ideas, the model line, no separate screen.
  await expect(sheet(page)).toBeVisible();
  await expect(page.locator('.navbar')).toHaveCount(0);
  await expect(sheet(page).locator('.loc-pill')).toHaveText('New app'); // Minimal chat: the location pill replaces the scene sentence
  await expect(sheet(page).locator('.starter')).toHaveCount(2); // free: the ideas that work without a key
  await sheet(page).locator('.model-pick').click(); // the Free button explains the models on tap
  await expect(sheet(page).locator('.model-note')).toContainText('Sonnet builds new apps');
  await sheet(page).locator('.model-pick').click();
  await page.screenshot({ path: `${SHOTS}/a-build-mode.png` });

  await say_(page, 'an app to simply calculate stock what ifs');
  // Live progress while the builder works, in the chat.
  await expect(sheet(page).locator('.status .label')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/a-progress.png` });

  // The build card: the reply, the plan (collapsed), the preview card of the app; the draft is pinned with Save and Discard.
  const card = sheet(page).locator('.build-msg').last();
  await expect(card.locator('.draft .item-title')).toHaveText('Stock What-If', { timeout: 15_000 });
  // The thinking is folded into the one summary line above the reply (minimal chat).
  const sum = card.locator('details.turn-sum');
  await expect(sum).not.toHaveAttribute('open', '');
  await sum.locator('summary').click();
  await expect(sum.locator('.plan-h')).toHaveText('How I thought about this');
  await sum.locator('summary').click();
  const pin = sheet(page).locator('.pin-draft');
  await expect(pin).toContainText('Stock What-If');
  await expect(pin.locator('[data-act="draft-bind"]')).toHaveText('Save');
  await expect(pin.getByRole('button', { name: 'More for Stock What-If' })).toBeVisible(); // Discard sits in the ⋯ menu
  await page.screenshot({ path: `${SHOTS}/a-build-card.png` });

  // The builder got the request and nothing else; new apps are built with Sonnet.
  expect(seen.chat).toHaveLength(0);
  expect(seen.build).toHaveLength(1);
  expect(seen.build[0].kind).toBe('new');
  expect(seen.build[0].model).toBe('claude-sonnet-5-5');
  expect(seen.build[0].messages).toHaveLength(1);

  // Preview opens full screen over everything, with nothing of the person's data in it, and Back returns to the chat.
  await card.locator('[data-act="preview"]').click();
  const pv = page.locator('.preview-full');
  await expect(pv).toBeVisible();
  await expect(pv).toContainText('Worth');
  const box = await pv.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(389);
  expect(box.height).toBeGreaterThanOrEqual(843);
  await page.screenshot({ path: `${SHOTS}/a-preview.png` });
  await pv.locator('[data-act="preview-close"]').click();
  await expect(pv).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  expect(await page.evaluate(async () => (await import('/js/db.js')).query("SELECT name FROM sqlite_master WHERE name LIKE '\\_ob\\_pv\\_%' ESCAPE '\\'").length)).toBe(0);

  // Save installs the app (a calculator has no tables to bind) and opens it.
  await pin.locator('[data-act="draft-bind"]').click();
  const allow = page.locator('[data-act="bind-allow"]');
  if (await allow.count()) await allow.click();
  await expect(page.getByText('Stock What-If installed')).toBeVisible();
  await expect(page.getByText('$2,000.00')).toBeVisible();
  expect(await page.evaluate(async () => (await import('/js/db.js')).query('SELECT spec FROM _ob_interfaces').map((r) => JSON.parse(r.spec).name))).toContain('Stock What-If');
  await page.locator('.agent-fab').click();
  await expect(sheet(page).locator('.pin-draft')).toHaveCount(0); // saved: nothing pinned
  expect(errors).toEqual([]);
});

test('(b) inside an app, "add a mood field" edits that app through the shared chat; Edit with agent is the same chat scoped to the app', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let target = null;
  const seen = await stub(page, { chat: [], build: (body) => fenced(target, 'Added a mood note.') });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]', { hasText: 'Bowling Log' })).toBeVisible();
  const base = await bowling(page);
  target = clone(base.spec);
  target.screens[0].blocks.push({ type: 'note', text: 'Mood: write how you felt after each game.' });
  // The chat model decides this is a change to the app on screen and hands it over.
  seen.chat.length = 0;
  const chatReplies = [use('onebase__edit_interface', { interface: base.id, request: 'add a mood field' }), say('Done.')];
  await page.unroute(FREE);
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    if (body.kind === 'chat') {
      let valid = true;
      try { checkChatRequest(body); } catch { valid = false; }
      seen.chat.push({ body, valid });
      const r = chatReplies[Math.min(seen.chat.length - 1, chatReplies.length - 1)];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: r.content, stop_reason: r.stop_reason, usage: { input_tokens: 10, output_tokens: 5 } }) });
    }
    seen.build.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: fenced(target, 'Added a mood note.') }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) });
  });

  await page.locator('.tile[data-id]', { hasText: 'Bowling Log' }).click();
  await page.locator('.agent-fab').click();
  await expect(sheet(page).locator('.loc-pill')).toHaveText('in Bowling Log');
  await say_(page, 'add a mood field');
  const consent = sheet(page).locator('.consent-card');
  await expect(consent.locator('.cc-title')).toHaveText('Change Bowling Log?');
  await expect(consent.locator('.cc-detail')).toHaveText('“add a mood field”');
  await expect(consent).toContainText('Sonnet makes the change');
  await consent.locator('[data-act="consent-allow"]').click();

  // The change is made in this chat: a build card with what changed, Undo and the model note. The chat stays open.
  const card = sheet(page).locator('.build-msg').last();
  await expect(card.locator('.changes')).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('.turn-sum .turn-text')).toHaveText('Changed with Sonnet'); // the model note is on the summary line
  await expect(card.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/b-edit-card.png` });
  const now = await bowling(page);
  expect(now.spec.screens[0].blocks.some((b) => b.type === 'note' && /Mood/.test(b.text))).toBe(true);

  // The chat knew where the person was; the builder got the request and nothing else of the chat.
  expect(seen.chat[0].valid).toBe(true);
  expect(seen.chat[0].body.summary.find((s) => s.id === base.id).onScreen).toBe(true);
  expect(seen.chat[0].body.model).toBe('claude-haiku-5-5');
  expect(seen.build).toHaveLength(1);
  expect(seen.build[0].kind).toBe('edit');
  expect(seen.build[0].model).toBe('claude-sonnet-5-5');
  expect(seen.build[0].messages).toHaveLength(1);
  expect(seen.build[0].messages[0].content).toContain('add a mood field');
  expect(seen.build[0].messages[0].content).not.toContain('Done.');

  // Undo brings the app back.
  await card.getByRole('button', { name: 'Undo' }).click();
  const undone = await bowling(page);
  expect(undone.spec.screens[0].blocks.some((b) => b.type === 'note' && /Mood/.test(b.text))).toBe(false);

  // Edit with agent: the same sheet, scoped to the app. Every message is a change request, with no chat model in between.
  await sheet(page).locator('[data-act="close-sheet"]').click();
  await page.locator('[data-act="drawer"]').click();
  await page.locator('[data-act="agent-open"]').click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('.loc-pill')).toHaveText('Editing Bowling Log');
  await expect(sheet(page).locator('.pin-draft')).toHaveCount(0);
  const chatRequests = seen.chat.length;
  await say_(page, 'add a mood field again');
  await expect(sheet(page).locator('.build-msg .changes').last()).toBeVisible({ timeout: 15_000 });
  expect(seen.chat).toHaveLength(chatRequests);
  expect(seen.build).toHaveLength(2);
  expect(seen.api).toEqual([]);
  expect(errors).toEqual([]);
});

test('(c) the agent button on Home answers a question without building anything', async ({ page }) => {
  const seen = await stub(page, { chat: [say('You have 3 interfaces, and Bowling Log has 12 rows.')] });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.locator('.agent-fab').click();
  await expect(sheet(page).locator('.loc-pill')).toHaveText('Home');
  await expect(sheet(page).locator('.agent-empty')).toHaveText('Ask about your apps, or describe a new one.');
  await expect(sheet(page).locator('select[data-change="model"]')).toHaveCount(0); // chat is Haiku; no model menu, only the Free note
  await expect(sheet(page).locator('.model-pick')).toHaveText('Free');
  await say_(page, 'What do I have?');
  await expect(sheet(page).locator('.msg.them .bubble').last()).toContainText('You have 3 interfaces');
  expect(seen.chat).toHaveLength(1);
  expect(seen.chat[0].valid).toBe(true);
  expect(seen.chat[0].body.model).toBe('claude-haiku-5-5');
  expect(seen.chat[0].body.summary.every((s) => !s.onScreen)).toBe(true); // on Home nothing is on screen
  expect(seen.build).toEqual([]);
  await expect(sheet(page).locator('.build-msg')).toHaveCount(0);
  await expect(sheet(page).locator('.pin-draft')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/c-question.png` });
});

test('(d) an unsaved draft stays pinned after asking a question and after a reload; a second build asks: save first or replace', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await stub(page, {
    chat: [say('There are 4 interfaces on this device.'), use('onebase__build_interface', { request: 'a tip splitter' }), say('Okay, I left it.'), use('onebase__build_interface', { request: 'a tip splitter' })],
    build: (body, n) => (n === 1 ? fenced(STOCK) : fenced(TIPS)),
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.locator('.tile[data-act="new"]').click();
  await say_(page, 'an app to simply calculate stock what ifs');
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If', { timeout: 15_000 });

  // Close the chat: the agent button shows there is a draft. Open it as a plain agent chat: the draft is still pinned.
  await sheet(page).locator('[data-act="close-sheet"]').click();
  await expect(page.locator('.agent-fab')).toHaveAttribute('data-draft', '1');
  await page.locator('.agent-fab').click();
  await expect(sheet(page).locator('.loc-pill')).toHaveText('Home');
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If');
  // A question is answered by chat; the draft stays where it is and the builder is not touched.
  await say_(page, 'How many interfaces do I have?');
  await expect(sheet(page).locator('.msg.them .bubble').last()).toContainText('4 interfaces');
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If');
  expect(seen.build).toHaveLength(1);
  await page.screenshot({ path: `${SHOTS}/d-pinned-after-question.png` });

  // A reload restores the pinned draft.
  expect(await page.evaluate(async () => (await import('/js/db.js')).whenSaved())).toBe(true);
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await expect(page.locator('.agent-fab')).toHaveAttribute('data-draft', '1');
  await page.locator('.agent-fab').click();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If');
  await expect(sheet(page).locator('.pin-draft [data-act="draft-bind"]')).toBeVisible();

  // A second build request while the draft is unsaved asks. Cancel keeps everything as it was.
  await say_(page, 'build me a tip splitter');
  const ask = sheet(page).locator('.consent-card').last();
  await expect(ask.locator('.cc-title')).toHaveText('Unsaved draft: Stock What-If');
  await expect(ask.locator('[data-act="consent-choice"]')).toHaveText(['Save it first', 'Replace it', 'Cancel']);
  await page.screenshot({ path: `${SHOTS}/d-save-or-replace.png` });
  await ask.locator('[data-choice="cancel"]').click();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If');
  expect(seen.build).toHaveLength(1);

  // Replace: the new app becomes the pinned draft; the old one stays in Recent chats (nothing is deleted).
  await say_(page, 'build me a tip splitter');
  const ask2 = sheet(page).locator('.consent-card').last();
  await ask2.locator('[data-choice="replace"]').click();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Tip Split', { timeout: 15_000 });
  expect(seen.build).toHaveLength(2);
  expect(seen.build[1].kind).toBe('new');
  expect(seen.build[1].messages).toHaveLength(1); // the request alone, not the chat
  await sheet(page).locator('[data-act="close-sheet"]').click();
  await expect(page.locator('.recent')).toContainText('Stock What-If');

  // Discard asks first, then removes the draft (and only the draft).
  await page.locator('.agent-fab').click();
  const discard = async () => { // in the pinned line's ⋯ menu (minimal chat)
    await sheet(page).getByRole('button', { name: 'More for Tip Split' }).click();
    await sheet(page).locator('.pin-menu [data-act="draft-discard"]').click();
  };
  await discard();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Discard Tip Split?');
  await sheet(page).locator('[data-act="draft-discard-no"]').click();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Tip Split');
  await discard();
  await sheet(page).locator('[data-act="draft-discard-yes"]').click();
  await expect(sheet(page).locator('.pin-draft')).toHaveCount(0);
  expect(await page.evaluate(async () => (await import('/js/db.js')).query('SELECT COUNT(*) AS n FROM _ob_interfaces')[0].n)).toBe(3);
  expect(errors).toEqual([]);
});

test('(d2) "Save it first" installs the pinned draft, then builds the new request', async ({ page }) => {
  const seen = await stub(page, {
    chat: [use('onebase__build_interface', { request: 'a tip splitter' })],
    build: (body, n) => (n === 1 ? fenced(STOCK) : fenced(TIPS)),
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.locator('.tile[data-act="new"]').click();
  await say_(page, 'an app to simply calculate stock what ifs');
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If', { timeout: 15_000 });
  await sheet(page).locator('.loc-pill').click(); // leave build mode from the location menu (minimal chat; was the "Ask anything" link)
  await sheet(page).locator('.loc-menu [data-to="home"]').click();
  await expect(sheet(page).locator('.loc-pill')).toHaveText('Home');
  await say_(page, 'build me a tip splitter');
  await sheet(page).locator('.consent-card').last().locator('[data-choice="save"]').click();
  const allow = page.locator('[data-act="bind-allow"]');
  if (await allow.count()) await allow.click();
  // The first app is saved; the chat comes back and builds the second one, which is now the pinned draft.
  await expect(sheet(page).locator('.pin-draft')).toContainText('Tip Split', { timeout: 15_000 });
  expect(await page.evaluate(async () => (await import('/js/db.js')).query('SELECT spec FROM _ob_interfaces').map((r) => JSON.parse(r.spec).name))).toContain('Stock What-If');
  expect(seen.build).toHaveLength(2);
});

test('(e) free path: the chat hands a build to the builder and runs a compare; every request is accepted by the server validator', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const SLEEP = {
    name: 'Sleep', icon: '😴', description: 'Hours slept', minVersion: '0.7.0',
    needs: [{ slot: 'nights', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'hours', kind: 'number' }, { key: 'note', kind: 'text' }] }],
    screens: [{ id: 'home', title: 'Nights', blocks: [{ type: 'list', slot: 'nights', title: 'Nights', cols: { title: 'day', value: 'hours' } }] }],
  };
  const GYM = {
    name: 'Gym', icon: '🏋️', description: 'Lifting volume', minVersion: '0.7.0',
    needs: [{ slot: 'sessions', access: 'write', columns: [{ key: 'at', kind: 'datetime' }, { key: 'volume', kind: 'number' }, { key: 'note', kind: 'text' }] }],
    screens: [{ id: 'home', title: 'Sessions', blocks: [{ type: 'list', slot: 'sessions', title: 'Sessions', cols: { title: 'at', value: 'volume' } }] }],
  };
  const PLAN = {
    a: { interface: 'isleep', slot: 'nights', date: 'day', value: 'hours', agg: 'avg' },
    b: { interface: 'igym', slot: 'sessions', date: 'at', value: 'volume', agg: 'sum' },
    bucket: 'day', lag: 0, range_days: 30,
  };
  const seen = await stub(page, {
    chat: [use('onebase__compare', PLAN), say('Yes: more sleep goes with more lifting (12 days is little data).'), use('onebase__build_interface', { request: 'a stock what-if calculator' })],
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ SLEEP, GYM }) => {
    const db = await import('/js/db.js');
    const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    db.batch((exec) => {
      exec('CREATE TABLE sleep_nights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, hours REAL, note TEXT)');
      exec('CREATE TABLE gym_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, at DATETIME, volume REAL, note TEXT)');
      [6, 7, 8, 5, 9, 6, 7, 8, 7.5, 6.5, 8.5, 5.5].forEach((h, i) => {
        exec('INSERT INTO sleep_nights (day, hours, note) VALUES (?, ?, ?)', [ago(12 - i), h, 'ZQX-SLEEP-NOTE']);
        exec('INSERT INTO gym_sessions (at, volume, note) VALUES (?, ?, ?)', [`${ago(12 - i)}T07:30`, Math.round(h * 100), 'ZQX-GYM-NOTE']);
      });
      const bind = (slot, table, cols) => JSON.stringify({ [slot]: { table, access: 'write', columns: Object.fromEntries(cols.map((c) => [c, c])) } });
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['isleep', JSON.stringify(SLEEP), bind('nights', 'sleep_nights', ['day', 'hours', 'note']), '[]', 90, null]);
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym', JSON.stringify(GYM), bind('sessions', 'gym_sessions', ['at', 'volume', 'note']), '[]', 91, null]);
    });
    await db.whenSaved();
  }, { SLEEP, GYM });
  await page.reload();
  await expect(page.locator('.tile[data-id="igym"]')).toBeVisible();

  await page.locator('.agent-fab').click();
  await say_(page, 'Do I lift more on days I slept well?');
  const card = sheet(page).locator('.consent-card').last();
  await expect(card.locator('.cc-title')).toHaveText('Compare Sleep with Gym?');
  await expect(card.locator('.cc-detail')).toContainText('by day');
  await card.locator('[data-act="consent-allow"]').click();
  await expect(sheet(page).locator('.msg.them .bubble').last()).toContainText('more sleep goes with more lifting');
  // Rows stay off on the free tier: the request had the flattened compare tool, and only aggregates came back.
  const tools = seen.chat[0].body.tools.map((t) => t.name);
  expect(tools).toEqual(expect.arrayContaining(['onebase__compare', 'onebase__build_interface', 'onebase__edit_interface']));
  expect(tools.some((t) => /recent|add_|delete_/.test(t))).toBe(false);
  const result = JSON.parse(seen.chat[1].body.messages.at(-1).content[0].content);
  expect(result.ok).toBe(true);
  expect(result.pairs).toBe(12);
  expect(result.strength).toBe('strong');
  expect(JSON.stringify(seen.chat.map((c) => c.body))).not.toMatch(/ZQX-(SLEEP|GYM)-NOTE/);

  // The same chat hands a build to the builder (free server, Sonnet), confirmed first.
  await say_(page, 'build me a stock what-if calculator');
  const ask = sheet(page).locator('.consent-card').last();
  await expect(ask.locator('.cc-title')).toHaveText('Build a new app?');
  await expect(ask).toContainText('free AI');
  await ask.locator('[data-act="consent-allow"]').click();
  await expect(sheet(page).locator('.pin-draft')).toContainText('Stock What-If', { timeout: 15_000 });
  expect(seen.build).toHaveLength(1);
  expect(seen.build[0].kind).toBe('new');
  expect(seen.build[0].model).toBe('claude-sonnet-5-5');
  expect(seen.build[0].messages).toHaveLength(1);
  // The server accepted every chat request and the result shapes it was sent (checked with the real validator).
  expect(seen.chat.every((c) => c.valid)).toBe(true);
  expect(seen.api).toEqual([]);
  expect(errors).toEqual([]);
});
