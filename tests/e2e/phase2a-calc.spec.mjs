// Phase 2a (0.5.0) section B at 390 px: calc values on a workout card, a count-up timer and a countdown restarted by
// a stamp action (fake clock), progress bars, and streak / days_since in a stats block.
import { test, expect } from '@playwright/test';

const SPEC = {
  name: 'Calc workout', icon: '🏋️', color: '#2b8a3e', description: 'Phase 2a calc, timer and progress', minVersion: '0.5.0',
  needs: [
    { slot: 'workouts', label: 'Workouts', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }] },
    { slot: 'exercises', label: 'Exercises', access: 'write', flow: { start: 'started_at', end: 'done_at', screen: null },
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'name', kind: 'text' }, { key: 'started_at', kind: 'datetime' }, { key: 'done_at', kind: 'datetime' }, { key: 'rest_at', kind: 'datetime' }] },
    { slot: 'sets', label: 'Sets', access: 'write',
      columns: [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'weight', kind: 'number', default: 20 }, { key: 'reps', kind: 'number', whole: true, default: 5 }, { key: 'done', kind: 'boolean' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Workouts', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'workouts', style: 'primary' },
      { type: 'stats', slot: 'workouts', items: [{ label: 'Streak', calc: 'streak', of: 'workouts', col: 'started_at' }, { label: 'Days since', calc: 'days_since', of: 'workouts', col: 'started_at' }] },
      { type: 'progress', label: 'Streak goal', value: { calc: 'streak', of: 'workouts', col: 'started_at' }, goal: 5 },
    ] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'timer', from: 'started_at', label: 'Workout' },
      { type: 'collection', slot: 'exercises', scope: 'open', title: 'Exercises', empty: 'No exercises yet.',
        template: { type: 'card', title: '$row.name', badge: { calc: 'count', of: 'sets', label: 'Done sets', where: [{ col: 'done', op: 'eq', value: 1 }] }, value: { calc: 'volume', of: 'sets', a: 'weight', b: 'reps', label: 'volume', unit: 'kg' }, layout: 'column', children: [
          { type: 'collection', slot: 'sets', scope: 'parent', sort: { col: 'at', dir: 'asc' }, empty: 'No sets yet',
            template: { type: 'line', children: [
              { type: 'stepper', col: 'weight', label: 'kg', step: 2.5, min: 0, max: 999 },
              { type: 'stepper', col: 'reps', label: 'reps', step: 1, min: 0, max: 99 },
              { type: 'toggle', col: 'done' },
            ] } },
          { type: 'action', label: '+ Set', op: 'insert', target: 'sets', set: { exercise: '$parent', workout: '$open', weight: '$last.weight', reps: '$last.reps', done: 0, at: '$now' } },
          { type: 'action', label: 'Rest', op: 'stamp', target: 'row', cols: ['rest_at'] },
          { type: 'timer', from: 'rest_at', seconds: 90, label: 'Rest' },
          { type: 'progress', label: 'Sets done', value: { calc: 'count', of: 'sets', where: [{ col: 'done', op: 'eq', value: 1 }] }, goal: 3 },
        ] } },
      { type: 'form', slot: 'exercises', scope: 'open', title: 'Add exercise', submit: 'Add', fields: [{ col: 'name' }] },
    ] },
  ],
};
const bindings = () => Object.fromEntries(SPEC.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
const at = (page, time) => page.clock.setFixedTime(`2026-12-05T${time}`);
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function setup(page, { seedWorkouts = [] } = {}) {
  // Stubs for the vibration motor and the screen wake lock, so the page can be asked what it did.
  await page.addInitScript(() => {
    window.__vib = 0;
    window.__wl = { req: 0, rel: 0 };
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => { window.__vib++; return true; } });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      window.__wl.req++;
      const s = new EventTarget();
      s.release = async () => { window.__wl.rel++; s.dispatchEvent(new Event('release')); };
      return s;
    } } });
  });
  await page.clock.install({ time: '2026-12-05T09:00:00' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ spec, bindings, seedWorkouts }) => {
    const db = await import('/js/db.js');
    for (const n of spec.needs) db.createTable(n.slot, n.columns);
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['icalc', JSON.stringify(spec), JSON.stringify(bindings), '[]', 90, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', ['icalc', JSON.stringify(spec), 'Installed', new Date().toISOString()]);
      for (const [s, e] of seedWorkouts) exec('INSERT INTO workouts (started_at, ended_at) VALUES (?, ?)', [s, e]);
    });
    await db.whenSaved();
  }, { spec: SPEC, bindings: bindings(), seedWorkouts });
  await page.reload();
  await at(page, '09:00:00');
  await page.locator('.tile[data-id="icalc"]').click();
}
const shot = process.env.SHOT_DIR;
const snap = (page, name) => (shot ? page.screenshot({ path: `${shot}/${name}.png`, scale: 'css' }) : null);
const dbq = (page, sql) => page.evaluate(async (sql) => { const db = await import('/js/db.js'); await db.whenSaved(); return db.query(sql); }, sql);

test('workout card: calc badge and volume update with + Set and done ticks; progress 2 / 3', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByRole('button', { name: 'Add' })).toBeVisible();
  const name = page.locator('form[data-form="active.2"] input[name="name"]');
  await name.fill('Bench press');
  await page.getByRole('button', { name: 'Add' }).click();
  const card = page.locator('.coll[data-coll="active.1"] > .tcard').first();
  await expect(card.locator('.tcard-title')).toHaveText('Bench press');
  // nothing logged yet: a count of 0 and a volume of 0
  await expect(card.locator('.tbadge')).toHaveText('0');
  await expect(card.locator('.tcard-value')).toHaveText('0 kgvolume');
  await expect(card.locator('.tcard-value .calc-cap')).toHaveText('volume');
  await expect(card.locator('.tbadge')).toHaveAttribute('aria-label', 'Done sets: 0');
  await expect(card.locator('.tbadge')).toHaveAttribute('title', 'Done sets: 0');
  await expect(card).not.toHaveClass(/has-badge/);
  const prog = card.getByRole('progressbar', { name: 'Sets done' });
  await expect(prog).toHaveAttribute('aria-valuenow', '0');
  await expect(prog).toHaveAttribute('aria-valuemax', '3');
  await expect(prog).toContainText('0 / 3');

  // + Set: 20 kg x 5 reps from the column defaults -> volume 100
  await card.getByRole('button', { name: '+ Set' }).click();
  await expect(card.locator('.tline')).toHaveCount(1);
  await expect(card.locator('.tcard-value')).toHaveText('100 kgvolume');
  await expect(card.locator('.tbadge')).toHaveText('0');
  // tick it done -> badge 1, progress 1 / 3
  await card.locator('.tline').nth(0).getByRole('switch').click();
  await expect(card.locator('.tbadge')).toHaveText('1');
  await expect(prog).toHaveAttribute('aria-valuenow', '1');
  await expect(prog).toContainText('1 / 3');
  // a second set copies the first ($last), ticking it done makes 2 / 3
  await card.getByRole('button', { name: '+ Set' }).click();
  await expect(card.locator('.tline')).toHaveCount(2);
  await expect(card.locator('.tcard-value')).toHaveText('200 kgvolume');
  await card.locator('.tline').nth(1).getByRole('switch').click();
  await expect(card.locator('.tbadge')).toHaveText('2');
  await expect(card.locator('.tbadge')).toHaveAttribute('aria-label', 'Done sets: 2');
  await expect(prog).toHaveAttribute('aria-valuenow', '2');
  await expect(prog).toHaveAttribute('aria-valuetext', '2 / 3');
  await expect(prog).toContainText('2 / 3');
  expect(await prog.locator('.tprog-fill').evaluate((e) => e.style.width)).toBe('66.7%');
  // nudging a weight changes the volume: 22.5 x 5 + 20 x 5 = 212.5
  await card.locator('.tline').nth(0).getByRole('button', { name: /kg up/ }).click();
  await expect(card.locator('.tcard-value')).toHaveText('212.5 kgvolume');
  // the third done tick meets the goal
  await card.getByRole('button', { name: '+ Set' }).click();
  await card.locator('.tline').nth(2).getByRole('switch').click();
  await expect(prog).toHaveAttribute('aria-valuenow', '3');
  await expect(prog).toHaveClass(/met/);
  await card.locator('.tline').nth(2).getByRole('button', { name: /reps up/ }).click();
  await card.locator('.tline').nth(2).getByRole('switch').click(); // untick: 2 / 3 again
  await expect(prog).toContainText('2 / 3');
  expect(await dbq(page, 'SELECT done FROM sets ORDER BY id')).toEqual([{ done: 1 }, { done: 1 }, { done: 0 }]);
  await snap(page, 'p2a-calc-card');
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('timers: a count-up ticks in place (typed text survives), a countdown restarts from a stamp, buzzes once, holds a wake lock', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await at(page, '09:00:00');
  await page.getByRole('button', { name: 'Start workout' }).click();
  const up = page.getByRole('timer', { name: 'Workout timer' });
  await expect(up).toBeVisible();
  await expect(up).toHaveAttribute('role', 'timer');
  await expect(up).toHaveAttribute('aria-live', 'off');
  await expect(up.locator('.ttimer-val')).toHaveText('0:00');
  expect((await dbq(page, 'SELECT started_at FROM workouts'))[0].started_at).toBe('2026-12-05T09:00');

  const name = page.locator('form[data-form="active.2"] input[name="name"]');
  await name.fill('Bench press');
  await page.getByRole('button', { name: 'Add' }).click();
  const card = page.locator('.coll[data-coll="active.1"] > .tcard').first();
  await expect(card.locator('.tcard-title')).toHaveText('Bench press');
  const rest = card.getByRole('timer', { name: 'Rest timer' });
  await expect(rest.locator('.ttimer-val')).toHaveText('1:30'); // idle: the full time
  await expect(rest).toHaveClass(/idle/);

  // Stamp starts the countdown, with seconds (a countdown must not lose up to a minute).
  await at(page, '09:00:00');
  await card.getByRole('button', { name: 'Rest', exact: true }).click();
  expect((await dbq(page, 'SELECT rest_at FROM exercises'))[0].rest_at).toBe('2026-12-05T09:00:00');
  await expect(rest.locator('.ttimer-val')).toHaveText('1:30');
  await expect(rest).toHaveClass(/run/);
  await expect.poll(() => page.evaluate(() => window.__wl.req)).toBeGreaterThan(0); // wake lock asked for while it runs

  // Type into the log form, then let the clock run: the timers change text in place, the typed text stays.
  await name.fill('Squat');
  await name.focus();
  const mark = await page.evaluate(() => { const el = document.querySelector('[data-timer="up"]'); el.dataset.mark = 'same-node'; return el.dataset.mark; });
  expect(mark).toBe('same-node');
  await at(page, '09:01:05');
  await expect(up.locator('.ttimer-val')).toHaveText('1:05');
  await expect(rest.locator('.ttimer-val')).toHaveText('0:25');
  await expect(name).toHaveValue('Squat');
  await expect(name).toBeFocused();
  expect(await page.evaluate(() => document.querySelector('[data-timer="up"]').dataset.mark)).toBe('same-node'); // not re-rendered
  expect(await page.evaluate(() => window.__vib)).toBe(0);

  // The countdown ends: 0:00, done state, one buzz, wake lock released.
  await at(page, '09:01:31');
  await expect(rest.locator('.ttimer-val')).toHaveText('0:00');
  await expect(rest).toHaveClass(/done/);
  await expect.poll(() => page.evaluate(() => window.__vib)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__wl.rel)).toBeGreaterThan(0);
  expect(await name.inputValue()).toBe('Squat');
  // A re-render (adding a set) keeps the done timer without buzzing again.
  await card.getByRole('button', { name: '+ Set' }).click();
  await expect(card.locator('.tline')).toHaveCount(1);
  await expect(rest).toHaveClass(/done/);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__vib)).toBe(1);
  const reqBefore = await page.evaluate(() => window.__wl.req);

  // Restart with the stamp action: full time again, running, and a new buzz at its end.
  await card.getByRole('button', { name: 'Rest', exact: true }).click();
  expect((await dbq(page, 'SELECT rest_at FROM exercises'))[0].rest_at).toBe('2026-12-05T09:01:31');
  await expect(rest.locator('.ttimer-val')).toHaveText('1:30');
  await expect(rest).toHaveClass(/run/);
  await expect(rest).not.toHaveClass(/done/);
  await expect.poll(() => page.evaluate(() => window.__wl.req)).toBeGreaterThan(reqBefore);
  await at(page, '09:03:10');
  await expect(rest).toHaveClass(/done/);
  await snap(page, 'p2a-calc-timers');
  await expect.poll(() => page.evaluate(() => window.__vib)).toBe(2);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('leaving the screen removes the timers; reopening brings the running time back', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await at(page, '09:00:00');
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByRole('timer', { name: 'Workout timer' })).toBeVisible();
  await page.locator('.edge-tab').click();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.locator('[data-timer]')).toHaveCount(0);
  await at(page, '09:02:03');
  await page.locator('.tile[data-id="icalc"]').click(); // reopen: the timer is back and shows the running time
  await expect(page.getByRole('timer', { name: 'Workout timer' }).locator('.ttimer-val')).toHaveText('2:03');
  expect(errors).toEqual([]);
});

test('streak and days since in a stats block, and a progress bar on the screen, from seeded dates', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Dec 4, Dec 3 and Dec 1: today (Dec 5) has no workout yet, yesterday does -> streak 2, last one was 1 day ago.
  await setup(page, { seedWorkouts: [['2026-12-04T08:00', '2026-12-04T09:00'], ['2026-12-03T08:00', '2026-12-03T09:00'], ['2026-12-01T08:00', '2026-12-01T09:00']] });
  const stats = page.locator('.stats .stat');
  await expect(stats.nth(0).locator('.stat-value')).toHaveText('2');
  await expect(stats.nth(0).locator('.stat-label')).toHaveText('Streak');
  await expect(stats.nth(1).locator('.stat-value')).toHaveText('1');
  await expect(stats.nth(1).locator('.stat-label')).toHaveText('Days since');
  const goal = page.getByRole('progressbar', { name: 'Streak goal' });
  await expect(goal).toHaveAttribute('aria-valuenow', '2');
  await expect(goal).toHaveAttribute('aria-valuemax', '5');
  await expect(goal).toContainText('2 / 5');
  expect(await noOverflow(page)).toBe(true);
  // A workout today: the streak is 3 and it was 0 days ago. (Reload: the bookkeeping is the data.)
  await page.evaluate(async () => { const db = await import('/js/db.js'); db.run("INSERT INTO workouts (started_at, ended_at) VALUES ('2026-12-05T07:30', '2026-12-05T08:00')"); await db.whenSaved(); });
  await page.reload();
  await at(page, '09:00:00');
  await expect(page.locator('.stats .stat').nth(0).locator('.stat-value')).toHaveText('3');
  await expect(page.locator('.stats .stat').nth(1).locator('.stat-value')).toHaveText('0');
  await expect(page.getByRole('progressbar', { name: 'Streak goal' })).toContainText('3 / 5');
  expect(errors).toEqual([]);
});
