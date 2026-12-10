// Feedback: send from Home, the interface drawer or a shake; saved on the device, reviewed in My Base > Send feedback,
// uploaded when a (mocked) inbox is configured and the person opts in. Never sends table rows.
import { test, expect } from '@playwright/test';

// 0.13.0: the review card moved from the My Data tab to the Base tab's Send feedback row (a sheet).
const openFeedbackReview = async (page) => {
  await page.locator('.tabbar [data-act="tab"][data-tab="data"]').click();
  await page.locator('[data-act="base-feedback"]').click();
  await expect(page.locator('.base-sheet #feedback-card')).toBeVisible();
};

const SPEC = {
  name: 'Diary', icon: '📓', color: '#7a4ec2', description: 'Feedback test',
  needs: [{ slot: 'entries', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'text', kind: 'text' }] }],
  screens: [
    { id: 'home', title: 'Today', blocks: [{ type: 'list', slot: 'entries', title: 'Entries', limit: 5, cols: { title: 'text', value: 'day' } }, { type: 'button', label: 'More', to: 'more', style: 'link' }] },
    { id: 'more', title: 'More', blocks: [{ type: 'list', slot: 'entries', title: 'All', limit: 20, cols: { title: 'text', value: 'day' } }] },
  ],
};

async function installDiary(page) {
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    db.createTable('entries', spec.needs[0].columns);
    const bindings = { entries: { table: 'entries', access: 'write', columns: { day: 'day', text: 'text' } } };
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['idiary', JSON.stringify(spec), JSON.stringify(bindings), '[]', 99, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['idiary', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      exec('INSERT INTO entries (day, text) VALUES (?, ?)', ['2026-01-02', 'SECRET-ROW-TEXT']);
    });
    await db.whenSaved();
  }, SPEC);
}

async function start(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}

async function pngBuffer(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 2400; c.height = 1200;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 2400, 1200);
    grad.addColorStop(0, '#2f5fd0'); grad.addColorStop(1, '#e8850c');
    g.fillStyle = grad; g.fillRect(0, 0, 2400, 1200);
    g.fillStyle = '#fff'; g.font = '160px sans-serif'; g.fillText('Screenshot', 200, 500);
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

const stored = (page) => page.evaluate(async () => {
  const fb = await import('/js/feedback.js');
  return fb.listFeedback();
});

const INBOX = { endpoint: 'https://inbox.test/functions/v1/feedback' };
async function setInbox(page) {
  await page.evaluate((cfg) => { window.__obFeedbackConfig = cfg; }, INBOX);
}
async function interceptInbox(page) {
  const calls = [];
  await page.route('https://inbox.test/**', async (route) => {
    const req = route.request();
    calls.push({ url: req.url(), method: req.method(), headers: req.headers(), body: req.postData() });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  return calls;
}
const consentDialog = (page) => page.getByRole('dialog', { name: 'Send feedback to the inbox?' });
async function sendNote(page, note) {
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send feedback', exact: true });
  await sheet.locator('textarea[name="fbnote"]').fill(note);
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
}

test('send feedback from Home: needs a note, attaches a picture, shows in My Base, copy and delete', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(page);
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(sheet.getByRole('button', { name: 'Bug' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Idea' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Other' })).toBeVisible();
  await expect(sheet.getByText('Add picture')).toBeVisible();
  await expect(sheet.getByText('take a screenshot first')).toBeVisible();
  const send = sheet.getByRole('button', { name: 'Send', exact: true });
  await expect(send).toBeDisabled();
  await expect(sheet.locator('textarea[name="fbnote"]')).toBeFocused();
  await sheet.getByRole('button', { name: 'Idea' }).click();
  await sheet.locator('textarea[name="fbnote"]').fill('Please add a dark chart theme\nsecond line');
  await expect(send).toBeEnabled();
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: await pngBuffer(page) });
  await expect(sheet.locator('.fb-thumb img')).toHaveCount(1);
  // The draft survives a re-render, and the disclosure lists what is sent.
  await sheet.getByRole('button', { name: 'Idea' }).click();
  await expect(sheet.locator('textarea[name="fbnote"]')).toHaveValue(/dark chart theme/);
  await sheet.getByText('What gets sent').click();
  await expect(sheet.getByText('Rows from your tables are not sent.')).toBeVisible();
  await page.screenshot({ path: '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/fb-sheet.png' });
  await send.click();
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  await expect(sheet).toHaveCount(0);

  const rows = await stored(page);
  expect(rows).toHaveLength(1);
  expect(rows[0].kind).toBe('idea');
  expect(rows[0].status).toBe('pending');
  expect(rows[0].images).toHaveLength(1);
  expect(rows[0].images[0]).toMatch(/^data:image\/jpeg/);
  const dims = await page.evaluate((src) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = src; }), rows[0].images[0]);
  expect(Math.max(...dims)).toBeLessThanOrEqual(1600);
  expect(rows[0].context.tab).toBe('home');

  await openFeedbackReview(page);
  const card = page.locator('#feedback-card');
  await expect(card).toContainText('Saved on this device');
  await expect(card).toContainText('0 sent · 1 waiting');
  await expect(card).toContainText('Please add a dark chart theme');
  await expect(card).toContainText('Waiting');
  await expect(card.getByRole('button', { name: 'Send waiting feedback' })).toHaveCount(0);
  await page.screenshot({ path: '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/fb-mydata.png' });

  await card.getByRole('button', { name: 'Copy all' }).click();
  await expect(page.locator('.toast')).toHaveText('Copied');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('[idea]');
  expect(clip).toContain('Please add a dark chart theme');

  await card.getByRole('button', { name: 'Delete feedback' }).click();
  await expect(card).toContainText('No feedback yet');
  expect(await stored(page)).toHaveLength(0);
});

test('from an interface drawer the context names the interface and screen, and never includes rows', async ({ page }) => {
  await start(page);
  await installDiary(page);
  await page.reload();
  await page.locator('.tile[data-id="idiary"]').click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'OneBase menu' }).click();
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send feedback' });
  await sheet.locator('textarea[name="fbnote"]').fill('Layout is off here');
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  const [row] = await stored(page);
  expect(row.context.interface).toEqual({ id: 'idiary', name: 'Diary' });
  expect(row.context.screen).toBe('more');
  expect(row.context.spec.name).toBe('Diary');
  expect(row.context.bindings.entries.table).toBe('entries');
  expect(JSON.stringify(row)).not.toContain('SECRET-ROW-TEXT');
});

test('shake opens the sheet once the toggle is on, but not twice', async ({ page }) => {
  await start(page);
  await openFeedbackReview(page);
  const toggle = page.getByRole('switch', { name: 'Shake to send feedback' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('onebase.shakeFeedback'))).toBe('1');
  // A shake is a few strong swings a short moment apart (one reading per swing counts).
  const shakeIt = () => page.evaluate(async () => {
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? 20 : -20;
      dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: s, y: s / 2, z: 0 }, accelerationIncludingGravity: { x: s, y: s / 2, z: 9.8 } }));
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  await shakeIt();
  await expect(page.getByRole('dialog', { name: 'Send feedback' })).toHaveCount(1);
  await shakeIt();
  await expect(page.getByRole('dialog', { name: 'Send feedback' })).toHaveCount(1);
});

test('with a configured inbox, uploads wait for the opt-in, then go out as one POST', async ({ page }) => {
  const calls = await interceptInbox(page);
  await start(page);
  await setInbox(page);
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send feedback', exact: true });
  await sheet.locator('textarea[name="fbnote"]').fill('Uploads please');
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: await pngBuffer(page) });
  await expect(sheet.locator('.fb-thumb img')).toHaveCount(1);
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  expect(calls).toHaveLength(0);
  const consent = consentDialog(page);
  await expect(consent).toBeVisible();
  await expect(consent).toContainText('screenshots that may show your data');
  await expect(consent).toContainText('leaves this device');
  await consent.getByRole('button', { name: 'Allow uploads' }).click();
  await expect(page.locator('.toast')).toHaveText('Feedback sent');
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://inbox.test/functions/v1/feedback');
  expect(calls[0].method).toBe('POST');
  expect(calls[0].headers.apikey).toBeUndefined();
  expect(calls[0].headers.authorization).toBeUndefined();
  expect(calls[0].headers['content-type']).toBe('application/json');
  const body = JSON.parse(calls[0].body);
  expect(body.note).toBe('Uploads please');
  expect(body.images).toHaveLength(1);
  expect(Buffer.from(body.images[0], 'base64').subarray(0, 3).toString('hex')).toBe('ffd8ff');
  expect(body.app_version).toMatch(/^0\.\d+\.\d+$/);
  expect(body.device.viewport).toBe('390x844');
  expect(JSON.stringify(body)).not.toContain('SECRET-ROW-TEXT');
  const [row] = await stored(page);
  expect(row.status).toBe('sent');
  expect(row.images).toEqual([]);
  await openFeedbackReview(page);
  await expect(page.locator('#feedback-card')).toContainText('1 sent · 0 waiting');
  await expect(page.locator('#feedback-card')).toContainText("OneBase team's feedback inbox");
  const uploadToggle = page.getByRole('switch', { name: 'Upload feedback to the inbox' });
  await expect(uploadToggle).toHaveAttribute('aria-checked', 'true');
});

test('inbox opt-in defaults off; declining means no upload and the choice is remembered', async ({ page }) => {
  const calls = await interceptInbox(page);
  await start(page);
  await setInbox(page);
  await sendNote(page, 'Please do not upload this');
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  const consent = consentDialog(page);
  await expect(consent).toBeVisible();
  await expect(consent).toContainText('screenshots that may show your data');
  await expect(consent).toContainText('leaves this device');
  await consent.getByRole('button', { name: 'Keep on this device' }).click();
  await expect(page.locator('.toast')).toHaveText('Feedback stays on this device');
  expect(calls).toHaveLength(0);
  const [row] = await stored(page);
  expect(row.status).toBe('pending');
  expect(await page.evaluate(() => localStorage.getItem('onebase.feedbackInboxConsent'))).toBe('v2:0');

  await sendNote(page, 'Still on the device');
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  await expect(consentDialog(page)).toHaveCount(0);
  expect(calls).toHaveLength(0);
  const rows = await stored(page);
  expect(rows.every((r) => r.status === 'pending')).toBe(true);

  await openFeedbackReview(page);
  await expect(page.getByRole('switch', { name: 'Upload feedback to the inbox' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#feedback-card')).toContainText('Inbox uploads are off');
  await expect(page.getByRole('button', { name: 'Send waiting feedback' })).toHaveCount(0);
});

test('accepting inbox opt-in is remembered and later sends upload without asking again', async ({ page }) => {
  const calls = await interceptInbox(page);
  await start(page);
  await setInbox(page);
  await sendNote(page, 'First report');
  await consentDialog(page).getByRole('button', { name: 'Allow uploads' }).click();
  await expect(consentDialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).filter((r) => r.status === 'sent').length).toBe(1);
  expect(calls).toHaveLength(1);
  expect(await page.evaluate(() => localStorage.getItem('onebase.feedbackInboxConsent'))).toBe('v2:1');

  await sendNote(page, 'Second report');
  await expect(consentDialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).filter((r) => r.status === 'sent').length).toBe(2);
  expect(calls).toHaveLength(2);
});

test('an old enabled flag is not consent; the popup still appears and nothing uploads until v2 is accepted', async ({ page }) => {
  const calls = await interceptInbox(page);
  await start(page);
  await page.evaluate(() => { localStorage.setItem('onebase.feedbackInboxConsent', '1'); });
  await setInbox(page);
  await sendNote(page, 'From an old install');
  await expect(consentDialog(page)).toBeVisible();
  expect(calls).toHaveLength(0);
  expect((await stored(page))[0].status).toBe('pending');
});

test('no upload when inbox config is empty, even if a leftover v2 grant is present', async ({ page }) => {
  const calls = await interceptInbox(page);
  await start(page);
  await page.evaluate(() => { localStorage.setItem('onebase.feedbackInboxConsent', 'v2:1'); });
  await sendNote(page, 'Stays local');
  await expect(page.locator('.toast')).toHaveText('Feedback saved');
  await expect(consentDialog(page)).toHaveCount(0);
  expect(calls).toHaveLength(0);
  expect((await stored(page))[0].status).toBe('pending');
  await openFeedbackReview(page);
  await expect(page.locator('#feedback-card')).toContainText('Saved on this device');
  await expect(page.getByRole('button', { name: 'Send waiting feedback' })).toHaveCount(0);
});

test('dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await start(page);
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send feedback' });
  await sheet.locator('textarea[name="fbnote"]').fill('The button is hard to see');
  await sheet.locator('input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: await pngBuffer(page) });
  await expect(sheet.locator('.fb-thumb img')).toHaveCount(1);
  await sheet.getByText('What gets sent').click();
  await page.screenshot({ path: '/tmp/claude-0/-home-user-onebase-demo/df610a77-95ac-5f64-a9a3-f8975904589e/scratchpad/fb-dark.png' });
});
