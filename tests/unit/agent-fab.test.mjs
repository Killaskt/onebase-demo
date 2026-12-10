// The living agent button: icon contrast on the gradient fill (light and dark, both stops), the decorative
// particles are aria-hidden, and the module is precached.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAB_DECOR } from '../../js/agent-fab.js';

const root = new URL('../../', import.meta.url);
const CSS = readFileSync(new URL('styles.css', root), 'utf8');
const block = CSS.slice(CSS.indexOf('/* ---------- Nav polish + living agent button ---------- */'));
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tok = (start) => {
  const i = block.indexOf(start);
  return Object.fromEntries([...block.slice(i, block.indexOf('\n}', i)).matchAll(/--(fab-[a-z]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
};

describe('agent button', () => {
  const light = tok(':root {');
  const dark = { ...light, ...tok('html[data-theme="dark"] {') };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    test(`${name}: icon vs both gradient stops is at least 3:1`, () => {
      for (const stop of ['fab-a', 'fab-b']) assert.ok(ratio(t['fab-icon'], t[stop]) >= 3, `${stop} ${ratio(t['fab-icon'], t[stop]).toFixed(2)}`);
    });
  }
  test('idle particles are decorative (aria-hidden, no text)', () => {
    assert.match(FAB_DECOR, /^<span class="fab-dots" aria-hidden="true">/);
    assert.equal((FAB_DECOR.match(/<i /g) || []).length, 6);
    assert.doesNotMatch(FAB_DECOR.replace(/<[^>]+>/g, ''), /\S/);
  });
  test('no amber in the new block, no will-change, and sw.js precaches the module', () => {
    assert.doesNotMatch(block, /--signal|will-change/);
    assert.match(readFileSync(new URL('sw.js', root), 'utf8'), /'js\/agent-fab\.js'/);
  });
});
