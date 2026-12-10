// S2 M1: the app look. Validation of spec.look, colour maths, and readable text on every hue x mood x scheme.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateLook, normalizeLook, lookTokens, lookStyle, lookClasses, oklch, contrast, AA, tileColors, HUE_STEPS, swatchColor, lookEquals,
  LOOK_MOODS, LOOK_SURFACES, LOOK_SHAPES, LOOK_DENSITIES, LOOK_DEFAULT, STARTER_LOOKS,
} from '../../js/look.js';
import { validateSpec } from '../../js/spec.js';

const spec = (look) => ({ name: 'T', needs: [], blocks: [{ type: 'note', text: 'hi' }], ...(look === undefined ? {} : { look }) });

describe('validateLook', () => {
  test('no look is fine', () => { assert.deepEqual(validateLook(undefined), []); assert.deepEqual(validateLook(null), []); });
  test('a full look is fine', () => assert.deepEqual(validateLook({ hue: 25, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' }), []));
  test('a partial look is fine and fills from the default', () => {
    assert.deepEqual(validateLook({ hue: 200 }), []);
    assert.deepEqual(normalizeLook({ hue: 200 }), { ...LOOK_DEFAULT, hue: 200 });
  });
  test('bad values are refused', () => {
    assert.equal(validateLook('red').length, 1);
    assert.equal(validateLook([]).length, 1);
    assert.match(validateLook({ hue: 360 })[0], /hue/);
    assert.match(validateLook({ hue: 2.5 })[0], /hue/);
    assert.match(validateLook({ mood: 'neon' })[0], /mood/);
    assert.match(validateLook({ surface: 'glass' })[0], /surface/);
    assert.match(validateLook({ shape: 'round' })[0], /shape/);
    assert.match(validateLook({ density: 'tight' })[0], /density/);
  });
  test('unknown keys (CSS, colours per element) are refused', () => {
    assert.match(validateLook({ hue: 10, background: '#f00' })[0], /unknown key "background"/);
    assert.match(validateLook({ css: 'body{}' })[0], /unknown key "css"/);
  });
  test('validateSpec checks the look', () => {
    assert.deepEqual(validateSpec(spec({ hue: 10, mood: 'calm' })), []);
    assert.deepEqual(validateSpec(spec()), []);
    assert.ok(validateSpec(spec({ mood: 'neon' })).some((e) => /look\.mood/.test(e)));
  });
  test('an invalid look normalizes to null (the plain OneBase look)', () => {
    assert.equal(normalizeLook({ mood: 'neon' }), null);
    assert.equal(lookTokens({ mood: 'neon' }), null);
    assert.equal(lookStyle(null), '');
    assert.equal(lookClasses(undefined), '');
  });
});

describe('colour maths', () => {
  test('oklch gives sRGB hex in gamut', () => {
    assert.equal(oklch(1, 0, 0), '#ffffff');
    assert.equal(oklch(0, 0, 0), '#000000');
    for (let h = 0; h < 360; h += 15) assert.match(oklch(0.6, 0.4, h), /^#[0-9a-f]{6}$/);
  });
  test('contrast matches WCAG', () => {
    assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
    assert.equal(contrast('#777777', '#777777'), 1);
  });
});

describe('every look is readable (AA)', () => {
  const pairs = (t) => [
    ['ink', t.ink, [t.surface, t.paper, t.sunk]], ['ink2', t.ink2, [t.surface, t.paper, t.sunk]], ['ink3', t.ink3, [t.surface, t.paper]],
    ['accent', t.accent, [t.surface, t.paper, t.accentSoft]], ['onAccent', t.onAccent, [t.accent]],
    ['headInk', t.headInk, [t.head]], ['headSub', t.headSub, [t.head]], ['actInk', t.actInk, [t.act]],
  ];
  for (const scheme of ['light', 'dark']) {
    for (const mood of LOOK_MOODS) {
      test(`${mood} in ${scheme}: all hues`, () => {
        for (let hue = 0; hue < 360; hue += 5) {
          const t = lookTokens({ hue, mood }, scheme);
          for (const [name, fg, bgs] of pairs(t)) {
            for (const bg of bgs) assert.ok(contrast(fg, bg) >= AA, `${mood}/${scheme}/hue ${hue}: ${name} ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}`);
          }
        }
      });
    }
  }
  test('dark mood is dark in either scheme; calm and bold follow the scheme', () => {
    assert.equal(lookTokens({ mood: 'dark' }, 'light').scheme, 'dark');
    assert.equal(lookTokens({ mood: 'calm' }, 'light').scheme, 'light');
    assert.equal(lookTokens({ mood: 'calm' }, 'dark').scheme, 'dark');
    const bold = lookTokens({ mood: 'bold', hue: 25 }, 'dark');
    assert.notEqual(bold.head, bold.paper, 'Bold keeps a coloured header in dark mode');
  });
});

describe('style and classes', () => {
  test('lookStyle sets the Ledger variables and the look variables, nothing else', () => {
    const s = lookStyle({ hue: 25, mood: 'bold' });
    assert.match(s, /--paper:#[0-9a-f]{6}/);
    assert.match(s, /--look-head:#[0-9a-f]{6}/);
    assert.match(s, /--accent:#[0-9a-f]{6}/);
    assert.doesNotMatch(s, /[<>"{}]/);
  });
  test('lookClasses names surface, shape, density and mood', () => {
    assert.equal(lookClasses({ hue: 1, surface: 'flat', shape: 'sharp', density: 'compact', mood: 'dark' }), 'look look-flat look-sharp look-compact look-dark');
  });
  test('the starter looks are valid and cover every choice', () => {
    const all = Object.values(STARTER_LOOKS);
    for (const l of all) assert.deepEqual(validateLook(l), []);
    for (const [k, list] of [['mood', LOOK_MOODS], ['surface', LOOK_SURFACES], ['shape', LOOK_SHAPES], ['density', LOOK_DENSITIES]]) {
      for (const v of list) assert.ok(all.some((l) => l[k] === v), `no starter uses ${k} ${v}`);
    }
  });
});

test('sw.js precaches js/look.js (app.js imports it, so offline start needs it)', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../../sw.js', import.meta.url), 'utf8'), /'js\/look\.js'/);
});

describe('tileColors (Home tiles)', () => {
  test('no look, no tint', () => { assert.equal(tileColors(null), null); assert.equal(tileColors({ hue: 999 }), null); });
  test('name and caption read at AA on the tint: every hue x mood x scheme', () => {
    for (let hue = 0; hue < 360; hue += 5) {
      for (const mood of LOOK_MOODS) {
        for (const scheme of ['light', 'dark']) {
          const t = tileColors({ hue, mood }, scheme);
          assert.match(t.bg, /^#[0-9a-f]{6}$/);
          assert.ok(contrast(t.ink, t.bg) >= AA, `ink ${hue} ${mood} ${scheme}: ${contrast(t.ink, t.bg).toFixed(2)}`);
          assert.ok(contrast(t.ink2, t.bg) >= AA, `ink2 ${hue} ${mood} ${scheme}: ${contrast(t.ink2, t.bg).toFixed(2)}`);
        }
      }
    }
  });
  test('light tiles are light, dark moods and dark mode are dark', () => {
    const lum = (hex) => parseInt(hex.slice(1, 3), 16);
    assert.ok(lum(tileColors({ hue: 150, mood: 'calm' }, 'light').bg) > 180);
    assert.ok(lum(tileColors({ hue: 150, mood: 'calm' }, 'dark').bg) < 90);
    assert.ok(lum(tileColors({ hue: 150, mood: 'dark' }, 'light').bg) < 90);
  });
});

describe('look sheet helpers', () => {
  test('12 hue swatches, every 30 degrees', () => {
    assert.equal(HUE_STEPS.length, 12);
    assert.deepEqual([HUE_STEPS[0], HUE_STEPS[1], HUE_STEPS[11]], [0, 30, 330]);
    assert.match(swatchColor(200), /^#[0-9a-f]{6}$/);
  });
  test('lookEquals compares filled looks', () => {
    assert.ok(lookEquals({ hue: 150 }, STARTER_LOOKS.sage));
    assert.ok(!lookEquals({ hue: 151 }, STARTER_LOOKS.sage));
    assert.ok(lookEquals(null, undefined));
    assert.ok(!lookEquals(null, STARTER_LOOKS.sage));
  });
});

describe('M5: the builder knows the look', () => {
  test('the builder prompt names every look key and value (kept in step with js/look.js)', async () => {
    const { SYSTEM } = await import('../../js/agent.js');
    const i = SYSTEM.indexOf('look: every NEW app');
    assert.ok(i > 0, 'look guidance is in the prompt');
    const para = SYSTEM.slice(i, SYSTEM.indexOf('\n', i));
    for (const k of ['hue', 'mood', 'surface', 'shape', 'density']) assert.ok(para.includes(`${k}:`), k);
    for (const v of [...LOOK_MOODS, ...LOOK_SURFACES, ...LOOK_SHAPES, ...LOOK_DENSITIES]) assert.ok(para.includes(v), v);
    assert.match(SYSTEM, /"look": \{"hue": 0-359/);
  });
  test('the prompt example and the scripted apps carry valid looks', async () => {
    const { trainingLog } = await import('../../js/seed.js');
    const { SCRIPTED_NEW } = await import('../../js/agent.js');
    assert.deepEqual(validateLook(trainingLog.look), []);
    assert.ok(trainingLog.look, 'Training Log shows the model a look');
    const specs = JSON.stringify(SCRIPTED_NEW).match(/"look":\{[^}]*\}/g) || [];
    assert.ok(specs.length >= 3, 'scripted apps have looks');
    for (const s of specs) assert.deepEqual(validateLook(JSON.parse(s.slice(7))), []);
  });
});
