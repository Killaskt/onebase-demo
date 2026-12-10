// 0.12.1: the agent button's context colour. Home is amber; inside an app it is the opposite of the app's accent, tuned
// so both gradient stops reach 3:1 against the app's backgrounds and the icon reaches 3:1 on both stops, in light and
// dark; grey falls back to amber. styles.css carries the same amber as the no-JS default.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fabColors, fabStyle, hexToOklch, FAB_AMBER, FAB_ICON_LIGHT, FAB_ICON_DARK, MIN_CONTRAST } from '../../js/fab-colors.js';
import { lookTokens, contrast, oklch, LOOK_MOODS } from '../../js/look.js';

const root = new URL('../../', import.meta.url);
const hueGap = (x, y) => { const d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };
const accentHue = (look, scheme) => hexToOklch(lookTokens(look, scheme).accent)[2];

describe('fabColors: Home is amber', () => {
  for (const theme of ['light', 'dark']) {
    test(`${theme}: no look gives the approved amber`, () => {
      // No look, or one the validator rejects (an empty {} is not "no look": it is the default sage look).
      for (const none of [null, undefined, { hue: 999 }, 'sage']) {
        const c = fabColors(none, theme);
        assert.equal(c.a, '#F5B83D'); assert.equal(c.b, '#E8952B'); assert.equal(c.lip, '#b86f12'); assert.equal(c.glow, 'rgba(232,149,43,.4)');
        assert.equal(c.amber, true);
      }
    });
  }
  test('the icon on amber is dark and clears 3:1 on both stops (white would not)', () => {
    assert.equal(FAB_AMBER.icon, FAB_ICON_DARK);
    for (const s of [FAB_AMBER.a, FAB_AMBER.b]) {
      assert.ok(contrast(FAB_AMBER.icon, s) >= MIN_CONTRAST);
      assert.ok(contrast(FAB_ICON_LIGHT, s) < MIN_CONTRAST);
    }
  });
  test('styles.css defaults equal FAB_AMBER (the no-JS and Home colour), in light and dark', () => {
    const css = readFileSync(new URL('styles.css', root), 'utf8');
    const block = css.slice(css.indexOf('/* ---------- Nav polish + living agent button ---------- */'));
    const rootVars = block.slice(block.indexOf(':root {'), block.indexOf('}', block.indexOf(':root {')));
    for (const [name, v] of [['a', FAB_AMBER.a], ['b', FAB_AMBER.b], ['lip', FAB_AMBER.lip], ['glow', FAB_AMBER.glow], ['tint', FAB_AMBER.tint], ['icon', FAB_AMBER.icon]]) {
      assert.ok(rootVars.includes(`--fab-${name}: ${v};`), `--fab-${name}`);
    }
    // Dark mode does not override the amber (same button on Home in both).
    const dark = block.slice(block.indexOf('html[data-theme="dark"] {'), block.indexOf('}', block.indexOf('html[data-theme="dark"] {')));
    assert.doesNotMatch(dark, /--fab-/);
  });
});

describe('fabColors: inside an app, the opposite hue', () => {
  const HUES = { red: 25, yellow: 95, green: 145, teal: 190, blue: 250, purple: 300 };
  for (const theme of ['light', 'dark']) {
    for (const [name, hue] of Object.entries(HUES)) {
      test(`${theme} ${name} (${hue}): complementary, not amber`, () => {
        const c = fabColors({ hue }, theme);
        assert.equal(c.amber, false);
        // Across the wheel from the accent. Light yellows lean to golden or leaf (see fab-colors.js), so allow 45 degrees.
        assert.ok(hueGap(accentHue({ hue }, theme), hexToOklch(c.b)[2]) >= 135, `${hueGap(accentHue({ hue }, theme), hexToOklch(c.b)[2]).toFixed(0)}`);
        assert.ok(hueGap(c.hue, (accentHue({ hue }, theme) + 180) % 360) <= 45);
      });
    }
  }
  test('different hues give different buttons', () => {
    const seen = new Set(Object.values(HUES).map((h) => fabColors({ hue: h }, 'light').b));
    assert.equal(seen.size, Object.keys(HUES).length);
  });
  test('the result is a set of CSS variables', () => {
    const s = fabStyle(fabColors({ hue: 145 }, 'light'));
    for (const k of ['--fab-a:#', '--fab-b:#', '--fab-lip:#', '--fab-glow:rgba(', '--fab-tint:#', '--fab-icon:#']) assert.ok(s.includes(k), k);
  });
});

describe('fabColors: contrast holds everywhere', () => {
  for (const theme of ['light', 'dark']) {
    for (const mood of LOOK_MOODS) {
      test(`${theme} ${mood}: every hue, icon >= 3:1 on both stops, button >= 3:1 on paper and surface`, () => {
        for (let hue = 0; hue < 360; hue += 5) {
          const look = { hue, mood };
          const t = lookTokens(look, theme);
          const c = fabColors(look, theme);
          assert.ok([FAB_ICON_LIGHT, FAB_ICON_DARK].includes(c.icon));
          for (const stop of [c.a, c.b]) {
            assert.ok(contrast(c.icon, stop) >= MIN_CONTRAST, `${hue} icon ${contrast(c.icon, stop).toFixed(2)}`);
            for (const bg of [t.paper, t.surface]) assert.ok(contrast(stop, bg) >= MIN_CONTRAST, `${hue} ${stop} on ${bg} ${contrast(stop, bg).toFixed(2)}`);
          }
        }
      });
    }
  }
});

describe('fabColors: grey falls back to amber', () => {
  for (const theme of ['light', 'dark']) {
    test(`${theme}: grey and near-grey accents give amber`, () => {
      for (const accent of ['#777777', '#555555', '#bbbbbb', oklch(0.5, 0.02, 250)]) {
        assert.equal(fabColors({ accent }, theme), FAB_AMBER, accent);
      }
    });
    test(`${theme}: a chosen colourful accent gets its opposite`, () => {
      const c = fabColors({ accent: '#2f6fd6', bg: theme === 'dark' ? ['#121417'] : ['#ffffff'] }, theme);
      assert.equal(c.amber, false);
      assert.ok(hueGap(hexToOklch('#2f6fd6')[2], hexToOklch(c.b)[2]) >= 135);
    });
  }
});

describe('fabColors module', () => {
  test('sw.js precaches it and app.js only sets variables (no per-frame work)', () => {
    assert.match(readFileSync(new URL('sw.js', root), 'utf8'), /'js\/fab-colors\.js'/);
    const app = readFileSync(new URL('js/app.js', root), 'utf8');
    assert.match(app, /fabStyle\(fabColors\(look, scheme\)\)/);
    assert.doesNotMatch(readFileSync(new URL('js/fab-colors.js', root), 'utf8'), /requestAnimationFrame|document\.|window\./);
  });
});
