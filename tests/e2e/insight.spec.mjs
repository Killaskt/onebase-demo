// "Ask your life" (spike): the chat calls onebase__compare across two apps. The Anthropic API is stubbed (no network,
// no spend). Checks the consent card, that the model gets bucketed aggregates only (no row text), and the answer.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

const SENTINEL = 'ZQX-SENTINEL-7731';
const API = 'https://api.anthropic.com/v1/messages';

const SLEEP = {
  name: 'Sleep', icon: '😴', description: 'Hours slept', minVersion: '0.7.0',
  needs: [{ slot: 'nights', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'hours', kind: 'number' }, { key: 'note', kind: 'text' }] }],
  screens: [{ id: 'home', title: 'Nights', blocks: [{ type: 'list', slot: 'nights', title: 'Nights', cols: { title: 'day', value: 'hours' } }] }],
};
const GYM = {
  name: 'Gym', icon: '🏋️', description: 'Lifting volume', minVersion: '0.7.0',
  needs: [{ slot: 'sessions', access: 'write', columns: [{ key: 'at', kind: 'datetime' }, { key: 'volume', kind: 'number' }, { key: 'note', kind: 'text' }] }],
  screens: [{ id: 'home', title: 'Sessions', blocks: [{ type: 'list', slot: 'sessions', title: 'Sessions', cols: { title: 'at', value: 'volume' } }] }],
};

// 12 finished days of data ending yesterday: volume is 100 x the hours slept that day.
async function setup(page) {
  await page.addInitScript(() => { localStorage.setItem('onebase.apiKey', 'sk-ant-test-0000'); localStorage.setItem('onebase.aiConsent', '2'); });
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
  await page.evaluate(async ({ SLEEP, GYM, SENTINEL }) => {
    const db = await import('/js/db.js');
    const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    db.batch((exec) => {
      exec('CREATE TABLE sleep_nights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, hours REAL, note TEXT)');
      exec('CREATE TABLE gym_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, at DATETIME, volume REAL, note TEXT)');
      const hours = [6, 7, 8, 5, 9, 6, 7, 8, 7.5, 6.5, 8.5, 5.5];
      hours.forEach((h, i) => {
        exec('INSERT INTO sleep_nights (day, hours, note) VALUES (?, ?, ?)', [ago(12 - i), h, `${SENTINEL}-sleep`]);
        exec('INSERT INTO gym_sessions (at, volume, note) VALUES (?, ?, ?)', [`${ago(12 - i)}T07:30`, Math.round(h * 100), `${SENTINEL}-gym`]);
      });
      const bind = (slot, table, cols) => JSON.stringify({ [slot]: { table, access: 'write', columns: Object.fromEntries(cols.map((c) => [c, c])) } });
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['isleep', JSON.stringify(SLEEP), bind('nights', 'sleep_nights', ['day', 'hours', 'note']), '[]', 90, null]);
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', ['igym', JSON.stringify(GYM), bind('sessions', 'gym_sessions', ['at', 'volume', 'note']), '[]', 91, null]);
    });
    await db.whenSaved();
  }, { SLEEP, GYM, SENTINEL });
  await page.reload();
  await expect(page.locator('.tile[data-id="igym"]')).toBeVisible();
}

async function mockModel(page, replies) {
  const bodies = [];
  await page.route(API, async (route) => {
    bodies.push(route.request().postDataJSON());
    const out = replies[Math.min(bodies.length - 1, replies.length - 1)];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: out.content, stop_reason: out.stop_reason, usage: { input_tokens: 10, output_tokens: 5 } }) });
  });
  return bodies;
}
const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
const use = (name, input) => ({ content: [{ type: 'tool_use', id: 'tu_cmp', name, input }], stop_reason: 'tool_use' });

const PLAN = {
  a: { interface: 'isleep', slot: 'nights', date: 'day', value: 'hours', agg: 'avg' },
  b: { interface: 'igym', slot: 'sessions', date: 'at', value: 'volume', agg: 'sum' },
  bucket: 'day', lag: 0, range_days: 30,
};

test('"Do I lift more on days I sleep well?": compare across two apps, one card, aggregates only, answer shown', async ({ page }) => {
  await setup(page);
  const bodies = await mockModel(page, [use('onebase__compare', PLAN), say('Yes: on nights you slept more, you lifted noticeably more (a strong link, but 12 days is little data).')]);
  await page.locator('.agent-fab').click();
  const dlg = page.locator('.sheet.agent-chat');
  await expect(dlg).toBeVisible();
  await dlg.locator('textarea').fill('Do I lift more on days I slept well?');
  await dlg.locator('form[data-chat="agent"] .send').click();

  const card = dlg.locator('.consent-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.cc-title')).toHaveText('Compare Sleep with Gym?');
  await expect(card.locator('.cc-detail')).toContainText('avg of hours in Sleep (sleep_nights)');
  await expect(card.locator('.cc-detail')).toContainText(' vs sum of volume in Gym (gym_sessions)');
  await expect(card.locator('.cc-detail')).toContainText('last 30 days');
  await expect(card).toContainText('no rows');
  expect(JSON.stringify(bodies)).not.toContain('"series"'); // nothing computed before consent
  // The model was offered the tool, with the installed interface ids as its enum.
  const tool = bodies[0].tools.find((t) => t.name === 'onebase__compare');
  expect(tool.input_schema.properties.a.properties.interface.enum).toEqual(expect.arrayContaining(['isleep', 'igym']));

  await card.locator('[data-act="consent-allow"]').click();
  await expect(dlg.locator('.msg.them .bubble').last()).toContainText('you lifted noticeably more');
  await expect(dlg.locator('.agent-action')).toContainText('Compared Sleep with Gym by day');

  const res = JSON.parse(bodies[1].messages.at(-1).content[0].content);
  expect(res.ok).toBe(true);
  expect(res.pairs).toBe(12);
  expect(res.r).toBeGreaterThan(0.99); // volume is 100 x hours
  expect(res.strength).toBe('strong');
  expect(res.b_mean_when_a_high).toBeGreaterThan(res.b_mean_when_a_low);
  expect(res.caveats.join(' ')).toMatch(/Correlation is not cause/);
  expect(res.series.length).toBe(12);
  expect(JSON.stringify(bodies)).not.toContain(SENTINEL); // no row text left the device
  expect(JSON.stringify(bodies[1].messages)).not.toContain('sleep_nights');
});

test('Deny sends nothing; a plan with an unknown key or a non-number column is an error the model sees', async ({ page }) => {
  await setup(page);
  const bodies = await mockModel(page, [
    use('onebase__compare', { ...PLAN, sql: 'select * from sleep_nights' }),
    use('onebase__compare', { ...PLAN, a: { ...PLAN.a, value: 'note' } }),
    use('onebase__compare', PLAN),
    say('Okay, I will not compare them.'),
  ]);
  await page.locator('.agent-fab').click();
  const dlg = page.locator('.sheet.agent-chat');
  await dlg.locator('textarea').fill('Compare sleep and gym');
  await dlg.locator('form[data-chat="agent"] .send').click();
  await expect(dlg.locator('.consent-card .cc-title')).toBeVisible(); // only the valid plan reaches a card
  await dlg.locator('[data-act="consent-deny"]').click();
  await expect(dlg.locator('.msg.them .bubble').last()).toHaveText('Okay, I will not compare them.');
  const r1 = bodies[1].messages.at(-1).content[0];
  expect(r1.is_error).toBe(true); expect(r1.content).toMatch(/Unknown key: sql/);
  expect(bodies[2].messages.at(-1).content[0].content).toMatch(/"note" is a text column; avg needs a number column/);
  const denied = bodies[3].messages.at(-1).content[0];
  expect(denied.is_error).toBe(true); expect(denied.content).toMatch(/^The person denied this action\./);
  expect(JSON.stringify(bodies)).not.toContain('"series"');
});
