// Slice 4 / 0.4.0 phase 1a, section 6: a Workout built only from 1a pieces (flow, collection, card, line,
// stepper, toggle, actions insert / stamp / delete / finish). The spec is installed straight into the database.
import { test, expect } from '@playwright/test';
import { WORKOUT, WORKOUT_TABLES, workoutBindings } from '../fixtures/workout-spec.mjs';

const shot = process.env.SHOT_DIR;
const snap = (page, name) => (shot ? page.screenshot({ path: `${shot}/${name}.png`, scale: 'css' }) : null);

async function setup(page) {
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
  }, { spec: WORKOUT, tables: WORKOUT_TABLES, bindings: workoutBindings() });
  await page.reload();
  await page.locator('.tile[data-id="iwork"]').click();
}
const data = (page) => page.evaluate(async () => {
  const db = await import('/js/db.js');
  const q = (t) => db.query(`SELECT * FROM ${t} ORDER BY id`);
  return { workouts: q('workouts'), exercises: q('exercises'), sets: q('sets') };
});
const cards = (page) => page.locator('.coll[data-coll="active.1"] > .tcard');
const card = (page, i) => cards(page).nth(i);
const lineSummary = async (c) => c.locator('.tline').evaluateAll((ls) => ls.map((l) => ({
  weight: l.querySelector('.item-title').textContent,
  reps: l.querySelector('.step-val').textContent,
  done: l.querySelector('.tcheck').getAttribute('aria-checked'),
})));
// What the screen shows must equal what the database holds.
async function expectScreenMatchesDb(page) {
  const d = await data(page);
  await expect(cards(page)).toHaveCount(d.exercises.length);
  for (let i = 0; i < d.exercises.length; i++) {
    const ex = d.exercises[i];
    const c = card(page, i);
    await expect(c.locator('.tcard-title')).toHaveText(ex.name);
    await expect(c.locator('.tbadge')).toHaveCount(ex.done_at ? 1 : 0);
    const mine = d.sets.filter((s) => s.exercise === ex.id);
    expect(await lineSummary(c)).toEqual(mine.map((s) => ({ weight: String(s.weight), reps: String(s.reps), done: String(!!s.done) })));
  }
}

test('Workout: cards with sets, stepper, toggle, stamp, remove with confirm, undo, reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await setup(page);

  // Start the workout: the flow opens its active screen with the empty collection message.
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.locator('.tcard-title', { hasText: /^Workout$/ })).toBeVisible();
  await expect(page.locator('.coll-empty')).toContainText('No exercises yet');

  // + Exercise (Bench), + Squat. A screen-level insert with "$open" files them under this workout.
  await page.getByRole('button', { name: '+ Exercise' }).click();
  await page.getByRole('button', { name: '+ Squat' }).click();
  await expect(cards(page)).toHaveCount(2);
  let d = await data(page);
  expect(d.exercises.map((e) => [e.workout, e.name])).toEqual([[1, 'Bench'], [1, 'Squat']]);
  await expect(card(page, 0).locator('.coll-empty')).toHaveText('No sets yet');

  // + Set: "$parent" is the exercise whose card the button is in.
  await card(page, 0).getByRole('button', { name: '+ Set' }).click();
  await card(page, 0).getByRole('button', { name: '+ Set' }).click();
  await card(page, 1).getByRole('button', { name: '+ Set' }).click();
  d = await data(page);
  expect(d.sets.map((s) => [s.exercise, s.reps, s.weight, s.done])).toEqual([[1, 8, 60, 0], [1, 8, 60, 0], [2, 8, 60, 0]]);
  expect(d.sets[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  await expect(card(page, 0).locator('.tline')).toHaveCount(2);
  await expect(card(page, 1).locator('.tline')).toHaveCount(1);

  // Stepper: +/- on the reps of that set only, no page reload; the buttons are thumb sized.
  const line = card(page, 0).locator('.tline').first();
  const plus = line.getByRole('button', { name: /Reps up by 1/ });
  const box = await plus.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await plus.click();
  await plus.click();
  await line.getByRole('button', { name: /Reps down by 1/ }).click();
  await expect(line.locator('.step-val')).toHaveText('9');
  expect((await data(page)).sets.map((s) => s.reps)).toEqual([9, 8, 8]);
  // Stops at its max (99) and min (0).
  await page.evaluate(async () => { const db = await import('/js/db.js'); db.run('UPDATE sets SET reps = 99 WHERE id = 3'); await db.whenSaved(); });
  await page.reload();
  await expect(page.locator('.tcard-title', { hasText: /^Workout$/ })).toBeVisible();
  const last = card(page, 1).locator('.tline').first();
  await expect(last.getByRole('button', { name: /Reps up/ })).toBeDisabled();
  await last.getByRole('button', { name: /Reps down/ }).click();
  await expect(last.locator('.step-val')).toHaveText('98');

  // Toggle: a done set, checked and saved; its neighbours are untouched.
  const check = card(page, 0).locator('.tline').first().locator('.tcheck');
  const cb = await check.boundingBox();
  expect(cb.width).toBeGreaterThanOrEqual(44);
  await check.click();
  await expect(check).toHaveAttribute('aria-checked', 'true');
  expect((await data(page)).sets.map((s) => s.done)).toEqual([1, 0, 0]);

  // Done: stamp done_at on that exercise only; its badge shows the time.
  await card(page, 1).getByRole('button', { name: 'Done' }).click();
  await expect(card(page, 1).locator('.tbadge')).toBeVisible();
  d = await data(page);
  expect(d.exercises[0].done_at).toBeNull();
  expect(d.exercises[1].done_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  await expectScreenMatchesDb(page);

  await page.waitForTimeout(300);
  await snap(page, 's4b-cards');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(250);
  await snap(page, 's4b-cards-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // Remove the first exercise: the confirm lists its sets; nothing is deleted until confirmed.
  const before = await data(page);
  await card(page, 0).getByRole('button', { name: 'Remove' }).click();
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toContainText('Delete this row?');
  await expect(sheet).toContainText('2 rows in sets');
  expect(await data(page)).toEqual(before);
  await page.waitForTimeout(350);
  await snap(page, 's4b-remove');
  // "Keep it" closes the sheet and changes nothing.
  await sheet.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  expect(await data(page)).toEqual(before);
  await card(page, 0).getByRole('button', { name: 'Remove' }).click();
  await sheet.getByRole('button', { name: /Delete 3 rows/ }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 0).locator('.tcard-title')).toHaveText('Squat');
  d = await data(page);
  expect(d.exercises.map((e) => e.name)).toEqual(['Squat']);
  expect(d.sets.map((s) => s.exercise)).toEqual([2]);

  // Undo: the exercise and both sets come back with their original ids, and the screen shows them.
  await page.locator('.toast.undo').getByRole('button', { name: 'Undo' }).click();
  await expect(cards(page)).toHaveCount(2);
  expect(await data(page)).toEqual(before);
  await expectScreenMatchesDb(page);

  // Reload: still open on the workout, and everything matches the database.
  await page.evaluate(async () => (await import('/js/db.js')).whenSaved());
  await page.reload();
  await expect(page.locator('.tcard-title', { hasText: /^Workout$/ })).toBeVisible();
  expect(await data(page)).toEqual(before);
  await expectScreenMatchesDb(page);

  // Finish workout: sets its end, leaves the workout screen, and the data stays.
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  d = await data(page);
  expect(d.workouts[0].ended_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(d.sets).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('a delete with no children needs no confirm but offers Undo; a stale Remove says so instead of crashing', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await page.getByRole('button', { name: '+ Exercise' }).click();
  await expect(cards(page)).toHaveCount(1);
  await card(page, 0).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expect(page.locator('.toast.undo')).toContainText('Deleted');
  await page.locator('.toast.undo').getByRole('button', { name: 'Undo' }).click();
  await expect(cards(page)).toHaveCount(1);
  // Removed behind the screen's back: the tap explains itself and the screen recovers.
  await page.evaluate(async () => { const db = await import('/js/db.js'); db.run('DELETE FROM exercises'); });
  await card(page, 0).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.toast:not(.undo)')).toContainText('no longer exists');
  await expect(cards(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});
