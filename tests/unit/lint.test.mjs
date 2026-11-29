import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lintSpec } from '../../js/lint.js';
import { RECIPES, pickRecipes, formatRecipes, GENERAL_CHECKLIST } from '../../js/recipes.js';
import { trainingLog } from '../../js/seed.js';
import { setKey } from '../../js/agent.js';
import { runEval } from '../eval/run.mjs';
import { PROMPTS } from '../eval/prompts.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));

describe('lintSpec', () => {
  test('the Training Log example is clean', () => assert.deepEqual(lintSpec(trainingLog), []));
  test('home without a primary action', () => {
    const s = clone(trainingLog);
    s.screens[0].blocks.find((b) => b.action === 'start').style = 'link';
    assert.match(lintSpec(s).join('\n'), /no primary button/);
  });
  test('a logging app without a history screen', () => {
    const s = clone(trainingLog);
    s.screens = s.screens.filter((x) => x.id !== 'history');
    s.screens[0].blocks = s.screens[0].blocks.filter((b) => b.to !== 'history');
    assert.match(lintSpec(s).join('\n'), /no history screen/);
  });
  test('a date plus a number with no chart', () => {
    const s = clone(trainingLog);
    s.screens.find((x) => x.id === 'progress').blocks = [{ type: 'note', text: 'soon' }];
    assert.match(lintSpec(s).join('\n'), /no chart/);
  });
  test('two primary buttons on one screen', () => {
    const s = clone(trainingLog);
    s.screens[0].blocks.push({ type: 'button', label: 'Other', to: 'history', style: 'primary' });
    assert.match(lintSpec(s).join('\n'), /Screen "home" has 2 primary/);
  });
  test('a list without sort', () => {
    const s = clone(trainingLog);
    delete s.screens[2].blocks[1].sort;
    assert.match(lintSpec(s).join('\n'), /Screen "history", block 2: the list has no sort/);
  });
  test('a flow with no finish button', () => {
    const s = clone(trainingLog);
    s.screens[1].blocks = s.screens[1].blocks.filter((b) => b.action !== 'finish');
    assert.match(lintSpec(s).join('\n'), /no button with action "finish"/);
  });
  test('more than 6 blocks on a screen', () => {
    const s = clone(trainingLog);
    for (let i = 0; i < 4; i++) s.screens[0].blocks.push({ type: 'note', text: 'n' });
    assert.match(lintSpec(s).join('\n'), /Screen "home" has \d+ blocks/);
  });
  test('tiny v1 specs are not nagged', () => {
    const v1 = { name: 'x', needs: [{ slot: 'g', access: 'write', columns: [{ key: 'd', kind: 'date' }, { key: 'n', kind: 'number' }] }],
      blocks: [{ type: 'form', slot: 'g', fields: [{ col: 'n' }] }] };
    assert.deepEqual(lintSpec(v1), []);
  });
});

describe('lintSpec: tabs, filters and editing', () => {
  const hist = (s) => s.screens.find((x) => x.id === 'history');
  test('three destinations behind home link buttons and no tabs suggests tabs', () => {
    const s = clone(trainingLog);
    delete s.tabs;
    s.screens.push({ id: 'about', title: 'About', blocks: [{ type: 'note', text: 'hi' }] });
    s.screens[0].blocks.push(...['history', 'progress', 'about'].map((to) => ({ type: 'button', label: to, to, style: 'link' })));
    assert.match(lintSpec(s).join('\n'), /Home reaches 3 screens \(history, progress, about\) only through link buttons.*tabs/);
  });
  test('tabs, or fewer than three link destinations, are not nagged', () => {
    const s = clone(trainingLog);
    s.screens[0].blocks.push({ type: 'button', label: 'History', to: 'history', style: 'link' }, { type: 'button', label: 'Progress', to: 'progress', style: 'link' });
    assert.doesNotMatch(lintSpec(s).join('\n'), /link buttons/, 'has tabs');
    delete s.tabs;
    s.screens[0].blocks.pop();
    assert.doesNotMatch(lintSpec(s).join('\n'), /link buttons/, 'only one link destination');
  });
  test('a destination also reachable from a list open is not link-only', () => {
    const s = clone(trainingLog);
    delete s.tabs;
    s.screens[0].blocks.push({ type: 'button', label: 'Detail', to: 'session_detail', style: 'link' }, { type: 'button', label: 'History', to: 'history', style: 'link' }, { type: 'button', label: 'Progress', to: 'progress', style: 'link' });
    assert.doesNotMatch(lintSpec(s).join('\n'), /link buttons/);
  });
  test('a history list with no filter block suggests one', () => {
    const s = clone(trainingLog);
    hist(s).blocks = hist(s).blocks.filter((b) => b.type !== 'filter');
    assert.match(lintSpec(s).join('\n'), /Screen "history", block 1: the history list has no filter/);
  });
  test('no filter is suggested when the slot has nothing to filter by', () => {
    const s = clone(trainingLog);
    s.needs[0].columns = [{ key: 'n', kind: 'number', label: 'N' }, { key: 'ref', kind: 'ref', to: 'sets', label: 'R' }];
    s.needs[0].flow = undefined;
    const bs = [{ type: 'list', slot: 'sessions', edit: true, rule: true, cols: { title: 'n' }, sort: { col: 'n', dir: 'asc' }, limit: 50 }];
    const v = { name: 'x', needs: [{ slot: 'sessions', access: 'write', columns: s.needs[0].columns }], screens: [{ id: 'home', title: 'H', blocks: [{ type: 'button', label: 'A', to: 'h', style: 'primary' }] }, { id: 'h', title: 'H', blocks: bs }] };
    assert.doesNotMatch(lintSpec(v).join('\n'), /no filter/);
  });
  test('a list on a write slot without edit suggests it', () => {
    const s = clone(trainingLog);
    delete hist(s).blocks[1].edit;
    assert.match(lintSpec(s).join('\n'), /Screen "history", block 2: the list of "sessions" has no "edit": true/);
    const t = clone(trainingLog);
    delete t.screens.find((x) => x.id === 'active').blocks[1].edit;
    assert.match(lintSpec(t).join('\n'), /Screen "active", block 2: the list of "sets" has no "edit"/);
  });
  test('short recent lists, read slots and edit lists are not nagged', () => {
    const s = clone(trainingLog);
    assert.deepEqual(lintSpec(s), [], 'home recent list (limit 3, open) needs no edit');
    s.needs[1].access = 'read';
    for (const sc of s.screens) sc.blocks = sc.blocks.filter((b) => !(b.type === 'form' && b.slot === 'sets'));
    assert.doesNotMatch(lintSpec(s).join('\n'), /"sets" has no "edit"/);
  });
  test('a filter with no stats, chart or list for its slot is flagged', () => {
    const s = clone(trainingLog);
    hist(s).blocks.push({ type: 'filter', slot: 'sets', col: 'exercise' });
    assert.match(lintSpec(s).join('\n'), /Screen "history" has a filter on "sets" but no stats, chart or list/);
  });
});

describe('recipes', () => {
  test('workout text picks the workouts recipe first', () => {
    assert.equal(pickRecipes('Build me a workout tracker')[0].id, 'workouts');
  });
  test('each domain is reachable from a vague prompt', () => {
    const want = { 'track my runs': 'cardio', 'habit tracker': 'habits', 'where does my money go': 'spending', 'reading list': 'reading', 'what I eat': 'meals', 'sleep and mood': 'sleep' };
    for (const [text, id] of Object.entries(want)) assert.equal(pickRecipes(text)[0].id, id, text);
  });
  test('unknown text picks the generic recipe', () => {
    const r = pickRecipes('track my plants watering');
    assert.deepEqual(r.map((x) => x.id), ['generic']);
  });
  test('max is respected', () => {
    assert.equal(pickRecipes('workout and running and sleep', 1).length, 1);
    assert.equal(pickRecipes('workout and running and sleep').length, 2);
  });
  test('each formatted recipe stays small', () => {
    for (const r of RECIPES) assert.ok(formatRecipes([r]).length <= 1100, `${r.id}: ${formatRecipes([r]).length}`);
    assert.ok(formatRecipes(pickRecipes('workout and running')).length < 2200);
    assert.ok(GENERAL_CHECKLIST.length < 1000);
  });
});

describe('eval harness (mocked fetch)', () => {
  const realFetch = globalThis.fetch;
  let dir;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'eval-')); setKey('sk-ant-test'); });
  afterEach(() => { globalThis.fetch = realFetch; setKey(''); rmSync(dir, { recursive: true, force: true }); });
  test('runs every prompt, writes specs and returns scorecard rows', async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: `<brief>b</brief>Built.\n\`\`\`json\n${JSON.stringify(trainingLog)}\n\`\`\`` }] }), { status: 200 });
    const lines = [];
    const rows = await runEval({ outDir: dir, log: (l) => lines.push(l) });
    assert.equal(rows.length, PROMPTS.length);
    assert.ok(rows.every((r) => r.valid && r.flow && r.ref && r.lint === 0 && r.screens === 5));
    assert.ok(existsSync(path.join(dir, 'workout.json')));
    assert.equal(JSON.parse(readFileSync(path.join(dir, 'workout.json'), 'utf8')).brief, 'b');
    assert.match(lines.join('\n'), new RegExp(`${PROMPTS.length}/${PROMPTS.length} valid`));
  });
  test('a failing call is reported, not thrown', async () => {
    globalThis.fetch = async () => new Response('{}', { status: 500 });
    const rows = await runEval({ prompts: PROMPTS.slice(0, 1), outDir: dir, log: () => {} });
    assert.match(rows[0].note, /error/);
    assert.equal(rows[0].valid, false);
  });
});
