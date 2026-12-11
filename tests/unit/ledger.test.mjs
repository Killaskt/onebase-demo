// The Ledger look: js/theme.js (Light / Dark / System), the docked log sheet (steppers and
// pre-filled values) and the files the service worker must precache.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreen, renderScreenParts, submitForm, startFlow } from '../../js/render.js';
import { VERSION } from '../../js/version.js';

const root = new URL('../../', import.meta.url);
const THEME_SRC = readFileSync(new URL('js/theme.js', root), 'utf8');

// A tiny DOM: <html> attributes and <meta name="theme-color"> elements, enough for theme.js.
function fakeEnv({ dark = false, stored, storageThrows = false } = {}) {
  const store = new Map(stored === undefined ? [] : [['onebase.theme', stored]]);
  const listeners = [];
  const mq = { matches: dark, addEventListener: (t, fn) => listeners.push(fn) };
  const attrs = {};
  const head = { children: [], appendChild(el) { this.children.push(el); el.parentNode = this; }, removeChild(el) { this.children.splice(this.children.indexOf(el), 1); } };
  const meta = (content, media) => {
    const a = { name: 'theme-color', content, ...(media ? { media } : {}) };
    return { parentNode: head, getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; } };
  };
  head.children.push(meta('#F4F2EC', '(prefers-color-scheme: light)'), meta('#1C1A16', '(prefers-color-scheme: dark)'));
  const document = {
    head,
    documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => attrs[k] ?? null },
    querySelectorAll: () => head.children.filter((m) => m.getAttribute('name') === 'theme-color'),
    createElement: () => meta('', null),
  };
  const localStorage = {
    getItem: (k) => { if (storageThrows) throw new Error('blocked'); return store.has(k) ? store.get(k) : null; },
    setItem: (k, v) => { if (storageThrows) throw new Error('blocked'); store.set(k, String(v)); },
    removeItem: (k) => { if (storageThrows) throw new Error('blocked'); store.delete(k); },
  };
  const ctx = { document, localStorage, matchMedia: () => mq };
  ctx.globalThis = ctx;
  vm.runInNewContext(THEME_SRC, ctx);
  const metas = () => head.children.map((m) => ({ content: m.getAttribute('content'), media: m.getAttribute('media') }));
  return { T: ctx.OneBaseTheme, attrs, store, mq, fire: () => listeners.forEach((fn) => fn()), metas };
}

describe('theme.js', () => {
  test('defaults to System and resolves it from prefers-color-scheme, with one theme-color meta', () => {
    const light = fakeEnv();
    assert.equal(light.T.pref(), 'system');
    assert.deepEqual(light.attrs, { 'data-theme': 'light', 'data-theme-pref': 'system' });
    assert.deepEqual(light.metas(), [{ content: '#F4F2EC', media: null }]);
    const dark = fakeEnv({ dark: true });
    assert.equal(dark.attrs['data-theme'], 'dark');
    assert.deepEqual(dark.metas(), [{ content: '#1C1A16', media: null }]);
  });

  test('a stored Light or Dark wins over the OS; unknown values count as System', () => {
    assert.equal(fakeEnv({ dark: true, stored: 'light' }).attrs['data-theme'], 'light');
    assert.equal(fakeEnv({ dark: false, stored: 'dark' }).attrs['data-theme'], 'dark');
    const odd = fakeEnv({ dark: true, stored: 'sepia' });
    assert.equal(odd.T.pref(), 'system');
    assert.equal(odd.attrs['data-theme'], 'dark');
  });

  test('set() persists Light and Dark, and System clears the stored choice', () => {
    const e = fakeEnv();
    assert.equal(e.T.set('dark'), 'dark');
    assert.equal(e.store.get('onebase.theme'), 'dark');
    assert.equal(e.attrs['data-theme-pref'], 'dark');
    assert.deepEqual(e.metas(), [{ content: '#1C1A16', media: null }]);
    e.T.set('light');
    assert.equal(e.store.get('onebase.theme'), 'light');
    e.T.set('system');
    assert.equal(e.store.has('onebase.theme'), false);
    assert.equal(e.attrs['data-theme'], 'light');
  });

  test('on System an OS switch applies live; a manual choice ignores it', () => {
    const e = fakeEnv();
    e.mq.matches = true; e.fire();
    assert.equal(e.attrs['data-theme'], 'dark');
    e.T.set('light');
    e.mq.matches = true; e.fire();
    assert.equal(e.attrs['data-theme'], 'light');
  });

  test('with storage blocked the choice still applies for the visit', () => {
    const e = fakeEnv({ storageThrows: true });
    assert.equal(e.attrs['data-theme'], 'light');
    assert.equal(e.T.set('dark'), 'dark');
    assert.equal(e.T.pref(), 'dark');
  });
});

describe('index.html and sw.js', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  test('theme.js is a classic script in <head>, before the stylesheet', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    const at = head.indexOf('<script src="js/theme.js"></script>');
    assert.ok(at > 0, 'theme.js in <head>');
    assert.ok(at < head.indexOf('href="styles.css"'));
  });
  test('every precached file exists, including the fonts, their licences and theme.js; no CDN', () => {
    const files = [...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]).filter((f) => f !== './');
    for (const f of files) assert.ok(existsSync(new URL(f, root)), `${f} exists`);
    for (const f of ['js/theme.js', 'fonts/instrument-sans-latin-400-normal.woff2', 'fonts/instrument-sans-latin-500-normal.woff2',
      'fonts/instrument-sans-latin-600-normal.woff2', 'fonts/instrument-sans-latin-700-normal.woff2',
      'fonts/geist-mono-latin-400-normal.woff2', 'fonts/geist-mono-latin-500-normal.woff2']) assert.ok(files.includes(f), `${f} precached`);
    for (const f of ['fonts/LICENSE-instrument-sans.txt', 'fonts/LICENSE-geist-mono.txt']) assert.match(readFileSync(new URL(f, root), 'utf8'), /SIL Open Font License, Version 1\.1/);
    const css = readFileSync(new URL('styles.css', root), 'utf8');
    assert.doesNotMatch(html + css, /fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg|jsdelivr/);
    assert.equal(sw.includes(`const CACHE = 'onebase-${VERSION}'`), true);
  });
  test('the brand name and URL live in CSS variables', () => {
    const css = readFileSync(new URL('styles.css', root), 'utf8');
    assert.match(css, /--brand-name: "OneBase";/);
    assert.match(css, /--brand-url: "killaskt\.github\.io\/onebase-demo";/);
    assert.match(css, /\.brand::after \{ content: var\(--brand-name\); \}/);
    assert.match(css, /\.app-url::after \{ content: var\(--brand-url\); \}/);
  });
});

// The Training Log shape: a session flow and sets that belong to it.
const spec = {
  name: 'Training',
  needs: [
    { slot: 'sessions', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }] },
    { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'at', kind: 'datetime' }, { key: 'exercise', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'weight', kind: 'number' }] },
  ],
  screens: [
    { id: 'home', title: 'Training', blocks: [{ type: 'button', label: 'Start workout', action: 'start', slot: 'sessions' }] },
    { id: 'active', title: 'Workout', blocks: [
      { type: 'form', slot: 'sets', title: 'Log a set', submit: 'Save set', scope: 'open', fields: [
        { col: 'exercise', suggest: true }, { col: 'reps', label: 'Reps', min: 0 }, { col: 'weight', label: 'Weight', min: 0, step: 0.5 }, { col: 'at' }] },
      { type: 'list', slot: 'sets', scope: 'open', cols: { title: 'exercise', value: 'weight' } }] },
    { id: 'plain', title: 'Plain', blocks: [{ type: 'form', slot: 'sets', fields: [{ col: 'exercise' }, { col: 'reps' }] }] },
  ],
};
const iface = { spec, bindings: {
  sessions: { table: 'sessions', access: 'write', columns: { started_at: 'started_at', ended_at: 'ended_at' } },
  sets: { table: 'lifts', access: 'write', columns: { session: 'session_id', at: 'logged', exercise: 'lift', reps: 'n', weight: 'kg' } } } };
const fd = (o) => ({ get: (k) => o[k] });

describe('log sheet', () => {
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false);
    await db.claimWriter();
    await db.openFromStore();
    db.setWritable(true);
    db.run('DROP TABLE IF EXISTS sessions');
    db.run('DROP TABLE IF EXISTS lifts');
    db.run('CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at DATETIME, ended_at DATETIME)');
    db.run('CREATE TABLE lifts (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER, logged DATETIME, lift TEXT, n REAL, kg REAL)');
  });

  test('no open flow: no dock, the start note stays in the page', () => {
    const p = renderScreenParts(iface, 'active');
    assert.equal(p.dock, '');
    assert.match(p.main, /Start one first: tap &quot;Start workout&quot;/);
  });

  test('an open flow docks the form with steppers for numbers; renderScreen still returns both parts', () => {
    startFlow(iface, 'sessions');
    const p = renderScreenParts(iface, 'active');
    assert.match(p.dock, /class="block log-sheet"/);
    assert.match(p.dock, /<form class="card form log-form" data-form="active\.0">/);
    assert.ok(!p.main.includes('data-form='));
    assert.equal((p.dock.match(/data-act="step"/g) || []).length, 4);
    assert.match(p.dock, /aria-label="Weight up by 0\.5"/);
    assert.match(p.dock, /aria-label="Reps down by 1"/);
    assert.doesNotMatch(p.dock, /Saves to|lifts/); // 0.18.0 polish: no table name on a person-facing form
    assert.equal(renderScreen(iface, 'active'), p.main + p.dock);
  });

  test('values are pre-filled from the newest row (its bound columns), text and numbers only', () => {
    startFlow(iface, 'sessions');
    let dock = renderScreenParts(iface, 'active').dock;
    assert.match(dock, /<input type="text" name="exercise" placeholder=""/); // nothing logged yet
    submitForm(iface, 'active.0', fd({ exercise: 'Bench <press>', reps: '5', weight: '87.5', at: '2026-12-02T08:40' }));
    dock = renderScreenParts(iface, 'active').dock;
    assert.match(dock, /name="exercise" value="Bench &lt;press&gt;"/);
    assert.match(dock, /name="reps" value="5"/);
    assert.match(dock, /name="weight" value="87\.5"/);
    assert.doesNotMatch(dock, /name="at" value="2026-12-02T08:40"/); // time still defaults to now
  });

  test('forms outside a flow are unchanged: no dock, no steppers, nothing pre-filled', () => {
    submitForm(iface, 'plain.0', fd({ exercise: 'Row', reps: '8' }));
    const p = renderScreenParts(iface, 'plain');
    assert.equal(p.dock, '');
    assert.ok(!p.main.includes('data-act="step"'));
    assert.ok(!p.main.includes('value="Row"'));
    assert.doesNotMatch(p.main, /Writes to|<b>lifts<\/b>/); // 0.18.0 polish: no table name on a person-facing form
  });
});

// WCAG AA (4.5:1 for text) for the Ledger token pairs, in both themes, read straight from styles.css.
describe('contrast', () => {
  const css = readFileSync(new URL('styles.css', root), 'utf8');
  const block = (start) => { const i = css.indexOf(start); return Object.fromEntries([...css.slice(i, css.indexOf('}', i)).matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]])); };
  const light = block(':root');
  const themes = { light, dark: { ...light, ...block('html[data-theme="dark"] {') } };
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const text = [['ink', 'paper'], ['ink', 'surface'], ['ink-2', 'paper'], ['ink-2', 'surface'], ['ink-2', 'sunk'], ['ink-3', 'paper'], ['ink-3', 'surface'], ['ink-3', 'sunk'],
    ['on-ink', 'ink'], ['ok', 'surface'], ['danger', 'surface'], ['danger', 'paper'], ['on-danger', 'danger'], ['resume-fg', 'resume-bg'], ['resume-muted', 'resume-bg'],
    ['signal-ink', 'signal-soft'], ['signal-ink', 'surface']];
  for (const [name, t] of Object.entries(themes)) {
    test(`${name}: every text pair is at least 4.5:1, and ink reads on amber`, () => {
      for (const [f, b] of text) assert.ok(ratio(t[f], t[b]) >= 4.5, `${f} ${t[f]} on ${b} ${t[b]}: ${ratio(t[f], t[b]).toFixed(2)}`);
      assert.ok(ratio('#1B1A17', t.signal) >= 4.5);
      assert.ok(ratio(t.signal, t['resume-bg']) >= 3, 'amber Resume on the dark bar');
    });
  }
});
