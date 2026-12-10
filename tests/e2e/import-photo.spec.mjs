// Photo import (0.9.0, L5): a photo of a receipt or a log, read by the AI into rows, with the free server and Anthropic mocked
// (no network, no spend, no live model). Covers: the per-send tap (nothing is sent until "Send", and again for every photo),
// the one-time disclosure, shrinking (long edge, size) and EXIF removal in the real browser canvas, the request checked by the
// real server validator, the rows landing through the usual confirm, and Undo taking them out again. Own key goes straight
// to Anthropic with an image block.
import { test, expect } from '@playwright/test';
import { checkPhotoRequest } from '../../supabase/functions/_shared/photo.js';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const GYM = {
  name: 'Gym', icon: '🏋️', description: 'Lifts', minVersion: '0.7.0',
  needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }],
  screens: [{ id: 'home', title: 'Lifts', blocks: [{ type: 'list', slot: 'lifts', title: 'Lifts', cols: { title: 'exercise', value: 'reps' } }] }],
};
const TABLE = { columns: ['day', 'exercise', 'weight', 'reps'], rows: [['2024-03-01', 'Squat', 100, 5], ['2024-03-01', 'Bench Press', 62.5, 6], ['2024-03-03', 'Deadlift', 140, 3]] };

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

// A big (3000 x 2000) JPEG made in the page, with a fake EXIF block (camera and GPS text) in an APP1 segment after SOI.
async function bigJpegWithExif(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 3000, 2000);
    g.fillStyle = '#000'; g.font = '90px sans-serif';
    ['Squat 100 x 5', 'Bench Press 62.5 x 6', 'Deadlift 140 x 3'].forEach((t, i) => g.fillText(t, 200, 400 + i * 200));
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgb(${(i * 37) % 255},${(i * 91) % 255},${(i * 13) % 255})`; g.fillRect((i * 53) % 3000, (i * 29) % 2000, 6, 6); }
    const url = c.toDataURL('image/jpeg', 0.95);
    const bin = atob(url.split(',')[1]);
    const u8 = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const exif = new TextEncoder().encode('Exif\0\0MM GPSLatitude 40.7128 GPSLongitude -74.0060 Make Acme CameraSerial ZQX-SERIAL-9917');
    const seg = new Uint8Array(4 + exif.length);
    seg.set([0xFF, 0xE1, (exif.length + 2) >> 8, (exif.length + 2) & 255]); seg.set(exif, 4);
    const out = new Uint8Array(u8.length + seg.length);
    out.set(u8.slice(0, 2)); out.set(seg, 2); out.set(u8.slice(2), 2 + seg.length);
    let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}
// Width and height from the first SOF marker of a JPEG.
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

async function mockFree(page, table = TABLE) {
  const sent = []; const direct = [];
  await page.route(API, (route) => { direct.push(route.request().postData()); return route.abort(); });
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    let valid = true; try { checkPhotoRequest(body); } catch { valid = false; }
    sent.push({ body, valid });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ table, usage: { input_tokens: 2600, output_tokens: 240 } }) });
  });
  return { sent, direct };
}
const sheet = (page) => page.locator('.sheet.import');
const rows = (page) => page.evaluate(async () => (await import('/js/db.js')).query('SELECT day, exercise, weight, reps FROM lifts ORDER BY id'));
async function pickPhoto(page, buffer, { camera = false } = {}) {
  await openImport(page);
  await expect(sheet(page)).toContainText('Import data');
  const input = page.locator(camera ? 'input[data-change="import-photo"][capture]' : 'input[data-change="import-photo"]:not([capture])');
  await input.setInputFiles({ name: 'log.jpg', mimeType: 'image/jpeg', buffer });
  // Several apps can take rows; the person says which table the photo is for.
  await expect(sheet(page).locator('.imp-ask')).toBeVisible();
  await sheet(page).locator('[data-change="import-photo-target"]').selectOption('igym:lifts');
}

test('the photo choices: a camera input and a library input', async ({ page }) => {
  await setup(page);
  await openImport(page);
  const cam = page.locator('input[data-change="import-photo"][capture]');
  await expect(cam).toHaveAttribute('accept', 'image/*');
  await expect(cam).toHaveAttribute('capture', 'environment');
  await expect(page.locator('input[data-change="import-photo"]:not([capture])')).toHaveAttribute('accept', 'image/*');
});

test('free AI: nothing is sent until Send; the photo is shrunk, EXIF removed; rows land after the usual confirm; Undo removes them', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  await pickPhoto(page, await bigJpegWithExif(page), { camera: true });
  await expect(sheet(page).locator('h2')).toHaveText('Read a photo');
  await expect(sheet(page).locator('.imp-photo-preview')).toBeVisible();
  const card = sheet(page).locator('.imp-ask');
  await expect(card).toContainText('Send this photo to the AI to read it? It leaves your device.');
  await expect(sheet(page).locator('[data-change="import-photo-target"]')).toHaveValue('igym:lifts');
  expect(m.sent).toHaveLength(0);
  await card.locator('[data-act="import-photo-send"]').click();
  // The usual confirm sheet, with what was read.
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await expect(sheet(page).locator('.imp-ai')).toContainText('Read from your photo by the AI');
  await expect(sheet(page).locator('.imp-preview')).toContainText('Bench Press');
  await expect(sheet(page).locator('[data-change="import-col"][data-i="1"]')).toHaveValue('exercise');
  // What was sent: one JPEG, long edge 1568, at most 1.5 MB, no EXIF, accepted by the real server validator.
  expect(m.sent).toHaveLength(1);
  const b = m.sent[0].body;
  expect(m.sent[0].valid).toBe(true);
  expect(b.kind).toBe('photo');
  expect(Object.keys(b).sort()).toEqual(['device', 'effort', 'image', 'kind', 'model', 'system', 'target']);
  expect(b.image.media_type).toBe('image/jpeg');
  const bytes = Buffer.from(b.image.data, 'base64');
  expect(bytes.length).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xFF, 0xD8, 0xFF]));
  expect(jpegSize(bytes)).toEqual({ w: 1568, h: 1045 });
  const latin = bytes.toString('latin1');
  expect(latin).not.toContain('Exif');
  expect(latin).not.toContain('GPS');
  expect(latin).not.toContain('ZQX-SERIAL');
  expect(b.target).toMatchObject({ interfaceId: 'igym', table: 'lifts' });
  expect(JSON.stringify(b.target)).not.toContain('Squat');
  expect(m.direct).toEqual([]);
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 3, skipped 0 duplicates');
  expect(await rows(page)).toEqual([
    { day: '2024-03-01', exercise: 'Squat', weight: 100, reps: 5 },
    { day: '2024-03-01', exercise: 'Bench Press', weight: 62.5, reps: 6 },
    { day: '2024-03-03', exercise: 'Deadlift', weight: 140, reps: 3 },
  ]);
  const imp = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT kind, source FROM _ob_imports')[0]);
  expect(imp.kind).toBe('photo');
  expect(imp.source).toMatch(/^Photo/);
  // The AI call is in the metrics: 2600 in and 240 out on Sonnet = $0.0076
  const ai = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT kind, path, model, tokens_in, tokens_out, import_id FROM _ob_import_ai')[0]);
  expect(ai).toMatchObject({ kind: 'photo', path: 'free', model: 'claude-sonnet-5-5', tokens_in: 2600, tokens_out: 240 });
  expect(ai.import_id).toBeTruthy();
  // Undo from the toast removes exactly those rows.
  await page.locator('.toast.undo [data-act="undo-import"]').click();
  await expect.poll(async () => (await rows(page)).length).toBe(0);
});

test('the tap is asked every time: Cancel sends nothing, and a second photo asks again', async ({ page }) => {
  await setup(page);
  const m = await mockFree(page);
  const img = await bigJpegWithExif(page);
  await pickPhoto(page, img);
  await sheet(page).locator('.imp-ask [data-act="close-sheet"]').click();
  await expect(sheet(page)).toHaveCount(0);
  expect(m.sent).toHaveLength(0);
  // Send one, import it, then a second photo asks again.
  await pickPhoto(page, img);
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 3');
  expect(m.sent).toHaveLength(1);
  await pickPhoto(page, img);
  await expect(sheet(page).locator('.imp-ask')).toContainText('Send this photo to the AI to read it?');
  expect(m.sent).toHaveLength(1);
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  expect(m.sent).toHaveLength(2);
  // Same rows again: all duplicates.
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 0, skipped 3 duplicates');
});

test('the one-time disclosure comes first; "Not now" sends nothing', async ({ page }) => {
  await setup(page, { consent: false });
  const m = await mockFree(page);
  await pickPhoto(page, await bigJpegWithExif(page));
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await expect(page.locator('.sheet.ai-consent')).toBeVisible();
  await page.locator('[data-act="ai-consent-no"]').click();
  await expect(sheet(page).locator('.error')).toContainText('Nothing was sent');
  expect(m.sent).toHaveLength(0);
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await page.locator('[data-act="ai-consent-yes"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  expect(m.sent).toHaveLength(1);
});

test('own key: straight to Anthropic with an image block, never the free server', async ({ page }) => {
  await setup(page, { key: true });
  const direct = [];
  const free = [];
  await page.route(FREE, (route) => { free.push(1); return route.abort(); });
  await page.route(API, async (route) => {
    direct.push(JSON.parse(route.request().postData()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(TABLE) }], usage: { input_tokens: 2600, output_tokens: 240 } }) });
  });
  await pickPhoto(page, await bigJpegWithExif(page));
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  expect(free).toHaveLength(0);
  expect(direct).toHaveLength(1);
  expect(direct[0]).toMatchObject({ model: 'claude-sonnet-5-5', stream: false });
  const [img, txt] = direct[0].messages[0].content;
  expect(img).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
  expect(txt.text).toContain('"igym", "Gym", "lifts"');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 3');
  const ai = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT path FROM _ob_import_ai')[0]);
  expect(ai.path).toBe('own');
});

test('a photo with nothing readable says so and can be sent again; the table can be chosen', async ({ page }) => {
  await setup(page);
  await mockFree(page, null);
  await pickPhoto(page, await bigJpegWithExif(page));
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await expect(sheet(page).locator('.error')).toContainText('No rows could be read from that photo');
  await expect(sheet(page).locator('[data-act="import-photo-send"]')).toBeEnabled();
  await expect(sheet(page).locator('h2')).toHaveText('Read a photo');
});

test('a file that is not an image is refused by the picker path with a plain message', async ({ page }) => {
  await setup(page);
  await mockFree(page);
  await openImport(page);
  await page.locator('input[data-change="import-photo"]:not([capture])').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not really a jpeg') });
  await expect(sheet(page).locator('.error')).toContainText(/Couldn't open that photo/);
});

test('no AI path (no key, free AI off): a photo says it needs AI', async ({ page }) => {
  await page.addInitScript(() => { window.__obAiConfig = { endpoint: '' }; });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await openImport(page);
  await page.locator('input[data-change="import-photo"]:not([capture])').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]) });
  await expect(sheet(page).locator('.error')).toContainText('needs AI');
});
