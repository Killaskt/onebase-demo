// Android share-to-OneBase (0.9.0, L6) in a real browser. The share itself is simulated two ways: by calling the service
// worker's handler (js/share-core.js handleSharePost, the same function sw.js runs) with a multipart POST and then opening
// ./?share=1 as the 303 would; and once through the real service worker with a real POST to ./share-target. The free AI
// server is mocked (no network, no live model).
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

test.use({ viewport: { width: 390, height: 844 } });

const FREE = 'https://free.test/functions/v1/ai';
const API = 'https://api.anthropic.com/v1/messages';
const GYM = {
  name: 'Gym', icon: '🏋️', description: 'Lifts', minVersion: '0.7.0',
  needs: [{ slot: 'lifts', access: 'delete', columns: [{ key: 'day', kind: 'date' }, { key: 'exercise', kind: 'text' }, { key: 'weight', kind: 'number' }, { key: 'reps', kind: 'number' }, { key: 'note', kind: 'text' }] }],
  screens: [{ id: 'home', title: 'Lifts', blocks: [{ type: 'list', slot: 'lifts', title: 'Lifts', cols: { title: 'exercise', value: 'reps' } }] }],
};
const AI_MAPPING = { target: { interfaceId: 'igym', table: 'lifts' }, columns: { Date: { to: 'day', as: 'date', dateFormat: 'YMD' }, 'Exercise Name': { to: 'exercise', as: 'text' }, Weight: { to: 'weight', as: 'number' }, Reps: { to: 'reps', as: 'number' } } };
const CSV = 'Date,Exercise Name,Weight,Reps\n2024-03-01,Squat,100,5\n2024-03-01,Bench Press,62.5,6\n';

async function setup(page) {
  await page.addInitScript((url) => { window.__obAiConfig = { endpoint: url }; localStorage.setItem('onebase.aiConsent', '2'); }, FREE);
  await page.route(API, (route) => route.abort());
  await page.route(FREE, async (route) => {
    const body = JSON.parse(route.request().postData());
    const reply = body.kind === 'photo'
      ? { table: { columns: ['day', 'exercise', 'weight', 'reps'], rows: [['2024-03-05', 'Row', 60, 8]] }, usage: { input_tokens: 2000, output_tokens: 100 } }
      : { mapping: AI_MAPPING, usage: { input_tokens: 900, output_tokens: 80 } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply) });
  });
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

// What the service worker does with the share POST: its handler, then the redirect it answers with. Returns the Location.
async function share(page, { files = [], text = '', title = '' }) {
  return page.evaluate(async ({ files, text, title }) => {
    const S = globalThis.OneBaseShare;
    const fd = new FormData();
    if (title) fd.append('title', title);
    if (text) fd.append('text', text);
    for (const f of files) fd.append('file', new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const scope = new URL('./', location.href).href;
    const res = await S.handleSharePost(new Request(new URL('share-target', scope).href, { method: 'POST', body: fd }), { save: S.saveShare, scope });
    return { status: res.status, location: res.headers.get('location') };
  }, { files: files.map((f) => ({ ...f, b64: Buffer.from(f.data).toString('base64') })), text, title });
}
const sheet = (page) => page.locator('.sheet.import');
const rows = (page) => page.evaluate(async () => (await import('/js/db.js')).query('SELECT day, exercise, weight, reps FROM lifts ORDER BY id'));
const open = async (page, loc) => { await page.goto(loc); await expect(page.locator('.tile[data-id="igym"], .sheet, .toast').first()).toBeVisible(); };

test('a shared CSV file opens the import sheet on it, and the URL is cleaned', async ({ page }) => {
  await setup(page);
  const r = await share(page, { files: [{ name: 'strong.csv', type: 'text/csv', data: CSV }] });
  expect(r.status).toBe(303);
  expect(r.location).toMatch(/\/\?share=1$/);
  await open(page, r.location);
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await expect(sheet(page)).toContainText('strong.csv · 2 rows · 4 columns');
  expect(new URL(page.url()).search).toBe('');
  await sheet(page).locator('[data-act="import-samples-no"]').click();
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 2, skipped 0 duplicates');
  expect((await rows(page))[1]).toEqual({ day: '2024-03-01', exercise: 'Bench Press', weight: 62.5, reps: 6 });
  // The share was taken: reloading the same URL finds nothing and says so.
  await open(page, r.location);
  await expect(page.locator('.toast')).toContainText("Couldn't read what was shared");
});

test('shared text (and a vague file type decided by its name) goes in like pasted text', async ({ page }) => {
  await setup(page);
  let r = await share(page, { text: CSV, title: 'Workout export' });
  await open(page, r.location);
  await expect(sheet(page)).toContainText('Shared text · 2 rows · 4 columns');
  r = await share(page, { files: [{ name: 'export.csv', type: 'application/octet-stream', data: CSV }] });
  await open(page, r.location);
  await expect(sheet(page)).toContainText('export.csv · 2 rows · 4 columns');
});

test('a shared photo goes to the photo path: the per-send tap comes first, then the rows, then the usual confirm and Undo', async ({ page }) => {
  await setup(page);
  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#000'; g.fillText('Row 60 x 8', 50, 50);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const sent = [];
  await page.route(FREE, async (route) => { sent.push(JSON.parse(route.request().postData()).kind); await route.fallback(); });
  const r = await share(page, { files: [{ name: 'IMG_1.jpg', type: 'image/jpeg', data: Buffer.from(jpeg, 'base64') }] });
  await open(page, r.location);
  await expect(sheet(page).locator('h2')).toHaveText('Read a photo');
  await expect(sheet(page).locator('.imp-ask')).toContainText('Send this photo to the AI to read it? It leaves your device.');
  expect(sent).toEqual([]);
  await sheet(page).locator('[data-change="import-photo-target"]').selectOption('igym:lifts');
  await sheet(page).locator('[data-act="import-photo-send"]').click();
  await expect(sheet(page).locator('h2')).toHaveText('How should we read this?');
  await sheet(page).locator('[data-act="import-confirm"]').click();
  await expect(page.locator('.toast.undo')).toContainText('Imported 1');
  expect(await rows(page)).toEqual([{ day: '2024-03-05', exercise: 'Row', weight: 60, reps: 8 }]);
  expect(sent).toEqual(['photo']);
  await page.locator('.toast.undo [data-act="undo-import"]').click();
  await expect.poll(async () => (await rows(page)).length).toBe(0);
});

test('a link or a file OneBase cannot read says so and opens no sheet', async ({ page }) => {
  await setup(page);
  let r = await share(page, { text: 'https://docs.google.com/spreadsheets/d/abc' });
  await open(page, r.location);
  await expect(page.locator('.toast')).toContainText("That is a link");
  await expect(sheet(page)).toHaveCount(0);
  r = await share(page, { files: [{ name: 'a.pdf', type: 'application/pdf', data: '%PDF-1.4' }] });
  await open(page, r.location);
  await expect(page.locator('.toast')).toContainText('OneBase reads CSV, TSV, JSON and text files, and photos');
});

test('the real service worker catches a POST to ./share-target, keeps it and answers 303 to ./?share=1', async ({ page }) => {
  await setup(page);
  // Wait for the service worker to control this page (it claims clients when it activates).
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const out = await page.evaluate(async (csv) => {
    const fd = new FormData();
    fd.append('file', new File([csv], 'shared.csv', { type: 'text/csv' }));
    const res = await fetch('./share-target', { method: 'POST', body: fd, redirect: 'manual' });
    return { type: res.type };
  }, CSV);
  expect(out.type).toBe('opaqueredirect'); // the 303 the worker answered with
  const kept = await page.evaluate(async () => { const r = await globalThis.OneBaseShare.takeShare(); return r && r.files.map((f) => f.name); });
  expect(kept).toEqual(['shared.csv']);
  // And the manifest is what the browser reads to offer OneBase in the share sheet.
  const manifest = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
  expect(manifest.share_target.action).toBe('./share-target');
});
