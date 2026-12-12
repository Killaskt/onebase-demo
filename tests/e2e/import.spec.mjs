// Import (0.8.0, story S1): CSV into an existing app with the free server mocked (no network, no spend). Every request
// the app sends is checked with the real server validator (supabase/functions/_shared/map.js). Covers: import with the
// AI's refined guess, a repeat import going straight in (all duplicates), undo from the history and from the toast,
// edited rows flagged, the paste path, and that declining the sample-rows tap sends no rows. Also the own-key path.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { checkMapRequest } from '../../supabase/functions/_shared/map.js';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const fixture = (n) => path.join(process.cwd(), 'tests/fixtures/import', n);
const GYM = {
  name: 'Gym', icon: '🏋️', description: 'Lifts', minVersion: '0.7.0',
  needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }],
  screens: [{ id: 'home', title: 'Lifts', blocks: [{ type: 'list', slot: 'lifts', title: 'Lifts', cols: { title: 'exercise', value: 'reps' } }] }],
};
// What the mocked AI answers: it sends "Workout Name" to note and leaves Notes out, so the person can see it was used.
const AI_MAPPING = {
  target: { interfaceId: 'igym', table: 'lifts' },
  columns: { Date: { to: 'day', as: 'date', dateFormat: 'YMD' }, 'Workout Name': { to: 'note', as: 'text' }, 'Exercise Name': { to: 'exercise', as: 'text' }, 'Set Order': null, Weight: { to: 'weight', as: 'number' }, Reps: { to: 'reps', as: 'number' }, Notes: null },
};

// 0.13.0: Import moved with the database section from Home to My Base (the Base tab's DATABASE header).
async function openImport(page) {
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('.base [data-act="import-open"]').click();
}

async function setup(page, { key = false, consent = true } = {}) {
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  if (consent) await page.addInitScript(() => localStorage.setItem('onebase.aiConsent', '2'));
  if (key) await page.addInitScript(() => localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    db.batch((exec) => {
      exec('CREATE TABLE lifts (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, exercise TEXT, weight REAL, reps REAL, note TEXT)');
      const bindings = { lifts: { table: 'lifts', access: 'delete', columns: { day: 'day', exercise: 'exercise', weight: 'weight', reps: 'reps', note: 'note' } } };
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym', JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, null]);
    });
    await db.whenSaved();
  }, GYM);
  await page.reload();
  await expect(page.locator('.tile[data-id="igym"]')).toBeVisible();
}

// The mocked free server: validates each request like the real one, then answers with `mapping`.
async function mockFree(page, mapping = AI_MAPPING) {
  const sent = [];
  const direct = [];
  await page.route(API, (route) => { direct.push(route.request().postData()); return route.abort(); });
  await page.route(FREE, async (route) => {
    const raw = route.request().postData();
    const body = JSON.parse(raw);
    let valid = true;
    try { checkMapRequest(body); } catch { valid = false; }
    sent.push({ body, raw, valid });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mapping, usage: { input_tokens: 900, output_tokens: 80 } }) });
  });
  return { sent, direct };
}

const rows = (page) => page.evaluate(async () => (await import('/js/db.js')).query('SELECT day, exercise, weight, reps, note FROM lifts ORDER BY id'));
const sheet = (page) => page.locator('.sheet.import');
async function chooseFile(page, file) {
  await openImport(page);
  await expect(sheet(page)).toContainText('Import data');
  await page.locator('input[data-change="import-file"]').setInputFiles(fixture(file));
}

test('import a CSV into an existing app: the AI refines the guess after the sample tap, accept, rows appear', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await expect(sheet(page)).toContainText('strong-workouts.csv · 6 rows · 7 columns');
  // The device's guess is already filled in (Notes → note), before anything is sent.
  await expect(sheet(page).locator('[data-change="import-col"][data-i="6"]')).toHaveValue('note');
  await expect(sheet(page).locator('[data-change="import-target"]')).toHaveValue('igym:lifts');
  // The separate per-import tap comes first; nothing has been sent yet.
  await expect(sheet(page).locator('.imp-ask')).toContainText('Send 5 sample rows to help the AI read this file?');
  expect(m.sent).toHaveLength(0);
  await sheet(page).locator('[data-act="import-samples-yes"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('The AI refined this guess');
  expect(m.sent).toHaveLength(1);
  expect(m.sent[0].valid).toBe(true);
  expect(m.sent[0].body.kind).toBe('map');
  expect(m.sent[0].body.samples).toHaveLength(5);
  expect(m.sent[0].body.samples.every((r) => r.length <= 20)).toBe(true);
  expect(m.sent[0].raw).not.toContain('He said'); // row 6 of the file is not in the request
  expect(m.sent[0].body.targets[0]).toMatchObject({ interfaceId: 'igym', table: 'lifts' });
  expect(m.direct).toEqual([]);
  // The AI's mapping is what the dropdowns show now.
  await expect(sheet(page).locator('[data-change="import-col"][data-i="1"]')).toHaveValue('note');
  await expect(sheet(page).locator('[data-change="import-col"][data-i="6"]')).toHaveValue('');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6, skipped 0 duplicates');
  const got = await rows(page);
  expect(got).toHaveLength(6);
  expect(got[1]).toEqual({ day: '2024-03-04', exercise: 'Bench Press', weight: 62.5, reps: 6, note: 'Push Day' });
  // The rows show in the app (0.13.0: Import now starts on the Base tab, so go Home first).
  await page.locator('.tabbar [data-act="tab"][data-tab="home"]').click();
  await page.locator('.tile[data-id="igym"]').click();
  await expect(page.getByText('Bench Press').first()).toBeVisible();
  await expect(page.getByText('Deadlift').first()).toBeVisible();
});

test('the person can change any column with the dropdowns before importing', async ({ page }) => {
  await setup(page);
  await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  await sheet(page).locator('[data-change="import-col"][data-i="4"]').selectOption(''); // skip Weight
  await sheet(page).locator('[data-change="import-col"][data-i="5"]').selectOption('weight'); // Reps -> weight
  await sheet(page).locator('[data-act="import-confirm"]').click();
  // Squat sets 1 and 2 now look alike (both "5" in weight, no reps), so one is skipped as a duplicate.
  await expect(page.locator('.toast.undo')).toContainText('Imported 5, skipped 1 duplicate');
  const got = await rows(page);
  expect(got[1].weight).toBe(6);
  expect(got[1].reps).toBeNull();
});

test('re-import the same file: straight in with no questions, every row a duplicate; changed columns ask again', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-yes"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6, skipped 0 duplicates');
  expect(m.sent).toHaveLength(1);
  // Same file again.
  await page.waitForTimeout(100);
  await chooseFile(page, 'strong-workouts.csv');
  await expect(page.locator('.toast.undo')).toContainText('Imported 0, skipped 6 duplicates');
  await expect(sheet(page)).toHaveCount(0); // no sheet, no questions
  expect(m.sent).toHaveLength(1); // and nothing was sent to the AI
  expect(await rows(page)).toHaveLength(6);
  // A file with different columns is not the same file: it asks again.
  await openImport(page);
  await page.locator('textarea[data-input="import-paste"]').fill('Date,Exercise Name,Weight,Reps,Notes,RPE\n2024-04-01,Row,50,10,,8');
  await page.locator('[data-act="import-paste-go"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
});

// 0.18.4: after an import saves, the app asks the browser to keep its data. That answer can come seconds later; it
// used to re-render the whole page, replacing an Import sheet opened in the meantime, so a file chosen in it was lost
// (this test's CI flake on PR #44). Here the answer is held back until the second sheet is open.
test('the browser\'s keep-my-data answer does not replace an open Import sheet', async ({ page }) => {
  await page.addInitScript(() => {
    window.__persistAnswered = false;
    window.__persistCalled = false;
    let release;
    window.__releasePersist = () => release && release();
    Object.defineProperty(navigator.storage, 'persist', { configurable: true, value: () => new Promise((res) => { window.__persistCalled = true; release = () => { window.__persistAnswered = true; res(true); }; }) });
    Object.defineProperty(navigator.storage, 'persisted', { configurable: true, value: () => Promise.resolve(false) });
  });
  await setup(page);
  await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6, skipped 0 duplicates');
  await expect.poll(() => page.evaluate(() => window.__persistCalled)).toBe(true); // asked after the save lands
  // Open the Import sheet again, mark its file input, then let the browser answer.
  await openImport(page);
  await expect(sheet(page)).toContainText('Import data');
  await page.locator('input[data-change="import-file"]').evaluate((el) => { el.dataset.marker = 'same'; });
  await page.evaluate(() => window.__releasePersist());
  await expect.poll(() => page.evaluate(() => window.__persistAnswered)).toBe(true);
  await page.waitForTimeout(100);
  await expect(page.locator('input[data-change="import-file"][data-marker="same"]')).toHaveCount(1);
  // And the file chosen now still goes in.
  await page.locator('input[data-change="import-file"]').setInputFiles(fixture('strong-workouts.csv'));
  await expect(page.locator('.toast.undo')).toContainText('Imported 0, skipped 6 duplicates');
});

test('undo from the history removes exactly that import; the toast Undo does too', async ({ page }) => {
  await setup(page);
  await mockFree(page);
  await page.evaluate(async () => { (await import('/js/db.js')).run("INSERT INTO lifts (day, exercise, weight, reps) VALUES ('2020-01-01', 'Mine', 1, 1)"); });
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6');
  expect(await rows(page)).toHaveLength(7);
  // History from My Base (0.13.0: the Base tab replaced My Data; its Import history row is the same action).
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('.scroll [data-act="import-history"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('Import history');
  const item = sheet(page).locator('.imp-hist').first();
  await expect(item).toContainText('strong-workouts.csv');
  await expect(item).toContainText('Added 6, skipped 0 duplicates');
  await item.locator('[data-act="import-undo"]').click();
  await expect(page.locator('.toast').last()).toContainText('Removed 6 rows');
  await expect(item.locator('.get.done')).toHaveText('Undone');
  const left = await rows(page);
  expect(left).toHaveLength(1);
  expect(left[0].exercise).toBe('Mine');
  // The toast path: import again (not a duplicate any more), then tap Undo on the toast.
  await page.locator('[data-act="close-sheet"]').click();
  await page.getByRole('button', { name: 'Home' }).click();
  await chooseFile(page, 'strong-workouts.csv');
  await expect(page.locator('.toast.undo')).toContainText('Imported 6, skipped 0 duplicates');
  expect(await rows(page)).toHaveLength(7);
  await page.locator('.toast.undo [data-act="undo-import"]').click();
  await expect.poll(async () => (await rows(page)).length).toBe(1);
});

test('rows edited since the import are flagged; the default keeps them', async ({ page }) => {
  await setup(page);
  await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6');
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    db.run('UPDATE lifts SET reps = 99 WHERE id IN (1, 2, 3)');
    db.run('DELETE FROM lifts WHERE id = 6');
  });
  await openImport(page);
  await sheet(page).locator('[data-act="import-history"]').click();
  await sheet(page).locator('[data-act="import-undo"]').click();
  const panel = sheet(page).locator('.imp-confirm');
  await expect(panel).toContainText('3 rows were changed since import — keep them or remove them too?');
  await expect(panel).toContainText('1 row was already deleted');
  await panel.locator('[data-act="import-undo-keep"]').click();
  await expect(page.locator('.toast').last()).toContainText('Removed 2 rows, kept 3 you changed');
  expect((await rows(page)).map((r) => r.reps)).toEqual([99, 99, 99]);
});

test('the paste path: paste CSV, "Just column names" sends no rows, import', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page, { target: { interfaceId: 'igym', table: 'lifts' }, columns: { When: { to: 'day', as: 'date', dateFormat: 'DMY' }, Move: { to: 'exercise', as: 'text' }, Kg: { to: 'weight', as: 'number' } } });
  await openImport(page);
  await expect(sheet(page).locator('[data-act="import-paste-go"]')).toBeDisabled();
  await sheet(page).locator('textarea[data-input="import-paste"]').fill('When;Move;Kg\n03/04/2024;ZQX-PASTE-ONE;40,5\n13/04/2024;ZQX-PASTE-TWO;42');
  await sheet(page).locator('[data-act="import-paste-go"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await expect(sheet(page)).toContainText('Pasted text · 2 rows · 3 columns');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  expect(m.sent).toHaveLength(1);
  expect(m.sent[0].valid).toBe(true);
  expect(m.sent[0].body.samples).toBeUndefined();
  expect(m.sent[0].raw).not.toContain('ZQX-PASTE');
  expect(m.sent[0].body.columns).toEqual([{ name: 'When', type: 'date', dateFormat: 'DMY' }, { name: 'Move', type: 'text' }, { name: 'Kg', type: 'number' }]);
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 2, skipped 0 duplicates');
  expect(await rows(page)).toEqual([
    { day: '2024-04-03', exercise: 'ZQX-PASTE-ONE', weight: 40.5, reps: null, note: null }, // DMY: 3 April
    { day: '2024-04-13', exercise: 'ZQX-PASTE-TWO', weight: 42, reps: null, note: null },
  ]);
  const kind = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT kind, source FROM _ob_imports')[0]);
  expect(kind).toEqual({ kind: 'paste', source: 'Pasted text' });
});

test('declining the sample-rows tap sends no rows; the ask is asked once per import (a follow-up reuses the answer)', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  expect(m.sent).toHaveLength(1);
  for (const marker of ['Bench Press', 'Squat', 'Push Day', 'Felt heavy', 'Belt on']) expect(m.sent[0].raw).not.toContain(marker);
  expect(m.sent[0].body.samples).toBeUndefined();
  // A follow-up question asks again with the same limits and no new tap.
  await sheet(page).locator('input[data-input="import-follow"]').fill('the date column is day/month');
  await sheet(page).locator('.imp-follow button[type="submit"]').click();
  await expect.poll(() => m.sent.length).toBe(2);
  expect(m.sent[1].valid).toBe(true);
  expect(m.sent[1].body.samples).toBeUndefined();
  expect(m.sent[1].body.note).toBe('the date column is day/month');
  expect(m.sent[1].body.current.target).toEqual({ interfaceId: 'igym', table: 'lifts' });
  await expect(sheet(page).locator('.imp-ask')).toHaveCount(0);
  expect(m.sent[1].raw).not.toContain('Bench Press');
});

test('a declined AI disclosure sends nothing and the device guess still imports', async ({ page }) => {
  await setup(page, { consent: false });
  const m = await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await expect(page.locator('.sheet.ai-consent')).toBeVisible();
  await page.locator('[data-act="ai-consent-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('Nothing was sent');
  expect(m.sent).toHaveLength(0);
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 6');
  expect((await rows(page))[1]).toMatchObject({ exercise: 'Bench Press', weight: 62.5, note: 'Felt heavy, slow lockout' });
});

test('own key: straight to Anthropic with the person\'s model, and "Just column names" sends no rows', async ({ page }) => {
  await setup(page, { key: true });
  const direct = [];
  await page.route(FREE, (route) => route.abort());
  await page.route(API, async (route) => {
    direct.push(JSON.parse(route.request().postData()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(AI_MAPPING) }], usage: {} }) });
  });
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('refined');
  expect(direct).toHaveLength(1);
  expect(direct[0]).toMatchObject({ model: 'claude-sonnet-5-5', stream: false, max_tokens: 1024 });
  const text = direct[0].messages[0].content;
  expect(text).toContain('"Exercise Name": text');
  expect(JSON.stringify(direct[0])).not.toContain('Bench Press');
});

test('a bad file gets a friendly refusal and the sheet stays open; a table with no match offers a new app', async ({ page }) => {
  await setup(page);
  await mockFree(page, null);
  await openImport(page);
  await sheet(page).locator('textarea[data-input="import-paste"]').fill('{"a": [1, 2');
  await sheet(page).locator('[data-act="import-paste-go"]').click();
  await expect(sheet(page).locator('.error')).toContainText("isn't valid JSON");
  await sheet(page).locator('textarea[data-input="import-paste"]').fill('Zebra,Quux\nfoo,bar');
  await sheet(page).locator('[data-act="import-paste-go"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('No good match');
  await expect(sheet(page).locator('[data-act="import-confirm"]')).toBeDisabled();
  // "New app from this file" hands the columns to the builder as a description.
  await sheet(page).locator('[data-change="import-target"]').selectOption('__new__');
  // 0.9.0: the description is sent to the builder straight away, as the first message of the chat.
  await expect(page.locator('.msg.me .bubble').first()).toContainText('Zebra (text), Quux (text)');
  await expect(page.locator('textarea[name="msg"]')).toHaveValue('');
});

test('New app from this file: the builder gets a description, and after install the file imports into the new app\'s table', async ({ page }) => {
  await page.addInitScript(() => { window.__obAiConfig = { endpoint: '' }; }); // no AI: the builder runs its scripted example
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openImport(page);
  await sheet(page).locator('textarea[data-input="import-paste"]').fill('When,Mileage,Reason\n2024-05-01,12.5,Client visit\n2024-05-02,8,Supplier\n2024-05-03,30,Airport');
  await sheet(page).locator('[data-act="import-paste-go"]').click();
  await sheet(page).locator('[data-change="import-target"], [data-act="import-new-app"]').first().waitFor();
  if (await sheet(page).locator('[data-change="import-target"]').count()) await sheet(page).locator('[data-change="import-target"]').selectOption('__new__');
  else await sheet(page).locator('[data-act="import-new-app"]').click();
  // 0.9.0: sent on its own (no AI here, so the scripted mileage example answers it); nothing to tap.
  await expect(page.locator('.msg.me .bubble').first()).toContainText('When (date), Mileage (number), Reason (text)');
  await expect(page.locator('.pin-draft [data-act="draft-bind"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-act="draft-bind"]').click();
  await page.locator('[data-act="bind-allow"]').click();
  // The app is installed and the file is waiting on its table, guessed by name and type.
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await expect(sheet(page)).toContainText('Mileage Tracker · trips');
  await expect(sheet(page).locator('[data-change="import-col"][data-i="0"]')).toHaveValue('date');
  await expect(sheet(page).locator('[data-change="import-col"][data-i="1"]')).toHaveValue('miles');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 3, skipped 0 duplicates');
  const got = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT date, miles FROM trips ORDER BY id'));
  expect(got).toEqual([{ date: '2024-05-01', miles: 12.5 }, { date: '2024-05-02', miles: 8 }, { date: '2024-05-03', miles: 30 }]);
});

test('New app from this file sends the description to the builder on its own, through the free server and behind the AI disclosure', async ({ page }) => {
  const seen = [];
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    seen.push(body);
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'paused', message: 'paused' } }) });
  });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openImport(page);
  await sheet(page).locator('textarea[data-input="import-paste"]').fill('Zebra,Quux\nfoo,bar');
  await sheet(page).locator('[data-act="import-paste-go"]').click();
  await expect(page.getByText('Before you use AI')).toBeVisible();
  await page.getByRole('button', { name: 'Not now' }).click();
  await sheet(page).locator('[data-change="import-target"], [data-act="import-new-app"]').first().waitFor();
  if (await sheet(page).locator('[data-change="import-target"]').count()) await sheet(page).locator('[data-change="import-target"]').selectOption('__new__');
  else await sheet(page).locator('[data-act="import-new-app"]').click();
  // The one-time disclosure comes first (it was asked for the mapping, and declined): nothing has been sent yet.
  await expect(page.getByText('Before you use AI')).toBeVisible();
  expect(seen).toHaveLength(0);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => seen.length).toBe(1);
  expect(seen[0].kind).toBe('new');
  expect(seen[0].messages[0].content).toContain('Zebra (text), Quux (text)');
  expect(JSON.stringify(seen[0])).not.toContain('foo'); // the rows never go to the builder
});

// ---- 0.9.0: the cost question and the import metrics (L11) ----
const WIDE_CSV = (extra = 40) => `Date,${Array.from({ length: extra - 1 }, (_, i) => `Field ${i + 1}`).join(',')}\n2024-06-01,${Array(extra - 1).fill('x').join(',')}\n2024-06-02,${Array(extra - 1).fill('y').join(',')}`;
const DAY_ONLY = { target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: { to: 'day', as: 'date', dateFormat: 'YMD' } } };
async function mockOwn(page, usage = { input_tokens: 2500, output_tokens: 250 }) {
  const direct = [];
  await page.route(FREE, (route) => route.abort());
  await page.route(API, async (route) => {
    direct.push(JSON.parse(route.request().postData()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(DAY_ONLY) }], usage }) });
  });
  return direct;
}
async function pasteWide(page) {
  await openImport(page);
  await sheet(page).locator('textarea[data-input="import-paste"]').fill(WIDE_CSV());
  await sheet(page).locator('[data-act="import-paste-go"]').click();
}

test('a call that may cost over 2 cents asks first; "Use the device\'s guess" sends nothing', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('onebase.model', 'claude-opus-5-5'));
  await setup(page, { key: true });
  const direct = await mockOwn(page);
  await pasteWide(page);
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  const ask = sheet(page).locator('.imp-ask');
  await expect(ask).toContainText(/This import may cost about \d(\.\d)?¢|\$/);
  await expect(ask).toContainText('Continue?');
  await expect(ask).toContainText('billed to your API key');
  expect(direct).toHaveLength(0);
  await ask.locator('[data-act="import-cost-no"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('Nothing was sent');
  expect(direct).toHaveLength(0);
  // The device's guess still imports, and no AI cost is recorded.
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 2');
  const calls = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT COUNT(*) AS n FROM _ob_import_ai')[0].n);
  expect(calls).toBe(0);
});

test('Continue makes the call; the cost lands in the import history with the success rate and average cost', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('onebase.model', 'claude-opus-5-5'));
  await setup(page, { key: true });
  const direct = await mockOwn(page);
  await pasteWide(page);
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await sheet(page).locator('[data-act="import-cost-yes"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('The AI refined this guess');
  expect(direct).toHaveLength(1);
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 2');
  // 2500 in and 250 out on Opus = 4*2500/1e6 + 20*250/1e6 = $0.015
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('.scroll [data-act="import-history"]').click();
  await expect(sheet(page).locator('.imp-stats')).toContainText('100% kept · 1 import, 0 undone · average AI cost 1.5¢');
  await expect(sheet(page).locator('.imp-hist').first()).toContainText('AI about 1.5¢');
  await sheet(page).locator('.imp-hist [data-act="import-undo"]').click();
  await expect(sheet(page).locator('.imp-stats')).toContainText('0% kept · 1 import, 1 undone');
});

test('a cheap call does not ask: no cost question for a small file on the free server', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  await chooseFile(page, 'strong-workouts.csv');
  await sheet(page).locator('[data-act="import-samples-yes"]').click();
  await expect(sheet(page).locator('.imp-ai')).toContainText('The AI refined this guess');
  await expect(sheet(page).locator('[data-act="import-cost-yes"]')).toHaveCount(0);
  expect(m.sent).toHaveLength(1);
});
