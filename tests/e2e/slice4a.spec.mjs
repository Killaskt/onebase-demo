// Slice 4 / 0.4.0 phase 1a: safe delete (cascade across interfaces, forced confirm, undo), batched saves,
// minVersion screen, boolean switches. Specs are installed straight into the database, like slice3.spec.mjs.
import { test, expect } from '@playwright/test';

const GYM = {
  name: 'Gym', icon: '🏋️', color: '#2b8a3e', description: 'Slice 4 test',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'delete', columns: [{ key: 'day', kind: 'text' }] },
    { slot: 'exercises', label: 'Exercises', access: 'delete', columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text' }] },
    { slot: 'sets', label: 'Sets', access: 'delete', columns: [{ key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'reps', kind: 'number' }] },
  ],
  screens: [{ id: 'home', title: 'Workouts', blocks: [{ type: 'list', slot: 'workouts', title: 'All workouts', edit: true, limit: 20, cols: { title: 'day' } }] }],
};
const NOTES = {
  name: 'PR Notes', icon: '📝', color: '#6741d9', description: 'Notes on workouts',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'read', columns: [{ key: 'day', kind: 'text' }] },
    { slot: 'notes', label: 'Notes', access: 'delete', columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'text', kind: 'text' }] },
  ],
  screens: [{ id: 'home', title: 'Notes', blocks: [{ type: 'list', slot: 'notes', cols: { title: 'text' }, limit: 20 }] }],
};
const STATS = {
  name: 'Sports Stats', icon: '📈', color: '#2f6fed', description: 'Reads sets',
  needs: [{ slot: 'sets', label: 'Sets', access: 'read', columns: [{ key: 'reps', kind: 'number' }] }],
  screens: [{ id: 'home', title: 'Stats', blocks: [{ type: 'stats', slot: 'sets', items: [{ agg: 'count', label: 'Sets' }] }] }],
};

async function setup(page, { stats = false, notes = true } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ GYM, NOTES, STATS, stats, notes }) => {
    const db = await import('/js/db.js');
    db.createTable('workouts', GYM.needs[0].columns);
    db.createTable('exercises', GYM.needs[1].columns);
    db.createTable('sets', GYM.needs[2].columns);
    db.createTable('notes', NOTES.needs[1].columns);
    const add = (exec, id, spec, bindings, pos) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify(bindings), '[]', pos, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    };
    db.batch((exec) => {
      add(exec, 'igym', GYM, {
        workouts: { table: 'workouts', access: 'delete', columns: { day: 'day' } },
        exercises: { table: 'exercises', access: 'delete', columns: { workout: 'workout', name: 'name' } },
        sets: { table: 'sets', access: 'delete', columns: { exercise: 'exercise', reps: 'reps' } },
      }, 90);
      if (notes) add(exec, 'inotes', NOTES, { workouts: { table: 'workouts', access: 'read', columns: { day: 'day' } }, notes: { table: 'notes', access: 'delete', columns: { workout: 'workout', text: 'text' } } }, 91);
      if (stats) add(exec, 'istats', STATS, { sets: { table: 'sets', access: 'read', columns: { reps: 'reps' } } }, 92);
      exec("INSERT INTO workouts (day) VALUES ('Monday'), ('Tuesday')");
      exec("INSERT INTO exercises (workout, name) VALUES (1, 'Squat'), (1, 'Bench'), (2, 'Row')");
      exec('INSERT INTO sets (exercise, reps) VALUES (1, 5), (1, 5), (1, 3), (2, 8), (2, 6), (3, 10)');
      exec("INSERT INTO notes (workout, text) VALUES (1, 'New squat PR'), (2, 'Tired')");
    });
    await db.whenSaved();
  }, { GYM, NOTES, STATS, stats, notes });
  await page.reload();
  await page.locator('.tile[data-id="igym"]').click();
}
// After a reload the app resumes the interface that was open; otherwise open it from Home.
async function reopen(page, id = 'igym') {
  await expect(page.locator(`.tile[data-id="${id}"], .iface-scroll`).first()).toBeVisible();
  if (await page.locator(`.tile[data-id="${id}"]`).count()) await page.locator(`.tile[data-id="${id}"]`).click();
  await expect(page.locator('.iface-scroll')).toBeVisible();
}
const counts = (page) => page.evaluate(async () => {
  const db = await import('/js/db.js');
  return Object.fromEntries(['workouts', 'exercises', 'sets', 'notes'].map((t) => [t, db.query(`SELECT * FROM ${t} ORDER BY id`)]));
});
const editRow = async (page, text) => {
  await page.locator('.item', { hasText: text }).first().click();
  await expect(page.locator('.sheet.edit')).toBeVisible();
  await page.locator('.sheet.edit [data-act="delete-row"]').click();
};

test('delete a parent: confirm lists counts (incl. another interface), Undo restores every row, a later delete is final', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  const before = await counts(page);
  expect(before.sets).toHaveLength(6);

  await editRow(page, 'Monday');
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toContainText('Delete this row?');
  await expect(sheet).toContainText('Also deletes');
  await expect(sheet).toContainText('2 rows in exercises');
  await expect(sheet).toContainText('1 row in notes · also used by PR Notes');
  await expect(sheet).toContainText('5 rows in sets');
  expect(await counts(page)).toEqual(before); // nothing deleted before the confirm
  const shot = process.env.SHOT_DIR;
  await page.waitForTimeout(400);
  if (shot) await page.screenshot({ path: `${shot}/s4a-confirm.png` });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  if (shot) await page.screenshot({ path: `${shot}/s4a-confirm-dark.png` });
  await page.emulateMedia({ colorScheme: 'light' });

  await sheet.locator('[data-act="confirm-delete-row"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  const undo = page.locator('.toast.undo');
  await expect(undo).toContainText('Deleted');
  await expect(undo.getByRole('button', { name: 'Undo' })).toBeVisible();
  const after = await counts(page);
  expect(after.workouts).toEqual([before.workouts[1]]);
  expect(after.exercises).toEqual([before.exercises[2]]);
  expect(after.sets).toEqual([before.sets[5]]);
  expect(after.notes).toEqual([before.notes[1]]);
  await page.waitForTimeout(350);
  if (shot) await page.screenshot({ path: `${shot}/s4a-undo.png` });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(150);
  if (shot) await page.screenshot({ path: `${shot}/s4a-undo-dark.png` });
  await page.emulateMedia({ colorScheme: 'light' });

  // Undo: every row is back with its original id, and it is saved.
  await undo.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.toast.undo')).toHaveCount(0);
  await expect(page.locator('.item', { hasText: 'Monday' })).toBeVisible();
  expect(await counts(page)).toEqual(before);
  await page.evaluate(async () => (await import('/js/db.js')).whenSaved());
  await page.reload();
  await reopen(page);
  expect(await counts(page)).toEqual(before);

  // Delete again and let the toast time out: the delete is final and Undo is gone.
  await editRow(page, 'Monday');
  await sheet.locator('[data-act="confirm-delete-row"]').click();
  await expect(page.locator('.toast.undo')).toBeVisible();
  await expect(page.locator('.toast.undo')).toHaveCount(0, { timeout: 12_000 });
  expect((await counts(page)).workouts).toEqual([before.workouts[1]]);
  expect((await counts(page)).sets).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('leaving the interface drops the undo; a delete with no children also offers Undo', async ({ page }) => {
  await setup(page);
  await page.evaluate(async () => { const db = await import('/js/db.js'); db.run("INSERT INTO workouts (day) VALUES ('Friday')"); await db.whenSaved(); });
  // A write from outside the UI does not re-render by itself: reload to pick it up.
  await page.reload();
  await reopen(page);
  await editRow(page, 'Friday');
  await expect(page.locator('.sheet.edit')).not.toContainText('Also deletes');
  await page.locator('.sheet.edit [data-act="confirm-delete-row"]').click();
  await expect(page.locator('.toast.undo')).toBeVisible();
  await page.locator('.edge-tab').click();
  await page.locator('[data-act="back"]').first().click();
  await expect(page.locator('.toast.undo')).toHaveCount(0);
  expect((await counts(page)).workouts.map((w) => w.day)).toEqual(['Monday', 'Tuesday']);
});

test('blocked: another installed interface only reads a table that would lose rows', async ({ page }) => {
  await setup(page, { stats: true });
  const before = await counts(page);
  await editRow(page, 'Monday');
  const sheet = page.locator('.sheet.edit');
  await expect(sheet).toContainText('Sports Stats only has read access to sets');
  await expect(sheet).toContainText('Nothing will be deleted');
  await expect(sheet.locator('[data-act="confirm-delete-row"]')).toBeDisabled();
  expect(await counts(page)).toEqual(before);
});

test('blocked: this interface has write but not delete access', async ({ page }) => {
  await setup(page, { notes: false });
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    const b = JSON.parse(db.query("SELECT bindings FROM _ob_interfaces WHERE id = 'igym'")[0].bindings);
    b.workouts.access = 'write';
    db.run("UPDATE _ob_interfaces SET bindings = ? WHERE id = 'igym'", [JSON.stringify(b)]);
    await db.whenSaved();
  });
  await page.reload();
  await reopen(page);
  await editRow(page, 'Tuesday');
  await expect(page.locator('.sheet.edit')).toContainText("This interface can't delete rows in workouts");
  await expect(page.locator('.sheet.edit [data-act="confirm-delete-row"]')).toBeDisabled();
});

test('20 rapid saves are batched into few exports, and a reload right after keeps every one', async ({ page }) => {
  await setup(page, { notes: false });
  const exportsUsed = await page.evaluate(async () => {
    const db = await import('/js/db.js');
    await db.whenSaved();
    const before = db.getSaveStats().exports;
    for (let i = 1; i <= 20; i++) {
      db.run('UPDATE sets SET reps = ? WHERE id = 1', [i]); // a stepper tap
      await new Promise((r) => setTimeout(r, 25));
    }
    return db.getSaveStats().exports - before;
  });
  expect(exportsUsed).toBeLessThanOrEqual(3);
  await page.reload(); // no whenSaved: pagehide flushes the last write
  await reopen(page);
  const reps = await page.evaluate(async () => (await import('/js/db.js')).query('SELECT reps FROM sets WHERE id = 1')[0].reps);
  expect(reps).toBe(20);
});

test('an interface that needs a newer OneBase, or fails validation, opens a plain screen and is never rewritten', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  const newer = { ...STATS, name: 'Future App', minVersion: '9.0.0' };
  const weird = { ...STATS, name: 'Weird App', screens: [{ id: 'home', title: 'W', blocks: [{ type: 'hologram', slot: 'sets' }] }] };
  await page.evaluate(async ({ newer, weird }) => {
    const db = await import('/js/db.js');
    db.createTable('sets', [{ key: 'reps', kind: 'number' }]);
    db.batch((exec) => {
      for (const [id, spec, pos] of [['inew', newer, 90], ['iweird', weird, 91]]) {
        exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(spec), JSON.stringify({ sets: { table: 'sets', access: 'read', columns: { reps: 'reps' } } }), '[]', pos, null]);
        exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      }
    });
    await db.whenSaved();
  }, { newer, weird });
  const stored = () => page.evaluate(async () => (await import('/js/db.js')).query("SELECT id, spec FROM _ob_interfaces WHERE id IN ('inew','iweird') ORDER BY id"));
  const specsBefore = await stored();
  await page.reload();
  await page.locator('.tile[data-id="inew"]').click();
  await expect(page.locator('.blocker.newer')).toContainText('This interface needs a newer OneBase. Close and reopen the app to update.');
  await expect(page.locator('.blocker.newer h2')).toHaveText('Future App');
  await expect(page.locator('.blocker.newer')).toContainText('Needs OneBase 9.0.0 or newer');
  await page.waitForTimeout(300);
  const shot = process.env.SHOT_DIR;
  if (shot) await page.screenshot({ path: `${shot}/s4a-newer.png` });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(150);
  if (shot) await page.screenshot({ path: `${shot}/s4a-newer-dark.png` });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('.blocker.newer [data-act="back"]').click();
  await page.locator('.tile[data-id="iweird"]').click();
  await expect(page.locator('.blocker.newer')).toContainText('needs a newer OneBase');
  expect(await stored()).toEqual(specsBefore);
  expect(errors).toEqual([]);
});

test('a boolean column: switch in the form and the edit sheet, check mark in the list', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const TODO = {
    name: 'Todo', icon: '✅', color: '#2b8a3e', description: 'Boolean test',
    needs: [{ slot: 'todo', label: 'Tasks', access: 'delete', columns: [{ key: 'title', kind: 'text' }, { key: 'done', kind: 'boolean' }] }],
    screens: [{ id: 'home', title: 'Tasks', blocks: [
      { type: 'form', slot: 'todo', title: 'Add', submit: 'Add task', fields: [{ col: 'title', label: 'Title' }, { col: 'done', label: 'Done' }] },
      { type: 'list', slot: 'todo', title: 'All', edit: true, cols: { title: 'title', value: 'done' }, limit: 20 }] }],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    db.createTable('todo', spec.needs[0].columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['itodo', JSON.stringify(spec), JSON.stringify({ todo: { table: 'todo', access: 'delete', columns: { title: 'title', done: 'done' } } }), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['itodo', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, TODO);
  await page.reload();
  await reopen(page, 'itodo');
  const sw = page.locator('form.form .switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await page.locator('form.form [name="title"]').fill('Write tests');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.locator('form.form button[type="submit"]').click();
  await expect(page.locator('.item', { hasText: 'Write tests' }).locator('.item-value')).toHaveText('✓');
  await page.locator('form.form [name="title"]').fill('Sleep');
  await page.locator('form.form button[type="submit"]').click();
  await expect(page.locator('.item', { hasText: 'Sleep' }).locator('.item-value')).toHaveText('');
  // Typing the next entry right after a submit survives the save landing. Saves are held back 800 ms
  // here, as on a busy phone, so the typing happens first (this used to wipe the field).
  await page.evaluate(() => {
    const real = IDBDatabase.prototype.transaction;
    const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete');
    IDBDatabase.prototype.transaction = function (...a) {
      const tx = real.apply(this, a);
      if (a[1] === 'readwrite') {
        Object.defineProperty(tx, 'oncomplete', { configurable: true, get: () => desc.get.call(tx), set: (f) => desc.set.call(tx, (e) => setTimeout(() => f.call(tx, e), 800)) });
      }
      return tx;
    };
  });
  await page.locator('form.form [name="title"]').fill('Third');
  await page.locator('form.form button[type="submit"]').click();
  await page.locator('form.form [name="title"]').fill('Next one');
  await expect(page.locator('.toast')).toContainText('Saved to todo', { timeout: 5000 });
  await page.waitForTimeout(100);
  await expect(page.locator('form.form [name="title"]')).toHaveValue('Next one');
  await page.locator('form.form [name="title"]').fill('');
  const rows = () => page.evaluate(async () => (await import('/js/db.js')).query('SELECT title, done FROM todo ORDER BY id'));
  expect(await rows()).toEqual([{ title: 'Write tests', done: 1 }, { title: 'Sleep', done: 0 }, { title: 'Third', done: 0 }]);

  // Edit sheet: prefilled switch, flip and save.
  await page.locator('.item', { hasText: 'Sleep' }).click();
  const sheet = page.locator('.sheet.edit');
  await expect(sheet.locator('.switch')).toHaveAttribute('aria-checked', 'false');
  await sheet.locator('.switch').click();
  await sheet.locator('button[type="submit"]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.item', { hasText: 'Sleep' }).locator('.item-value')).toHaveText('✓');
  expect(await rows()).toEqual([{ title: 'Write tests', done: 1 }, { title: 'Sleep', done: 1 }, { title: 'Third', done: 0 }]);
  expect(errors).toEqual([]);
});
