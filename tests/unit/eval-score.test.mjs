// Eval scoring (tests/eval/score-lib.mjs): home signatures, tab sets, distinctness, run scoring and sample rows.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  homeSignature, coarseSignature, typeSetSignature, tabLabelSet, distinctness, scoreRun, sampleRows, sampleValue, seedOrder,
  nodeSignature, allNodes, renderMarkdown, formatTable, parseArgs,
} from '../eval/score-lib.mjs';
import { galleryToRun } from '../eval/gallery-to-run.mjs';
import { PROMPTS, LEGACY } from '../eval/prompts.mjs';
import { validateSpec } from '../../js/spec.js';
import { CATALOG, trainingLog, workoutCards, bowlingScorer } from '../../js/seed.js';
import { GALLERY } from '../../js/gallery.js';
import { OLD_GALLERY } from '../fixtures/old-gallery.mjs';

const need = (slot, columns, extra = {}) => ({ slot, access: 'write', columns, ...extra });
// "header + stats + button + list + 3 tabs", with the given names.
function dashApp(names) {
  const [app, slot, t1, t2, t3] = names;
  return {
    name: app, icon: '📦', description: `${app} app`,
    needs: [need(slot, [{ key: 'when', kind: 'date' }, { key: 'amount', kind: 'number' }])],
    screens: [
      { id: 'home', title: `${app} home`, blocks: [
        { type: 'stats', slot, items: [{ agg: 'count', label: `${app} count` }] },
        { type: 'button', label: `Add ${slot}`, to: 'add' },
        { type: 'list', slot, title: `Recent ${slot}`, cols: { title: 'when', value: 'amount' } },
      ] },
      { id: 'add', title: 'Add', blocks: [{ type: 'form', slot, fields: [{ col: 'when' }, { col: 'amount' }] }] },
      { id: 'hist', title: 'History', blocks: [{ type: 'list', slot, cols: { title: 'when' } }] },
      { id: 'prog', title: 'Progress', blocks: [{ type: 'chart', slot, kind: 'line', x: 'when', y: 'amount' }] },
    ],
    tabs: [{ screen: 'home', label: t1 }, { screen: 'hist', label: t2 }, { screen: 'prog', label: t3 }],
  };
}
const gallery = (key) => OLD_GALLERY.find((g) => g.key === key).spec;

describe('homeSignature', () => {
  test('two apps with the same layout and different names, slots and labels match', () => {
    const a = dashApp(['Water', 'drinks', 'Today', 'History', 'Progress']);
    const b = dashApp(['Fuel', 'fillups', 'Home', 'Log', 'Charts']);
    assert.deepEqual(validateSpec(a), []);
    assert.equal(homeSignature(a), homeSignature(b));
    assert.equal(homeSignature(a), 'tabs:3|header:plain|stats,button,list');
  });

  test('different layouts differ: block order, tab count, header', () => {
    const base = dashApp(['A', 'rows', 'One', 'Two', 'Three']);
    const reordered = structuredClone(base);
    reordered.screens[0].blocks.reverse();
    const twoTabs = structuredClone(base);
    twoTabs.tabs.pop();
    const looked = { ...structuredClone(base), look: { mood: 'bold' } };
    const sigs = [base, reordered, twoTabs, looked].map(homeSignature);
    assert.equal(new Set(sigs).size, 4);
    assert.match(homeSignature(looked), /header:band/);
  });

  test('nested containers are spelled out (collection > card > children)', () => {
    assert.match(homeSignature(gallery('gen-reading')), /collection>card>\(stepper,toggle,action,action\)/);
    assert.ok(allNodes(workoutCards).some((n) => n.type === 'line'), 'nested templates are walked on every screen');
    const card = { type: 'collection', template: { type: 'card', children: [{ type: 'line', children: [{ type: 'toggle' }, { type: 'action' }] }, { type: 'stepper' }] } };
    assert.equal(nodeSignature(card), 'collection>card>(line>(toggle,action),stepper)');
  });

  test('unknown future types and child keys are walked generically', () => {
    const spec = {
      name: 'Future', header: { style: 'hero' }, nav: 'pager',
      needs: [],
      screens: [{ id: 'home', title: 'Home', blocks: [
        { type: 'grid', tiles: [{ type: 'ring' }, { type: 'number' }] },
        { type: 'section', blocks: [{ type: 'row', children: [{ type: 'badge' }, { type: 'sparkline' }] }] },
        { type: 'matrix', cells: { type: 'text' }, somethingNew: [{ type: 'icon' }, { notANode: true }] },
      ] }],
    };
    assert.equal(homeSignature(spec), 'tabs:0|header:hero|nav:pager|grid>(ring,number),section>row>(badge,sparkline),matrix>(text,icon)');
    assert.deepEqual(allNodes(spec).map((n) => n.type).sort(), ['badge', 'grid', 'icon', 'matrix', 'number', 'ring', 'row', 'section', 'sparkline', 'text']);
  });

  test('key order inside a block does not change the signature', () => {
    const a = { type: 'card', children: [{ type: 'line' }], template: { type: 'x' } };
    const b = { template: { type: 'x' }, type: 'card', children: [{ type: 'line' }] };
    assert.equal(nodeSignature(a), nodeSignature(b));
  });

  test('a v1 spec (blocks, no screens) and junk input', () => {
    const v1 = bowlingScorer;
    assert.match(homeSignature(v1), /^tabs:0\|header:plain\|/);
    assert.equal(homeSignature(null), 'none');
    assert.equal(homeSignature({ name: 'x', screens: [{ id: 'home', blocks: [] }] }), 'tabs:0|header:plain|empty');
  });

  test('coarse signature merges repeated block types only when adjacent', () => {
    const s = { screens: [{ id: 'home', blocks: [{ type: 'stats' }, { type: 'stats' }, { type: 'button' }, { type: 'stats' }] }] };
    assert.equal(coarseSignature(s), 'tabs:0|header:plain|stats,button,stats');
  });
});

describe('tabLabelSet', () => {
  test('lower-cased and sorted; empty without tabs', () => {
    assert.deepEqual(tabLabelSet(dashApp(['A', 'r', 'Today', 'History', 'progress'])), ['history', 'progress', 'today']);
    assert.deepEqual(tabLabelSet(trainingLog), tabLabelSet(trainingLog).slice().sort());
    assert.deepEqual(tabLabelSet(gallery('gen-packing')), []);
  });
});

describe('distinctness', () => {
  test('groups same layouts and finds shared tab sets and labels', () => {
    const specs = [
      { slug: 'water', spec: dashApp(['Water', 'drinks', 'Today', 'History', 'Progress']) },
      { slug: 'fuel', spec: dashApp(['Fuel', 'fills', 'history', 'Today', 'progress']) },
      { slug: 'cards', spec: workoutCards },
      { slug: 'packing', spec: gallery('gen-packing') },
    ];
    const d = distinctness(specs);
    assert.equal(d.apps, 4);
    assert.equal(d.layouts, 3);
    assert.deepEqual(d.groups[0].slugs, ['water', 'fuel']);
    assert.deepEqual(d.sharedTabSets, [{ labels: ['history', 'progress', 'today'], slugs: ['water', 'fuel'] }]);
    assert.ok(d.sharedTabLabels.some((t) => t.label === 'history' && t.slugs.includes('water')));
    assert.ok(d.blockTypesUsed.includes('collection') && d.blockTypesUsed.includes('chart'));
    assert.deepEqual(d.blockTypesUsed, [...d.blockTypesUsed].sort());
    const water = d.perApp.find((a) => a.slug === 'water');
    assert.deepEqual({ screens: water.screens, blocks: water.blocks }, { screens: 4, blocks: 6 });
  });

  test('the curated specs never throw and are counted', () => {
    const specs = [...CATALOG.map((c) => ({ slug: c.key, spec: c.spec })), { slug: 'none', spec: null }];
    const d = distinctness(specs);
    assert.equal(d.apps, CATALOG.length);
    assert.ok(d.layouts >= 2 && d.layouts <= CATALOG.length);
  });
});

describe('scoreRun', () => {
  const prompts = [
    { slug: 'ok', prompt: 'good one', ideal: 'An ideal.', needs: ['grid'] },
    { slug: 'bad', prompt: 'failed one' },
    { slug: 'gone', prompt: 'never saved' },
    { slug: 'broken', prompt: 'invalid spec' },
  ];
  const entries = [
    { slug: 'ok', data: { prompt: 'good one', brief: 'Shape: log.', gaps: ['no reminders', { text: 'no photos' }], spec: dashApp(['A', 'r', 'One', 'Two', 'Three']) } },
    { slug: 'bad', data: { prompt: 'failed one', failed: true, reply: 'Sorry, could not build it.', errors: ['x', 'y'], gaps: [] } },
    { slug: 'broken', data: { prompt: 'invalid spec', spec: { name: 'Broken', needs: [], screens: [{ id: 'home', blocks: [{ type: 'list', slot: 'nope' }] }] } } },
    { slug: 'stray', data: { prompt: 'not in the prompt list', spec: workoutCards } },
  ];

  test('rows per prompt, in prompt order, with failed, missing and extra outputs', () => {
    const r = scoreRun(entries, prompts);
    assert.deepEqual(r.rows.map((x) => [x.slug, x.status]), [['ok', 'ok'], ['bad', 'failed'], ['gone', 'missing'], ['broken', 'ok'], ['stray', 'ok']]);
    const ok = r.rows[0];
    assert.equal(ok.valid, true);
    assert.equal(ok.errors, 0);
    assert.equal(ok.screens, 4);
    assert.equal(ok.blocks, 6);
    assert.deepEqual(ok.gaps, ['no reminders', 'no photos']);
    assert.equal(ok.ideal, 'An ideal.');
    assert.deepEqual(ok.needs, ['grid']);
    assert.equal(ok.idealScore, null);
    assert.equal(typeof ok.lint, 'number');
    assert.equal(r.rows[1].valid, false);
    assert.equal(r.rows[1].errors, 2);
    assert.match(r.rows[1].note, /could not build/);
    assert.equal(r.rows[3].valid, false);
    assert.ok(r.rows[3].errors > 0);
    assert.deepEqual(r.summary, { prompts: 5, produced: 3, valid: 2, lintClean: r.summary.lintClean, failed: 1, missing: 1, gaps: 2 });
    assert.equal(r.distinctness.apps, 3); // failed and missing entries are left out
  });

  test('the legacy (0.5.1-era) gallery scored against the legacy prompts: all valid, every slug found', () => {
    const entries = OLD_GALLERY.map((g) => ({ slug: g.key.replace(/^gen-/, ''), data: { prompt: g.chat[0].text, spec: g.spec } }))
      .filter((e) => LEGACY.some((p) => p.slug === e.slug));
    const r = scoreRun(entries, LEGACY);
    assert.equal(r.summary.missing, 0);
    assert.equal(r.summary.valid, LEGACY.length);
    assert.ok(r.distinctness.layouts < LEGACY.length, 'the legacy gallery repeats layouts');
  });

  test('markdown has the table, ideal, needs, gaps and an empty score line per prompt', () => {
    const r = scoreRun(entries, prompts);
    const md = renderMarkdown(r, { label: 'unit', date: '2026-12-11', shots: true });
    assert.match(md, /^# Eval score: unit/);
    assert.match(md, /\| Prompt \| Status \| Valid/);
    assert.equal(md.match(/^Ideal match \(0-3\):$/gm).length, 5);
    assert.match(md, /- Ideal: An ideal\./);
    assert.match(md, /- Needs: grid/);
    assert.match(md, /- Gaps: no reminders; no photos/);
    assert.match(md, /shots\/ok-light\.png/);
    assert.doesNotMatch(md, /shots\/bad-light\.png/);
    assert.ok(formatTable(r).some((l) => l.startsWith('Distinctness:')));
  });

  test('every north-star prompt has an ideal and needs to report', () => {
    const r = scoreRun([], PROMPTS);
    assert.equal(r.rows.length, 10);
    assert.ok(r.rows.every((x) => x.status === 'missing' && x.ideal && x.needs.length));
  });
});

describe('sampleRows', () => {
  const now = new Date(2026, 11, 11, 12, 0);
  const daysAgo = (s) => Math.round((new Date(2026, 11, 11) - new Date(`${s.slice(0, 10)}T00:00`)) / 864e5);

  test('one value per column kind', () => {
    const n = need('things', [
      { key: 'd', kind: 'date' }, { key: 'dt', kind: 'datetime' }, { key: 'x', kind: 'number' }, { key: 'dur', kind: 'duration' },
      { key: 'ok', kind: 'boolean' }, { key: 'c', kind: 'choice', options: ['Low', 'Mid', 'High'] }, { key: 't', kind: 'text' },
      { key: 'weird', kind: 'hologram' },
    ]);
    const rows = sampleRows(n, 8, { now });
    assert.equal(rows.length, 8);
    for (const r of rows) {
      assert.match(r.d, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(daysAgo(r.d) >= 0 && daysAgo(r.d) < 30);
      assert.match(r.dt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      assert.ok(daysAgo(r.dt) >= 0 && daysAgo(r.dt) < 30);
      assert.ok(Number.isInteger(r.x) && r.x >= 1 && r.x <= 20);
      assert.ok(r.dur >= 300 && r.dur <= 3600);
      assert.ok(r.ok === 0 || r.ok === 1);
      assert.ok(['Low', 'Mid', 'High'].includes(r.c));
      assert.match(r.t, /^Sample \d+$/);
      assert.equal(r.weird, null);
    }
    assert.equal(rows[0].t, 'Sample 1');
    assert.equal(new Set(rows.map((r) => r.c)).size, 3);
    assert.equal(new Set(rows.map((r) => r.ok)).size, 2);
    assert.deepEqual(sampleRows(n, 8, { now }), rows, 'deterministic');
  });

  test('refs point at the parent ids; none when the parent has no rows', () => {
    const child = need('sets', [{ key: 'workout', kind: 'ref', to: 'workouts' }, { key: 'reps', kind: 'number' }]);
    const rows = sampleRows(child, 5, { now, refIds: { workouts: [11, 12] } });
    assert.deepEqual(rows.map((r) => r.workout), [11, 12, 11, 12, 11]);
    assert.deepEqual(sampleRows(child, 2, { now }).map((r) => r.workout), [null, null]);
    assert.equal(sampleValue({ kind: 'choice' }, 0), null);
  });

  test('a flow ends 45 minutes after it starts, so nothing reads as running', () => {
    const wk = need('workouts', [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }], { flow: { start: 'started_at', end: 'ended_at', screen: 'active' } });
    for (const r of sampleRows(wk, 6, { now })) assert.equal(new Date(r.ended_at) - new Date(r.started_at), 45 * 60_000);
  });

  test('seedOrder puts parents before children, whatever the spec order', () => {
    const order = seedOrder([
      need('sets', [{ key: 'ex', kind: 'ref', to: 'exercises' }]),
      need('exercises', [{ key: 'w', kind: 'ref', to: 'workouts' }]),
      need('workouts', [{ key: 'at', kind: 'date' }]),
      need('self', [{ key: 'parent', kind: 'ref', to: 'self' }]),
    ]).map((n) => n.slot);
    assert.deepEqual(order, ['workouts', 'exercises', 'sets', 'self']);
    const curated = seedOrder(workoutCards.needs).map((n) => n.slot);
    assert.equal(curated.length, workoutCards.needs.length);
  });
});

describe('CLI helpers', () => {
  test('parseArgs defaults and options', () => {
    assert.deepEqual(parseArgs([]), { dir: null, prompts: 'north', shots: false, label: 'baseline' });
    assert.deepEqual(parseArgs(['--dir', 'x', '--prompts', 'legacy', '--shots', '--label', 'legacy-gallery']), { dir: 'x', prompts: 'legacy', shots: true, label: 'legacy-gallery' });
    assert.throws(() => parseArgs(['--prompts', 'all']), /north, legacy or subset/);
    assert.throws(() => parseArgs(['--label', '../x']), /--label/);
  });

  test('galleryToRun writes run-format files for the legacy slugs', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'eval-score-'));
    try {
      const written = galleryToRun(dir, LEGACY, OLD_GALLERY);
      assert.deepEqual([...written].sort(), LEGACY.map((p) => p.slug).sort());
      assert.equal(readdirSync(dir).length, LEGACY.length);
      const one = JSON.parse(readFileSync(path.join(dir, 'habits.json'), 'utf8'));
      assert.equal(one.prompt, LEGACY.find((p) => p.slug === 'habits').prompt);
      assert.deepEqual(one.errors, []);
      assert.ok(one.spec && one.spec.screens);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Toolkit v2 PR D: an order-free home layout (Review 1 item 9) and the my-day prompt's existing tables.
describe('typeSetSignature (order-free home layout)', () => {
  const home = (blocks, extra = {}) => ({ name: 'x', needs: [need('t', [{ key: 'd', kind: 'date' }, { key: 'n', kind: 'number' }])], screens: [{ id: 'home', title: 'x', blocks, ...extra }] });
  const S = { type: 'stats', slot: 't', items: [{ agg: 'count', label: 'n' }] };
  const B = { type: 'button', label: 'Add', to: 'home' };
  const L = { type: 'list', slot: 't', title: 'L', cols: { title: 'd' } };
  test('the same pieces in another order are one layout; homeSignature still tells them apart', () => {
    const a = home([S, B, L]);
    const b = home([L, S, B]);
    assert.equal(typeSetSignature(a), typeSetSignature(b));
    assert.notEqual(homeSignature(a), homeSignature(b));
    assert.equal(typeSetSignature(a), 'tabs:0|header:plain|button,list,stats');
  });
  test('repeats collapse, nested pieces and the hero count, a new piece makes a new layout', () => {
    assert.equal(typeSetSignature(home([S, S, L])), typeSetSignature(home([S, L])));
    const g = home([{ type: 'grid', columns: 2, children: [{ type: 'number', value: 1 }, { type: 'ring', value: 1, goal: 2 }] }, L]);
    assert.equal(typeSetSignature(g), 'tabs:0|header:plain|grid,list,number,ring');
    const h = home([L], { header: 'hero', hero: { type: 'number', value: 3 } });
    assert.match(typeSetSignature(h), /\|header:hero\|list,number$/);
    assert.equal(typeSetSignature(null), 'none');
  });
  test('distinctness reports the order-free count beside the others', () => {
    const d = distinctness([{ slug: 'a', spec: home([S, B, L]) }, { slug: 'b', spec: home([L, B, S]) }, { slug: 'c', spec: home([L]) }]);
    assert.equal(d.layouts, 3);
    assert.equal(d.typeSetLayouts, 2);
    assert.deepEqual(d.perApp.map((x) => x.typeSet), [typeSetSignature(home([S, B, L])), typeSetSignature(home([S, B, L])), typeSetSignature(home([L]))]);
  });
});

describe('north-star prompts: existing tables', () => {
  test('my-day carries the tables it reads, in the shape schemaSummary sends', () => {
    const p = PROMPTS.find((x) => x.slug === 'my-day');
    assert.ok(Array.isArray(p.schema) && p.schema.length >= 3);
    for (const t of p.schema) {
      assert.equal(typeof t.table, 'string');
      assert.ok(t.columns.length && t.columns.every((c) => typeof c.name === 'string' && typeof c.kind === 'string'), t.table);
    }
    assert.deepEqual(p.schema.map((t) => t.table).sort(), ['habit_ticks', 'sleep', 'spending', 'workouts']);
  });
  test('the other prompts carry no schema (they start from an empty database)', () => {
    assert.deepEqual(PROMPTS.filter((x) => x.schema).map((x) => x.slug), ['my-day']);
  });
});
