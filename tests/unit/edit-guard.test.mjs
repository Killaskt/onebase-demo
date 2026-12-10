// guardEdit: the check a free Haiku edit must pass before it is applied (otherwise Sonnet redoes it).
// BASE is a real app built by the model in the edit eval (tests/eval/edit-eval.mjs), copied here because tests/eval/out is git-ignored.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { guardEdit, destructive, droppedBlocks, refsOf, asksToRemove, needsFallback } from '../../js/edit-guard.js';
import { validateSpec } from '../../js/spec.js';

const BASE = {"name":"Habit Tracker","icon":"✅","description":"Check in on your habits and watch your streak grow.","minVersion":"0.5.0","look":{"hue":145,"mood":"calm","surface":"cards","shape":"soft","density":"roomy"},"needs":[{"slot":"checkins","label":"Check-ins","access":"delete","columns":[{"key":"day","kind":"date","label":"Day"},{"key":"habit","kind":"text","label":"Habit"},{"key":"note","kind":"text","label":"Note"}]}],"tabs":[{"screen":"home","label":"Today","icon":"✅"},{"screen":"history","label":"History","icon":"🕘"},{"screen":"progress","label":"Progress","icon":"📈"}],"screens":[{"id":"home","title":"Today","blocks":[{"type":"stats","slot":"checkins","title":"Streak","items":[{"label":"Day streak","calc":"streak","of":"checkins","col":"day"},{"label":"Days since last","calc":"days_since","of":"checkins","col":"day"}]},{"type":"stats","slot":"checkins","title":"This week","range":{"col":"day","period":"week"},"items":[{"label":"Check-ins this week","agg":"count"}]},{"type":"stats","slot":"checkins","title":"This month","range":{"col":"day","period":"month"},"items":[{"label":"Check-ins this month","agg":"count"}]},{"type":"button","label":"Check in","to":"checkin","style":"primary"},{"type":"list","slot":"checkins","title":"Latest check-ins","cols":{"title":"habit","subtitle":"day","value":"note"},"sort":{"col":"day","dir":"desc"},"limit":5}]},{"id":"checkin","title":"Check in","blocks":[{"type":"form","slot":"checkins","title":"What did you do?","submit":"Check in","then":"back","fields":[{"col":"day","label":"Day"},{"col":"habit","label":"Habit","placeholder":"Read","suggest":true},{"col":"note","label":"Note","optional":true}]}]},{"id":"history","title":"History","blocks":[{"type":"filter","slot":"checkins","col":"habit"},{"type":"list","slot":"checkins","title":"All check-ins","cols":{"title":"habit","subtitle":"day","value":"note"},"sort":{"col":"day","dir":"desc"},"limit":50,"rule":true,"edit":true}]},{"id":"progress","title":"Progress","blocks":[{"type":"filter","slot":"checkins","col":"day","periods":["month","year","all"]},{"type":"chart","slot":"checkins","title":"Check-ins by month","kind":"bar","x":"day","groupBy":"month","agg":"count"},{"type":"chart","slot":"checkins","title":"Check-ins by habit","kind":"bar","x":"habit","groupBy":"value","agg":"count"}]}]};
const clone = (o) => JSON.parse(JSON.stringify(o));
const screen = (s, id) => s.screens.find((x) => x.id === id);
const REQ = 'Make the history list show 100 rows';

test('the base fixture is itself valid', () => assert.deepEqual(validateSpec(BASE), []));

describe('guardEdit', () => {
  test('a valid, careful edit passes', () => {
    const s = clone(BASE);
    screen(s, 'history').blocks[1].limit = 100;
    s.description = 'Tick off habits and watch your streak grow.';
    assert.deepEqual(guardEdit(BASE, s, { request: REQ }), []);
  });
  test('adding a column and a field passes (new things are not losses)', () => {
    const s = clone(BASE);
    s.needs[0].columns.push({ key: 'mood', kind: 'choice', label: 'Mood', options: ['Good', 'Bad'] });
    screen(s, 'checkin').blocks[0].fields.push({ col: 'mood', label: 'Mood', optional: true });
    assert.deepEqual(guardEdit(BASE, s, { request: 'Add a mood field' }), []);
  });
  test('an invalid spec is reported, even when the request asks to remove things', () => {
    const s = clone(BASE);
    s.screens[0].blocks.push({ type: 'map', slot: 'checkins' });
    assert.match(guardEdit(BASE, s, { request: 'Add a map' })[0], /^invalid:/);
    assert.match(guardEdit(BASE, s, { request: 'Remove the streak and add a map' })[0], /^invalid:/);
    assert.deepEqual(guardEdit(BASE, null), ['no spec']);
  });
  test('a new lint problem is reported; one the old spec already had is not', () => {
    const s = clone(BASE);
    delete screen(s, 'history').blocks[1].sort; // a list with no sort
    const p = guardEdit(BASE, s, { request: 'Show all check-ins' });
    assert.ok(p.some((x) => x.startsWith('lint:') && /no sort/.test(x)), p.join('\n'));
    // The same lint in the base is not new
    assert.deepEqual(guardEdit(s, clone(s), { request: REQ }), []);
  });
  test('a dropped column is reported (the form field goes too, so the spec stays valid)', () => {
    const s = clone(BASE);
    s.needs[0].columns = s.needs[0].columns.filter((c) => c.key !== 'note');
    screen(s, 'checkin').blocks[0].fields = screen(s, 'checkin').blocks[0].fields.filter((f) => f.col !== 'note');
    for (const sc of s.screens) for (const b of sc.blocks) if (b.cols) b.cols = { title: b.cols.title, subtitle: b.cols.subtitle };
    assert.deepEqual(validateSpec(s), []);
    const p = guardEdit(BASE, s, { request: REQ });
    assert.ok(p.includes('lost column checkins.note'), p.join('\n'));
  });
  test('a dropped table binding (slot) is reported', () => {
    assert.deepEqual(destructive(BASE, { ...clone(BASE), needs: [] }), ['table binding checkins', ...destructive(BASE, { ...clone(BASE), needs: [] }).slice(1)]);
  });
  test('a dropped screen is reported', () => {
    const s = clone(BASE);
    s.screens = s.screens.filter((x) => x.id !== 'progress');
    s.tabs = s.tabs.filter((t) => t.screen !== 'progress');
    assert.deepEqual(validateSpec(s), []);
    const p = guardEdit(BASE, s, { request: REQ });
    assert.ok(p.includes('lost screen progress'), p.join('\n'));
  });
  test('a column the blocks used to use but no longer do is reported', () => {
    const s = clone(BASE);
    screen(s, 'history').blocks[1].cols = { title: 'habit', subtitle: 'day' }; // "note" is no longer shown there
    screen(s, 'home').blocks[4].cols = { title: 'habit', subtitle: 'day' };
    screen(s, 'checkin').blocks[0].fields = screen(s, 'checkin').blocks[0].fields.filter((f) => f.col !== 'note');
    assert.deepEqual(validateSpec(s), []);
    const p = guardEdit(BASE, s, { request: REQ });
    assert.ok(p.some((x) => /checkins\.note no longer used/.test(x)), p.join('\n'));
  });
  test('a block that was there and is gone is reported', () => {
    const s = clone(BASE);
    screen(s, 'progress').blocks = screen(s, 'progress').blocks.slice(0, -1); // the last chart
    assert.deepEqual(validateSpec(s), []);
    const gone = droppedBlocks(BASE, s);
    assert.equal(gone.length, 1);
    assert.match(gone[0], /^block progress: chart\|checkins\|/);
    assert.ok(guardEdit(BASE, s, { request: REQ }).some((x) => x.startsWith('lost block progress')));
  });
  test('a block that only changed, was reworded or moved to another screen is not "gone"', () => {
    const s = clone(BASE);
    screen(s, 'history').blocks[1].title = 'Everything';
    screen(s, 'history').blocks[1].cols = { title: 'day', subtitle: 'habit', value: 'note' };
    const moved = screen(s, 'home').blocks.splice(1, 1)[0]; // "This week" stats go to Progress
    screen(s, 'progress').blocks.push(moved);
    assert.deepEqual(droppedBlocks(BASE, s), []);
  });
  test('an access downgrade is reported: delete -> write -> read', () => {
    const s = clone(BASE);
    s.needs[0].access = 'write';
    delete screen(s, 'history').blocks[1].edit; // keeps the spec valid
    delete screen(s, 'history').blocks[1].rule;
    const p = destructive(BASE, s);
    assert.deepEqual(p, ['access checkins delete->write']);
    s.needs[0].access = 'read';
    assert.deepEqual(destructive(BASE, s), ['access checkins delete->read']);
    // more access is not a loss
    assert.deepEqual(destructive(s, BASE), []);
  });
  test('words that ask for removal skip the lost-something checks, not validity or new lint', () => {
    const s = clone(BASE);
    s.screens = s.screens.filter((x) => x.id !== 'progress');
    s.tabs = s.tabs.filter((t) => t.screen !== 'progress');
    screen(s, 'home').blocks.splice(2, 1); // the "This month" numbers
    assert.ok(guardEdit(BASE, s, { request: 'Make it nicer' }).length > 0);
    assert.deepEqual(guardEdit(BASE, s, { request: 'Remove the progress screen and the monthly numbers' }), []);
    // a new lint problem is still reported
    delete screen(s, 'history').blocks[1].sort;
    assert.ok(guardEdit(BASE, s, { request: 'Remove the progress screen' }).some((x) => x.startsWith('lint:')));
    // and so is an invalid spec
    s.screens[0].blocks.push({ type: 'map', slot: 'checkins' });
    assert.match(guardEdit(BASE, s, { request: 'Remove the progress screen' })[0], /^invalid:/);
  });
  test('allow names removals the caller knows were requested (used by the eval)', () => {
    const s = clone(BASE);
    s.screens = s.screens.filter((x) => x.id !== 'progress');
    s.tabs = s.tabs.filter((t) => t.screen !== 'progress');
    assert.deepEqual(destructive(BASE, s, { screens: ['progress'] }).filter((x) => x.startsWith('screen')), []);
  });
});

describe('the removal-word check', () => {
  test('matches remove, delete, drop, rename, replace, get rid of, without (any case, any ending)', () => {
    for (const t of ['Remove the chart', 'please DELETE notes', 'drop the note column', 'Rename Habit to Task', 'replace the list with a chart', 'get rid of the streak', 'Getting rid of it', 'a log without notes', 'removing history']) assert.ok(asksToRemove(t), t);
  });
  test('does not match ordinary edits', () => {
    for (const t of ['Make it dark', 'Add a mood field', 'show 100 rows', 'Sort by newest', '', null]) assert.ok(!asksToRemove(t), String(t));
  });
});

describe('refsOf', () => {
  test('collects every slot.column the blocks use', () => {
    const r = refsOf(BASE);
    for (const x of ['checkins.day', 'checkins.habit', 'checkins.note']) assert.ok(r.has(x), x);
  });
});

describe('needsFallback (the free-edit decision)', () => {
  const good = () => { const s = clone(BASE); screen(s, 'history').blocks[1].limit = 100; return s; };
  test('a good spec: no fallback', () => assert.deepEqual(needsFallback({ spec: good() }, BASE, REQ), []));
  test('a parse error, an invalid spec or a loss: fallback', () => {
    assert.equal(needsFallback({ spec: null, error: 'The JSON did not parse: x' }, BASE, REQ).length, 1);
    assert.ok(needsFallback({ spec: { name: 'x' } }, BASE, REQ).length > 0);
    const s = good(); s.screens = s.screens.filter((x) => x.id !== 'progress'); s.tabs = s.tabs.filter((t) => t.screen !== 'progress');
    assert.ok(needsFallback({ spec: s }, BASE, REQ).length > 0);
    assert.deepEqual(needsFallback({ spec: s }, BASE, 'Delete the progress screen'), []);
  });
  test('an answer with no spec and no error (a question) keeps the cheap answer', () => assert.deepEqual(needsFallback({ spec: null, reply: 'It tracks habits.' }, BASE, 'What is this?'), []));
});
