// The floating glass nav (0.6.0): the "Reduce glass" preference in js/theme.js, and static checks
// on styles.css (glass tokens in every theme block, blur cap, solid fallbacks, no will-change) plus
// the contrast of tab labels over the glass on a white, black and amber backdrop.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url);
const THEME_SRC = readFileSync(new URL('js/theme.js', root), 'utf8');
const CSS = readFileSync(new URL('styles.css', root), 'utf8');

function env({ stored = {}, storageThrows = false } = {}) {
  const store = new Map(Object.entries(stored));
  const attrs = {};
  const document = {
    head: { appendChild() {} },
    documentElement: { setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; }, getAttribute: (k) => attrs[k] ?? null },
    querySelectorAll: () => [],
    createElement: () => ({ setAttribute() {}, removeAttribute() {} }),
  };
  const guard = (fn) => (...a) => { if (storageThrows) throw new Error('blocked'); return fn(...a); };
  const localStorage = { getItem: guard((k) => (store.has(k) ? store.get(k) : null)), setItem: guard((k, v) => store.set(k, String(v))), removeItem: guard((k) => store.delete(k)) };
  const ctx = { document, localStorage, matchMedia: () => ({ matches: false, addEventListener() {} }) };
  ctx.globalThis = ctx;
  vm.runInNewContext(THEME_SRC, ctx);
  return { T: ctx.OneBaseTheme, attrs, store };
}

describe('Reduce glass preference (theme.js)', () => {
  test('glass is on by default and no data-glass attribute is set', () => {
    const e = env();
    assert.equal(e.T.glass(), 'on');
    assert.equal(e.attrs['data-glass'], undefined);
  });
  test('a stored "off" is applied before first paint as html[data-glass="off"]', () => {
    const e = env({ stored: { 'onebase.glass': 'off' } });
    assert.equal(e.T.glass(), 'off');
    assert.equal(e.attrs['data-glass'], 'off');
  });
  test('unknown stored values count as on', () => {
    assert.equal(env({ stored: { 'onebase.glass': 'maybe' } }).attrs['data-glass'], undefined);
  });
  test('setGlass persists off and clears the entry for on', () => {
    const e = env();
    assert.equal(e.T.setGlass('off'), 'off');
    assert.equal(e.store.get('onebase.glass'), 'off');
    assert.equal(e.attrs['data-glass'], 'off');
    assert.equal(e.T.setGlass('on'), 'on');
    assert.equal(e.store.has('onebase.glass'), false);
    assert.equal(e.attrs['data-glass'], undefined);
  });
  test('blocked storage still applies the choice for this visit', () => {
    const e = env({ storageThrows: true });
    assert.equal(e.T.glass(), 'on');
    assert.equal(e.T.setGlass('off'), 'off');
    assert.equal(e.attrs['data-glass'], 'off');
  });
  test('the theme choice is untouched by the glass switch', () => {
    const e = env({ stored: { 'onebase.theme': 'dark' } });
    e.T.setGlass('off');
    assert.equal(e.attrs['data-theme'], 'dark');
    assert.equal(e.store.get('onebase.theme'), 'dark');
  });
});

// The rule bodies whose selector mentions any of the floating-nav classes.
function navRules() {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(CSS))) if (/\.fnav|\.fpill|\.agent-fab/.test(m[1])) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}

describe('floating nav CSS', () => {
  test('--glass-bg, --glass-border and --glass-blur are defined for light, dark and the no-script block', () => {
    const blocks = [CSS.indexOf(':root {'), CSS.indexOf('html[data-theme="dark"] {'), CSS.indexOf('html:not([data-theme]) {')];
    for (const start of blocks) {
      assert.ok(start >= 0);
      const body = CSS.slice(start, CSS.indexOf('}', start));
      for (const t of ['--glass-bg', '--glass-border', '--glass-blur']) assert.match(body, new RegExp(`${t}:`), `${t} missing near offset ${start}`);
    }
  });
  test('blur is at most 20px, only on the pill and the button, with the -webkit- prefix', () => {
    for (const [, px] of CSS.matchAll(/--glass-blur:\s*(\d+)px/g)) assert.ok(Number(px) <= 20);
    const blurred = navRules().filter((r) => /backdrop-filter:\s*blur/.test(r.body));
    assert.ok(blurred.length >= 1);
    for (const r of blurred) {
      assert.match(r.body, /-webkit-backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
      assert.match(r.sel, /^\.fpill, \.agent-fab$/);
    }
    assert.doesNotMatch(CSS.match(/\.fnav \{[^}]*\}/)[0], /backdrop-filter/); // the row itself is never blurred
  });
  test('no will-change on any floating-nav rule', () => {
    for (const r of navRules()) assert.doesNotMatch(r.body, /will-change/, r.sel);
  });
  test('solid fallbacks: @supports not, data-glass off, reduced transparency, more contrast (with --line-strong)', () => {
    assert.match(CSS, /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{\s*\.fpill, \.agent-fab \{ background: var\(--surface\); border-color: var\(--line\); \}/);
    assert.match(CSS, /html\[data-glass="off"\] \.fpill, html\[data-glass="off"\] \.agent-fab \{[^}]*background: var\(--surface\)[^}]*backdrop-filter: none/);
    assert.match(CSS, /@media \(prefers-reduced-transparency: reduce\) \{\s*\.fpill, \.agent-fab \{[^}]*background: var\(--surface\)[^}]*backdrop-filter: none/);
    assert.match(CSS, /@media \(prefers-contrast: more\) \{\s*\.fpill, \.agent-fab \{[^}]*border: 2px solid var\(--line-strong\)[^}]*backdrop-filter: none/);
  });
  test('bottom offset reads the safe-area inset through a variable; the keyboard hides the nav', () => {
    assert.match(CSS, /--safe-b: env\(safe-area-inset-bottom, 0px\);/);
    assert.match(CSS, /--nav-bottom: max\(12px, var\(--safe-b\)\);/);
    assert.match(CSS, /html\[data-kb\] \.fnav \{ display: none; \}/);
  });
  test('the glass is neutral: no amber token in any floating-nav rule or glass token', () => {
    for (const r of navRules()) assert.doesNotMatch(r.body, /--signal/, r.sel);
    for (const [, v] of CSS.matchAll(/--glass-(?:bg|border):\s*([^;]+);/g)) assert.doesNotMatch(v, /signal|#F5B51B/i);
  });
});

// WCAG contrast of the tab labels and icons over the glass, composited over a backdrop.
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('')}`;
function tokens(start) {
  const i = CSS.indexOf(start);
  return Object.fromEntries([...CSS.slice(i, CSS.indexOf('}', i)).matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
}

describe('floating nav contrast', () => {
  const alpha = Number(CSS.match(/--glass-bg: color-mix\(in srgb, var\(--surface\) (\d+)%, transparent\)/)[1]) / 100;
  const light = tokens(':root {');
  const dark = { ...light, ...tokens('html[data-theme="dark"] {') };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    for (const [bn, back] of [['white', '#FFFFFF'], ['black', '#000000'], ['amber', t.signal]]) {
      test(`${name} over ${bn}: active (--ink) and inactive (--ink-2) labels at least 4.5:1`, () => {
        const glass = mix(t.surface, back, alpha);
        assert.ok(ratio(t.ink, glass) >= 4.5, `ink ${ratio(t.ink, glass).toFixed(2)}`);
        assert.ok(ratio(t['ink-2'], glass) >= 4.5, `ink-2 ${ratio(t['ink-2'], glass).toFixed(2)}`);
      });
    }
  }
});

// The agent button icon (0.6.1): the UI Designer's "Orbit" (a solid core with a satellite on an open
// tilted orbit), drawn in currentColor so it follows the ink token in every theme and fallback.
describe('agent button Orbit icon', () => {
  const APP = readFileSync(new URL('js/app.js', root), 'utf8');
  const icon = APP.match(/\n  agent: svg\((.*)\),\n/)[1];
  test('ICON.agent is the Orbit geometry: open tilted orbit arc, solid core, solid satellite', () => {
    assert.match(icon, /'<path d="M20\.61 7\.17A9\.9 5\.3 -32 1 1 14\.51 5\.31"\/>/);
    assert.match(icon, /<circle cx="12" cy="12" r="2\.5" fill="currentColor" stroke="none"\/>/);
    assert.match(icon, /<circle cx="18\.42" cy="5\.35" r="1\.8" fill="currentColor" stroke="none"\/>/);
    assert.doesNotMatch(icon, /M12 3\.5l1\.9 5\.1/); // the old two-sparkle icon
  });
  test('the icon uses currentColor only (no fixed colours, no amber) and is hidden from assistive tech', () => {
    assert.doesNotMatch(icon, /#[0-9a-f]{3,8}\b|rgb|amber|signal/i);
    assert.match(icon, /'aria-hidden="true"'/);
  });
  test('the agent button keeps its label and draws the icon in the ink token', () => {
    assert.match(APP, /class="agent-fab" data-act="agent-chat" aria-label="Agent chat" aria-haspopup="dialog"/);
    assert.match(CSS, /\.agent-fab \{\s*[^}]*color: var\(--ink\);/);
  });
});
