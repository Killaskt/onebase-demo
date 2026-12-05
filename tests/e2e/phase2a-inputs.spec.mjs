// Phase 2a (0.5.0) section A at 390 px: whole numbers, steppers in forms and the edit sheet, the edit sheet keeping
// field settings, choice (segmented control and chips), rating, slider, duration, and the touch return key in the chat box.
import { test, expect } from '@playwright/test';

const SPEC = {
  name: 'Inputs', icon: '🧪', color: '#2b8a3e', description: 'Phase 2a inputs', minVersion: '0.5.0',
  needs: [{
    slot: 'logs', label: 'Logs', access: 'write', columns: [
      { key: 'name', kind: 'text' },
      { key: 'reps', kind: 'number', whole: true },
      { key: 'kind', kind: 'choice', options: ['Strength', 'Technique', 'Cardio'] },
      { key: 'muscle', kind: 'choice', options: ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'] },
      { key: 'rating', kind: 'number', whole: true },
      { key: 'effort', kind: 'number' },
      { key: 'length', kind: 'duration' },
    ],
  }],
  screens: [{ id: 'home', title: 'Inputs', blocks: [
    { type: 'form', slot: 'logs', title: 'Log', fields: [
      { col: 'name', options: ['Squat', 'Bench', 'Row'] },
      { col: 'reps', control: 'stepper', min: 1, max: 30, step: 2 },
      { col: 'kind' },
      { col: 'muscle', optional: true },
      { col: 'rating', control: 'rating', optional: true },
      { col: 'effort', control: 'slider', min: 0, max: 10, step: 1 },
      { col: 'length', optional: true },
    ] },
    { type: 'list', slot: 'logs', title: 'Entries', edit: true, limit: 20, sort: { col: 'name', dir: 'asc' }, cols: { title: 'name', subtitle: 'kind', value: 'length' } },
  ] }],
};
const FORM = 'form[data-form="home.0"]';
const rowsOf = (page) => page.evaluate(async () => { const db = await import('/js/db.js'); await db.whenSaved(); return db.query('SELECT * FROM logs ORDER BY id'); });

async function setup(page, { seedRow = false } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ SPEC, seedRow }) => {
    const db = await import('/js/db.js');
    db.createTable('logs', SPEC.needs[0].columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iinputs', JSON.stringify(SPEC), JSON.stringify({ logs: { table: 'logs', access: 'write', columns: Object.fromEntries(SPEC.needs[0].columns.map((c) => [c.key, c.key])) } }), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iinputs', JSON.stringify(SPEC), 'Installed', new Date().toISOString()]);
      if (seedRow) exec("INSERT INTO logs (name, reps, kind, muscle, rating, effort, length) VALUES ('Bench', 8, 'Technique', 'Back', 3, 6, 95)");
    });
    await db.whenSaved();
  }, { SPEC, seedRow });
  await page.reload();
  await expect(page.locator('.tile[data-id="iinputs"], .iface-scroll').first()).toBeVisible();
  if (await page.locator('.tile[data-id="iinputs"]').count()) await page.locator('.tile[data-id="iinputs"]').click();
  await expect(page.locator(FORM)).toBeVisible();
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('a whole column asks for the numeric keypad; a stepper in a normal form changes the value', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const reps = page.locator(`${FORM} input[name="reps"]`);
  await expect(reps).toHaveAttribute('inputmode', 'numeric');
  await expect(reps).toHaveAttribute('step', '2');
  await expect(reps).toHaveAttribute('type', 'number');
  const up = page.locator(`${FORM} .step-field [data-act="step"][data-dir="1"]`);
  const down = page.locator(`${FORM} .step-field [data-act="step"][data-dir="-1"]`);
  expect((await up.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect((await up.boundingBox()).width).toBeGreaterThanOrEqual(44);
  // visibly a field, even with nothing in it (optional here, so no prefill)
  await expect(reps).toHaveValue('1'); // required with min 1: prefilled
  await reps.fill('');
  await expect(reps).toHaveAttribute('placeholder', '0');
  expect((await reps.boundingBox()).width).toBeGreaterThan(40);
  expect((await reps.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await up.click(); // empty: starts from min (1) and adds the step
  await expect(reps).toHaveValue('3');
  await up.click();
  await expect(reps).toHaveValue('5');
  await down.click();
  await expect(reps).toHaveValue('3');
  for (let i = 0; i < 20; i++) await down.click();
  await expect(reps).toHaveValue('1'); // clamped to min
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('segmented control and chips: tap and arrow keys, saved values in the DB', async ({ page }) => {
  await setup(page);
  const kind = page.locator(`${FORM} [role="radiogroup"]`).filter({ has: page.locator('input[name="kind"]') });
  await expect(kind).toHaveClass(/seg/); // 3 short options: segmented
  await expect(kind.getByRole('radio')).toHaveCount(3);
  await expect(kind.getByRole('radio', { name: 'Strength' })).toHaveAttribute('aria-checked', 'true'); // required: first preselected
  expect((await kind.getByRole('radio').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
  await kind.getByRole('radio', { name: 'Technique' }).click();
  await expect(kind.getByRole('radio', { name: 'Technique' })).toHaveAttribute('aria-checked', 'true');
  await expect(kind.getByRole('radio', { name: 'Strength' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('ArrowRight');
  await expect(kind.getByRole('radio', { name: 'Cardio' })).toHaveAttribute('aria-checked', 'true');
  await expect(kind.getByRole('radio', { name: 'Cardio' })).toBeFocused();
  await page.keyboard.press('ArrowRight'); // wraps around
  await expect(kind.getByRole('radio', { name: 'Strength' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(kind.getByRole('radio', { name: 'Cardio' })).toHaveAttribute('aria-checked', 'true');
  await expect(kind.locator('input[name="kind"]')).toHaveValue('Cardio');

  const muscle = page.locator(`${FORM} [role="radiogroup"]`).filter({ has: page.locator('input[name="muscle"]') });
  await expect(muscle).toHaveClass(/choice-chips/); // 6 options: chips
  await expect(muscle.getByRole('radio')).toHaveCount(7); // 6 + None (optional)
  await expect(muscle.getByRole('radio', { name: 'None' })).toHaveAttribute('aria-checked', 'true');
  await muscle.getByRole('radio', { name: 'Legs' }).click();
  await expect(muscle.locator('input[name="muscle"]')).toHaveValue('Legs');
  await page.keyboard.press('ArrowDown');
  await expect(muscle.getByRole('radio', { name: 'Shoulders' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(muscle.locator('input[name="muscle"]')).toHaveValue('Arms');
  const wraps = await muscle.evaluate((el) => new Set([...el.querySelectorAll('[role="radio"]')].map((b) => b.getBoundingClientRect().top)).size);
  expect(wraps).toBeGreaterThan(1); // chips wrap onto more than one line at 390 px
  expect(await noOverflow(page)).toBe(true);

  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect(page.locator('.toast')).toContainText('Saved to logs');
  const [r] = await rowsOf(page);
  expect(r.kind).toBe('Cardio');
  expect(r.muscle).toBe('Arms');
  expect(r.reps).toBe(5);
  // Optional chips: choosing None saves NULL
  await page.locator(`${FORM} [role="radio"][data-value=""]`).click();
  await page.locator(`${FORM} input[name="reps"]`).fill('7');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(async () => (await rowsOf(page)).length).toBe(2);
  expect((await rowsOf(page))[1].muscle).toBeNull();
});

test('rating: tap sets, tapping the same star clears, arrow keys move; value saved', async ({ page }) => {
  await setup(page);
  const grp = page.locator(`${FORM} .rating`);
  await expect(grp).toHaveAttribute('role', 'radiogroup');
  await expect(grp.getByRole('radio')).toHaveCount(5);
  const hid = grp.locator('input[name="rating"]');
  await expect(hid).toHaveValue('');
  await grp.getByRole('radio', { name: '4 stars' }).click();
  await expect(hid).toHaveValue('4');
  await expect(grp.getByRole('radio', { name: '4 stars' })).toHaveAttribute('aria-checked', 'true');
  await expect(grp.locator('.star.on')).toHaveCount(4);
  await grp.getByRole('radio', { name: '4 stars' }).click(); // same star again clears
  await expect(hid).toHaveValue('');
  await expect(grp.locator('.star.on')).toHaveCount(0);
  await grp.getByRole('radio', { name: '2 stars' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(hid).toHaveValue('3');
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(async () => (await rowsOf(page)).length).toBe(1);
  expect((await rowsOf(page))[0].rating).toBe(3);
  // a second entry with the rating cleared stores NULL
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(async () => (await rowsOf(page)).length).toBe(2);
  expect((await rowsOf(page))[1].rating).toBeNull();
});

test('slider: starts in the middle, shows its value, and the value is saved', async ({ page }) => {
  await setup(page);
  const slider = page.locator(`${FORM} input[type="range"][name="effort"]`);
  const out = page.locator(`${FORM} .slider-val`);
  await expect(slider).toHaveValue('5');
  await expect(out).toHaveText('5');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(out).toHaveText('7');
  expect((await slider.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(async () => (await rowsOf(page)).length).toBe(1);
  expect((await rowsOf(page))[0].effort).toBe(7);
});

test('duration: 1:30 is stored as 90 and shows as 1:30 in the list; bad input is refused', async ({ page }) => {
  await setup(page);
  const len = page.locator(`${FORM} input[name="length"]`);
  await expect(len).not.toHaveAttribute('inputmode', /.+/);
  await expect(len).toHaveAttribute('placeholder', 'min or m:ss');
  await expect(page.locator(`${FORM} .field-sub`, { hasText: 'mm:ss' })).toHaveCount(0);
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await len.fill('1:75');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect(page.locator('.toast')).toContainText('must look like mm:ss');
  expect(await rowsOf(page)).toHaveLength(0);
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} input[name="length"]`).fill('1:30');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect(page.locator('.item .item-value')).toHaveText('1:30');
  const [r] = await rowsOf(page);
  expect(r.length).toBe(90);
  // plain minutes: 90 -> 90 minutes -> 1:30:00
  await page.locator(`${FORM} input[name="reps"]`).fill('5');
  await page.locator(`${FORM} input[name="length"]`).fill('90');
  await page.locator(`${FORM} button[type="submit"]`).click();
  await expect.poll(async () => (await rowsOf(page)).length).toBe(2);
  expect((await rowsOf(page))[1].length).toBe(5400);
  await expect(page.locator('.item .item-value').filter({ hasText: '1:30:00' })).toHaveCount(1);
});

test('the edit sheet keeps the form settings: options, choice controls, rating, slider, stepper and duration', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page, { seedRow: true });
  await expect(page.locator('.item .item-value')).toHaveText('1:35');
  await page.locator('.item', { hasText: 'Bench' }).click();
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toBeVisible();
  // options on a text column stay a select with the same options
  const name = sheet.locator('select[name="name"]');
  await expect(name).toHaveValue('Bench');
  await expect(name.locator('option')).toHaveText(['Squat', 'Bench', 'Row']);
  // choice columns: radio groups with the stored value checked
  const kind = sheet.locator('[role="radiogroup"]').filter({ has: page.locator('input[name="kind"]') });
  await expect(kind.getByRole('radio', { name: 'Technique' })).toHaveAttribute('aria-checked', 'true');
  const muscle = sheet.locator('[role="radiogroup"]').filter({ has: page.locator('input[name="muscle"]') });
  await expect(muscle.getByRole('radio', { name: 'Back' })).toHaveAttribute('aria-checked', 'true');
  // stepper: step 2, min 1, max 30
  const reps = sheet.locator('input[name="reps"]');
  await expect(reps).toHaveValue('8');
  await expect(reps).toHaveAttribute('max', '30');
  await expect(reps).toHaveAttribute('inputmode', 'numeric');
  await sheet.locator('[data-act="step"][data-dir="1"]').click();
  await expect(reps).toHaveValue('10');
  // rating and slider
  await expect(sheet.locator('.rating .star.on')).toHaveCount(3);
  await sheet.getByRole('radio', { name: '5 stars' }).click();
  const eff = sheet.locator('input[type="range"][name="effort"]');
  await expect(eff).toHaveValue('6');
  await eff.focus();
  await page.keyboard.press('ArrowRight');
  await expect(sheet.locator('.slider-val')).toHaveText('7');
  // duration shows as m:ss and is editable
  const len = sheet.locator('input[name="length"]');
  await expect(len).toHaveValue('1:35');
  await len.fill('2:00');
  // a change of choice
  await kind.getByRole('radio', { name: 'Cardio' }).click();
  await muscle.getByRole('radio', { name: 'None' }).click();
  expect(await noOverflow(page)).toBe(true);
  await sheet.locator('button[type="submit"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Saved to logs');
  const [r] = await rowsOf(page);
  expect(r).toMatchObject({ name: 'Bench', reps: 10, kind: 'Cardio', muscle: null, rating: 5, effort: 7, length: 120 });
  await expect(page.locator('.item .item-value')).toHaveText('2:00');
  // the sheet re-opens with the saved values
  await page.locator('.item', { hasText: 'Bench' }).click();
  await expect(page.locator('.sheet.edit input[name="reps"]')).toHaveValue('10');
  await expect(page.locator('.sheet.edit').getByRole('radio', { name: 'Cardio' })).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('the edit sheet keyboard: arrow keys move a choice and typed values survive', async ({ page }) => {
  await setup(page, { seedRow: true });
  await page.locator('.item', { hasText: 'Bench' }).click();
  const sheet = page.locator('.sheet.edit');
  const kind = sheet.locator('[role="radiogroup"]').filter({ has: page.locator('input[name="kind"]') });
  await kind.getByRole('radio', { name: 'Technique' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(kind.getByRole('radio', { name: 'Strength' })).toHaveAttribute('aria-checked', 'true');
  await sheet.locator('input[name="length"]').fill('0:45');
  await sheet.locator('[data-act="delete-row"]').click(); // re-renders the sheet
  await sheet.locator('[data-act="cancel-delete"]').click();
  await expect(sheet.locator('input[name="length"]')).toHaveValue('0:45');
  await expect(kind.getByRole('radio', { name: 'Strength' })).toHaveAttribute('aria-checked', 'true');
  await sheet.locator('button[type="submit"]').click();
  await expect.poll(async () => (await rowsOf(page))[0].kind).toBe('Strength');
  expect((await rowsOf(page))[0].length).toBe(45);
});

test('touch device: the chat box has no enterkeyhint="send" and Enter inserts a new line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await page.locator('[data-act="new"]').first().click();
  const msg = page.locator('form[data-form="chat"] [name="msg"]');
  await expect(msg).toBeVisible();
  await expect(msg).not.toHaveAttribute('enterkeyhint', 'send');
  await msg.click();
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await expect(msg).toHaveValue('one\ntwo');
  await expect(page.locator('form[data-form="chat"] .send')).toBeEnabled();
  // it grows past the old 142 px cap, up to about 8 lines
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Enter'); await page.keyboard.type(`line ${i}`); }
  const h = (await msg.boundingBox()).height;
  expect(h).toBeGreaterThan(150);
  expect(h).toBeLessThanOrEqual(193);
});
