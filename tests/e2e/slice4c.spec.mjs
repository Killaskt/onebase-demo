// Slice 4 / 0.4.1 phase 1b: the Workout with a child flow (exercises), two refs on sets, $last and `when`, end to end.
import { test, expect } from '@playwright/test';
import { WORKOUT_1B, WORKOUT_1B_TABLES, workout1bBindings } from '../fixtures/workout-1b.mjs';

const shot = process.env.SHOT_DIR;
const snap = (page, name) => (shot ? page.screenshot({ path: `${shot}/${name}.png`, scale: 'css' }) : null);

async function setup(page, spec = WORKOUT_1B) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ spec, tables, bindings }) => {
    const db = await import('/js/db.js');
    for (const [t, cols] of tables) db.createTable(t, cols);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iwork', JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iwork', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { spec, tables: WORKOUT_1B_TABLES, bindings: workout1bBindings() });
  await page.reload();
  await page.locator('.tile[data-id="iwork"]').click();
}
const data = (page) => page.evaluate(async () => {
  const db = await import('/js/db.js');
  const q = (t) => db.query(`SELECT * FROM ${t} ORDER BY id`);
  return { workouts: q('workouts'), exercises: q('exercises'), sets: q('sets') };
});
const cards = (page) => page.locator('.coll[data-coll="active.2"] > .tcard');
const card = (page, i) => cards(page).nth(i);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

test('Workout 1b: start, two exercises, $last copies the set, Done hides, finish with open children, reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await setup(page);

  // Start the workout; the exercise list is empty and the Add exercise card offers three starts.
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.locator('.coll-empty').first()).toContainText('No exercises yet');
  await expect(page.getByRole('button', { name: 'Finish workout' })).toBeVisible();

  // Two exercises, each a child flow row: start = now, done_at empty, ref to the open workout.
  await page.getByRole('button', { name: 'Bench press' }).click();
  await page.getByRole('button', { name: 'Squat' }).click();
  await expect(cards(page)).toHaveCount(2);
  let d = await data(page);
  expect(d.exercises.map((e) => [e.workout, e.name, e.done_at])).toEqual([[1, 'Bench press', null], [1, 'Squat', null]]);
  expect(d.exercises[0].started_at).toMatch(ISO);
  await expect(card(page, 0).locator('.tcard-title')).toHaveText('Bench press');

  // + Set on Bench press: nothing to copy yet (NULL), so the person sets 5 kg and 3 reps with the steppers.
  await card(page, 0).getByRole('button', { name: '+ Set' }).click();
  let line = card(page, 0).locator('.tline').first();
  await expect(line.locator('.step-val').first()).toContainText('—');
  const wPlus = line.getByRole('button', { name: /kg up/ });
  await wPlus.click(); await wPlus.click();
  const rPlus = line.getByRole('button', { name: /reps up/ });
  await rPlus.click(); await rPlus.click(); await rPlus.click();
  await expect(line.locator('.step-val').nth(0)).toContainText('5');
  await expect(line.locator('.step-val').nth(1)).toContainText('3');

  // + Set again: the new set copies weight and reps of the newest set of this exercise ($last).
  await card(page, 0).getByRole('button', { name: '+ Set' }).click();
  await expect(card(page, 0).locator('.tline')).toHaveCount(2);
  d = await data(page);
  expect(d.sets.map((s) => [s.workout, s.exercise, s.weight, s.reps, s.done])).toEqual([[1, 1, 5, 3, 0], [1, 1, 5, 3, 0]]);
  expect(d.sets[1].at).toMatch(ISO);
  // Squat's first set falls back to the newest set overall.
  await card(page, 1).getByRole('button', { name: '+ Set' }).click();
  d = await data(page);
  expect(d.sets[2]).toMatchObject({ workout: 1, exercise: 2, weight: 5, reps: 3 });
  // The set count on top follows the open workout through the `workout` ref.
  await expect(page.locator('.stat').first().locator('.stat-value')).toHaveText('3');

  // Done on Bench press: it settles (badge), and its Done and + Set buttons are gone. Squat keeps both.
  await expect(card(page, 0).getByRole('button', { name: 'Done' })).toBeVisible();
  await card(page, 0).getByRole('button', { name: 'Done' }).click();
  await expect(card(page, 0).getByRole('button', { name: 'Done' })).toHaveCount(0);
  await expect(card(page, 0).getByRole('button', { name: '+ Set' })).toHaveCount(0);
  await expect(card(page, 0).locator('.tbadge')).toBeVisible();
  await expect(card(page, 1).getByRole('button', { name: 'Done' })).toBeVisible();
  d = await data(page);
  expect(d.exercises[0].done_at).toMatch(ISO);
  expect(d.exercises[1].done_at).toBeNull();

  await page.waitForTimeout(300);
  await snap(page, 's4c-active');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(250);
  await snap(page, 's4c-active-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // Finish workout with Squat still open: the app asks. Cancel finishes nothing.
  await page.getByRole('button', { name: 'Finish workout' }).click();
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toContainText('1 exercise is still open. Finish them too?');
  await page.waitForTimeout(350);
  await snap(page, 's4c-finish-confirm');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  d = await data(page);
  expect(d.workouts[0].ended_at).toBeNull();
  expect(d.exercises[1].done_at).toBeNull();
  await expect(cards(page)).toHaveCount(2);

  // Again, and answer Yes: the workout and the open exercise are finished together, back on Home.
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await sheet.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  d = await data(page);
  expect(d.workouts[0].ended_at).toMatch(ISO);
  expect(d.exercises.map((e) => !!e.done_at)).toEqual([true, true]);

  // Reload: the data is what the screens showed, nothing is resumable, nothing else changed.
  await page.evaluate(async () => (await import('/js/db.js')).whenSaved());
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  await expect(page.locator('.active-bar')).toHaveCount(0);
  const after = await data(page);
  expect(after).toEqual(d);
  expect(after.sets).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('a second workout starts clean: the old open exercise does not come along', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await page.getByRole('button', { name: 'Squat' }).click();
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await page.locator('.sheet.edit').getByRole('button', { name: 'Yes' }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.locator('.coll-empty').first()).toContainText('No exercises yet');
  await page.getByRole('button', { name: 'Deadlift' }).click();
  await expect(cards(page)).toHaveCount(1);
  const d = await data(page);
  expect(d.exercises.map((e) => [e.workout, e.name])).toEqual([[1, 'Squat'], [2, 'Deadlift']]);
});

test('form fields with `when` show and hide live, and typing keeps its focus', async ({ page }) => {
  const spec = JSON.parse(JSON.stringify(WORKOUT_1B));
  spec.needs[1].columns.push({ key: 'kind', kind: 'text' }, { key: 'note', kind: 'text', optional: true });
  spec.screens[1].blocks.push({ type: 'form', slot: 'exercises', scope: 'open', title: 'Custom exercise', submit: 'Add', fields: [
    { col: 'name', label: 'Exercise' },
    { col: 'kind', label: 'Kind', options: ['strength', 'cardio'] },
    { col: 'note', label: 'Cardio note', optional: true, when: { col: 'kind', op: 'eq', value: 'cardio' } },
  ] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  const tables = [...WORKOUT_1B_TABLES];
  tables[1] = ['exercises', spec.needs[1].columns];
  const bindings = workout1bBindings();
  bindings.exercises.columns.kind = 'kind'; bindings.exercises.columns.note = 'note';
  await page.evaluate(async ({ spec, tables, bindings }) => {
    const db = await import('/js/db.js');
    for (const [t, cols] of tables) db.createTable(t, cols);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['iwork', JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['iwork', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { spec, tables, bindings });
  await page.reload();
  await page.locator('.tile[data-id="iwork"]').click();
  await page.getByRole('button', { name: 'Start workout' }).click();

  const form = page.locator('form.log-form');
  const note = form.locator('[data-when]');
  await expect(note).toBeHidden();
  const name = form.locator('input[name="name"]');
  await name.focus();
  await page.keyboard.type('Cable row');
  await form.locator('select[name="kind"]').selectOption('cardio');
  await expect(note).toBeVisible();
  // The name keeps its text; the page did not re-render.
  await expect(name).toHaveValue('Cable row');
  await form.locator('input[name="note"]').fill('Zone 2');
  await form.locator('select[name="kind"]').selectOption('strength');
  await expect(note).toBeHidden();
  await form.locator('select[name="kind"]').selectOption('cardio');
  await expect(form.locator('input[name="note"]')).toHaveValue('Zone 2');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(cards(page)).toHaveCount(1);
  const d = await data(page);
  expect(d.exercises.map((e) => [e.workout, e.name, e.kind, e.note, !!e.started_at])).toEqual([[1, 'Cable row', 'cardio', 'Zone 2', true]]);
});
