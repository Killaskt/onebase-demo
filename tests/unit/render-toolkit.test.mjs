// Toolkit v2 (0.14.0) renderer: containers, elements, shared attributes, collection layouts, screen headers and the
// pure maths (ring, trend, paragraphs). Real sql.js database, pinned clock.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreen, renderScreenParts, setNow } from '../../js/render.js';
import { ringGeometry, trendView, paragraphsHtml, sharedClasses } from '../../js/render-toolkit.js';
import { validateSpec } from '../../js/spec.js';

const NOW = new Date(2026, 5, 17, 10, 0, 0); // Wed 17 Jun 2026
const clone = (o) => JSON.parse(JSON.stringify(o));
const NEEDS = [
  { slot: 'cats', access: 'write', columns: [{ key: 'name', kind: 'text' }, { key: 'cap', kind: 'number' }, { key: 'note', kind: 'longtext' }, { key: 'tags', kind: 'tags' }] },
  { slot: 'spend', access: 'write', columns: [{ key: 'day', kind: 'date' }, { key: 'amount', kind: 'number', format: 'currency' }, { key: 'cat', kind: 'ref', to: 'cats' }] },
];
const BIND = {
  cats: { table: 'cats', access: 'write', columns: { name: 'name', cap: 'cap', note: 'note', tags: 'tags' } },
  spend: { table: 'spend', access: 'write', columns: { day: 'day', amount: 'amount', cat: 'cat' } },
};
const mk = (blocks, extra = {}) => ({ name: 'T', minVersion: '0.14.0', needs: clone(NEEDS), screens: [{ id: 'home', title: 'T', blocks: [...blocks, { type: 'button', label: 'Go', to: 'cat', style: 'link' }], ...extra }, { id: 'cat', title: 'Cat', blocks: [{ type: 'note', text: 'x' }] }] });
const draw = (blocks, extra, opts = {}) => {
  const spec = mk(blocks, extra);
  assert.deepEqual(validateSpec(spec), [], 'the spec used by this test is valid');
  return renderScreenParts({ id: 't', spec, bindings: BIND }, 'home', { now: NOW, ...opts });
};
const html = (blocks, extra, opts) => draw(blocks, extra, opts).main;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  db.batch((exec) => {
    exec('CREATE TABLE cats (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, cap REAL, note TEXT, tags TEXT)');
    exec('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, amount REAL, cat INTEGER)');
    exec('INSERT INTO cats (name, cap, note, tags) VALUES (?, ?, ?, ?), (?, ?, ?, ?)', ['Food', 100, 'Line one\nLine two\n\nSecond <b>paragraph</b>', '["home","a & b"]', 'Fun', 50, null, null]);
    exec('INSERT INTO spend (day, amount, cat) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?)', ['2026-06-16', 30, 1, '2026-06-17', 45, 1, '2026-06-10', 20, 2, '2026-05-20', 40, 2]);
  });
  setNow(NOW);
});
afterEach(() => setNow(null));

describe('pure maths', () => {
  test('ringGeometry: part, met, over, no goal', () => {
    assert.deepEqual(ringGeometry(30, 120), { pct: 25, over: false, met: false, value: 30, goal: 120 });
    assert.deepEqual(ringGeometry(120, 120), { pct: 100, over: false, met: true, value: 120, goal: 120 });
    assert.deepEqual(ringGeometry(150, 120), { pct: 100, over: true, met: true, value: 150, goal: 120 });
    assert.equal(ringGeometry(5, 0).pct, 0);
    assert.equal(ringGeometry(5, null).pct, 0);
    assert.equal(ringGeometry(null, 10).pct, 0);
    assert.equal(ringGeometry(-5, 10).pct, 0);
    assert.equal(ringGeometry('7', '14').pct, 50);
  });
  test('trendView: direction, tone, arrow, text', () => {
    assert.deepEqual(trendView(12.4), { dir: 'up', tone: 'good', arrow: '▲', text: '+12%' });
    assert.deepEqual(trendView(-5), { dir: 'down', tone: 'bad', arrow: '▼', text: '-5%' });
    assert.deepEqual(trendView(0.2), { dir: 'flat', tone: 'muted', arrow: '▬', text: '0%' });
    assert.deepEqual(trendView(12.4, 'down'), { dir: 'up', tone: 'bad', arrow: '▲', text: '+12%' });
    assert.deepEqual(trendView(-5, 'down'), { dir: 'down', tone: 'good', arrow: '▼', text: '-5%' });
    assert.equal(trendView(0, 'down').tone, 'muted');
    assert.equal(trendView(null), null);
    assert.equal(trendView(''), null);
    assert.equal(trendView('x'), null);
  });
  test('paragraphsHtml: blank lines split, single breaks stay, everything is escaped', () => {
    assert.equal(paragraphsHtml('a\nb\n\nc'), '<p>a<br>b</p><p>c</p>');
    assert.equal(paragraphsHtml('<img src=x onerror=1> & "q"'), '<p>&lt;img src=x onerror=1&gt; &amp; &quot;q&quot;</p>');
    assert.equal(paragraphsHtml('a\r\n\r\nb'), '<p>a</p><p>b</p>');
    assert.equal(paragraphsHtml('  \n\n '), '');
  });
  test('sharedClasses: only names that are in the vocabulary, defaults emit nothing', () => {
    assert.deepEqual(sharedClasses({}, true), ['tk-c']);
    assert.deepEqual(sharedClasses({ gap: 'lg', pad: 'sm', surface: 'card', tone: 'good', align: 'center' }, false), ['tk-e', 'tk-gap-lg', 'tk-pad-sm', 'tk-surface-card', 'tk-tone-good', 'tk-align-center']);
    assert.deepEqual(sharedClasses({ gap: 'md" onclick="x', surface: 'plain', tone: 'default', align: 'stretch' }, true), ['tk-c']);
  });
});

describe('containers', () => {
  test('stack: classes from the shared attributes, children in order', () => {
    const out = html([{ type: 'stack', gap: 'lg', pad: 'sm', surface: 'card', tone: 'muted', align: 'center', children: [{ type: 'text', text: 'One' }, { type: 'text', text: 'Two' }] }]);
    assert.match(out, /<section class="block"><div class="tk tk-c tk-gap-lg tk-pad-sm tk-surface-card tk-tone-muted tk-align-center tk-stack">/);
    assert.ok(out.indexOf('One') < out.indexOf('Two'));
  });
  test('row: justify, wrap and child widths (fit, 1 to 4) as cells; default width adds no cell', () => {
    const out = html([{ type: 'row', wrap: true, justify: 'between', children: [{ type: 'text', text: 'A', width: 'fit' }, { type: 'text', text: 'B', width: 3 }, { type: 'text', text: 'C' }] }]);
    assert.match(out, /class="tk tk-c tk-j-between tk-wrap tk-row"/);
    assert.match(out, /<div class="tk-cell tk-w-fit"><div class="tk tk-e tk-text tk-role-body"><p>A<\/p>/);
    assert.match(out, /<div class="tk-cell tk-w-3">/);
    assert.equal((out.match(/tk-cell/g) || []).length, 2);
  });
  test('grid: columns class, span cell, aspect, and a box the narrow-screen rule can measure', () => {
    const out = html([{ type: 'grid', columns: 3, aspect: 'square', children: [{ type: 'text', text: 'A', span: 2 }, { type: 'text', text: 'B' }, { type: 'text', text: 'C' }] }]);
    assert.match(out, /<div class="tk-gridbox"><div class="tk tk-c tk-aspect-square tk-grid tk-cols-3">/);
    assert.match(out, /<div class="tk-cell tk-span-2">/);
    assert.equal(html([{ type: 'grid', columns: 2, aspect: 'auto', children: [{ type: 'divider' }, { type: 'divider' }] }]).includes('tk-aspect'), false);
  });
  test('scroller: a focusable group', () => {
    assert.match(html([{ type: 'scroller', children: [{ type: 'badge', text: 'a' }, { type: 'badge', text: 'b' }] }]), /class="tk tk-c tk-scroller" tabindex="0" role="group"/);
  });
  test('section: title, subtitle, action as a compact button, heading semantics', () => {
    const out = html([{ type: 'section', title: 'Plan <b>', subtitle: 'sub', action: { type: 'button', label: 'Add', to: 'cat', style: 'primary' }, children: [{ type: 'text', text: 'In' }] }]);
    assert.match(out, /<section class="tk tk-c tk-section"><div class="tk-section-head"><span class="tk-section-titles"><span class="tk-section-title" role="heading" aria-level="3">Plan &lt;b&gt;<\/span><span class="tk-section-sub">sub<\/span>/);
    assert.match(out, /<span class="tk-section-act"><button type="button" class="btn primary tk-act" data-act="go" data-to="cat">Add<\/button>/);
  });
  test('section: collapsible is a <details>, open unless the view closed it', () => {
    const b = [{ type: 'section', title: 'S', collapsible: true, children: [{ type: 'text', text: 'In' }] }];
    const open = html(b);
    assert.match(open, /<details class="tk tk-c tk-section tk-collapsible" data-tk="home.0" open><summary class="tk-section-head">/);
    const closed = html(b, undefined, { closed: new Set(['home.0']) });
    assert.match(closed, /<details [^>]*data-tk="home.0"><summary/);
    assert.equal(/data-tk="home.0" open/.test(closed), false);
  });
  test('a container whose children are all hidden draws nothing, or its empty text', () => {
    const hidden = [{ type: 'text', text: 'x', when: { col: 'name', op: 'eq', value: 'zzz' } }];
    // `when` needs a row, so use a collection template
    const coll = (kids, extra = {}) => ({ type: 'collection', slot: 'cats', template: { type: 'stack', ...extra, children: kids } });
    const out = html([coll(hidden)]);
    assert.equal(out.includes('tk-stack'), false);
    assert.match(html([coll(hidden, { empty: 'Nothing to show' })]), /<p class="empty tk-empty">Nothing to show<\/p>/);
  });
});

describe('elements', () => {
  test('text: roles, tone, escaping, tokens, paragraphs', () => {
    assert.match(html([{ type: 'text', text: 'Hi', role: 'display', tone: 'bad' }]), /<div class="tk tk-e tk-tone-bad tk-text tk-role-display"><p>Hi<\/p><\/div>/);
    assert.match(html([{ type: 'text', text: '<script>alert(1)</script>' }]), /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    const out = html([{ type: 'collection', slot: 'cats', template: { type: 'stack', children: [{ type: 'text', text: 'Cat: $row.name ($row.cap)' }, { type: 'text', text: '$row.note' }] } }]);
    assert.match(out, /<p>Cat: Food \(100\)<\/p>/);
    assert.match(out, /<p>Line one<br>Line two<\/p><p>Second &lt;b&gt;paragraph&lt;\/b&gt;<\/p>/); // longtext: paragraphs, line breaks kept, escaped
    assert.equal(out.includes('<b>paragraph'), false);
    // a text whose tokens are all empty draws nothing (Fun has no note)
    assert.equal((out.match(/tk-text/g) || []).length, 3);
  });
  test('number: value, unit, label, format, size, accessible name', () => {
    const out = html([{ type: 'number', value: { agg: 'sum', of: 'spend', col: 'amount' }, label: 'Spent', unit: 'USD', size: 'xl' }]);
    assert.match(out, /tk-number tk-size-xl" role="group" aria-label="Spent: \$135\.00 USD"/);
    assert.match(out, /<span class="tk-number-label">Spent<\/span><span class="tk-number-main"><span class="tk-number-value">\$135\.00<\/span><span class="tk-number-unit">USD<\/span>/);
    assert.match(html([{ type: 'number', value: 1234.5, format: 'whole' }]), /<span class="tk-number-value">1,235<\/span>/);
    assert.match(html([{ type: 'number', value: 0.5, format: 'percent' }]), /<span class="tk-number-value">0\.5%<\/span>/);
    assert.match(html([{ type: 'number', value: 3720, format: 'duration' }]), /<span class="tk-number-value">1:02:00<\/span>/);
    assert.match(html([{ type: 'number', value: { agg: 'max', of: 'spend', col: 'amount', where: [{ col: 'amount', op: 'gt', value: 999 }] } }]), /<span class="tk-number-value">—<\/span>/); // nothing to show
  });
  test('number: better "down" flips the trend tone', () => {
    const t = (better) => html([{ type: 'number', value: 1, better, trend: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', period: 'month' } }]);
    assert.match(t('down'), /tk-trend-bad" aria-label="Up \+138%"/);
    assert.match(t('up'), /tk-trend-good" aria-label="Up \+138%"/);
    assert.match(t(undefined), /tk-trend-good"/);
  });
  test('number: trend arrow and tone from the change', () => {
    const t = (extra) => html([{ type: 'number', value: 1, trend: { calc: 'trend', agg: 'sum', of: 'spend', col: 'amount', ...extra } }]);
    // month: 95 now (Jun 10, 16, 17) against 40 in May
    assert.match(t({ period: 'month' }), /tk-trend tk-trend-good" aria-label="Up \+138%"><span aria-hidden="true">▲<\/span> \+138%/);
    // week: 75 now (Jun 16, 17) against 20 last week (Jun 10)
    assert.match(t({ period: 'week' }), /tk-trend-good" aria-label="Up \+275%"/);
    // only spends under 25: none this week against 20 last week
    assert.match(t({ period: 'week', where: [{ col: 'amount', op: 'lt', value: 25 }] }), /tk-trend tk-trend-bad" aria-label="Down -100%"><span aria-hidden="true">▼<\/span> -100%/);
    // nothing last week to compare with: no change to show, so no trend at all
    assert.equal(t({ period: 'week', where: [{ col: 'amount', op: 'gt', value: 40 }] }).includes('tk-trend'), false);
  });
  test('badge: text, a plain column, one chip per tag, nothing when empty', () => {
    assert.match(html([{ type: 'badge', text: 'New', tone: 'good' }]), /<span class="tk tk-e tk-tone-good tk-badges"><span class="tk-badge">New<\/span><\/span>/);
    const out = html([{ type: 'collection', slot: 'cats', template: { type: 'stack', children: [{ type: 'badge', value: '$row.tags' }, { type: 'badge', value: '$row.name' }] } }]);
    assert.match(out, /<span class="tk-badge">home<\/span><span class="tk-badge">a &amp; b<\/span>/);
    assert.match(out, /<span class="tk-badge">Food<\/span>/);
    assert.equal((out.match(/tk-badges/g) || []).length, 3); // Fun has no tags: only its name chip
  });
  test('icon, divider, spacer', () => {
    assert.match(html([{ type: 'icon', emoji: '🌿', size: 'lg' }]), /<span class="tk tk-e tk-icon tk-icon-lg" aria-hidden="true">🌿<\/span>/);
    assert.match(html([{ type: 'divider' }]), /<hr class="tk tk-e tk-divider">/);
    assert.match(html([{ type: 'spacer', size: 'lg' }]), /<div class="tk tk-e tk-spacer tk-spacer-lg" aria-hidden="true"><\/div>/);
  });
  test('ring: dash length is the percent, label, accessible name', () => {
    const out = html([{ type: 'ring', value: 30, goal: 120, label: 'Move', unit: 'min', size: 'lg' }]);
    assert.match(out, /tk-ring tk-ring-lg tk-ring-part" role="img" aria-label="Move: 30 of 120 min, 25%"/);
    assert.match(out, /stroke-dasharray="25 100"/);
    assert.match(out, /<span class="tk-ring-label">Move<\/span>/);
  });
  test('ring: over the goal is full and in the warn state; at the goal is met; no goal is empty', () => {
    const over = html([{ type: 'ring', value: 150, goal: 100 }]);
    assert.match(over, /tk-ring-over" role="img" aria-label="150 of 100, over the goal"/);
    assert.match(over, /stroke-dasharray="100 100"/);
    assert.match(html([{ type: 'ring', value: 100, goal: 100 }]), /tk-ring-met/);
    const none = html([{ type: 'ring', value: 5, goal: { agg: 'sum', of: 'spend', col: 'amount', where: [{ col: 'amount', op: 'gt', value: 999 }] } }]);
    assert.match(none, /no goal set/);
    assert.match(none, /stroke-dasharray="0 100"/);
  });
  test('ring: a long value text gets the small type class', () => {
    assert.match(html([{ type: 'ring', value: { agg: 'sum', of: 'spend', col: 'amount' }, goal: 1000 }]), /tk-ring-long/);
    assert.equal(html([{ type: 'ring', value: 5, goal: 10 }]).includes('tk-ring-long'), false);
  });
});

describe('values in and out of templates', () => {
  test('the same grammar at screen level and over the enclosing row', () => {
    const screenLevel = html([{ type: 'number', value: { agg: 'sum', of: 'spend', col: 'amount', range: { col: 'day', period: 'week' } } }]);
    assert.match(screenLevel, /<span class="tk-number-value">\$75\.00<\/span>/);
    const inRow = html([{ type: 'collection', slot: 'cats', template: { type: 'stack', children: [
      { type: 'text', text: '$row.name', role: 'title' },
      { type: 'ring', value: { calc: 'sum', of: 'spend', col: 'amount' }, goal: '$row.cap' },
      { type: 'number', value: '$row.cap' },
    ] } }]);
    assert.match(inRow, /Food/);
    assert.match(inRow, /aria-label="\$75\.00 of 100, 75%"/); // Food: 30 + 45 against cap 100
    assert.match(inRow, /aria-label="\$60\.00 of 50, over the goal"/); // Fun: 20 + 40 against cap 50 (all time)
  });
  test('when hides a node for the enclosing row', () => {
    const out = html([{ type: 'collection', slot: 'cats', template: { type: 'stack', children: [{ type: 'text', text: 'Has a note', when: { col: 'note', op: 'notEmpty' } }, { type: 'text', text: 'Always' }] } }]);
    assert.equal((out.match(/Has a note/g) || []).length, 1);
    assert.equal((out.match(/Always/g) || []).length, 2);
  });
  test('open turns a node in a template row into a tap target for that row', () => {
    const out = html([{ type: 'collection', slot: 'cats', template: { type: 'stack', open: 'cat', children: [{ type: 'text', text: '$row.name' }] } }]);
    assert.match(out, /<button type="button" class="tk-open" data-act="open-row" data-to="cat" data-row="1"><div class="tk tk-c tk-stack">/);
    assert.match(out, /data-row="2"/);
  });
  test('a card keeps working next to toolkit nodes inside a template', () => {
    const out = html([{ type: 'collection', slot: 'cats', template: { type: 'card', title: '$row.name', children: [{ type: 'ring', value: 1, goal: 2 }, { type: 'text', text: 'x' }] } }]);
    assert.match(out, /<article class="tcard layout-column"><header class="tcard-head">.*tk-ring.*tk-text/s);
  });
});

describe('collection.layout', () => {
  const coll = (extra) => [{ type: 'collection', slot: 'cats', template: { type: 'text', text: '$row.name' }, ...extra }];
  test('stack (the default) adds no layout wrapper', () => {
    assert.equal(html(coll({})).includes('tk-lay'), false);
    assert.equal(html(coll({ layout: 'stack' })).includes('tk-lay'), false);
  });
  test('grid, with columns', () => {
    assert.match(html(coll({ layout: 'grid', columns: 3 })), /<div class="tk-gridbox"><div class="tk-lay tk-lay-grid tk-cols-3">/);
    assert.match(html(coll({ layout: 'grid' })), /tk-lay-grid tk-cols-2/);
  });
  test('row and scroller', () => {
    assert.match(html(coll({ layout: 'row' })), /<div class="tk-lay tk-lay-row">/);
    assert.match(html(coll({ layout: 'scroller' })), /<div class="tk-lay tk-lay-scroller" tabindex="0" role="group"/);
  });
  test('any node is a template: a stack of text and number draws once per row', () => {
    const out = html(coll({ layout: 'grid', columns: 2, template: { type: 'stack', surface: 'card', children: [{ type: 'text', text: '$row.name' }, { type: 'number', value: '$row.cap' }] } }));
    assert.equal((out.match(/tk-surface-card/g) || []).length, 2);
  });
  test('grouped rows are laid out too', () => {
    const out = html(coll({ layout: 'row', groupBy: 'name' }));
    assert.equal((out.match(/tk-lay-row/g) || []).length, 2);
  });
});

describe('screen headers', () => {
  const hero = { type: 'number', value: { agg: 'sum', of: 'spend', col: 'amount' }, size: 'xl', label: 'Total' };
  test('hero: the hero node comes back in `hero`, not in the body', () => {
    const p = draw([{ type: 'text', text: 'Body' }], { header: 'hero', hero });
    assert.match(p.hero, /tk-number tk-size-xl/);
    assert.match(p.hero, /\$135\.00/);
    assert.equal(p.main.includes('tk-number'), false);
  });
  test('band, compact, none: no hero html', () => {
    for (const header of ['band', 'compact', 'none', undefined]) assert.equal(draw([{ type: 'text', text: 'Body' }], { header }).hero, '');
  });
  test('a hero node is ignored unless the header is hero', () => {
    // (the validator refuses this spec; the renderer is defensive about it)
    const spec = mk([{ type: 'text', text: 'Body' }], { header: 'compact', hero });
    assert.equal(renderScreenParts({ id: 't', spec, bindings: BIND }, 'home', { now: NOW }).hero, '');
  });
  test('the hero can be a container', () => {
    const p = draw([{ type: 'text', text: 'Body' }], { header: 'hero', hero: { type: 'stack', children: [{ type: 'number', value: 5 }, { type: 'text', text: 'note', role: 'caption' }] } });
    assert.match(p.hero, /tk-stack.*tk-number.*tk-role-caption/s);
  });
});

describe('screen-level blocks inside containers', () => {
  test('a list, stats and a note keep their markup and sit in the container', () => {
    const out = html([{ type: 'stack', children: [{ type: 'list', slot: 'cats', cols: { title: 'name' } }, { type: 'stats', slot: 'spend', items: [{ agg: 'count', label: 'N' }] }, { type: 'note', text: 'hello' }] }]);
    assert.match(out, /class="tk tk-c tk-stack"><section class="block">\s*<div class="card">.*item-title">Food/s);
    assert.match(out, /note-block">hello/);
  });
  test('data-bref tags the nested blocks by address', () => {
    const p = draw([{ type: 'row', children: [{ type: 'list', slot: 'cats', cols: { title: 'name' } }] }], undefined, { tag: true });
    assert.match(p.main, /<section class="block" data-bref="home.0">/);
    assert.match(p.main, /<section class="block" data-bref="home.0\/0">/);
    assert.ok(p.blocks['home.0/0'].startsWith('<section class="block" data-bref="home.0/0">'));
  });
});

describe('the old specs still render the same', () => {
  test('a screen with no toolkit node draws exactly what it did', () => {
    const spec = { name: 'Old', needs: clone(NEEDS), blocks: [{ type: 'list', slot: 'cats', cols: { title: 'name' } }] };
    const out = renderScreen({ id: 'o', spec, bindings: BIND }, 'home', { now: NOW });
    assert.equal(out.includes('tk-'), false);
  });
});
