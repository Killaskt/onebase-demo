// Flows: start a workout, log sets, resume after a reload, leave and come back through the active bar,
// finish, then open the session from history. Installed straight into the database (no agent).
import { test, expect } from '@playwright/test';

const SPEC = {
  name: 'Gym', icon: '🏋️', color: '#2b8a3e', description: 'Flows test',
  needs: [
    { slot: 'sessions', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
    { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'exercise', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'weight', kind: 'number' }] },
  ],
  screens: [
    { id: 'home', title: 'Gym', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'sessions', style: 'primary' },
      { type: 'list', slot: 'sessions', title: 'Past workouts', cols: { title: 'started_at', value: 'notes' }, open: 'session_detail' }] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'form', slot: 'sets', scope: 'open', submit: 'Log set', fields: [{ col: 'exercise' }, { col: 'reps' }, { col: 'weight' }] },
      { type: 'list', slot: 'sets', scope: 'open', title: 'This workout', cols: { title: 'exercise', value: 'reps' } },
      { type: 'button', label: 'Finish workout', action: 'finish', slot: 'sessions' }] },
    { id: 'session_detail', title: 'Session', blocks: [
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ agg: 'count', label: 'Sets' }, { agg: 'sum', col: 'reps', label: 'Reps' }] },
      { type: 'list', slot: 'sets', scope: 'row', cols: { title: 'exercise', value: 'reps' } }] },
  ],
};

async function install(page) {
  await page.evaluate(async (spec) => {
    const db = await import('/js/db.js');
    db.createTable('sessions', spec.needs[0].columns);
    db.createTable('sets', spec.needs[1].columns);
    const bindings = {
      sessions: { table: 'sessions', access: 'write', columns: { started_at: 'started_at', ended_at: 'ended_at', notes: 'notes' } },
      sets: { table: 'sets', access: 'write', columns: { session: 'session', exercise: 'exercise', reps: 'reps', weight: 'weight' } },
    };
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)',
        ['igym', JSON.stringify(spec), JSON.stringify(bindings), '[]', 99, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['igym', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, SPEC);
}

async function logSet(page, exercise, reps, weight) {
  const form = page.locator('form.form');
  await form.locator('[name="exercise"]').fill(exercise);
  await form.locator('[name="reps"]').fill(String(reps));
  await form.locator('[name="weight"]').fill(String(weight));
  await form.locator('button[type="submit"]').click();
}

test('workout flow: start, log sets, resume after reload, active bar, finish, open the session', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page);
  await page.reload();
  await page.locator('.tile[data-id="igym"]').click();

  // Home: no active bar yet. Start goes to the active screen.
  await expect(page.locator('.active-bar')).toHaveCount(0);
  await page.locator('[data-act="flow-start"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await expect(page.locator('.active-bar')).toHaveCount(0);

  await logSet(page, 'Squat', 5, 100);
  await expect(page.locator('.item-title', { hasText: 'Squat' })).toBeVisible();
  await logSet(page, 'Bench', 8, 60);
  await expect(page.locator('.item-title', { hasText: 'Bench' })).toBeVisible();
  await expect(page.locator('.item')).toHaveCount(2);

  // Reload: still on the active screen with both sets.
  await page.reload();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await expect(page.locator('.item')).toHaveCount(2);

  // Back to home: the active bar offers Resume.
  await page.locator('.screen-head [data-act="go"][data-to="back"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Gym');
  const bar = page.locator('.active-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Gym');
  await expect(bar).toContainText(/\d+ min/);
  await expect(bar).toContainText('Resume');
  // Start while a flow is open just navigates there: no second session.
  await page.locator('[data-act="flow-start"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await page.locator('.screen-head [data-act="go"][data-to="back"]').click();
  await bar.click();
  await expect(page.locator('.screen-title')).toHaveText('Workout');
  await expect(page.locator('.item')).toHaveCount(2);

  // Finish: home, no active bar, one past session.
  await page.locator('[data-act="flow-finish"]').click();
  await expect(page.locator('.iface-head .large-title')).toHaveText('Gym');
  await expect(page.locator('.active-bar')).toHaveCount(0);
  await expect(page.locator('[data-act="open-row"]')).toHaveCount(1);

  // Open the session: both sets.
  await page.locator('[data-act="open-row"]').click();
  await expect(page.locator('.screen-title')).toHaveText('Session');
  await expect(page.locator('.stat-value').first()).toHaveText('2');
  await expect(page.locator('.item')).toHaveCount(2);
  await expect(page.locator('.item-title', { hasText: 'Squat' })).toBeVisible();

  // The detail screen resumes after a reload too ("screen:row" in the stack).
  await page.reload();
  await expect(page.locator('.screen-title')).toHaveText('Session');
  await expect(page.locator('.item')).toHaveCount(2);

  // Database: one finished session, two sets pointing at it. Nothing else was written.
  const data = await page.evaluate(async () => {
    const db = await import('/js/db.js');
    return { sessions: db.query('SELECT id, started_at, ended_at FROM sessions'), sets: db.query('SELECT session, exercise, reps, weight FROM sets ORDER BY id') };
  });
  expect(data.sessions).toHaveLength(1);
  expect(data.sessions[0].started_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(data.sessions[0].ended_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(data.sets).toEqual([
    { session: data.sessions[0].id, exercise: 'Squat', reps: 5, weight: 100 },
    { session: data.sessions[0].id, exercise: 'Bench', reps: 8, weight: 60 },
  ]);
  expect(errors).toEqual([]);
});

test.describe('screenshots', () => {
test.use({ deviceScaleFactor: 1 });
test('active screen (no bar), home with the active bar, edge tab (set SHOT_DIR to save)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await install(page);
  await page.reload();
  await page.locator('.tile[data-id="igym"]').click();
  await page.locator('[data-act="flow-start"]').click();
  await logSet(page, 'Squat', 5, 100);
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.active-bar')).toHaveCount(0);
  const dir = process.env.SHOT_DIR;
  if (dir) await page.screenshot({ path: `${dir}/slice2-active.png` });
  await page.locator('.screen-head [data-act="go"][data-to="back"]').click();
  await expect(page.locator('.active-bar')).toBeVisible();
  if (dir) await page.screenshot({ path: `${dir}/slice2-home-bar.png` });
});
});
