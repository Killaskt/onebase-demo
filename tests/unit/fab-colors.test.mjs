// 0.12.1: the agent button's context colour. Home is amber; inside an app it is the opposite of the app's accent, tuned
// so both gradient stops reach 3:1 against the app's backgrounds and the icon reaches 3:1 on both stops, in light and
// dark; grey falls back to amber. styles.css carries the same amber as the no-JS default.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fabColors, fabStyle, hexToOklch, fabSearchWork, FAB_AMBER, FAB_ICON_LIGHT, FAB_ICON_DARK, MIN_CONTRAST, FAB_CANDIDATES, FAB_HUE_OFFSETS, FAB_L_STEPS, FAB_BAND, FAB_BAND_EXTRA, FAB_BAND_CANDIDATES, FAB_DARK_L_CAP } from '../../js/fab-colors.js';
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
        // Across the wheel from the accent: the search stays within 30 degrees of the true complement, or 60 when the
        // complement is in the yellow-green band (purple apps reach toward green and teal).
        const comp = (accentHue({ hue }, theme) + 180) % 360;
        const reach = comp >= FAB_BAND[0] && comp <= FAB_BAND[1] ? 61 : 31;
        assert.ok(hueGap(accentHue({ hue }, theme), hexToOklch(c.b)[2]) >= 180 - reach - 4, `${hueGap(accentHue({ hue }, theme), hexToOklch(c.b)[2]).toFixed(0)}`);
        assert.ok(hueGap(c.hue, comp) <= reach, `${c.hue} vs ${c.comp}`);
        assert.equal(c.fallback, false);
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

describe('fabColors: vivid, not brown', () => {
  const comp = (hue, theme) => (accentHue({ hue }, theme) + 180) % 360;
  test('blue in light gets a clear red-orange (high chroma, within 30 degrees of the complement)', () => {
    const c = fabColors({ hue: 250 }, 'light');
    const [L, C, H] = hexToOklch(c.b);
    assert.ok(C >= 0.17, `chroma ${C.toFixed(3)} (${c.b})`);
    assert.ok(hueGap(H, comp(250, 'light')) <= 34, `hue ${H.toFixed(0)} vs ${comp(250, 'light').toFixed(0)}`);
    assert.ok(H < 45, `red-orange, not amber or brown: ${H.toFixed(0)}`);
    assert.ok(L >= 0.55, `not dark: ${L.toFixed(2)}`);
  });
  test('yellow in dark gets a bright violet', () => {
    const c = fabColors({ hue: 95 }, 'dark');
    const [L, C, H] = hexToOklch(c.b);
    assert.ok(C >= 0.17, `chroma ${C.toFixed(3)}`);
    assert.ok(L >= 0.6, `lightness ${L.toFixed(2)}`);
    assert.ok(H > 270 && H < 320, `violet: ${H.toFixed(0)}`);
  });
  for (const theme of ['light', 'dark']) {
    test(`${theme}: red, green, blue, purple, yellow and teal all keep chroma >= 0.12 on both stops`, () => {
      for (const hue of [25, 145, 250, 300, 95, 190]) {
        const c = fabColors({ hue }, theme);
        for (const stop of [c.a, c.b]) assert.ok(hexToOklch(stop)[1] >= 0.12, `${hue} ${stop} ${hexToOklch(stop)[1].toFixed(3)}`);
      }
    });
  }
});

describe('fabColors: icon prefers white', () => {
  const white = (c) => [c.a, c.b].every((x) => contrast(FAB_ICON_LIGHT, x) >= MIN_CONTRAST);
  for (const theme of ['light', 'dark']) {
    test(`${theme}: white whenever it reaches 3:1 on both stops, otherwise the dark ink`, () => {
      for (const mood of LOOK_MOODS) {
        for (let hue = 0; hue < 360; hue += 5) {
          const c = fabColors({ hue, mood }, theme);
          assert.equal(c.icon, white(c) ? FAB_ICON_LIGHT : FAB_ICON_DARK, `${mood} ${hue}`);
        }
      }
    });
  }
  test('blue, magenta, red-orange and violet buttons get white', () => {
    for (const [name, hue, theme] of [['blue (red app)', 25, 'light'], ['magenta (green app)', 145, 'light'], ['magenta (green app)', 145, 'dark'],
      ['red-orange (blue app)', 250, 'light'], ['red-orange (blue app)', 250, 'dark'], ['violet (yellow app)', 95, 'light'], ['violet (yellow app)', 95, 'dark']]) {
      assert.equal(fabColors({ hue }, theme).icon, FAB_ICON_LIGHT, `${name} ${theme}`);
    }
  });
  test('Home amber keeps the dark icon (white is about 1.8:1 there)', () => {
    assert.equal(fabColors(null, 'light').icon, FAB_ICON_DARK);
    assert.equal(fabColors(null, 'dark').icon, FAB_ICON_DARK);
  });
});

describe('fabColors: purple and pink apps', () => {
  const olive = (H) => H >= 95 && H < 140;
  test('purple in light: a rich green, not olive', () => {
    for (const hue of [285, 300]) {
      const c = fabColors({ hue }, 'light');
      for (const stop of [c.a, c.b]) {
        const [, C, H] = hexToOklch(stop);
        assert.ok(!olive(H), `${hue} ${stop} hue ${H.toFixed(0)} is olive`);
        assert.ok(H >= 140 && H <= 210, `${hue} ${stop} hue ${H.toFixed(0)}: green or teal`);
        assert.ok(C >= 0.125, `${hue} ${stop} chroma ${C.toFixed(3)}`);
      }
      assert.ok(Math.min(...[c.a, c.b].map((x) => hexToOklch(x)[1])) >= 0.125);
      assert.ok(Math.max(...[c.a, c.b].map((x) => hexToOklch(x)[1])) >= 0.13);
    }
  });
  for (const [name, hue] of [['pink', 345], ['pink', 0], ['purple', 300], ['purple', 285]]) {
    test(`${name} (${hue}) in dark: not neon (L and chroma under the caps), a mint or emerald`, () => {
      for (const mood of LOOK_MOODS) {
        const c = fabColors({ hue, mood }, 'dark');
        for (const stop of [c.a, c.b]) {
          const [L, C, H] = hexToOklch(stop);
          assert.ok(L <= FAB_DARK_L_CAP + 0.005, `${mood} ${stop} L ${L.toFixed(3)}`);
          assert.ok(C <= 0.205, `${mood} ${stop} C ${C.toFixed(3)}`);
          assert.ok(H >= 125 && H <= 175, `${mood} ${stop} hue ${H.toFixed(0)}: green, not lime`);
        }
      }
    });
  }
  test('dark mode: no stop of any app is lighter than the cap', () => {
    for (const mood of LOOK_MOODS) for (let hue = 0; hue < 360; hue += 5) {
      for (const stop of [fabColors({ hue, mood }, 'dark').a, fabColors({ hue, mood }, 'dark').b]) assert.ok(hexToOklch(stop)[0] <= FAB_DARK_L_CAP + 0.005, `${mood} ${hue} ${stop}`);
    }
  });
});

describe('fabColors: apps outside the band keep the colours they had', () => {
  // The values from 88e1d62 (the vivid search, before the band and the white icon). Fills and lips only: icons changed.
  const BEFORE = {
    '25/calm/light': ['#0092c4', '#007db6', '#004a6f'], '25/bold/light': ['#0092c3', '#007db6', '#004a6e'],
    '25/calm/dark': ['#08c1ff', '#00a9f4', '#0074a8'], '25/bold/dark': ['#08c1ff', '#00a9f4', '#0074a8'],
    '95/calm/light': ['#5d77fc', '#615de5', '#382ba1'], '95/bold/light': ['#5c77fc', '#615de5', '#382ba1'],
    '95/calm/dark': ['#ae74fe', '#a95be0', '#722b9f'], '95/bold/dark': ['#ae74fe', '#a95be0', '#722b9f'],
    '145/calm/light': ['#c760db', '#bd48b9', '#80157f'], '145/bold/light': ['#c760db', '#bd48b9', '#80157e'],
    '145/calm/dark': ['#ce66e2', '#c44ec0', '#871e85'], '145/bold/dark': ['#ce66e2', '#c44ec0', '#871e85'],
    '190/calm/light': ['#f04e7d', '#dd3859', '#970030'], '190/bold/light': ['#f04e80', '#dd385c', '#970033'],
    '190/calm/dark': ['#f75584', '#e4405f', '#a10034'], '190/bold/dark': ['#f75584', '#e4405f', '#a10034'],
    '250/calm/light': ['#f35728', '#d05400', '#843300'], '250/bold/light': ['#f3572a', '#d15300', '#853200'],
    '250/calm/dark': ['#fa5d32', '#da5700', '#8d3600'], '250/bold/dark': ['#fa5d32', '#da5700', '#8d3600'],
  };
  const NAMES = { 25: 'red', 95: 'yellow', 145: 'green', 190: 'teal', 250: 'blue' };
  for (const [key, want] of Object.entries(BEFORE)) {
    const [hue, mood, theme] = key.split('/');
    test(`${NAMES[hue]} (${key}) is unchanged`, () => {
      const c = fabColors({ hue: Number(hue), mood }, theme);
      assert.deepEqual([c.a, c.b, c.lip], want);
    });
  }
});

describe('fabColors: constant work', () => {
  test('the candidate set is fixed: 7 hues x 6 lightness steps', () => {
    assert.deepEqual([...FAB_HUE_OFFSETS], [0, -10, 10, -20, 20, -30, 30]);
    assert.equal(FAB_L_STEPS.light.length, 6);
    assert.equal(FAB_L_STEPS.dark.length, 6);
    assert.equal(FAB_CANDIDATES, 42);
  });
  test('the yellow-green band adds a fixed 3 hues: 10 hues x 6 steps', () => {
    assert.deepEqual([...FAB_BAND], [90, 145]);
    assert.deepEqual([...FAB_BAND_EXTRA], [40, 50, 60]);
    assert.equal(FAB_BAND_CANDIDATES, 60);
  });
  test('every uncached call scores exactly 42 candidates, or exactly 60 when the complement is in the band', () => {
    const inputs = [['#2f6fd6', 'light'], ['#d62f4a', 'dark'], ['#3fae4b', 'light'], ['#b0a020', 'dark'], ['#7a3fd0', 'light'], ['#9a3fd0', 'dark'], ['#6a2fc8', 'light']];
    let bands = 0;
    for (const [accent, theme] of inputs) {
      const c = fabColors({ accent, bg: [theme === 'dark' ? '#16181c' : '#fbfaf7'] }, theme);
      const comp = (hexToOklch(accent)[2] + 180) % 360;
      const inBand = comp >= FAB_BAND[0] && comp <= FAB_BAND[1];
      bands += inBand;
      assert.equal(fabSearchWork(), inBand ? FAB_BAND_CANDIDATES : FAB_CANDIDATES, `${accent} comp ${comp.toFixed(0)} (${c.b})`);
    }
    assert.ok(bands >= 2 && bands < inputs.length, 'both paths exercised');
  });
  test('the second call for the same input returns the cached object', () => {
    const first = fabColors({ hue: 211, mood: 'bold' }, 'dark');
    assert.equal(fabColors({ hue: 211, mood: 'bold' }, 'dark'), first);
    assert.equal(fabColors({ hue: 211, mood: 'bold', surface: 'cards' }, 'dark'), first); // only hue, mood and theme matter
    assert.notEqual(fabColors({ hue: 211, mood: 'bold' }, 'light'), first);
    const x = fabColors({ accent: '#123456', bg: ['#ffffff'] }, 'light');
    assert.equal(fabColors({ accent: '#123456', bg: ['#ffffff'] }, 'light'), x);
    assert.ok(Object.isFrozen(first));
  });
});

describe('fabColors: no candidate qualifies', () => {
  test('mid-grey background: the most vivid fill at the complement, and the lip carries 3:1', () => {
    const bg = ['#777777'];
    const c = fabColors({ accent: '#2f6fd6', bg }, 'light');
    assert.equal(c.fallback, true);
    assert.equal(c.amber, false);
    assert.ok(hueGap(c.hue, c.comp) <= 1, `${c.hue} vs ${c.comp}`);
    assert.ok(contrast(c.lip, bg[0]) >= MIN_CONTRAST, `lip ${contrast(c.lip, bg[0]).toFixed(2)}`);
    for (const stop of [c.a, c.b]) assert.ok(contrast(c.icon, stop) >= MIN_CONTRAST);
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
