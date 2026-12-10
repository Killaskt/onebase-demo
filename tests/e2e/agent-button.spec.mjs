// 0.12.1: the agent button takes a context colour (amber on Home, the opposite of the app's accent inside one), wears a
// turning energy-beam ring, and the drawer's edge tab is a light seam in the same colour.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

const spec = (name, hue) => ({
  name, icon: '🎨', look: { hue, mood: 'calm', surface: 'sheet', shape: 'soft', density: 'roomy' },
  needs: [{ slot: 'items', access: 'write', columns: [{ key: 'name', kind: 'text' }] }],
  screens: [{ id: 'home', title: name, blocks: [{ type: 'list', slot: 'items', title: 'Items', cols: { title: 'name' } }] }],
});

async function install(page, id, s) {
  await page.evaluate(async ({ id, s }) => {
    const db = await import('/js/db.js');
    db.createTable(`t_${id}`, s.needs[0].columns);
    db.run(`INSERT INTO t_${id} (name) VALUES ('One')`);
    const bindings = { items: { table: `t_${id}`, access: 'write', columns: { name: 'name' } } };
    db.batch((exec) => {
      exec('INSERT INTO _ob_interfaces (id, spec, bindings, chat, position, source) VALUES (?, ?, ?, ?, ?, ?)', [id, JSON.stringify(s), JSON.stringify(bindings), '[]', 99, null]);
      exec('INSERT INTO _ob_versions (iface, spec, note, at) VALUES (?, ?, ?, ?)', [id, JSON.stringify(s), 'Installed', new Date().toISOString()]);
    });
    await db.whenSaved();
  }, { id, s });
}

async function openHome(page) {
  await page.goto('/');
  await expect(page.locator('.tile[data-id]').first()).toBeVisible();
}
async function backHome(page) {
  await page.locator('.edge-tab').click();
  await page.locator('.drawer-row[data-act="back"]').click();
  await expect(page.locator('.tabbar')).toBeVisible();
}

// The button's colour variables as the page resolves them, plus its icon colour.
const fabVars = (page) => page.locator('.fnav .agent-fab').evaluate((el) => {
  const cs = getComputedStyle(el);
  const v = (n) => cs.getPropertyValue(n).trim();
  return { a: v('--fab-a'), b: v('--fab-b'), lip: v('--fab-lip'), glow: v('--fab-glow'), icon: v('--fab-icon'), color: cs.color };
});
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (p, q) => { const [x, y] = [lum(p), lum(q)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const hueGap = (x, y) => { const d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };

test('Home: the button is amber (computed variables) with a dark icon, in light and dark', async ({ page }) => {
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await openHome(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    const v = await fabVars(page);
    expect(v.a.toUpperCase(), scheme).toBe('#F5B83D');
    expect(v.b.toUpperCase(), scheme).toBe('#E8952B');
    expect(v.lip.toLowerCase(), scheme).toBe('#b86f12');
    expect(v.glow.replace(/\s/g, ''), scheme).toBe('rgba(232,149,43,.4)');
    expect(v.color, scheme).toBe('rgb(27, 26, 23)');
    for (const stop of [v.a, v.b]) expect(ratio(v.icon, stop), scheme).toBeGreaterThanOrEqual(3);
  }
});

test('two apps with different hues get different, opposite-hued buttons; Home is amber again', async ({ page }) => {
  await openHome(page);
  await install(page, 'ired', spec('Red', 25));
  await install(page, 'iblue', spec('Blue', 250));
  await page.reload();
  const seen = {};
  for (const [id, hue] of [['ired', 25], ['iblue', 250]]) {
    await page.locator(`.tile[data-id="${id}"]`).click();
    await expect(page.locator('#app')).toHaveAttribute('data-look', '1');
    const v = await fabVars(page);
    const facts = await page.evaluate(async ({ hue, v }) => {
      const { fabColors, hexToOklch } = await import('/js/fab-colors.js');
      const { lookTokens } = await import('/js/look.js');
      const scheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      const t = lookTokens({ hue }, scheme);
      return { want: fabColors({ hue }, scheme), accentHue: hexToOklch(t.accent)[2], buttonHue: hexToOklch(v.b)[2], paper: t.paper, surface: t.surface };
    }, { hue, v });
    // The page uses exactly what the pure function returns.
    expect(v.a).toBe(facts.want.a);
    expect(v.b).toBe(facts.want.b);
    expect(v.icon).toBe(facts.want.icon);
    // Opposite: across the wheel from the accent (within 45 degrees of exact).
    expect(hueGap(facts.accentHue, facts.buttonHue), id).toBeGreaterThanOrEqual(135);
    // Stands out from the app's background, and the icon reads on it.
    for (const stop of [v.a, v.b]) {
      expect(ratio(stop, facts.paper), id).toBeGreaterThanOrEqual(3);
      expect(ratio(stop, facts.surface), id).toBeGreaterThanOrEqual(3);
      expect(ratio(v.icon, stop), id).toBeGreaterThanOrEqual(3);
    }
    seen[id] = facts.buttonHue;
    await backHome(page);
    const home = await fabVars(page);
    expect(home.a.toUpperCase(), `${id} then Home`).toBe('#F5B83D');
    expect(home.b.toUpperCase(), `${id} then Home`).toBe('#E8952B');
  }
  expect(hueGap(seen.ired, seen.iblue)).toBeGreaterThanOrEqual(90);
});

const ring = (page) => page.locator('.fnav .agent-fab .fab-ring').evaluate((el) => {
  const cs = getComputedStyle(el);
  const beam = getComputedStyle(el, '::before');
  const anims = document.getAnimations().filter((a) => a.animationName === 'fab-beam' || a.animationName === 'fab-aura');
  return {
    hidden: el.getAttribute('aria-hidden'), content: beam.content, names: [cs.animationName, beam.animationName], opacity: Number(cs.opacity),
    bg: beam.backgroundImage, pointer: cs.pointerEvents, states: anims.map((a) => a.playState),
    // only transform and opacity are animated
    props: [...new Set(anims.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)))))].sort(),
  };
});

test('the energy ring turns and pulses; it pauses with the other idle motion', async ({ page }) => {
  await openHome(page);
  const r = await ring(page);
  expect(r.hidden).toBe('true');
  expect(r.content).not.toBe('none');
  expect(r.names).toEqual(['fab-aura', 'fab-beam']);
  expect(r.props).toEqual(['opacity', 'transform']);
  expect(r.bg).toContain('conic-gradient');
  expect(r.pointer).toBe('none');
  expect(r.states.length).toBe(2);
  for (const s of r.states) expect(s).toBe('running');
  // Page hidden (data-fab-pause): paused.
  await page.evaluate(() => document.documentElement.setAttribute('data-fab-pause', ''));
  for (const s of (await ring(page)).states) expect(s).toBe('paused');
  await page.evaluate(() => document.documentElement.removeAttribute('data-fab-pause'));
  // Keyboard up (an input has focus): paused.
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'kbprobe'; document.body.append(i); i.focus(); });
  for (const s of (await ring(page)).states) expect(s).toBe('paused');
  await page.evaluate(() => document.getElementById('kbprobe').remove());
  for (const s of (await ring(page)).states) expect(s).toBe('running');
});

test('reduced motion: the ring is still and soft, not animated', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page);
  const r = await ring(page);
  expect(r.content).not.toBe('none');
  expect(r.names).toEqual(['none', 'none']);
  expect(r.states).toEqual([]);
  expect(r.opacity).toBeGreaterThan(0);
});

test('the seam: inside an app, in the button colour, a 44px hit area, opens by tap and keyboard, keeps its name', async ({ page }) => {
  await openHome(page);
  await expect(page.locator('.edge-tab')).toHaveCount(0); // Home has no seam
  await install(page, 'igreen', spec('Green', 145));
  await page.reload();
  await page.locator('.tile[data-id="igreen"]').click();
  const tab = page.locator('.edge-tab');
  await expect(tab).toBeVisible();
  await expect(tab).toHaveAccessibleName('OneBase menu');
  expect(await tab.evaluate((e) => e.tagName)).toBe('BUTTON');
  await expect(tab.locator('.edge-seam')).toHaveAttribute('aria-hidden', 'true');
  const hit = await tab.boundingBox();
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  expect(Math.round(hit.x + hit.width)).toBe(390); // on the right edge
  // The first open plays the 1.2s slide-out hint (it moves the seam left); measure the seam at rest, after it ends.
  await tab.evaluate((el) => Promise.all(el.querySelector('.edge-seam').getAnimations().map((a) => a.finished)));
  const look = await tab.evaluate((el) => {
    const seam = el.querySelector('.edge-seam');
    const line = getComputedStyle(seam, '::after');
    const probe = (v) => { const d = document.createElement('i'); d.style.color = `var(${v})`; el.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }; // inside #app, where the app's colours are
    const r = seam.getBoundingClientRect();
    return { line: line.backgroundColor, lineW: line.width, lineH: line.height, glow: line.boxShadow, halo: getComputedStyle(seam).backgroundImage, w: getComputedStyle(seam).width, h: getComputedStyle(seam).height, right: r.right, fabB: probe('--fab-b'), fabA: probe('--fab-a'), fabHex: getComputedStyle(document.querySelector('.agent-fab')).getPropertyValue('--fab-b').trim() };
  });
  expect(look.fabHex.toUpperCase()).not.toBe('#E8952B'); // the app's colour, not Home's amber
  expect(look.line).toBe(look.fabB);
  expect(look.glow).toContain(look.fabA);
  expect(look.halo).toContain('radial-gradient');
  expect([look.w, look.h]).toEqual(['14px', '52px']); // computed, so the first-open slide-out does not skew it
  expect([look.lineW, look.lineH]).toEqual(['3px', '28px']);
  expect(Math.round(look.right)).toBe(390);

  // Tap.
  await tab.click();
  await expect(page.locator('.drawer')).toBeVisible();
  await page.mouse.click(40, 400); // the scrim
  await expect(page.locator('.drawer')).toHaveCount(0);
  // Keyboard: focus shows a ring, Enter opens.
  await page.locator('.edge-tab').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('.edge-tab')).toBeFocused();
  const outline = await page.locator('.edge-tab').evaluate((e) => getComputedStyle(e).outlineStyle);
  expect(outline).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(page.locator('.drawer')).toBeVisible();
});

test('the seam slides out once, the first time an app is opened', async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => localStorage.removeItem('onebase.edgeTabSeen'));
  await install(page, 'ipulse', spec('Pulse', 300));
  await page.reload();
  await page.locator('.tile[data-id="ipulse"]').click();
  await expect(page.locator('.edge-tab')).toHaveClass(/pulse/);
  expect(await page.locator('.edge-seam').evaluate((e) => getComputedStyle(e).animationName)).toBe('seam-out');
  await page.reload();
  await expect(page.locator('.edge-tab')).toBeVisible();
  await expect(page.locator('.edge-tab')).not.toHaveClass(/pulse/);
});
