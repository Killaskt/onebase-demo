// 0.18.0 stage 3: the builder's instructions and examples (docs/build-instructions.md sections 1, 2 and 4).
// One fixed system prompt per toolkit tier, built from one source (js/agent.js builderSystem with js/spec.js tierRefuses),
// the 12 requirements stated plainly near the top, no lines that pushed bare homes, examples that meet every requirement
// and only use their tier's pieces, and the tier chosen from the model in the request path. No network: fetch is mocked.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM, SYSTEMS, PIECE_DOCS, builderSystem, systemFor, buildContext, askModel, setKey, setModel, promptHash, promptHashes, FREE_MODELS } from '../../js/agent.js';
import { EXAMPLES, examplesFor, fitsTier, pickExamples } from '../../js/examples.js';
import { GENERAL_CHECKLIST, RECIPES, formatRecipes, forTier } from '../../js/recipes.js';
import { TIERS, SIMPLE_PIECES, ADVANCED_PIECES, tierRefuses, validateSpec } from '../../js/spec.js';
import { COMPONENT_TYPES, expandComponents } from '../../js/components.js';
import { lintSpec, requirementReport, lintRequirements, REQUIREMENT_SEVERITY } from '../../js/lint.js';
import { PROMPTS, LEGACY, SUBSET } from '../eval/prompts.mjs';

const ALL_REQUESTS = [...PROMPTS, ...LEGACY, ...SUBSET].filter((p) => p && !p.edit).map((p) => p.prompt);
// The lines that pushed bare homes in 0.17 (docs/toolkit-v2/after-review.md "Root causes" 1 and 2), and the contradiction.
const FORBIDDEN = [/compact for tools/i, /none for a dashboard/i, /one screen is often right/i, /one screen is fine/i, /nothing else needed/i,
  /\bno tabs\b/i, /primary button sits in the coloured header/i, /ticking is the whole job/i];
const word = (w) => new RegExp(`\\b${w}\\b`);

describe('one fixed system prompt per tier', () => {
  test('three distinct strings; SYSTEM is the Opus one and also serves a model with no tier', () => {
    assert.deepEqual(Object.keys(SYSTEMS), TIERS);
    assert.equal(new Set(Object.values(SYSTEMS)).size, 3);
    assert.equal(SYSTEM, SYSTEMS.opus);
    assert.equal(systemFor(null), SYSTEM);
    assert.equal(systemFor('fable'), SYSTEM);
    for (const t of TIERS) assert.equal(builderSystem(t), SYSTEMS[t], 'the same text every time (cacheable)');
  });
  test('Haiku is noticeably shorter than Opus, Sonnet in between', () => {
    assert.ok(SYSTEMS.haiku.length < SYSTEMS.sonnet.length && SYSTEMS.sonnet.length < SYSTEMS.opus.length);
    assert.ok(SYSTEMS.haiku.length <= SYSTEMS.opus.length * 0.9, `${SYSTEMS.haiku.length} vs ${SYSTEMS.opus.length}`);
  });
  test('each tier has its own hash; promptHash() is the Opus one', async () => {
    const h = await promptHashes();
    assert.deepEqual(Object.keys(h), TIERS);
    for (const t of TIERS) assert.match(h[t], /^[0-9a-f]{64}$/);
    assert.equal(new Set(Object.values(h)).size, 3);
    assert.equal(await promptHash(), h.opus);
    assert.equal(await promptHash('haiku'), h.haiku);
  });
});

describe('the 12 requirements, stated plainly near the top of every tier', () => {
  const TITLES = ['Answer first', 'One main action, one tap from home', 'The full loop for everything it stores', 'Never lost',
    'Every action confirms and can be undone', 'A useful first open', 'Fast entry', 'Readable on a phone', 'Numbers you can trust',
    'Honest about limits', 'Say each thing once, do each thing one way', 'What matters fits on the first screen'];
  for (const t of TIERS) {
    test(`${t}: all 12, in order, before the reply format and the reference`, () => {
      const s = SYSTEMS[t];
      let at = s.indexOf('Every app you build gives the person these 12 things');
      assert.ok(at > 0 && at < 600, `the requirements open the prompt (${at})`);
      assert.match(s, /They fix what the person gets, not how it looks/);
      TITLES.forEach((title, i) => {
        const j = s.indexOf(`\n${i + 1}. ${title}`);
        assert.ok(j > at, `${i + 1}. ${title}`);
        at = j;
      });
      assert.ok(at < s.indexOf('For a NEW interface reply'), 'before the reply format');
    });
  }
  test('the added guidance: delete access for tables the person manages, days_since for "N days ago", grids only on days/times/options and never the whole home', () => {
    for (const t of TIERS) {
      const s = SYSTEMS[t];
      assert.match(s, /A table the person manages gets "access": "delete" and a list with "edit": true/, t);
      assert.match(s, /\{"calc":"days_since","from":VALUE\} \(a date: drawn "N days ago"/, t);
      assert.match(s, /only when rows really sit on days, times or options .* and never as the whole home/, t);
    }
    assert.match(SYSTEMS.opus, /Grids \(week_planner, habit_grid, a matrix\)/);
  });
  test('plain statements: no stacks of MUST / NEVER / CRITICAL, and no frame-dropping lines', () => {
    for (const t of TIERS) {
      assert.doesNotMatch(SYSTEMS[t], /\b(MUST|NEVER|CRITICAL|IMPORTANT)\b/, t);
      for (const re of FORBIDDEN) assert.doesNotMatch(SYSTEMS[t], re, `${t}: ${re}`);
    }
  });
  test('the look stays the builder\'s: headers are described as choices, none is imposed', () => {
    for (const t of TIERS) {
      assert.match(SYSTEMS[t], /the header, colours, layout and number of screens are yours to choose/, t);
      assert.match(SYSTEMS[t], /header: band \(the default: a coloured band with the date, the title and the screen's primary button\), hero .*compact \(a plain title row/, t);
    }
  });
});

describe('each tier\'s prompt names only its own pieces (one source: js/spec.js tiers)', () => {
  test('every simple and advanced piece has one reference line', () => {
    assert.deepEqual(Object.keys(PIECE_DOCS).sort(), [...SIMPLE_PIECES, ...ADVANCED_PIECES].sort());
    for (const [type, doc] of Object.entries(PIECE_DOCS)) assert.ok(doc.startsWith(`{"type":"${type}"`), type);
  });
  for (const t of TIERS) {
    test(`${t}: the pieces it may use are documented, the others are not`, () => {
      const s = SYSTEMS[t];
      const refused = tierRefuses(t);
      for (const type of [...SIMPLE_PIECES, ...ADVANCED_PIECES]) {
        if (refused.includes(type)) {
          assert.ok(!s.includes(PIECE_DOCS[type]), `${type} documented`);
          assert.doesNotMatch(s, new RegExp(`"type":"${type}"`), type);
        } else assert.ok(s.includes(PIECE_DOCS[type]), `${type} missing`);
      }
      for (const type of COMPONENT_TYPES) assert.match(s, new RegExp(`"type":"${type}"`), type);
      for (const type of ['form', 'stats', 'chart', 'list', 'button', 'filter', 'search', 'calculator', 'note', 'collection', 'card', 'line', 'toggle', 'stepper', 'action', 'timer', 'progress']) {
        assert.match(s, new RegExp(`"type":"${type}"`), type);
      }
    });
  }
  test('Haiku and Sonnet never see the advanced pieces, not even by name in prose', () => {
    for (const t of ['haiku', 'sonnet']) for (const type of ADVANCED_PIECES) assert.doesNotMatch(SYSTEMS[t], word(type), `${t}: ${type}`);
  });
  test('Haiku has no base pieces: no header "none" (it needs a text), no shared toolkit attributes, a note to keep an edited app\'s pieces', () => {
    assert.doesNotMatch(SYSTEMS.haiku, /"none"/);
    assert.doesNotMatch(SYSTEMS.haiku, /Base pieces/);
    assert.match(SYSTEMS.haiku, /When editing an app, keep the pieces it already has, also ones not listed here/);
    assert.match(SYSTEMS.sonnet, /Base pieces/);
    assert.match(SYSTEMS.opus, /"none"/);
  });
  test('today\'s date is in no tier\'s prompt', () => {
    for (const t of TIERS) assert.doesNotMatch(SYSTEMS[t], /Today is|\b20\d\d-\d\d-\d\d\b/, t);
  });
});

describe('examples: every requirement met, varied, and shown only to tiers that may build them', () => {
  test('every example passes requirementReport with no finding at all (so no errors and no req3 or req6 warnings)', () => {
    for (const e of EXAMPLES) {
      for (const r of requirementReport(e.spec)) assert.notEqual(r.status, 'fail', `${e.id} req ${r.req}: ${r.findings.map((f) => f.message).join(' | ')}`);
    }
  });
  test('tables the person manages use delete access (the full loop)', () => {
    for (const e of EXAMPLES) for (const n of e.spec.needs) assert.ok(['read', 'delete'].includes(n.access), `${e.id} ${n.slot}: ${n.access}`);
  });
  test('each passes the tier gate of every tier it is shown to, and its own tier is the lowest that does', () => {
    for (const e of EXAMPLES) {
      for (const t of TIERS) {
        if (fitsTier(e, t)) assert.deepEqual(validateSpec(e.spec, { tier: t }), [], `${e.id} shown to ${t}`);
        else assert.ok(validateSpec(e.spec, { tier: t }).length, `${e.id} is hidden from ${t} for a reason`);
      }
    }
    assert.deepEqual(Object.fromEntries(EXAMPLES.map((e) => [e.id, e.tier])), {
      habits: 'haiku', board: 'haiku', budget: 'haiku', weight: 'haiku', calculator: 'haiku', week: 'opus', 'week-lite': 'haiku',
      journal: 'opus', 'journal-lite': 'haiku', dashboard: 'opus', 'dashboard-lite': 'sonnet', session: 'opus', 'session-lite': 'haiku' });
  });
  test('the examples shown in a request use only the requesting tier\'s pieces, for every eval request', () => {
    for (const t of TIERS) {
      for (const r of ALL_REQUESTS) {
        for (const m of buildContext(r, t).matchAll(/```json\n([\s\S]*?)\n```/g)) assert.deepEqual(validateSpec(JSON.parse(m[1]), { tier: t }), [], `${t}: ${r.slice(0, 40)}`);
      }
    }
  });
  test('deliberately varied in look: band and hero headers, one compact, one with none; tabs and single screens; different main actions', () => {
    const opus = examplesFor('opus');
    const headers = opus.map((e) => e.spec.screens[0].header);
    assert.ok(headers.filter((h) => h === 'band').length >= 4, headers.join());
    assert.ok(headers.filter((h) => h === 'hero').length >= 2, headers.join());
    assert.ok(headers.includes('compact') && headers.includes('none'), headers.join());
    assert.ok(opus.filter((e) => e.spec.tabs).length >= 5);
    assert.ok(opus.filter((e) => e.spec.screens.length === 1).length >= 2, 'single screens where they fit (calculator, dashboard)');
    // Where the main action sits: a primary button (drawn in the band or hero), an inline quick_add, a grid tap, a ring tap.
    const home = (id) => JSON.stringify(EXAMPLES.find((e) => e.id === id).spec.screens[0].blocks);
    assert.match(home('board'), /"style":"primary"/);
    assert.match(home('weight'), /"type":"quick_add"/);
    assert.match(home('habits'), /"type":"habit_grid"/);
    assert.match(home('budget'), /"rowOpen":"envelope"/);
    assert.match(home('session'), /"action":"start"/);
    // Haiku and Sonnet get the same range from components and blocks.
    for (const t of ['haiku', 'sonnet']) {
      const hs = examplesFor(t).map((e) => e.spec.screens[0].header);
      assert.ok(hs.includes('band') && hs.includes('hero') && hs.includes('compact'), `${t}: ${hs.join()}`);
      assert.ok(!hs.includes('none'), t);
    }
  });
  test('no grid is the whole home: a home with a grid also shows a figure or what is due', () => {
    for (const e of EXAMPLES) {
      const blocks = expandComponents(e.spec).screens[0].blocks;
      const grids = JSON.stringify(blocks).match(/"type":"matrix"/g) || [];
      if (!grids.length) continue;
      assert.ok(blocks.length >= 2, `${e.id}: the grid is not alone on home`);
    }
  });
  test('labelled as illustrations, and the briefs carry none of the frame-dropping lines', () => {
    for (const e of EXAMPLES) for (const re of FORBIDDEN) assert.doesNotMatch(e.brief, re, `${e.id}: ${re}`);
    assert.match(buildContext('habit tracker', 'sonnet'), /Worked examples \(illustrations: other apps, each meeting all 12 requirements in its own look/);
  });
  test('two per request, the most relevant first, per tier', () => {
    assert.deepEqual(pickExamples('weekly plan for the kids activities', 2, 'opus').map((e) => e.id).slice(0, 1), ['week']);
    assert.deepEqual(pickExamples('weekly plan for the kids activities', 2, 'haiku').map((e) => e.id).slice(0, 1), ['week-lite']);
    for (const t of TIERS) for (const r of ALL_REQUESTS) assert.equal(pickExamples(r, 2, t).length, 2);
  });
});

describe('recipes and the checklist follow the tier and drop the frame-dropping lines', () => {
  test('no forbidden phrase in the checklist or any recipe, in any tier', () => {
    for (const re of FORBIDDEN) assert.doesNotMatch(GENERAL_CHECKLIST, re);
    for (const t of [...TIERS, null]) for (const r of RECIPES) for (const re of FORBIDDEN) assert.doesNotMatch(formatRecipes([r], t), re, `${r.id} ${t}: ${re}`);
  });
  test('Haiku and Sonnet domain notes name no advanced piece; Opus keeps them', () => {
    for (const t of ['haiku', 'sonnet']) for (const r of RECIPES) for (const type of ADVANCED_PIECES) assert.doesNotMatch(formatRecipes([r], t), word(type), `${r.id} ${t}: ${type}`);
    assert.match(formatRecipes(RECIPES.filter((r) => r.id === 'cardio'), 'opus'), /sparkline/);
    assert.match(formatRecipes(RECIPES.filter((r) => r.id === 'sleep'), 'opus'), /insight/);
  });
  test('forTier falls back to the next lower tier, and a plain line is for every tier', () => {
    assert.equal(forTier('x', 'haiku'), 'x');
    assert.equal(forTier({ haiku: 'h', opus: 'o' }, 'sonnet'), 'h');
    assert.equal(forTier({ haiku: 'h', opus: 'o' }, 'opus'), 'o');
    assert.equal(forTier({ haiku: 'h', opus: 'o' }, null), 'o');
    assert.equal(forTier({ opus: 'o' }, 'haiku'), null);
  });
  test('the stock-home lint hint names only pieces the building tier may use', () => {
    const stock = { name: 'G', minVersion: '0.15.0', needs: [{ slot: 'g', access: 'delete', columns: [{ key: 'client', kind: 'text' }, { key: 'fee', kind: 'number' }, { key: 'day', kind: 'date' }] }],
      screens: [{ id: 'home', title: 'G', blocks: [
        { type: 'stats', slot: 'g', items: [{ label: 'Gigs', agg: 'count' }] },
        { type: 'button', label: 'Add', to: 'add', style: 'primary' },
        { type: 'list', slot: 'g', title: 'Recent', cols: { title: 'client' }, sort: { col: 'day', dir: 'desc' }, limit: 20, edit: true }] },
      { id: 'add', title: 'Add', present: 'sheet', blocks: [{ type: 'form', slot: 'g', fields: [{ col: 'client' }, { col: 'fee' }, { col: 'day' }] }] }] };
    for (const t of ['haiku', 'sonnet']) {
      const m = lintSpec(stock, { shapes: ['collection'], build: true, tier: t }).find((x) => /stock layout/.test(x));
      assert.ok(m, t);
      for (const type of ADVANCED_PIECES) assert.doesNotMatch(m, word(type), `${t}: ${type}`);
      assert.match(m, /week_planner, kanban or month_calendar/);
    }
    assert.match(lintSpec(stock, { shapes: ['collection'], build: true, tier: 'opus' }).find((x) => /stock layout/.test(x)), /a matrix, board or calendar/);
  });
});

describe('severity after the examples were fixed', () => {
  test('req3_edit is an error; req3_delete stays a warning (most saved gallery apps are "write")', () => {
    assert.equal(REQUIREMENT_SEVERITY.req3_edit, 'error');
    assert.equal(REQUIREMENT_SEVERITY.req3_delete, 'warn');
  });
  test('kanban takes "empty" for a first open (requirement 6) and passes it to its board', () => {
    const s = { name: 'K', minVersion: '0.17.0', needs: [{ slot: 'j', access: 'delete', columns: [{ key: 'name', kind: 'text' }, { key: 'stage', kind: 'choice', options: ['A', 'B'] }] }],
      screens: [{ id: 'home', title: 'K', blocks: [{ type: 'kanban', slot: 'j', col: 'stage', title: 'name', empty: 'No jobs yet' }] }] };
    assert.deepEqual(validateSpec(s), []);
    assert.equal(expandComponents(s).screens[0].blocks[0].empty, 'No jobs yet');
    assert.ok(!lintRequirements(s).some((f) => f.id === 'req6_empty'));
    const bare = JSON.parse(JSON.stringify(s)); // a fresh object: expansions are cached per spec
    delete bare.screens[0].blocks[0].empty;
    assert.ok(lintRequirements(bare).some((f) => f.id === 'req6_empty'));
  });
});

// ---- the request path picks the tier from the model ----
const realFetch = globalThis.fetch;
let calls;
const textReply = (text) => new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200, headers: { 'content-type': 'application/json' } });
describe('the request path: each model gets its tier\'s prompt and examples', () => {
  beforeEach(() => { calls = []; localStorage.clear(); globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return textReply('Sure.'); }; });
  afterEach(() => { globalThis.fetch = realFetch; localStorage.clear(); });
  for (const [id, tier] of [['claude-haiku-5-5', 'haiku'], ['claude-sonnet-5-5', 'sonnet'], ['claude-opus-5-5', 'opus']]) {
    test(`own key, ${id}: the ${tier} prompt, examples from the ${tier} tier, today's date in the request`, async () => {
      setKey('sk-ant-test-0000');
      setModel(id);
      await askModel({ chat: [{ role: 'user', text: 'weekly plan for the kids activities' }], schema: [], now: new Date(2026, 11, 11) });
      assert.equal(calls[0].model, id);
      assert.equal(calls[0].system, SYSTEMS[tier]);
      const msg = calls[0].messages.at(-1).content;
      assert.match(msg, /^Today is Fri 11 Dec 2026 \(2026-12-11\)/);
      assert.ok(msg.includes(tier === 'opus' ? '"type":"matrix"' : '"type":"week_planner"'));
      for (const m of msg.matchAll(/```json\n([\s\S]*?)\n```/g)) assert.deepEqual(validateSpec(JSON.parse(m[1]), { tier }), []);
    });
  }
  test('an edit with the own key uses the picked model\'s prompt too, and the date', async () => {
    setKey('sk-ant-test-0000');
    setModel('claude-haiku-5-5');
    await askModel({ chat: [{ role: 'user', text: 'make it blue' }], schema: [], currentSpec: EXAMPLES[0].spec, now: new Date(2026, 11, 11) });
    assert.equal(calls[0].system, SYSTEMS.haiku);
    assert.match(calls[0].messages.at(-1).content, /^Today is Fri 11 Dec 2026/);
  });
  test('the free models: new builds on Sonnet\'s prompt', () => {
    assert.equal(FREE_MODELS.new, 'claude-sonnet-5-5');
    assert.equal(FREE_MODELS.edit, 'claude-sonnet-5-5'); // 0.18.2
  });
});
