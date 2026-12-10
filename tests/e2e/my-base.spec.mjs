// My Base (0.13.0, docs/my-base.md): the Base tab replaces My Data, Home has no database card, Back up / Restore, the
// backup nudge, the AI card in the free and own-key states with add / change / remove key, Explore, the table view
// (search, sort, filter, Entries / Fields, Export CSV, Ask about this) and editing and deleting entries with Undo.
// No network beyond the local server; keys are fake.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const KEY = 'sk-ant-test-0000a1F2';
const SHOTS = process.env.MYBASE_SHOTS || ''; // a folder: also save the review screenshots there (at 2x)
test.use({ viewport: { width: 390, height: 844 }, ...(SHOTS ? { deviceScaleFactor: 2 } : {}) });
const ago = (d) => { const t = new Date(); t.setDate(t.getDate() - d); return t; };
const dayStr = (d) => { const t = ago(d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const FREE = 'https://free.test/functions/v1/ai'; // a stubbed free server (page.route); nothing leaves the machine
const nextMonth = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1)); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The free server's reply headers (supabase/functions/ai/handler.js): a percent and the reset day, exposed to the page.
const freeHeaders = (pct) => ({
  'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-onebase-free-used, x-onebase-free-resets',
  'x-onebase-free-used': String(pct), 'x-onebase-free-resets': nextMonth().toISOString().slice(0, 10),
});
const month = () => { const n = new Date(); return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, '0')}`; };

async function openHome(page) {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}
const base = (page) => page.locator('.tabbar [data-act="tab"][data-tab="data"]');
async function openBase(page) {
  await base(page).click();
  await expect(page.locator('.base .large-title')).toHaveText('My Base');
}
const dialog = (page) => page.locator('.sheet.base-sheet');

// The Training Log (exercises link to workouts, sets link to exercises) with a few rows, straight into the database.
async function addTraining(page) {
  await page.evaluate(async ({ d0, d1 }) => {
    const db = await import('/js/db.js');
    const { trainingLog: spec } = await import('/js/seed.js');
    const kinds = { date: 'DATE', datetime: 'DATETIME', number: 'REAL', text: 'TEXT', ref: 'INTEGER', boolean: 'BOOLEAN' };
    db.batch((exec) => {
      for (const n of spec.needs) exec(`CREATE TABLE ${n.slot} (id INTEGER PRIMARY KEY AUTOINCREMENT, ${n.columns.map((c) => `${c.key} ${kinds[c.kind]}`).join(', ')})`);
      const bindings = Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
      const pos = (db.query('SELECT MAX(position) AS p FROM _ob_interfaces')[0].p || 0) + 1;
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['itrain', JSON.stringify(spec), JSON.stringify(bindings), '[]', pos, 'training']);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['itrain', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      exec('INSERT INTO workouts (started_at, ended_at) VALUES (?, ?)', [`${d1}T18:00`, `${d1}T19:00`]);
      exec('INSERT INTO exercises (workout, name, started_at, done_at) VALUES (1, ?, ?, ?), (1, ?, ?, ?)', ['Squat', `${d1}T18:05`, `${d1}T18:30`, 'Bench <b>press</b>', `${d1}T18:31`, `${d1}T18:55`]);
      exec('INSERT INTO sets (workout, exercise, weight, reps, done, at) VALUES (1, 1, 100, 5, 1, ?), (1, 1, 110, 5, 1, ?), (1, 2, 80, 8, 1, ?)', [`${d0}T08:00`, `${d0}T08:05`, `${d1}T18:40`]);
    });
    await db.whenSaved();
  }, { d0: dayStr(0), d1: dayStr(1) });
  await page.reload();
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}

// A review screenshot. `at`: scroll the page so that element sits near the top first. Passing toasts and focus rings
// are cleared so the picture shows the page itself.
async function shot(page, name, at = null) {
  if (!SHOTS) return;
  await page.evaluate(async (sel) => {
    await document.fonts.ready;
    document.querySelectorAll('.toast:not(.undo)').forEach((t) => t.remove());
    if (!document.querySelector('.sheet') && document.activeElement) document.activeElement.blur();
    const sc = document.querySelector('.scroll:not(.chat)');
    if (sc && sel === 'top') sc.scrollTop = 0;
    const el = sel && sel !== 'top' && document.querySelector(sel);
    if (el && sc) sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 12;
  }, at);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('the Base tab: My Base in the free state, and Home has no database card', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const foreign = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1:') && !r.url().startsWith(FREE)) foreign.push(r.url()); });
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; }, FREE);
  let pct = 40; let status = 200;
  await page.route(FREE, (route) => route.fulfill({
    status, headers: { 'content-type': 'application/json', ...freeHeaders(pct) },
    body: JSON.stringify(status === 200 ? { mapping: null, usage: { input_tokens: 10, output_tokens: 2 } } : { error: { code: 'device_cap', message: 'Monthly free limit reached on this device.' } }),
  }));
  await openHome(page);

  // Home: the database card is gone (the drawer keeps its data line).
  await expect(page.locator('.db-card')).toHaveCount(0);
  await expect(page.locator('.home')).not.toContainText('Your database');
  await expect(page.locator('.home')).not.toContainText('onebase.sqlite');
  await shot(page, 'home-no-db-card');

  // The tab is labelled Base.
  await expect(base(page)).toHaveText('Base');
  await expect(page.getByRole('button', { name: 'My Data' })).toHaveCount(0);
  await openBase(page);
  await expect(base(page)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.base .lede').first()).toHaveText('Your data, your AI, your settings. All on this phone.');

  // DATABASE: Import and Back up, the usage card.
  const head = page.locator('.sec-h', { hasText: 'Database' });
  await expect(head.getByRole('button', { name: 'Import' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Back up' })).toBeVisible();
  const card = page.locator('.base-db');
  await expect(card.locator('.db-name')).toHaveText('onebase.sqlite');
  await expect(card.locator('.db-size')).toHaveText(/\d+ (B|KB|MB)/);
  await expect(card.locator('.db-bar i')).toHaveCount(2);
  await expect(card.locator('.base-usage')).toHaveText('2 tables · 22 entries · biggest: Games');
  await expect(card.locator('.act-grid i')).toHaveCount(28);
  // Seed dates: games 3 and 10 days ago, expenses 1, 3, 6, 8, 10, 12, 14, 17, 19, 21 days ago (3 and 10 shared): 11 days.
  await expect(card.locator('.act-grid')).toHaveAttribute('aria-label', /active 11 of 28 days/);
  await expect(card.locator('.act-foot')).toContainText('Today · active 11 of 28 days');
  await expect(card.getByRole('button', { name: /Explore your data/ })).toBeVisible();
  await expect(card.locator('[data-act="import-history"]')).toContainText('0 imports');
  await expect(card.locator('[data-act="restore-open"]')).toContainText('not backed up yet');
  await expect(card.locator('.base-nudge')).toHaveCount(0); // only the starter examples: no nudge yet

  // AI: the free plan. Before any free reply this month there is no figure yet.
  const ai = page.locator('.base-ai');
  await expect(ai.locator('h3')).toHaveText('Free plan');
  await expect(ai.locator('.ai-big')).toHaveText('Not used yet this month');
  await expect(ai.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  await expect(ai.locator('.ai-status')).toHaveText('Plenty left');
  // A free reply (here an import mapping) carries the server's percent; the card shows it, never money or daily counts.
  const ask = () => page.evaluate(async () => {
    const m = await import('/js/import-ai.js');
    try { await m.askFree({ columns: [{ name: 'A', type: 'text' }], targets: [] }); return 'ok'; } catch (e) { return e.message; }
  });
  expect(await ask()).toBe('ok');
  await page.locator('.tabbar [data-act="tab"][data-tab="home"]').click();
  await openBase(page);
  await expect(ai.locator('.ai-big')).toHaveText("40% of this month's free AI used");
  await expect(ai.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  await expect(ai.locator('.ai-status')).toHaveText('Plenty left');
  const n = nextMonth();
  await expect(ai.locator('.ai-foot')).toContainText(new RegExp(`Refills (in \\d+ days|tomorrow) · ${MON[n.getUTCMonth()]} 1$`));
  expect(await ai.innerText()).not.toMatch(/¢|\$|today|per day/i);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('onebase.freeShare')))).toMatchObject({ pct: 40, resets: n.toISOString().slice(0, 10) });
  await expect(ai.getByRole('button', { name: /Use your own key/ })).toBeVisible();

  // REPORTS and SETTINGS.
  await expect(page.getByRole('button', { name: /Things OneBase couldn't do yet/ })).toContainText('0');
  for (const name of ['Appearance', 'Privacy', 'Send feedback', 'Agent details']) await expect(page.locator('.base .base-row', { hasText: name })).toBeVisible();
  await expect(page.locator('.base .base-row', { hasText: 'Appearance' })).toContainText('System');
  await expect(page.locator('.base .base-row', { hasText: 'Agent details' })).toContainText('Detailed');
  await shot(page, 'mybase-top-free');
  await shot(page, 'mybase-ai-free', '.sec-h:has(#base-ai-h)');

  // Running low, then the device_cap refusal: Used up at 100%.
  pct = 80; expect(await ask()).toBe('ok');
  await page.locator('.tabbar [data-act="tab"][data-tab="home"]').click(); await openBase(page);
  await expect(ai.locator('.ai-status')).toHaveText('Running low');
  pct = 100; status = 429; expect(await ask()).toMatch(/used up/);
  await page.locator('.tabbar [data-act="tab"][data-tab="home"]').click(); await openBase(page);
  await expect(ai.locator('.ai-big')).toHaveText("100% of this month's free AI used");
  await expect(ai.locator('.ai-status')).toHaveText('Used up');

  // No sideways scroll at 390px.
  expect(await page.locator('.base').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

test('settings rows open the same settings: Appearance, Privacy, Send feedback, Agent details (the chat ⋯ setting)', async ({ page }) => {
  await openHome(page);
  await openBase(page);
  await page.locator('.base-row', { hasText: 'Appearance' }).click();
  await expect(dialog(page)).toHaveAttribute('aria-label', 'Appearance');
  await dialog(page).getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.base-row', { hasText: 'Appearance' })).toContainText('Dark');
  await expect(page.locator('.base-row', { hasText: 'Appearance' })).toBeFocused(); // focus comes back to the row

  await page.locator('.base-row', { hasText: 'Privacy' }).click();
  await expect(dialog(page).getByRole('switch', { name: /AI data sharing/ })).toBeVisible();
  await expect(dialog(page)).toContainText('Storage');
  await dialog(page).getByRole('button', { name: 'Done' }).click();

  await page.locator('.base-row', { hasText: 'Agent details' }).click();
  await dialog(page).getByRole('radio', { name: /Minimal/ }).click();
  expect(await page.evaluate(() => localStorage.getItem('onebase.agentDetail'))).toBe('minimal');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.base-row', { hasText: 'Agent details' })).toContainText('Minimal');
  // The chat's ⋯ menu shows the same choice.
  await page.locator('.agent-fab').click();
  await page.locator('.sheet.agent-chat [data-act="agent-menu"][data-menu="opts"]').click();
  await expect(page.locator('.opts-menu [aria-checked="true"]')).toContainText('Minimal');
});

test('own key: add from the free card, the own-key card, change it and remove it', async ({ page }) => {
  await page.addInitScript((m) => localStorage.setItem('onebase.aiUsage', JSON.stringify({ month: m, free: { usd: 0.01, calls: 1 }, own: { usd: 1.84, calls: 212 } })), month());
  await openHome(page);
  await openBase(page);
  await page.getByRole('button', { name: /Use your own key/ }).click();
  const sheet = dialog(page);
  await expect(sheet.locator('h2')).toHaveText('Use your own key');
  await expect(sheet.getByLabel('Anthropic API key')).toBeFocused();
  for (const t of ['No daily limits', 'Pick any model', 'You pay Anthropic']) await expect(sheet).toContainText(t);
  await expect(sheet.getByRole('link', { name: /Where do I get a key/ })).toHaveAttribute('target', '_blank');
  await shot(page, 'add-key-sheet');
  await sheet.getByRole('button', { name: 'Save key' }).click();
  await expect(sheet.locator('.error')).toHaveText('Paste your key first.');
  await sheet.getByLabel('Anthropic API key').fill('hello');
  await sheet.getByRole('button', { name: 'Save key' }).click();
  await expect(sheet.locator('.error')).toContainText('starts with sk-ant-');
  await sheet.getByLabel('Anthropic API key').fill(KEY);
  await sheet.getByLabel('Anthropic API key').press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('onebase.apiKey'))).toBe(KEY);

  const ai = page.locator('.base-ai');
  await expect(ai.locator('h3')).toHaveText('Your own key');
  await expect(ai.locator('.badge')).toHaveText('Own key');
  await expect(ai.locator('.ai-big')).toHaveText('$1.84 used this month (estimate)');
  await expect(ai).toContainText('Counted on this phone from each reply. Your Anthropic bill is the exact number.');
  await expect(ai.locator('.ai-line')).toHaveText(/AI calls this month\s*212/);
  await expect(ai.locator('.key-mask')).toHaveText('sk-ant-…a1F2');
  await expect(ai).not.toContainText(KEY);
  await expect(ai).not.toContainText(/Model/);
  await shot(page, 'mybase-ai-own', '.sec-h:has(#base-ai-h)');
  await shot(page, 'mybase-top-own', 'top');

  // Change.
  await ai.getByRole('button', { name: 'Change key' }).click();
  await expect(dialog(page).locator('h2')).toHaveText('Change your key');
  await dialog(page).getByLabel('Anthropic API key').fill('sk-ant-test-1111ZZ99');
  await dialog(page).getByRole('button', { name: 'Save key' }).click();
  await expect(ai.locator('.key-mask')).toHaveText('sk-ant-…ZZ99');
  expect(await page.evaluate(() => localStorage.getItem('onebase.apiKey'))).toBe('sk-ant-test-1111ZZ99');

  // Remove.
  await ai.getByRole('button', { name: 'Remove key' }).click();
  await expect(page.locator('.base-ai h3')).toHaveText('Free plan');
  expect(await page.evaluate(() => localStorage.getItem('onebase.apiKey'))).toBeNull();
});

test('the add-key sheet keeps keyboard focus inside and Escape closes it', async ({ page }) => {
  await openHome(page);
  await openBase(page);
  const open = page.getByRole('button', { name: /Use your own key/ });
  await open.click();
  const sheet = dialog(page);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('Back up records its time, the nudge, and Restore confirms before replacing this phone\'s data', async ({ page }) => {
  await openHome(page);
  // Real data (a game beyond the starter examples) and no backup: the nudge shows.
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    db.run('INSERT INTO games (date, score, location) VALUES (?, ?, ?)', ['2026-12-01', 199, 'Pin Palace']);
    await db.whenSaved();
  });
  await openBase(page);
  const card = page.locator('.base-db');
  await expect(card.locator('.base-nudge')).toContainText('only on this phone');
  await shot(page, 'mybase-nudge');

  // Back up with no file sharing: a download, and the time is kept.
  const dl = page.waitForEvent('download');
  await card.locator('.base-nudge').getByRole('button', { name: 'Back up' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^onebase-backup-\d{8}-\d{4}\.sqlite$/);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 15).toString()).toBe('SQLite format 3');
  const at = await page.evaluate(() => localStorage.getItem('onebase.lastBackup'));
  expect(Date.now() - Date.parse(at)).toBeLessThan(60_000);
  await expect(card.locator('[data-act="restore-open"]')).toContainText('backed up today');
  await expect(card.locator('.base-nudge')).toHaveCount(0);

  // An old backup nudges again.
  await page.evaluate((iso) => localStorage.setItem('onebase.lastBackup', iso), ago(40).toISOString());
  await page.reload();
  await openBase(page);
  await expect(page.locator('.base-nudge')).toContainText('40 days ago');

  // Restore: pick the file, see what is in it, and nothing changes until "Back up and replace".
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    db.run('INSERT INTO games (date, score, location) VALUES (?, ?, ?)', ['2026-12-02', 120, 'After backup']);
    await db.whenSaved();
  });
  await page.locator('[data-act="restore-open"]').click();
  await expect(dialog(page).locator('h2')).toHaveText('Restore from a backup');
  await expect(dialog(page)).toContainText('replaces this phone\'s data');
  await page.locator('input.restore-input').setInputFiles({ name: 'onebase-backup.sqlite', mimeType: 'application/vnd.sqlite3', buffer: bytes });
  const confirm = page.getByRole('dialog', { name: "Replace this phone's data?" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('From the file');
  await expect(confirm).toContainText('From the file2 tables · 23 rows'); // 22 starter rows + 1, not yet the one added after the backup
  await expect(confirm).toContainText('On this phone now2 tables · 24 rows');
  await expect(confirm).toContainText('safety copy');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  const count = () => page.evaluate(async () => (await import('/js/db.js')).query('SELECT COUNT(*) AS n FROM games')[0].n);
  expect(await count()).toBe(14); // Cancel changed nothing

  await page.locator('[data-act="restore-open"]').click();
  await page.locator('input.restore-input').setInputFiles({ name: 'onebase-backup.sqlite', mimeType: 'application/vnd.sqlite3', buffer: bytes });
  const safety = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up and replace' }).click();
  expect((await safety).suggestedFilename()).toMatch(/^onebase-backup-/); // the safety copy comes first
  await expect(page.locator('.toast')).toContainText('Restored');
  expect(await count()).toBe(13);
});

test('Back up goes through the share sheet when the phone can share files', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = async (d) => { window.__shared.push({ name: d.files[0].name, size: d.files[0].size, type: d.files[0].type }); };
  });
  await openHome(page);
  await openBase(page);
  await page.locator('.sec-h').getByRole('button', { name: 'Back up' }).click();
  await expect(page.locator('.toast')).toHaveText('Backup shared');
  const shared = await page.evaluate(() => window.__shared);
  expect(shared).toHaveLength(1);
  expect(shared[0].name).toMatch(/\.sqlite$/);
  expect(shared[0].size).toBeGreaterThan(1000);
  expect(await page.evaluate(() => localStorage.getItem('onebase.lastBackup'))).not.toBeNull();

  // Cancelling the share sheet keeps no backup time.
  await page.evaluate(() => { localStorage.removeItem('onebase.lastBackup'); navigator.share = async () => { throw new DOMException('cancelled', 'AbortError'); }; });
  await page.locator('.sec-h').getByRole('button', { name: 'Back up' }).click();
  await expect(page.locator('.toast')).toHaveText('Not backed up');
  expect(await page.evaluate(() => localStorage.getItem('onebase.lastBackup'))).toBeNull();
});

test('Explore → a table → search, sort, filter; Fields; Export CSV; Ask about this', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openHome(page);
  await addTraining(page);
  // A copy of expenses that no app uses: flagged as a look-alike.
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    db.batch((exec) => {
      exec('CREATE TABLE expenses_2 (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, amount REAL, category TEXT)');
      exec('INSERT INTO expenses_2 (date, amount, category) VALUES (?, ?, ?)', ['2026-03-02', 5, '<img src=x onerror=alert(1)>']);
    });
    await db.whenSaved();
  });
  await openBase(page);
  await page.getByRole('button', { name: /Explore your data/ }).click();
  await expect(page.locator('.explore .large-title')).toHaveText('Explore');
  const used = page.locator('.explore .card').first();
  const exp = page.locator('.ex-row[data-table="expenses"]');
  await expect(exp).toContainText('10 entries · Expense Log');
  await expect(exp).toContainText(/about \d+ (B|KB)/);
  await expect(exp).toContainText('added yesterday');
  await expect(exp.locator('.dup-flag')).toHaveText('Looks a lot like Expenses 2');
  await expect(page.locator('.ex-row[data-table="sets"]')).toContainText('Training Log');
  await expect(used.locator('.ex-row[data-table="expenses_2"]')).toHaveCount(0);
  const unused = page.locator('.explore .card').nth(1);
  await expect(unused.locator('.ex-row[data-table="expenses_2"]')).toContainText('1 entry');
  await expect(unused.locator('.ex-row[data-table="expenses_2"]')).toContainText('last added 2 Mar');
  await expect(page.locator('.explore')).toContainText('Removing an app never deletes its data.');
  await shot(page, 'explore');

  await exp.click();
  await expect(page.locator('.table-view .large-title')).toHaveText('Expenses');
  await expect(page.locator('.table-view .lede')).toHaveText('10 entries · used by Expense Log');
  const rows = page.locator('.entry-row');
  await expect(rows).toHaveCount(10);
  await expect(page.locator('.tv-tile')).toHaveCount(3);
  await expect(page.locator('.tv-tile').first()).toContainText('10');
  // Newest first by date: the expense from yesterday.
  await expect(rows.first()).toContainText('18');
  await shot(page, 'table-entries');

  // Search.
  await page.getByLabel('Search Expenses').fill('coffee');
  await expect(rows).toHaveCount(2);
  await expect(page.getByLabel('Search Expenses')).toBeFocused();
  await expect(page.locator('.tv-count')).toContainText('2 shown');
  await page.getByLabel('Search Expenses').fill('');
  await expect(rows).toHaveCount(10);
  // Sort by amount.
  await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOption('amount:desc');
  await expect(rows.first().locator('.item-value')).toHaveText('86.4');
  // Filter by category, and a period.
  await page.getByRole('combobox', { name: 'Filter by category' }).selectOption('Groceries');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.tv-tile').nth(2)).toContainText('86.4');
  await page.getByRole('combobox', { name: 'Period' }).selectOption('all');

  // Export CSV: what is shown (Groceries, highest first).
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe('expenses.csv');
  const csv = (await readFile(await file.path(), 'utf8')).replace(/^﻿/, '').split('\r\n');
  expect(csv[0]).toBe('id,date,amount,category');
  expect(csv).toHaveLength(4);
  expect(csv[1]).toContain('86.4,Groceries');

  // Fields.
  await page.getByRole('tab', { name: 'Fields' }).click();
  await expect(page.getByRole('tab', { name: 'Fields' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tv-panel')).toContainText('Entry number · set by OneBase, can\'t be changed');
  await expect(page.locator('#tv-panel')).toContainText('Number · filled in 10 of 10');
  await shot(page, 'table-fields');
  await page.getByRole('tab', { name: 'Entries' }).click();

  // Ask about this: the agent chat opens with a question about this table.
  await page.getByRole('button', { name: 'Ask about this' }).click();
  const chat = page.locator('.sheet.agent-chat');
  await expect(chat).toBeVisible();
  await expect(chat.locator('textarea[name="msg"]')).toHaveValue('In Expense Log, what stands out in my expenses entries?');
  await chat.locator('[data-act="close-sheet"]').first().click();

  // A stored value is shown as text, never run as markup.
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.getByRole('button', { name: /Explore your data/ }).click();
  await page.locator('.ex-row[data-table="expenses_2"]').click();
  await expect(page.locator('.entry-row').first()).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('.table-view img')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('edit an entry with Undo, never its id; delete warns about linked entries, with Undo', async ({ page }) => {
  await openHome(page);
  await addTraining(page);
  await openBase(page);
  await page.getByRole('button', { name: /Explore your data/ }).click();
  await page.locator('.ex-row[data-table="exercises"]').click();
  const squat = page.locator('.entry-row', { hasText: 'Squat' });
  await expect(page.locator('.entry-row', { hasText: 'Bench <b>press</b>' })).toHaveCount(1); // escaped, shown as typed
  // Dates read as people say them ("9 Dec, 18:05"), never as raw ISO strings.
  const d1 = ago(1); const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const readable = `${d1.getDate()} ${MONS[d1.getMonth()]}${d1.getFullYear() === new Date().getFullYear() ? '' : ` ${d1.getFullYear()}`}, 18:05`;
  await expect(squat.locator('.item-sub')).toContainText(readable);
  await expect(squat.locator('.item-sub')).not.toContainText('T18:');

  // Edit.
  await squat.click();
  const sheet = dialog(page);
  await expect(sheet.locator('h2')).toHaveText('Edit entry');
  await expect(sheet.locator('input[name="id"]')).toHaveCount(0);
  await expect(sheet).toContainText('can\'t be changed');
  await expect(sheet).toBeFocused(); // the dialog, so a phone keyboard doesn't cover the entry
  await shot(page, 'table-edit');
  // Dates edit in the phone's date-and-time picker; untouched, they are saved exactly as stored.
  await expect(sheet.locator('input[name="started_at"]')).toHaveAttribute('type', 'datetime-local');
  await expect(sheet.locator('input[name="started_at"]')).toHaveValue(`${dayStr(1)}T18:05`);
  await sheet.locator('input[name="name"]').fill('Back squat');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast.undo')).toContainText('Saved to Exercises');
  await expect(page.locator('.entry-row', { hasText: 'Back squat' })).toHaveCount(1);
  await page.locator('.toast.undo').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.entry-row', { hasText: 'Back squat' })).toHaveCount(0);
  await expect(squat).toHaveCount(1);
  const nameOf1 = () => page.evaluate(async () => (await import('/js/db.js')).query('SELECT name FROM exercises WHERE id = 1')[0].name);
  expect(await nameOf1()).toBe('Squat');
  expect(await page.evaluate(async () => (await import('/js/db.js')).query('SELECT started_at FROM exercises WHERE id = 1')[0].started_at)).toBe(`${dayStr(1)}T18:05`);
  // Saving without a change changes nothing.
  await squat.click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast').last()).toHaveText('Nothing changed');

  // Delete: two sets point to Squat.
  await squat.click();
  await dialog(page).getByRole('button', { name: 'Delete…' }).click();
  await expect(dialog(page).locator('h2')).toHaveText('Delete this entry?');
  await expect(dialog(page).locator('.base-warn')).toHaveText("2 entries in Sets point to this one. They stay, but won't be linked to anything.");
  await shot(page, 'table-delete-warning');
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog(page).locator('h2')).toHaveText('Edit entry');
  await dialog(page).getByRole('button', { name: 'Delete…' }).click();
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('.toast.undo')).toContainText('Deleted from Exercises');
  await expect(squat).toHaveCount(0);
  const sets = () => page.evaluate(async () => (await import('/js/db.js')).query('SELECT COUNT(*) AS n FROM sets')[0].n);
  expect(await sets()).toBe(3); // the linked sets stay
  await page.locator('.toast.undo').getByRole('button', { name: 'Undo' }).click();
  await expect(squat).toHaveCount(1);
  expect(await nameOf1()).toBe('Squat'); // back with its own id

  // An entry nothing links to: no warning.
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.getByRole('button', { name: /Explore your data/ }).click();
  await page.locator('.ex-row[data-table="sets"]').click();
  await page.locator('.entry-row').first().click();
  await dialog(page).getByRole('button', { name: 'Delete…' }).click();
  await expect(dialog(page).locator('.base-warn')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});

test('dark mode: My Base, Explore and a table draw on the dark paper', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  // The server last said 80% this month (as noteFreeReply keeps it).
  await page.addInitScript((r) => localStorage.setItem('onebase.freeShare', JSON.stringify({ pct: 80, resets: r, at: new Date().toISOString() })), nextMonth().toISOString().slice(0, 10));
  await openHome(page);
  await addTraining(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot(page, 'home-no-db-card-dark');
  await openBase(page);
  await expect(page.locator('.base-ai .ai-status')).toHaveText('Running low');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(28, 26, 22)');
  await shot(page, 'mybase-top-free-dark');
  await shot(page, 'mybase-ai-free-dark', '.sec-h:has(#base-ai-h)');
  await page.getByRole('button', { name: /Use your own key/ }).click();
  await shot(page, 'add-key-sheet-dark');
  await dialog(page).getByLabel('Anthropic API key').fill(KEY);
  await dialog(page).getByRole('button', { name: 'Save key' }).click();
  await shot(page, 'mybase-ai-own-dark', '.sec-h:has(#base-ai-h)');
  await shot(page, 'mybase-top-own-dark', 'top');
  await page.getByRole('button', { name: /Explore your data/ }).click();
  await shot(page, 'explore-dark');
  await page.locator('.ex-row[data-table="exercises"]').click();
  await shot(page, 'table-entries-dark');
  await page.locator('.entry-row', { hasText: 'Squat' }).click();
  await shot(page, 'table-edit-dark');
  await dialog(page).getByRole('button', { name: 'Delete…' }).click();
  await expect(dialog(page).locator('.base-warn')).toBeVisible();
  await shot(page, 'table-delete-warning-dark');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Fields' }).click();
  await shot(page, 'table-fields-dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
