// Per-requirement eval scoring (tests/eval/reqs-lib.mjs), realistic seeds (tests/eval/seeds.mjs) and run comparison
// (tests/eval/compare.mjs). Spec-only and measurement-only logic: no browser, no network, no model.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  REQUIREMENTS, entryPaths, checkFullLoop, checkMainAction, checkMainActionOnScreen, checkNavOnScreen, checkNeverLost, checkFastEntry, checkFigures, checkDuplicates,
  checkFirstOpen, checkPhone, checkHomeLength, homeScreens, scoreApp, summarizeReqs, renderReqsMarkdown, runNumbers, groupStats, renderComparison,
  destinations, reachableScreens,
} from '../eval/reqs-lib.mjs';
import { seedPlanFor, seededPrompts, mapColumns, toColumnValue, parseToday, TODAY } from '../eval/seeds.mjs';
import { groupName, groupArgs, loadGroups, parseCompareArgs, compare } from '../eval/compare.mjs';
import { parseArgs } from '../eval/score-lib.mjs';
import { PROMPTS } from '../eval/prompts.mjs';
import { validateSpec } from '../../js/spec.js';

const SPECS = 'docs/toolkit-v2';
const saved = (set, slug) => JSON.parse(readFileSync(`${SPECS}/${set}-specs/${slug}.json`, 'utf8')).spec;

const col = (key, kind, extra = {}) => ({ key, kind, label: key, ...extra });
const need = (slot, columns, access = 'delete', extra = {}) => ({ slot, label: slot, access, columns, ...extra });
// A small log app: home (entry button + stats + list), an add sheet, a history tab. Pieces can be overridden.
function logApp(over = {}) {
  const spec = {
    name: 'Log', icon: '📒', description: 'x', minVersion: '0.15.0',
    needs: [need('entries', [col('day', 'date'), col('amount', 'number'), col('note', 'text')])],
    tabs: [{ screen: 'home', label: 'Today' }, { screen: 'history', label: 'History' }],
    screens: [
      { id: 'home', title: 'Log', blocks: [
        { type: 'number', label: 'Spent this week', unit: '$', value: { agg: 'sum', of: 'entries', col: 'amount', range: { col: 'day', period: 'week' } } },
        { type: 'button', label: 'Add entry', to: 'add', style: 'primary' },
      ] },
      { id: 'add', title: 'Add', present: 'sheet', blocks: [{ type: 'form', slot: 'entries', submit: 'Save', then: 'back', fields: [{ col: 'day' }, { col: 'amount' }, { col: 'note', optional: true }] }] },
      { id: 'history', title: 'History', blocks: [{ type: 'list', slot: 'entries', cols: { title: 'note', value: 'amount' }, sort: { col: 'day', dir: 'desc' }, limit: 50, edit: true }] },
    ],
    ...over,
  };
  return spec;
}

describe('requirement list', () => {
  test('twelve requirements, numbered 1 to 12, each saying how it is checked', () => {
    assert.deepEqual(REQUIREMENTS.map((q) => q.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual(REQUIREMENTS.filter((q) => q.how === 'judge').map((q) => q.n), [1, 5, 10]);
  });
});

describe('spec checks', () => {
  test('a tidy log app passes the spec requirements', () => {
    const s = logApp();
    assert.deepEqual(validateSpec(s), []);
    assert.equal(checkFullLoop(s).status, 'pass');
    assert.equal(checkMainAction(s).status, 'pass');
    assert.equal(checkNeverLost(s).status, 'pass');
    assert.equal(checkFastEntry(s).status, 'pass');
    assert.equal(checkFigures(s).status, 'pass');
    assert.equal(checkDuplicates(s).status, 'pass');
  });

  test('3 full loop: names the table and the missing verb; read-only is n/a; write access without delete is flagged', () => {
    const noEdit = logApp();
    noEdit.screens[2].blocks[0].edit = false;
    const r = checkFullLoop(noEdit);
    assert.equal(r.status, 'fail');
    assert.match(r.detail, /entries: no way to edit/);
    assert.match(r.detail, /entries: no way to delete/);
    const writeOnly = logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'number'), col('note', 'text')], 'write')] });
    assert.match(checkFullLoop(writeOnly).detail, /delete is offered but access is "write"/);
    assert.equal(checkFullLoop(logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'number'), col('note', 'text')], 'read')] })).status, 'pass'.replace('pass', 'na'));
    const noAdd = logApp();
    noAdd.screens[1].blocks = [{ type: 'note', text: 'nothing' }];
    assert.match(checkFullLoop(noAdd).detail, /no way to add/);
  });

  test('3: a delete action and a matrix toggle count as paths', () => {
    const s = logApp();
    s.screens[2].blocks = [{ type: 'collection', slot: 'entries', template: { type: 'row', children: [{ type: 'text', text: '$row.note' }, { type: 'action', op: 'delete', target: 'row', label: 'Remove' }, { type: 'action', op: 'update', target: 'row', label: 'Done', set: { note: 'x' } }] } }];
    const p = entryPaths(s);
    assert.ok(p.deletes.some((d) => d.slot === 'entries' && d.how === 'delete action'));
    assert.ok(p.edits.some((d) => d.slot === 'entries' && d.how === 'update action'));
    assert.equal(checkFullLoop(s).status, 'pass');
    const m = logApp();
    m.screens[2].blocks = [{ type: 'matrix', slot: 'entries', add: 'toggle', x: 'day', y: 'note', cell: { type: 'text', text: 'x' } }];
    assert.ok(entryPaths(m).deletes.some((d) => d.how === 'matrix toggle'));
  });

  test('2 main action: a secondary button, a button to a non-entry screen and no button all fail; an inline form or a matrix add passes', () => {
    const secondary = logApp();
    secondary.screens[0].blocks[1].style = 'secondary';
    assert.match(checkMainAction(secondary).detail, /not the primary one/);
    const wrongTarget = logApp();
    wrongTarget.screens[0].blocks[1].to = 'history';
    assert.match(checkMainAction(wrongTarget).detail, /does not lead to an entry form/);
    const none = logApp();
    none.screens[0].blocks = [none.screens[0].blocks[0]];
    assert.match(checkMainAction(none).detail, /no primary action/);
    const inline = logApp();
    inline.screens[0].blocks = [{ type: 'form', slot: 'entries', submit: 'Add', fields: [{ col: 'day' }, { col: 'amount' }] }];
    assert.equal(checkMainAction(inline).status, 'pass');
    const grid = logApp();
    grid.screens[0].blocks = [{ type: 'matrix', slot: 'entries', add: 'toggle', x: 'day', y: 'note', cell: { type: 'text', text: 'x' } }];
    assert.equal(checkMainAction(grid).status, 'pass');
    const action = logApp();
    action.screens[0].blocks = [{ type: 'action', op: 'insert', target: 'entries', label: 'Add one', style: 'primary', set: { amount: 1 } }];
    assert.equal(checkMainAction(action).status, 'pass');
  });

  test('2 on screen: the main action must sit on the first screen', () => {
    const spec = checkMainAction(logApp());
    const shot = (y, h = 44) => ({ screens: [{ m: { innerH: 844, primaries: [{ y, h }], submits: [], taps: [] } }] });
    assert.equal(checkMainActionOnScreen(spec, shot(300)).status, 'pass');
    const low = checkMainActionOnScreen(spec, shot(1270));
    assert.equal(low.status, 'fail');
    assert.match(low.detail, /1270px, below the first screen/);
    assert.equal(checkMainActionOnScreen(spec, null), spec);
  });

  test('4 never lost: a screen nobody links to, and two destinations with no tabs, both fail', () => {
    const lost = logApp();
    lost.screens.push({ id: 'orphan', title: 'Orphan', blocks: [{ type: 'note', text: 'x' }] });
    assert.match(checkNeverLost(lost).detail, /not reachable from home: orphan/);
    const noTabs = logApp({ tabs: undefined });
    noTabs.screens[0].blocks.push({ type: 'button', label: 'History', to: 'history', style: 'link' });
    const r = checkNeverLost(noTabs);
    assert.equal(r.status, 'fail');
    assert.match(r.detail, /no tab bar/);
    assert.deepEqual(destinations(noTabs), ['home', 'history']);
    assert.ok(reachableScreens(noTabs).has('history'));
  });

  test('4: a page that is only an entry form is a step, not a destination', () => {
    const s = logApp({ tabs: undefined });
    s.screens = s.screens.filter((x) => x.id !== 'history');
    delete s.screens[1].present;
    s.screens[1].blocks.unshift({ type: 'note', text: 'Add an entry' });
    assert.deepEqual(destinations(s), ['home']);
    assert.equal(checkNeverLost(s).status, 'pass');
  });

  test('4: a sheet and a row detail are not destinations, so a one-page app needs no tabs', () => {
    const s = logApp({ tabs: undefined });
    s.screens = s.screens.filter((x) => x.id !== 'history');
    s.screens[0].blocks.push({ type: 'list', slot: 'entries', cols: { title: 'note' }, sort: { col: 'day', dir: 'desc' }, open: 'detail' });
    s.screens.push({ id: 'detail', title: 'Detail', blocks: [{ type: 'list', slot: 'entries', scope: 'row', cols: { title: 'note' }, sort: { col: 'day', dir: 'asc' } }] });
    assert.deepEqual(destinations(s), ['home']);
    assert.equal(checkNeverLost(s).status, 'pass');
  });

  test('4 on screen: tabs in the spec must be visible on home', () => {
    const spec = checkNeverLost(logApp());
    assert.equal(spec.status, 'pass');
    const hidden = { screens: [{ m: { tabs: [] } }] };
    assert.equal(checkNavOnScreen(spec, logApp(), hidden).status, 'fail');
    assert.equal(checkNavOnScreen(spec, logApp(), { screens: [{ m: { tabs: [{}, {}] } }] }).status, 'pass');
  });

  test('7 fast entry: a date column left out of the form fails; one in the form passes; flow columns are filled by the app', () => {
    const s = logApp();
    s.screens[1].blocks[0].fields = [{ col: 'amount' }];
    const r = checkFastEntry(s);
    assert.equal(r.status, 'fail');
    assert.match(r.detail, /entries\.day is not in the "Save" form/);
    const flow = logApp({ needs: [need('entries', [col('day', 'datetime'), col('end', 'datetime'), col('amount', 'number')], 'delete', { flow: { start: 'day', end: 'end', screen: null } })] });
    flow.screens[1].blocks[0].fields = [{ col: 'amount' }];
    assert.equal(checkFastEntry(flow).status, 'pass');
    const noForm = logApp();
    noForm.screens[1].blocks = [{ type: 'note', text: 'x' }];
    assert.equal(checkFastEntry(noForm).status, 'na');
  });

  test('7: only the row\'s own date counts; a later datetime that an action stamps is not a missing default', () => {
    const s = logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'number'), col('followed_up', 'datetime')])] });
    s.screens[1].blocks[0].fields = [{ col: 'day' }, { col: 'amount' }];
    assert.equal(checkFastEntry(s).status, 'pass', 'a second date column is left alone');
    s.needs[0].columns = [col('followed_up', 'datetime'), col('day', 'date'), col('amount', 'number')];
    s.screens[1].blocks[0].fields = [{ col: 'day' }];
    assert.equal(checkFastEntry(s).status, 'fail');
    s.screens[2].blocks = [{ type: 'collection', slot: 'entries', template: { type: 'row', children: [{ type: 'action', op: 'stamp', target: 'row', cols: ['followed_up'], label: 'Followed up' }] } }];
    assert.equal(checkFastEntry(s).status, 'pass', 'stamped by an action');
  });

  test('9 figures: a bare sum with no unit or period fails; a count, a currency sum and a ranged average pass', () => {
    const f = (value, extra = {}) => { const s = logApp(); s.screens[0].blocks = [{ type: 'number', value, ...extra }, s.screens[0].blocks[1]]; return checkFigures(s); };
    assert.equal(f({ agg: 'sum', of: 'entries', col: 'amount' }, { label: 'Spent' }).status, 'fail');
    assert.match(f({ agg: 'sum', of: 'entries', col: 'amount' }, { label: 'Spent' }).detail, /no unit and no period/);
    assert.equal(f({ agg: 'count', of: 'entries' }, { label: 'Entries' }).status, 'pass');
    assert.equal(f({ agg: 'sum', of: 'entries', col: 'amount', range: { col: 'day', period: 'month' } }, { label: 'Spent', format: 'currency' }).status, 'pass');
    assert.equal(f({ agg: 'avg', of: 'entries', col: 'amount' }, { label: 'Average per day', unit: 'kg' }).status, 'pass');
    assert.equal(f({ agg: 'latest', of: 'entries', col: 'amount' }, { label: 'Now', unit: 'kg' }).status, 'pass');
    const none = logApp();
    none.screens[0].blocks = [none.screens[0].blocks[1]];
    assert.equal(checkFigures(none).status, 'na');
    const dur = logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'duration'), col('note', 'text')])] });
    dur.screens[0].blocks = [{ type: 'stats', slot: 'entries', range: { col: 'day', period: 'week' }, items: [{ label: 'Total time', agg: 'sum', col: 'amount' }] }, dur.screens[0].blocks[1]];
    assert.equal(checkFigures(dur).status, 'pass', 'a duration column carries its own unit');
  });

  test('9: a figure that reads a currency column has its unit from the column; legacy stats items are read too', () => {
    const s = logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'number', { format: 'currency' }), col('note', 'text')])] });
    s.screens[0].blocks = [{ type: 'number', label: 'Spent this week', value: { agg: 'sum', of: 'entries', col: 'amount', range: { col: 'day', period: 'week' } } }, s.screens[0].blocks[1]];
    assert.equal(checkFigures(s).status, 'pass');
    s.screens[0].blocks = [{ type: 'stats', slot: 'entries', items: [{ label: 'Total', agg: 'sum', col: 'amount' }, { label: 'Biggest', agg: 'max', col: 'amount' }] }, s.screens[0].blocks[1]];
    const r = checkFigures(s);
    assert.equal(r.status, 'fail');
    assert.match(r.detail, /"Biggest" has no period/);
  });

  test('11 duplicates: same label over the same data, the same data under two labels, and two ways to add all fail; the same label over different data passes', () => {
    const base = () => logApp({ needs: [need('entries', [col('day', 'date'), col('amount', 'number'), col('note', 'text')]), need('other', [col('day', 'date'), col('amount', 'number')])] });
    const num = (label, of, extra = {}) => ({ type: 'number', label, unit: 'kg', value: { agg: 'latest', of, col: 'amount' }, ...extra });
    const s1 = base();
    s1.screens[0].blocks = [num('Now', 'entries'), num('Now', 'entries'), s1.screens[0].blocks[1]];
    assert.match(checkDuplicates(s1).detail, /"Now" is on home 2 times/);
    const s2 = base();
    s2.screens[0].blocks = [num('Now', 'entries'), num('Current weight', 'entries'), s2.screens[0].blocks[1]];
    assert.match(checkDuplicates(s2).detail, /same figure is shown twice as "Now" and "Current weight"/);
    const s3 = base();
    s3.screens[0].blocks = [num('This week', 'entries'), num('This week', 'other'), s3.screens[0].blocks[1]];
    assert.equal(checkDuplicates(s3).status, 'pass');
    const sw = base();
    sw.screens[0].blocks = [{ type: 'stats', slot: 'entries', where: [{ col: 'note', op: 'eq', value: 'a' }], items: [{ label: 'Avg', agg: 'avg', col: 'amount', unit: 'kg' }] },
      { type: 'stats', slot: 'entries', where: [{ col: 'note', op: 'eq', value: 'b' }], items: [{ label: 'Avg', agg: 'avg', col: 'amount', unit: 'kg' }] }, sw.screens[0].blocks[1]];
    assert.equal(checkDuplicates(sw).status, 'pass', 'the same label over a different filter reads fine');
    const s4 = base();
    s4.screens[0].blocks.push({ type: 'form', slot: 'entries', submit: 'Quick add', fields: [{ col: 'amount' }] });
    assert.match(checkDuplicates(s4).detail, /two ways to add to entries on home/);
  });
});

describe('saved specs (docs/toolkit-v2)', () => {
  test('after weight-goal: no tab bar for two destinations, a form without its date, the same figure twice', () => {
    const s = saved('after', 'weight-goal');
    assert.match(checkNeverLost(s).detail, /2 destinations \(home, history\) but no tab bar/);
    assert.match(checkFastEntry(s).detail, /weigh_ins\.weighed_at is not in the "Log weigh-in" form/);
    assert.match(checkDuplicates(s).detail, /"Current weight" and "Now"|"Now" and "Current weight"/);
  });

  test('after job-hunt has a primary action into an entry sheet; after budget-left cannot edit or delete income and categories', () => {
    assert.equal(checkMainAction(saved('after', 'job-hunt')).status, 'pass');
    assert.match(checkFullLoop(saved('after', 'budget-left')).detail, /income: no way to edit/);
    assert.equal(checkFullLoop(saved('after', 'my-day')).status, 'na');
  });

  test('baseline specs: the history list gives the full loop; every valid spec scores without throwing', () => {
    assert.equal(checkFullLoop(saved('baseline', 'job-hunt')).status, 'pass');
    for (const set of ['baseline', 'after']) {
      for (const f of readdirSync(`${SPECS}/${set}-specs`)) {
        const j = JSON.parse(readFileSync(`${SPECS}/${set}-specs/${f}`, 'utf8'));
        if (!j.spec) continue;
        const reqs = scoreApp(j.spec, { slug: f.slice(0, -5), gaps: j.gaps || [] });
        assert.deepEqual(Object.keys(reqs).map(Number), REQUIREMENTS.map((q) => q.n), `${set}/${f}`);
        for (const q of REQUIREMENTS) assert.ok(['pass', 'fail', 'judge', 'na', 'skip'].includes(reqs[q.n].status), `${set}/${f} req ${q.n}: ${reqs[q.n].detail}`);
        assert.ok(!REQUIREMENTS.some((q) => /check failed to run/.test(reqs[q.n].detail)), `${set}/${f} a check threw`);
      }
    }
  });

  test('requirements 1, 5 and 10 are left to a judge, with the screenshot path and the builder gaps', () => {
    const reqs = scoreApp(logApp(), { slug: 'log', gaps: ['No photos', 'No reminders', 'More'] , shot: { screens: [{ file: '/x/shots/log/00-home.png', m: {} }], empty: null } });
    assert.equal(reqs[1].status, 'judge');
    assert.match(reqs[1].detail, /shots\/log\/00-home\.png/);
    assert.equal(reqs[5].status, 'judge');
    assert.equal(reqs[10].status, 'judge');
    assert.match(reqs[10].detail, /3 gaps: No photos \/ No reminders/);
  });
});

describe('screen checks (measurements)', () => {
  const m = (over = {}) => ({ innerW: 390, innerH: 844, sideways: [], cut: [], squeezed: [], small: [], primaries: [], submits: [], taps: [], empties: [], tabs: [], contentH: 1200, ...over });
  const shot = (screens, empty = null) => ({ screens: screens.map((x, i) => ({ name: i ? `s${i}` : 'home', m: x })), empty: empty && { m: empty } });

  test('8 phone: sideways scroll, cut-off text, squeezed text and small controls each fail with a reason; intended clamps and 44 px controls pass', () => {
    assert.equal(checkPhone(null).status, 'skip');
    assert.equal(checkPhone(shot([m()])).status, 'pass');
    const bad = checkPhone(shot([m({ sideways: ['page is 420px wide'], cut: [{ text: 'Eggs on toast', kind: 'clipped', ratio: 0.5, intended: false }], squeezed: [{ text: 'Spotify', width: 10.7 }], small: [{ label: '+', width: 39.2, height: 44 }, { label: '+', width: 39.2, height: 44 }] })]));
    assert.equal(bad.status, 'fail');
    assert.match(bad.detail, /1 screen scroll sideways/);
    assert.match(bad.detail, /"Eggs on toast" 50% shown/);
    assert.match(bad.detail, /squeezed to 10\.7px/);
    assert.match(bad.detail, /2 controls under 44px \("\+" 39\.2x44 x2\)/);
    assert.equal(checkPhone(shot([m({ cut: [{ text: 'A long note', kind: 'clamped', ratio: 0.4, intended: true }, { text: 'Almost', kind: 'clipped', ratio: 0.9, intended: false }], small: [{ label: 'ok', width: 44, height: 44 }] })])).status, 'pass');
    assert.equal(checkPhone(shot([m()], m({ sideways: ['x'] }))).status, 'fail', 'the empty home is measured too');
  });

  test('12 home length: between 0.8 and 3 screens with rows', () => {
    assert.equal(checkHomeLength(null).status, 'skip');
    assert.equal(homeScreens(shot([m({ contentH: 1688 })])), 2);
    assert.equal(checkHomeLength(shot([m({ contentH: 1688 })])).status, 'pass');
    assert.match(checkHomeLength(shot([m({ contentH: 400 })])).detail, /under 0\.8/);
    assert.match(checkHomeLength(shot([m({ contentH: 3000 })])).detail, /over 3/);
    assert.equal(checkHomeLength(shot([m({ contentH: 844 * 3 })])).status, 'pass');
  });

  test('6 first open: needs text that says what to do and the main action; grids draw their own state', () => {
    const spec = saved('after', 'job-hunt');
    assert.equal(checkFirstOpen(spec, null).status, 'skip');
    const hint = checkFirstOpen(spec, shot([m()], m({ primaries: [{ y: 250, h: 44 }], empties: ['No follow-ups. Add your first application.'] })));
    assert.equal(hint.status, 'pass');
    const plain = checkFirstOpen(spec, shot([m()], m({ primaries: [{ y: 250, h: 44 }], empties: ['No follow-ups waiting'] })));
    assert.equal(plain.status, 'fail');
    assert.match(plain.detail, /says nothing to do: "No follow-ups waiting"/);
    assert.match(checkFirstOpen(spec, shot([m()], m({ empties: ['Add something'] }))).detail, /no main action/);
    const blank = checkFirstOpen(logApp(), shot([m()], m({ primaries: [{ y: 250, h: 44 }] })));
    assert.equal(blank.status, 'pass', 'a home with nothing to fill only needs the main action');
    const grid = saved('after', 'habit-squares');
    assert.equal(checkFirstOpen(grid, shot([m()], m({ taps: [{ act: 'matrix-tap', y: 180 }] }))).status, 'judge');
  });
});

describe('summaries and report', () => {
  const reqsOf = (statuses) => Object.fromEntries(REQUIREMENTS.map((q, i) => [q.n, { status: statuses[i] || 'judge', detail: `d${q.n}` }]));
  const rows = [
    { slug: 'a', valid: true, status: 'ok', reqs: reqsOf(['judge', 'pass', 'pass', 'fail', 'judge', 'skip', 'pass', 'fail', 'na', 'judge', 'pass', 'pass']) },
    { slug: 'b', valid: true, status: 'ok', reqs: reqsOf(['judge', 'fail', 'pass', 'pass', 'judge', 'skip', 'na', 'fail', 'pass', 'judge', 'pass', 'fail']) },
    { slug: 'c', valid: false, status: 'failed', reqs: null },
  ];

  test('pass rate counts pass and fail only; judge, n/a and skipped are left out; failed builds are not scored', () => {
    const s = summarizeReqs(rows);
    assert.equal(s.valid, 2);
    assert.equal(s.apps, 3);
    assert.equal(s.perReq[2].rate, 0.5);
    assert.equal(s.perReq[3].rate, 1);
    assert.equal(s.perReq[1].rate, null);
    assert.equal(s.perReq[7].rate, 1, 'n/a is not a fail');
    assert.equal(s.perReq[6].rate, null, 'skipped is not a fail');
    assert.deepEqual(s.perApp.a, { pass: 5, fail: 2, rate: 5 / 7 });
    assert.equal(s.perApp.c, undefined);
  });

  test('the markdown has the per-requirement table, the app matrix, the failures and the judge list', () => {
    const md = renderReqsMarkdown(rows, { label: 'test', today: '2026-12-11', source: { a: 'realistic' } });
    assert.match(md, /^# Requirements: test/);
    assert.match(md, /2 of 3 apps are valid/);
    assert.match(md, /\| 4 \| Never lost \| spec \+ screen \| 1 \| 1 \| 0 \| 0 \| 0 \| 50% \|/);
    assert.match(md, /\| a \| judge \| pass \| pass \| FAIL \|/);
    assert.match(md, /\| c \| - \|/);
    assert.match(md, /no app \(build failed\)/);
    assert.match(md, /- 4 Never lost: d4/);
    assert.match(md, /\| a \| 1 Answer first \| d1 \|/);
    assert.match(md, /rows: realistic/);
  });
});

describe('seeds', () => {
  test('every north-star prompt has a seed, with dates tied to the fixed today', () => {
    assert.deepEqual(seededPrompts().sort(), PROMPTS.map((p) => p.slug).sort());
    assert.equal(parseToday('2026-12-11').getDate(), 11);
    assert.throws(() => parseToday('Dec 11'), /today must look like/);
  });

  test('rows are reproducible and move with the date passed in', () => {
    const spec = saved('after', 'weight-goal');
    const a = seedPlanFor('weight-goal', spec, { today: '2026-12-11' });
    const b = seedPlanFor('weight-goal', spec, { today: '2026-12-11' });
    assert.deepEqual(a, b);
    const later = seedPlanFor('weight-goal', spec, { today: '2027-03-01' });
    assert.equal(a[0].rows.at(-1).weighed_at, '2026-12-11T07:15');
    assert.equal(later[0].rows.at(-1).weighed_at, '2027-03-01T07:15');
    assert.equal(a[0].source, 'realistic');
    assert.ok(a[0].rows.every((r) => r.kg > 85 && r.kg < 93));
  });

  test('the same seed fills differently named columns (after and baseline builds), by alias and then by kind', () => {
    const after = seedPlanFor('weight-goal', saved('after', 'weight-goal'));
    const base = seedPlanFor('weight-goal', saved('baseline', 'weight-goal'));
    assert.ok(after[0].rows[0].kg > 80 && base[0].rows[0].weight_kg > 80);
    const goals = base.find((p) => p.slot === 'goals');
    assert.deepEqual(goals.rows, [{ start_kg: 92, target_kg: 85, target_date: '2027-06-30' }]);
    const sleepAfter = seedPlanFor('my-day', saved('after', 'my-day')).find((p) => p.slot === 'sleep');
    const sleepBase = seedPlanFor('my-day', saved('baseline', 'my-day')).find((p) => p.slot === 'sleep');
    assert.equal(sleepAfter.rows[0].night, '2026-12-11');
    assert.equal(sleepBase.rows[0].slept_on, '2026-12-11');
  });

  test('columns the seed does not know stay empty; seed fields with no column are dropped; refs point at parent ids', () => {
    const spec = { name: 'W', needs: [need('weigh_ins', [col('when', 'datetime'), col('kg', 'number'), col('mood', 'text'), col('flag', 'boolean')])], screens: [] };
    const [p] = seedPlanFor('weight-goal', spec);
    assert.equal(p.source, 'realistic');
    assert.deepEqual(p.unmapped, ['mood', 'flag']);
    assert.ok(p.rows.every((r) => r.mood === null && r.flag === 0 && typeof r.kg === 'number' && /^\d{4}-\d{2}-\d{2}T07:15$/.test(r.when)));
    const budget = seedPlanFor('budget-left', saved('after', 'budget-left'));
    const cats = budget.find((x) => x.slot === 'categories');
    const spends = budget.find((x) => x.slot === 'spends');
    assert.ok(spends.rows.every((r) => r.category >= 1 && r.category <= cats.rows.length));
    assert.equal(spends.rows[0].category, 1, 'Rent resolves by label to the first category');
    assert.ok(budget.findIndex((x) => x.slot === 'categories') < budget.findIndex((x) => x.slot === 'spends'), 'parents first');
  });

  test('budget spends stay inside the month of today, even on the 3rd', () => {
    const spec = saved('after', 'budget-left');
    const plan = seedPlanFor('budget-left', spec, { today: '2026-12-03' });
    const spends = plan.find((x) => x.slot === 'spends');
    assert.ok(spends.rows.every((r) => r.day >= '2026-12-01' && r.day <= '2026-12-03'));
    assert.equal(plan.find((x) => x.slot === 'income').rows[0].day, '2026-12-01');
  });

  test('an unknown prompt, or a table the seed does not know, falls back to generic sample rows', () => {
    const spec = { name: 'X', needs: [need('things', [col('a', 'text'), col('b', 'number')])], screens: [] };
    const [g] = seedPlanFor('not-a-prompt', spec);
    assert.equal(g.source, 'generic');
    assert.equal(g.rows.length, 6);
    const [h] = seedPlanFor('weight-goal', spec);
    assert.equal(h.source, 'generic');
  });

  test('value conversion: dates, durations, weekdays, choices and booleans fit the column kind', () => {
    const ctx = { now: parseToday('2026-12-11'), choiceMap: {} };
    assert.equal(toColumnValue({ ago: 2, h: 8, m: 5 }, { key: 'k', kind: 'date' }, ctx), '2026-12-09');
    assert.equal(toColumnValue({ ago: 2, h: 8, m: 5 }, { key: 'k', kind: 'datetime' }, ctx), '2026-12-09T08:05');
    assert.equal(toColumnValue({ ago: -1, h: 8, m: 5 }, { key: 'k', kind: 'date' }, ctx), '2026-12-12');
    assert.equal(toColumnValue(30, { key: 'k', kind: 'duration' }, { ...ctx, unit: 'min' }), 1800);
    assert.equal(toColumnValue({ dow: 2 }, { key: 'k', kind: 'weekday' }, ctx), 3);
    assert.equal(toColumnValue({ dow: 2 }, { key: 'k', kind: 'choice', options: ['Mon', 'Tue', 'Wed'] }, ctx), 'Wed');
    assert.equal(toColumnValue('Applied', { key: 'k', kind: 'choice', options: ['Applied', 'Offer'] }, ctx), 'Applied');
    assert.equal(toColumnValue('Meat & fish', { key: 'k', kind: 'choice', options: ['A', 'B'] }, ctx), 'A');
    assert.equal(toColumnValue('Dairy', { key: 'k', kind: 'choice', options: ['A', 'B'] }, ctx), 'B');
    assert.equal(toColumnValue('Meat & fish', { key: 'k', kind: 'choice', options: ['A', 'B'] }, ctx), 'A', 'a value keeps its option');
    assert.equal(toColumnValue(true, { key: 'k', kind: 'boolean' }, ctx), 1);
    assert.equal(toColumnValue('09:00', { key: 'k', kind: 'time' }, ctx), '09:00');
    assert.equal(toColumnValue(null, { key: 'k', kind: 'text' }, ctx), null);
  });

  test('column mapping prefers the exact key, then the label, then a part of the name, then the kind', () => {
    const table = { fields: { when: { aliases: ['date'] }, hours: { aliases: ['hours'] }, score: { aliases: ['quality'] } }, sample: [{ when: { ago: 1, h: 1, m: 1 }, hours: 7, score: 3 }] };
    const m = mapColumns(table, { columns: [col('hours', 'number'), { key: 'q', kind: 'number', label: 'Quality' }, col('d', 'date')] });
    assert.deepEqual(m.map((x) => [x.col.key, x.field && x.field.name]), [['hours', 'hours'], ['q', 'score'], ['d', 'when']]);
  });
});

describe('comparing runs', () => {
  const rowsWith = (n2, n3) => [
    { slug: 'a', valid: true, reqs: Object.fromEntries(REQUIREMENTS.map((q) => [q.n, { status: q.n === 2 ? n2[0] : q.n === 3 ? n3[0] : 'judge', detail: '' }])) },
    { slug: 'b', valid: true, reqs: Object.fromEntries(REQUIREMENTS.map((q) => [q.n, { status: q.n === 2 ? n2[1] : q.n === 3 ? n3[1] : 'judge', detail: '' }])) },
    { slug: 'c', valid: false, reqs: null },
  ];

  test('runNumbers gives a rate per requirement and per app', () => {
    const n = runNumbers(rowsWith(['pass', 'fail'], ['pass', 'pass']));
    assert.equal(n.valid, 2);
    assert.equal(n.apps, 3);
    assert.equal(n.perReq[2], 0.5);
    assert.equal(n.perReq[3], 1);
    assert.equal(n.perReq[1], null);
    assert.equal(n.perApp.a, 1);
  });

  test('two groups side by side: rates, valid counts and the change', () => {
    const md = renderComparison([
      { name: 'baseline', runs: [runNumbers(rowsWith(['pass', 'fail'], ['fail', 'fail']))] },
      { name: 'after', runs: [runNumbers(rowsWith(['pass', 'pass'], ['pass', 'fail']))] },
    ]);
    assert.match(md, /\| # \| Requirement \| baseline \| after \| Change \|/);
    assert.match(md, /\| \| Valid apps \| 2 of 3 \| 2 of 3 \|/);
    assert.match(md, /\| 2 \| Main action, one tap \| 50% \| 100% \| \+50 pts \|/);
    assert.match(md, /\| 3 \| Full loop \| 0% \| 50% \| \+50 pts \|/);
    assert.match(md, /\| 1 \| Answer first \| judge \| judge \|/);
    assert.match(md, /One run per group/);
  });

  test('repeated runs show the mean and the spread, and a change inside the spread is marked as noise', () => {
    const a1 = runNumbers(rowsWith(['pass', 'fail'], ['pass', 'pass']));
    const a2 = runNumbers(rowsWith(['pass', 'pass'], ['pass', 'pass']));
    const b1 = runNumbers(rowsWith(['pass', 'pass'], ['fail', 'fail']));
    const g = groupStats([{ name: 'sonnet', runs: [a1, a2] }, { name: 'haiku', runs: [b1] }]);
    assert.deepEqual([g[0].perReq[2].min, g[0].perReq[2].mean, g[0].perReq[2].max], [0.5, 0.75, 1]);
    assert.deepEqual(g[0].validRange, [2, 2]);
    const md = renderComparison([{ name: 'sonnet', runs: [a1, a2] }, { name: 'haiku', runs: [b1] }]);
    assert.match(md, /\| 2 \| Main action, one tap \| 75% \(50%-100%\) \| 100% \| \+25 pts ~ \|/);
    assert.match(md, /\| 3 \| Full loop \| 100% \(100%-100%\) \| 0% \| -100 pts \|/);
    assert.match(md, /`~` marks a change no bigger than the run-to-run spread/);
  });

  test('group names: runs named run1, run2 or -run1 join one group; plain folders stay apart', () => {
    assert.equal(groupName('out/haiku/run2'), 'haiku');
    assert.equal(groupName('out/sonnet-run1'), 'sonnet');
    assert.equal(groupName('out/sonnet_run12/'), 'sonnet');
    assert.equal(groupName('docs/toolkit-v2/baseline-specs'), 'baseline-specs');
    assert.equal(groupName('docs/toolkit-v2/after-reqs.json'), 'after-reqs');
    assert.deepEqual(groupArgs(['out/haiku-run1', 'out/haiku-run2', 'x=a,b', 'plain']), [
      { name: 'haiku', paths: ['out/haiku-run1', 'out/haiku-run2'] }, { name: 'x', paths: ['a', 'b'] }, { name: 'plain', paths: ['plain'] },
    ]);
    assert.deepEqual(parseCompareArgs(['--by-model', 'a', '--out', 'x.md', 'b']), { items: ['a', 'b'], byModel: true, out: 'x.md', title: undefined });
    assert.throws(() => parseCompareArgs(['--nope']), /unknown option/);
  });

  test('compare reads saved runs from folders and files, groups by model, and refuses a run with no requirement results', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'eval-compare-'));
    try {
      const write = (name, model, rows) => {
        const d = path.join(dir, name);
        mkdirSync(d, { recursive: true });
        writeFileSync(path.join(d, 'reqs-x.json'), JSON.stringify({ label: 'x', model, rows }));
        return d;
      };
      const r1 = write('run-a', 'haiku', rowsWith(['pass', 'fail'], ['pass', 'pass']));
      const r2 = write('run-b', 'haiku', rowsWith(['pass', 'pass'], ['pass', 'pass']));
      const r3 = write('run-c', 'sonnet', rowsWith(['fail', 'fail'], ['pass', 'pass']));
      const groups = loadGroups(groupArgs([r1, r2, r3]), { byModel: true });
      assert.deepEqual(groups.map((g) => [g.name, g.runs.length]), [['haiku', 2], ['sonnet', 1]]);
      const out = compare(['--by-model', r1, r2, r3], () => {});
      assert.match(out, /haiku \(2 runs\), sonnet/);
      const old = path.join(dir, 'old');
      mkdirSync(old, { recursive: true });
      writeFileSync(path.join(old, 'score-x.json'), JSON.stringify({ rows: [{ slug: 'a', valid: true }] }));
      assert.throws(() => loadGroups(groupArgs([old])), /predates requirement scoring/);
      assert.throws(() => compare([r1]), /2 or more runs/);
      assert.throws(() => loadGroups(groupArgs([path.join(dir, 'nothing')])), /no run at/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CLI options', () => {
  test('score.mjs options only appear when given, and are checked', () => {
    assert.deepEqual(parseArgs([]), { dir: null, prompts: 'north', shots: false, label: 'baseline' });
    assert.deepEqual(parseArgs(['--shots', '--out', 'x', '--seed', 'sample', '--today', TODAY, '--model', 'haiku', '--reqs-md', 'r.md', '--dark']),
      { dir: null, prompts: 'north', shots: true, label: 'baseline', out: 'x', seed: 'sample', today: TODAY, model: 'haiku', reqsMd: 'r.md', dark: true });
    assert.throws(() => parseArgs(['--seed', 'fancy']), /realistic or sample/);
    assert.throws(() => parseArgs(['--today', 'tomorrow']), /--today/);
    assert.throws(() => parseArgs(['--model', 'a b']), /--model/);
  });
});
