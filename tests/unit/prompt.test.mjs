// Toolkit v2 PR D (0.17.0): the builder prompt. Its size budget, the worked examples (valid, lint clean, different from
// each other, picked per request), that it names every piece, and how the builder treats minVersion, hints and the
// stock-home rule. No network: fetch is replaced in every test that calls askModel.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM, SYSTEMS, PROMPT_BUDGET, buildContext, askModel, setKey } from '../../js/agent.js';
import { EXAMPLES, pickExamples, formatExample, examplesFor } from '../../js/examples.js';
import { COMPONENT_TYPES } from '../../js/components.js';
import { TOOLKIT_TYPES } from '../../js/toolkit.js';
import { BLOCK_TYPES, validateSpec, TIERS } from '../../js/spec.js';
import { lintSpec, isHint, HINT, shapesOf } from '../../js/lint.js';
import { PROMPTS, LEGACY, SUBSET } from '../eval/prompts.mjs';
import { typeSetSignature, homeSignature } from '../eval/score-lib.mjs';

const ALL_REQUESTS = [...PROMPTS, ...LEGACY, ...SUBSET].filter((p) => p && !p.edit).map((p) => p.prompt);

describe('prompt size budget (today + 25%)', () => {
  test('the budget is the 0.16.0 sizes plus 25%', () => {
    assert.deepEqual(PROMPT_BUDGET, { system: Math.floor(21492 * 1.25), build: Math.floor(25220 * 1.25) });
  });
  test('every tier\'s system prompt fits its budget (SYSTEM is the Opus one)', () => {
    assert.equal(SYSTEM, SYSTEMS.opus);
    for (const t of TIERS) assert.ok(SYSTEMS[t].length <= PROMPT_BUDGET.system, `${t}: ${SYSTEMS[t].length} > ${PROMPT_BUDGET.system}`);
  });
  test('each tier\'s system prompt plus its new-build context fits for every eval request and a few odd ones', () => {
    for (const tier of [...TIERS, null]) {
      for (const t of [...ALL_REQUESTS, '', 'x', 'habit workout budget money board kanban calendar journal week plan routine session dashboard']) {
        const n = (tier ? SYSTEMS[tier] : SYSTEM).length + buildContext(t, tier).length;
        assert.ok(n <= PROMPT_BUDGET.build, `${tier} ${JSON.stringify(t.slice(0, 40))}: ${n} > ${PROMPT_BUDGET.build}`);
      }
    }
  });
  test('every request still gets at least one worked example, in every tier', () => {
    for (const tier of TIERS) for (const t of ALL_REQUESTS) assert.match(buildContext(t, tier), /Worked examples[\s\S]*```json/, `${tier} ${t.slice(0, 40)}`);
  });
  test('a workout request gets the session example in every tier', () => {
    for (const tier of TIERS) assert.match(buildContext('Build me a workout tracker', tier), /Example, an illustration[^\n]*"workout tracker"/, tier);
  });
});

describe('worked examples', () => {
  test('nine topics; the ones that need Opus pieces have a lite version from components and blocks', () => {
    assert.deepEqual(EXAMPLES.map((e) => e.id), ['habits', 'board', 'budget', 'weight', 'calculator', 'week', 'week-lite', 'journal', 'journal-lite', 'dashboard', 'dashboard-lite', 'session', 'session-lite']);
    assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, EXAMPLES.length);
    assert.deepEqual(examplesFor('opus').map((e) => e.id), ['habits', 'board', 'budget', 'weight', 'calculator', 'week', 'journal', 'dashboard', 'session']);
    assert.deepEqual(examplesFor('sonnet').map((e) => e.id), ['habits', 'board', 'budget', 'weight', 'calculator', 'week-lite', 'journal-lite', 'dashboard-lite', 'session-lite']);
    assert.deepEqual(examplesFor('haiku').map((e) => e.id), ['habits', 'board', 'budget', 'weight', 'calculator', 'week-lite', 'journal-lite', 'session-lite']);
  });
  test('each validates and lints clean, hints included, as a fresh build of the shape its brief names', () => {
    for (const e of EXAMPLES) {
      assert.deepEqual(validateSpec(e.spec), [], e.id);
      assert.ok(shapesOf(e.brief).length, `${e.id}: the brief names a shape`);
      assert.deepEqual(lintSpec(e.spec, { shapes: shapesOf(e.brief), build: true, tier: e.tier }), [], e.id);
      assert.ok(e.brief && e.request, e.id);
    }
  });
  test('they are deliberately different: in what any one tier sees, no two share a home layout, even ignoring order', () => {
    for (const t of TIERS) {
      const seen = examplesFor(t);
      assert.equal(new Set(seen.map((e) => typeSetSignature(e.spec))).size, seen.length, t);
      assert.equal(new Set(seen.map((e) => homeSignature(e.spec))).size, seen.length, t);
    }
  });
  test('the opus set uses components, data containers and plain toolkit pieces; the haiku set components and blocks', () => {
    const json = (t) => examplesFor(t).map((e) => JSON.stringify(e.spec)).join('\n');
    for (const t of ['habit_grid', 'kanban', 'stat_tiles', 'ring_set', 'quick_add', 'detail_header', 'month_calendar', 'hero_number', 'goal_chart', 'calculator', 'matrix', 'pager', 'heatmap', 'sparkline', 'backlinks']) {
      assert.match(json('opus'), new RegExp(`"type":"${t}"`), t);
    }
    for (const t of ['habit_grid', 'kanban', 'stat_tiles', 'ring_set', 'quick_add', 'detail_header', 'month_calendar', 'hero_number', 'goal_chart', 'week_planner', 'calculator', 'collection', 'line', 'card']) {
      assert.match(json('haiku'), new RegExp(`"type":"${t}"`), t);
    }
  });
  test('what the model sees is the formatted example, labelled an illustration: request, brief and fenced JSON that parses back', () => {
    const e = EXAMPLES[0];
    const f = formatExample(e);
    assert.match(f, /^Example, an illustration \(one way to meet the requirements, not a template\): "/);
    assert.match(f, /<brief>[\s\S]+<\/brief>/);
    assert.deepEqual(JSON.parse(/```json\n([\s\S]*?)\n```/.exec(f)[1]), e.spec);
  });
  test('the examples shown in a new-build request validate in the requesting tier (what the model copies from)', () => {
    for (const tier of [...TIERS, null]) {
      for (const t of ALL_REQUESTS) {
        for (const m of buildContext(t, tier).matchAll(/```json\n([\s\S]*?)\n```/g)) assert.deepEqual(validateSpec(JSON.parse(m[1]), { tier }), [], `${tier} ${t.slice(0, 40)}`);
      }
    }
  });
});

describe('picking examples per request', () => {
  const ids = (t, tier = null) => pickExamples(t, 2, tier).map((e) => e.id);
  test('the closest one comes first', () => {
    assert.equal(ids(PROMPTS.find((p) => p.slug === 'my-day').prompt)[0], 'dashboard');
    assert.equal(ids('habit tracker')[0], 'habits');
    assert.equal(ids('track my job applications through each stage')[0], 'board');
    assert.equal(ids('envelope budget for my monthly spending')[0], 'budget');
    assert.equal(ids('weekly plan for the kids activities')[0], 'week');
    assert.equal(ids('a journal about the people I meet')[0], 'journal');
    assert.equal(ids('my gym routines and sessions')[0], 'session');
    assert.equal(ids('log my weight, I want to get to 80 kg')[0], 'weight');
    assert.equal(ids('split the bill with a tip')[0], 'calculator');
  });
  test('per tier: the version of a topic that tier may use', () => {
    assert.equal(ids('weekly plan for the kids activities', 'sonnet')[0], 'week-lite');
    assert.equal(ids('a journal about the people I meet', 'haiku')[0], 'journal-lite');
    assert.equal(ids('my gym routines and sessions', 'haiku')[0], 'session-lite');
    assert.equal(ids(PROMPTS.find((p) => p.slug === 'my-day').prompt, 'sonnet')[0], 'dashboard-lite');
    assert.ok(!ids(PROMPTS.find((p) => p.slug === 'my-day').prompt, 'haiku').some((id) => id.startsWith('dashboard')), 'no dashboard Haiku may build');
  });
  test('always two, never the same one twice, defaults when nothing matches', () => {
    for (const tier of [...TIERS, null]) {
      for (const t of [...ALL_REQUESTS, 'qwerty']) {
        const got = ids(t, tier);
        assert.equal(got.length, 2, t);
        assert.equal(new Set(got).size, 2, t);
      }
    }
    assert.deepEqual(ids('qwerty'), ['board', 'budget']);
  });
  test('an edit request carries no examples (only the current spec)', async () => {
    const realFetch = globalThis.fetch;
    let body;
    globalThis.fetch = async (url, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }), { status: 200 }); };
    try {
      setKey('sk-ant-test-0000');
      await askModel({ chat: [{ role: 'user', text: 'make it blue' }], schema: [], currentSpec: EXAMPLES[0].spec });
      assert.doesNotMatch(body.messages.at(-1).content, /Worked examples/);
    } finally { globalThis.fetch = realFetch; localStorage.clear(); }
  });
});

describe('SYSTEM: a reference, principles and no example specs', () => {
  test('the Opus prompt names every component, toolkit piece and old block', () => {
    for (const t of [...COMPONENT_TYPES, ...TOOLKIT_TYPES, ...BLOCK_TYPES, 'collection']) assert.ok(SYSTEM.includes(t), t);
  });
  test('every tier carries the design principles and the dashboard shape', () => {
    for (const t of TIERS) {
      assert.match(SYSTEMS[t], /\nDesign \(the look is yours; answer the request, not a template/, t);
      assert.match(SYSTEMS[t], /dashboard/, t);
      assert.match(SYSTEMS[t], /answer/i, t);
    }
  });
  test('worked examples live in the per-request context, so each tier\'s prompt (and its hash) stays the same for every request', () => {
    for (const t of TIERS) assert.doesNotMatch(SYSTEMS[t], /```json\n\{/, t);
  });
});

// ---- the builder with fetch mocked ----
const realFetch = globalThis.fetch;
let calls;
const reply = (text) => new Response(JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text }] }), { status: 200, headers: { 'content-type': 'application/json' } });
function mockFetch(...texts) {
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return reply(texts[Math.min(calls.length, texts.length) - 1]);
  };
}
const fenced = (spec, brief = 'Shape: dashboard. Home: a grid of figures.') => `<brief>${brief}</brief>\nHere you go.\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``;
const askNew = (text = 'one screen for my gigs') => askModel({ chat: [{ role: 'user', text }], schema: [] });
const clone = (o) => JSON.parse(JSON.stringify(o));
const board = () => clone(EXAMPLES.find((e) => e.id === 'board').spec);

describe('builder: minVersion, hints and the stock-home rule', () => {
  beforeEach(() => { calls = []; localStorage.clear(); setKey('sk-ant-test-0000'); });
  afterEach(() => { globalThis.fetch = realFetch; });

  test('a model spec without minVersion gets it before validating, so it costs no repair', async () => {
    const spec = board();
    delete spec.minVersion;
    assert.ok(validateSpec(spec).some((e) => /0\.17\.0/.test(e)), 'the validator alone would refuse it');
    mockFetch(fenced(spec));
    const res = await askNew();
    assert.equal(calls.length, 1);
    assert.equal(res.spec.minVersion, '0.17.0');
  });
  test('a minVersion that is too low is raised the same way', async () => {
    const spec = { ...board(), minVersion: '0.14.0' };
    mockFetch(fenced(spec));
    const res = await askNew();
    assert.equal(calls.length, 1);
    assert.equal(res.spec.minVersion, '0.17.0');
  });
  test('a hint alone never causes a repair', async () => {
    const spec = board();
    // Two non-sheet screens drawn alike (a second tab copying home): only the duplicate-structure hint fires.
    spec.screens.push({ ...clone(spec.screens[0]), id: 'copy', title: 'Copy' });
    spec.tabs = [...spec.tabs, { label: 'Copy', screen: 'copy', icon: '📄' }];
    const soft = lintSpec(spec, { shapes: ['dashboard'], build: true }); // what the builder runs for the brief below
    assert.ok(soft.length && soft.every(isHint), soft.join('\n'));
    mockFetch(fenced(spec));
    const res = await askNew();
    assert.equal(calls.length, 1);
    assert.ok(res.spec);
  });
  const stock = () => ({
    name: 'Gigs', minVersion: '0.15.0',
    needs: [{ slot: 'gigs', access: 'write', columns: [{ key: 'client', kind: 'text' }, { key: 'fee', kind: 'number', format: 'currency' }, { key: 'day', kind: 'date' }] }],
    screens: [
      { id: 'home', title: 'Gigs', blocks: [
        { type: 'stats', slot: 'gigs', items: [{ label: 'Gigs', agg: 'count' }, { label: 'Earned', agg: 'sum', col: 'fee' }] },
        { type: 'button', label: 'Add gig', to: 'add', style: 'primary' },
        { type: 'list', slot: 'gigs', title: 'Recent', cols: { title: 'client', subtitle: 'day', value: 'fee' }, sort: { col: 'day', dir: 'desc' }, limit: 20, edit: true },
      ] },
      { id: 'add', title: 'Add gig', present: 'sheet', blocks: [{ type: 'form', slot: 'gigs', fields: [{ col: 'client' }, { col: 'fee' }, { col: 'day' }], then: 'back' }] },
    ],
  });
  test('the stock home (stats, button, list) is a lint problem for a new build only', () => {
    const spec = stock();
    assert.deepEqual(validateSpec(spec), []);
    assert.deepEqual(lintSpec(spec, { shapes: ['collection'] }), [], 'not for an edit');
    const msgs = lintSpec(spec, { shapes: ['collection'], build: true });
    assert.equal(msgs.length, 1, msgs.join('\n'));
    assert.match(msgs[0], /stock layout/);
    assert.ok(!isHint(msgs[0]));
  });
  test('so a fresh build with a stock home gets one repair; an edit that keeps one does not', async () => {
    mockFetch(fenced(stock(), 'Shape: collection.'), fenced(board()));
    const res = await askNew('gig tracker');
    assert.equal(calls.length, 2);
    assert.match(calls[1].messages.at(-1).content, /stock layout/);
    assert.equal(res.spec.name, board().name);
    calls = [];
    mockFetch(fenced(stock()));
    await askModel({ chat: [{ role: 'user', text: 'rename the list' }], schema: [], currentSpec: stock() });
    assert.equal(calls.length, 1, JSON.stringify(calls.map((c) => c.messages.at(-1).content.slice(-400))));
  });
  test('a hint rides along with a repair that something else caused', async () => {
    const spec = stock();
    spec.screens.push({ ...clone(spec.screens[0]), id: 'copy', title: 'Copy' });
    spec.tabs = [{ label: 'Gigs', screen: 'home' }, { label: 'Copy', screen: 'copy' }];
    mockFetch(fenced(spec, 'Shape: collection.'), fenced(board()));
    await askNew('gig tracker');
    assert.equal(calls.length, 2);
    assert.ok(calls[1].messages.at(-1).content.includes(HINT), calls[1].messages.at(-1).content);
  });
});
