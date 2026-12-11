// validateSpec: the safety gate between a spec (catalog, agent or file) and the renderer.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateSpec, KINDS, AGGS, BLOCK_TYPES, BUTTON_STYLES, MAX_SCREENS, MAX_BLOCKS_PER_SCREEN, accessLabel, screensOf, homeScreenId, screenById, allBlocks, blockAt, scopeOf, rowSlotsOf, kindsFit } from '../../js/spec.js';
import { CATALOG } from '../../js/seed.js';
import { SCRIPTED_NEW } from '../../js/agent.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const base = () => ({
  name: 'Trips',
  needs: [{ slot: 'trips', access: 'write', columns: [
    { key: 'date', kind: 'date' }, { key: 'miles', kind: 'number' }, { key: 'purpose', kind: 'text' }] }],
  blocks: [{ type: 'note', text: 'hi' }],
});
const withBlock = (b, mut) => { const s = base(); s.blocks = [b]; if (mut) mut(s); return s; };
const errsFor = (b, mut) => validateSpec(withBlock(b, mut));

describe('valid specs', () => {
  for (const item of CATALOG.filter((c) => c.spec)) {
    test(`catalog spec "${item.spec.name}" is valid`, () => assert.deepEqual(validateSpec(item.spec), []));
  }
  for (const s of SCRIPTED_NEW) {
    test(`scripted spec "${s.spec.name}" is valid`, () => assert.deepEqual(validateSpec(s.spec), []));
  }
  test('every block type in a minimal valid form', () => {
    const blocks = [
      { type: 'form', slot: 'trips', fields: [{ col: 'miles' }, { col: 'purpose', options: ['Work', 'Home'] }] },
      { type: 'stats', slot: 'trips', items: [{ agg: 'sum', col: 'miles' }, { agg: 'count' }] },
      { type: 'chart', slot: 'trips', kind: 'line', x: 'date', y: 'miles' },
      { type: 'chart', slot: 'trips', kind: 'bar', x: 'purpose', y: 'miles', groupBy: 'value', agg: 'avg' },
      { type: 'chart', slot: 'trips', kind: 'bar', x: 'date', y: 'miles', groupBy: 'month', agg: 'sum' },
      { type: 'list', slot: 'trips', cols: { title: 'purpose', value: 'miles' }, sort: { col: 'date', dir: 'desc' }, filter: { col: 'purpose', value: 'Work' }, limit: 5 },
      { type: 'note', text: 'Plain note' },
    ];
    const s = base(); s.blocks = blocks;
    assert.deepEqual(validateSpec(s), []);
  });
  test('vocabulary constants', () => {
    assert.deepEqual(KINDS, ['date', 'datetime', 'number', 'text', 'ref', 'boolean', 'choice', 'duration', 'tags', 'longtext', 'time', 'weekday']); // tags and longtext: Toolkit v2 (0.14.0); time and weekday: 0.15.0
    assert.deepEqual(AGGS, ['avg', 'max', 'min', 'sum', 'count']);
    assert.deepEqual(BLOCK_TYPES, ['form', 'stats', 'chart', 'list', 'note', 'button', 'filter']);
    assert.deepEqual(BUTTON_STYLES, ['primary', 'secondary', 'link']);
    assert.equal(accessLabel('write'), 'Read & write');
    assert.equal(accessLabel('read'), 'Read only');
  });
});

describe('invalid top level', () => {
  for (const [label, spec] of [['null', null], ['array', []], ['string', 'spec'], ['number', 3]]) {
    test(`rejects ${label}`, () => assert.deepEqual(validateSpec(spec), ['Spec must be a JSON object.']));
  }
  test('missing name, needs and blocks', () => {
    const e = validateSpec({});
    assert.ok(e.some((x) => /name is required/.test(x)));
    assert.ok(e.some((x) => /needs must be a list/.test(x)));
    assert.ok(e.some((x) => /blocks must list/.test(x)));
  });
  test('empty blocks are rejected; empty needs are allowed (a spec that stores nothing)', () => {
    const s = base(); s.needs = []; s.blocks = [];
    const e = validateSpec(s);
    assert.ok(e.some((x) => /blocks must list/.test(x)));
    assert.ok(!e.some((x) => /needs/.test(x)), e.join(' | '));
  });
  test('a calculator-only spec with no needs is valid', () => {
    const s = { name: 'Tip', icon: '💵', description: 'Tip and split.', minVersion: '0.5.1', needs: [],
      blocks: [{ type: 'calculator', inputs: [{ key: 'bill', label: 'Bill', kind: 'currency', default: 80 }, { key: 'people', label: 'People', kind: 'whole', default: 4 }],
        outputs: [{ label: 'Each', expr: 'bill * 1.18 / people', format: 'currency', big: true }] }] };
    assert.deepEqual(validateSpec(s), []);
  });
});

describe('invalid needs', () => {
  const needErr = (mut, re) => { const s = base(); mut(s); const e = validateSpec(s); assert.ok(e.some((x) => re.test(x)), `expected ${re} in ${JSON.stringify(e)}`); };
  test('slot must be an identifier', () => needErr((s) => { s.needs[0].slot = 'bad slot'; }, /slot name/));
  test('SQL-ish slot is rejected', () => needErr((s) => { s.needs[0].slot = 'x"; DROP TABLE games; --'; }, /slot name/));
  test('duplicate slot', () => needErr((s) => { s.needs.push(clone(s.needs[0])); }, /Duplicate slot/));
  test('access must be read or write', () => needErr((s) => { s.needs[0].access = 'admin'; }, /access must be/));
  test('columns required', () => needErr((s) => { s.needs[0].columns = []; }, /columns are required/));
  test('column key must be an identifier', () => needErr((s) => { s.needs[0].columns[0].key = '1date'; }, /each column needs a key/));
  test('"id" is reserved', () => needErr((s) => { s.needs[0].columns[0].key = 'ID'; }, /reserved/));
  test('unknown kind', () => needErr((s) => { s.needs[0].columns[0].kind = 'blob'; }, /kind must be/));
});

describe('unknown and invalid blocks', () => {
  test('unknown block type is rejected', () => assert.match(errsFor({ type: 'map', slot: 'trips' })[0], /type must be one of form, stats, chart, list, note/));
  test('missing block type is rejected', () => assert.match(errsFor({ slot: 'trips' })[0], /type must be one of/));
  test('null block is rejected', () => assert.match(errsFor(null)[0], /type must be one of/));
  test('unknown slot', () => assert.match(errsFor({ type: 'stats', slot: 'nope', items: [{ agg: 'count' }] })[0], /unknown slot "nope"/));
  test('note needs text', () => assert.match(errsFor({ type: 'note', text: '  ' })[0], /note needs text/));
  test('form needs write access', () => assert.ok(errsFor({ type: 'form', slot: 'trips', fields: [{ col: 'miles' }] }, (s) => { s.needs[0].access = 'read'; }).some((e) => /needs write access/.test(e))));
  test('form needs fields', () => assert.match(errsFor({ type: 'form', slot: 'trips', fields: [] })[0], /form needs fields/));
  test('form field must be a declared column', () => assert.match(errsFor({ type: 'form', slot: 'trips', fields: [{ col: 'speed' }] })[0], /not a column/));
  test('form options must be a list', () => assert.match(errsFor({ type: 'form', slot: 'trips', fields: [{ col: 'purpose', options: 'Work' }] })[0], /options must be a list/));
  test('stats needs items', () => assert.match(errsFor({ type: 'stats', slot: 'trips', items: [] })[0], /stats needs items/));
  test('stats agg allow-list', () => assert.match(errsFor({ type: 'stats', slot: 'trips', items: [{ agg: 'median', col: 'miles' }] })[0], /agg must be one of/));
  test('stats column must be a number', () => assert.match(errsFor({ type: 'stats', slot: 'trips', items: [{ agg: 'sum', col: 'purpose' }] })[0], /must be number/));
  test('chart kind', () => assert.ok(errsFor({ type: 'chart', slot: 'trips', kind: 'pie', x: 'date', y: 'miles' }).some((e) => /line or bar/.test(e))));
  test('grouped chart needs agg', () => assert.ok(errsFor({ type: 'chart', slot: 'trips', kind: 'bar', x: 'purpose', y: 'miles', groupBy: 'value' }).some((e) => /needs agg/.test(e))));
  test('month grouping needs a date x', () => assert.ok(errsFor({ type: 'chart', slot: 'trips', kind: 'bar', x: 'purpose', y: 'miles', groupBy: 'month', agg: 'sum' }).some((e) => /needs a date x/.test(e))));
  test('text x needs groupBy value', () => assert.ok(errsFor({ type: 'chart', slot: 'trips', kind: 'bar', x: 'purpose', y: 'miles' }).some((e) => /needs groupBy "value"/.test(e))));
  test('bad groupBy', () => assert.ok(errsFor({ type: 'chart', slot: 'trips', kind: 'bar', x: 'date', y: 'miles', groupBy: 'week', agg: 'sum' }).some((e) => /groupBy must be/.test(e))));
  test('list needs cols', () => assert.match(errsFor({ type: 'list', slot: 'trips' })[0], /list needs cols/));
  test('list needs title or value', () => assert.match(errsFor({ type: 'list', slot: 'trips', cols: { subtitle: 'date' } })[0], /title or value/));
  test('list sort dir', () => assert.ok(errsFor({ type: 'list', slot: 'trips', cols: { title: 'purpose' }, sort: { col: 'date', dir: 'up' } }).some((e) => /asc or desc/.test(e))));
  test('list limit range', () => {
    for (const limit of [0, 201, 2.5, '5']) assert.ok(errsFor({ type: 'list', slot: 'trips', cols: { title: 'purpose' }, limit }).some((e) => /limit must be 1-200/.test(e)), `limit ${limit}`);
  });
  test('list filter column must exist', () => assert.ok(errsFor({ type: 'list', slot: 'trips', cols: { title: 'purpose' }, filter: { col: 'nope', value: 1 } }).some((e) => /filter column/.test(e))));
});

describe('gaps from the codebase audit (fixed)', () => {
  test('ungrouped count chart with no y is rejected (the renderer needs y)', () => {
    const e = errsFor({ type: 'chart', slot: 'trips', kind: 'line', x: 'date', agg: 'count' });
    assert.deepEqual(e, ['Block 1: chart needs a y number column.']);
  });
  test('grouped count chart with no y is still valid', () => {
    assert.deepEqual(errsFor({ type: 'chart', slot: 'trips', kind: 'bar', x: 'purpose', groupBy: 'value', agg: 'count' }), []);
  });
  test('duplicate column keys are rejected', () => {
    const s = base(); s.needs[0].columns.push({ key: 'miles', kind: 'number' });
    assert.deepEqual(validateSpec(s), ['Slot "trips": duplicate column "miles".']);
  });
  test('column keys differing only by case are rejected', () => {
    const s = base(); s.needs[0].columns.push({ key: 'Miles', kind: 'number' });
    assert.deepEqual(validateSpec(s), ['Slot "trips": duplicate column "Miles".']);
  });
});

describe('screens (v2)', () => {
  const v2 = () => ({
    name: 'Trips',
    needs: base().needs,
    screens: [
      { id: 'home', title: 'Trips', blocks: [
        { type: 'stats', slot: 'trips', items: [{ agg: 'sum', col: 'miles' }] },
        { type: 'button', label: 'Log a trip', to: 'log', style: 'primary' },
        { type: 'button', label: 'History', to: 'history', style: 'link' }] },
      { id: 'log', title: 'Log a trip', blocks: [{ type: 'form', slot: 'trips', fields: [{ col: 'miles' }], then: 'back' }] },
      { id: 'history', title: 'History', blocks: [{ type: 'list', slot: 'trips', cols: { title: 'purpose', value: 'miles' } }] },
    ],
  });
  const has = (spec, re) => { const e = validateSpec(spec); assert.ok(e.some((x) => re.test(x)), `expected ${re} in ${JSON.stringify(e)}`); };

  test('a valid 3-screen spec passes', () => assert.deepEqual(validateSpec(v2()), []));
  test('both blocks and screens is an error', () => { const s = v2(); s.blocks = [{ type: 'note', text: 'x' }]; has(s, /either blocks or screens/); });
  test('neither blocks nor screens is an error', () => { const s = v2(); delete s.screens; has(s, /blocks must list/); });
  test('duplicate screen id', () => { const s = v2(); s.screens[2].id = 'log'; has(s, /Duplicate screen id "log"/); });
  test('screen id "back" is reserved', () => { const s = v2(); s.screens[1].id = 'back'; has(s, /"back" is reserved/); });
  test('invalid screen id', () => { const s = v2(); s.screens[1].id = 'a b'; has(s, /needs an id/); });
  test('unreachable screen', () => {
    const s = v2(); s.screens[0].blocks.pop();
    assert.ok(validateSpec(s).includes('Screen "history" can\'t be reached: add a button or form "then" that goes to it.'));
  });
  test('button to an unknown screen', () => { const s = v2(); s.screens[0].blocks[1].to = 'nope'; has(s, /unknown screen "nope"/); });
  test('form then to an unknown screen', () => { const s = v2(); s.screens[1].blocks[0].then = 'nope'; has(s, /unknown screen "nope"/); });
  test('form then to a screen id makes it reachable', () => {
    const s = v2(); s.screens[0].blocks.pop(); s.screens[1].blocks[0].then = 'history';
    assert.deepEqual(validateSpec(s), []);
  });
  test('too many screens', () => {
    const s = v2(); s.screens = Array.from({ length: MAX_SCREENS + 1 }, (_, i) => ({ id: `s${i}`, title: 'T', blocks: [{ type: 'note', text: 'x' }] }));
    has(s, /At most 8 screens/);
  });
  test('empty screen, missing title, too many blocks', () => {
    let s = v2(); s.screens[2].blocks = []; has(s, /Screen "history": blocks must list/);
    s = v2(); s.screens[2].title = ' '; has(s, /Screen "history": title is required/);
    s = v2(); s.screens[2].blocks = Array.from({ length: MAX_BLOCKS_PER_SCREEN + 1 }, () => ({ type: 'note', text: 'x' })); has(s, /at most 8 blocks/);
  });
  test('per-block errors name the screen', () => {
    const s = v2(); s.screens[1].blocks[0].fields = [{ col: 'nope' }];
    has(s, /^Screen "log", block 1: field "nope"/);
  });
  test('button needs a label and a valid style', () => {
    const s = v2(); s.screens[0].blocks[1].label = ''; s.screens[0].blocks[1].style = 'huge';
    has(s, /button needs a label/); has(s, /button style must be/);
  });
  test('v1 button with to:"back" is valid; other targets are rejected', () => {
    const s = base(); s.blocks = [{ type: 'button', label: 'Back', to: 'back' }];
    assert.deepEqual(validateSpec(s), []);
    s.blocks[0].to = 'log'; has(s, /^Block 1: button "to" must be "back"/);
  });
  test('v1 form then other than back is rejected', () => {
    const s = base(); s.blocks = [{ type: 'form', slot: 'trips', fields: [{ col: 'miles' }], then: 'back' }];
    assert.deepEqual(validateSpec(s), []);
    s.blocks[0].then = 'x'; has(s, /form "then"/);
  });
});

describe('screen helpers', () => {
  const spec = { name: 'x', screens: [
    { id: 'home', title: 'H', blocks: [{ type: 'note', text: 'a' }, { type: 'note', text: 'b' }] },
    { id: 'log', title: 'L', blocks: [{ type: 'note', text: 'c' }] }] };
  test('screensOf / homeScreenId / screenById', () => {
    assert.equal(homeScreenId(spec), 'home');
    assert.equal(screenById(spec, 'log').title, 'L');
    assert.equal(screenById(spec, 'nope'), null);
    const v1 = { name: 'N', blocks: [{ type: 'note', text: 'a' }] };
    assert.deepEqual(screensOf(v1), [{ id: 'home', title: 'N', blocks: v1.blocks }]);
  });
  test('allBlocks lists every block with its ref', () => {
    assert.deepEqual(allBlocks(spec).map((x) => [x.screen, x.index, x.ref, x.block.text]), [['home', 0, 'home.0', 'a'], ['home', 1, 'home.1', 'b'], ['log', 0, 'log.0', 'c']]);
  });
  test('blockAt resolves refs and returns null for bad ones', () => {
    assert.equal(blockAt(spec, 'log.0').text, 'c');
    assert.equal(blockAt({ name: 'x', blocks: spec.screens[0].blocks }, 'home.1').text, 'b');
    for (const bad of ['log.1', 'nope.0', 'log', '0', 'log.x', 'log.-1', '', null, undefined, 'log.0.0']) assert.equal(blockAt(spec, bad), null, String(bad));
  });
});

describe('slice 2: datetime, refs, flows, scope, open', () => {
  const workout = () => ({
    name: 'Workout',
    needs: [
      { slot: 'sessions', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
        columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
      { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'exercise', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'weight', kind: 'number' }] },
    ],
    screens: [
      { id: 'home', title: 'Workout', blocks: [
        { type: 'button', label: 'Start workout', action: 'start', slot: 'sessions' },
        { type: 'list', slot: 'sessions', cols: { title: 'started_at', value: 'notes' }, open: 'session_detail' }] },
      { id: 'active', title: 'Workout', blocks: [
        { type: 'form', slot: 'sets', scope: 'open', fields: [{ col: 'exercise' }, { col: 'reps' }, { col: 'weight' }] },
        { type: 'list', slot: 'sets', scope: 'open', cols: { title: 'exercise', value: 'reps' } },
        { type: 'button', label: 'Finish workout', action: 'finish', slot: 'sessions' }] },
      { id: 'session_detail', title: 'Session', blocks: [
        { type: 'stats', slot: 'sets', scope: 'row', items: [{ agg: 'count' }, { agg: 'sum', col: 'reps' }] },
        { type: 'list', slot: 'sets', scope: 'row', cols: { title: 'exercise', value: 'reps' } }] },
    ],
  });
  const has = (spec, re) => { const e = validateSpec(spec); assert.ok(e.some((x) => re.test(x)), `expected ${re} in ${JSON.stringify(e)}`); };
  const ok = (spec) => assert.deepEqual(validateSpec(spec), []);

  test('the workout spec is valid (flow screen and list.open target count as reachable)', () => ok(workout()));
  test('datetime is allowed for chart x, groupBy month, list sort and form fields', () => {
    const s = base();
    s.needs[0].columns.push({ key: 'at', kind: 'datetime' });
    s.blocks = [
      { type: 'chart', slot: 'trips', kind: 'line', x: 'at', y: 'miles' },
      { type: 'chart', slot: 'trips', kind: 'bar', x: 'at', y: 'miles', groupBy: 'month', agg: 'sum' },
      { type: 'list', slot: 'trips', cols: { title: 'purpose', subtitle: 'at' }, sort: { col: 'at', dir: 'desc' } },
      { type: 'form', slot: 'trips', fields: [{ col: 'at' }, { col: 'miles' }] }];
    ok(s);
  });
  test('refs: valid in a v1 spec too; `to` must be another existing slot', () => {
    const s = base();
    s.needs.push({ slot: 'parents', access: 'read', columns: [{ key: 'n', kind: 'text' }] });
    s.needs[0].columns.push({ key: 'parent', kind: 'ref', to: 'parents' });
    ok(s);
    s.needs[0].columns[3].to = 'nope'; has(s, /ref "to" must name another slot/);
    s.needs[0].columns[3].to = 'trips'; has(s, /can't point to its own slot/);
    delete s.needs[0].columns[3].to; has(s, /ref "to" must name another slot/);
  });
  test('a form field naming a ref column is an error', () => {
    const s = workout(); s.screens[1].blocks[0].fields.push({ col: 'session' });
    has(s, /field "session" is a ref column/);
  });
  test('flow: start and end must be datetime columns of the slot', () => {
    let s = workout(); s.needs[0].flow.start = 'notes'; has(s, /flow\.start "notes" must be a datetime column/);
    s = workout(); s.needs[0].flow.end = 'nope'; has(s, /flow\.end "nope" is not a column/);
    s = workout(); s.needs[0].flow.end = 'started_at'; has(s, /different columns/);
  });
  test('flow: screen must exist; flow needs screens', () => {
    let s = workout(); s.needs[0].flow.screen = 'nope'; has(s, /flow\.screen goes to unknown screen "nope"/);
    s = workout(); s.needs[0].flow.screen = undefined; has(s, /flow\.screen goes to unknown screen/);
    s = base(); s.needs[0].columns.push({ key: 'a', kind: 'datetime' }, { key: 'b', kind: 'datetime' }); s.needs[0].flow = { start: 'a', end: 'b', screen: 'active' };
    has(s, /flow\.screen goes to unknown screen/);
  });
  test('flow must be an object', () => { const s = workout(); s.needs[0].flow = 'yes'; has(s, /flow must be an object/); });
  test('button actions: need a flow slot with write access, either to or action', () => {
    let s = workout(); s.screens[0].blocks[0].slot = 'sets'; has(s, /slot "sets" has no flow to start/);
    s = workout(); s.screens[0].blocks[0].slot = 'nope'; has(s, /unknown/);
    s = workout(); s.screens[0].blocks[0].action = 'pause'; has(s, /action must be one of start, finish/);
    s = workout(); s.needs[0].access = 'read'; s.screens[1].blocks[0].scope = undefined; has(s, /action needs write access on slot "sessions"/);
    s = workout(); s.screens[0].blocks[0].to = 'active'; has(s, /either "to" or "action", not both/);
    s = workout(); s.screens[0].blocks[0].label = ''; has(s, /button needs a label/);
  });
  test('scope: only on form, list and stats', () => {
    let s = workout(); s.screens[1].blocks[2].scope = 'open'; has(s, /scope only applies to form, list or stats/);
    s = base(); s.blocks = [{ type: 'chart', slot: 'trips', kind: 'line', x: 'date', y: 'miles', scope: 'open' }]; has(s, /scope only applies/);
    s = base(); s.blocks = [{ type: 'note', text: 'x', scope: 'row' }]; has(s, /scope only applies/);
  });
  test('scope: value must be open or row', () => { const s = workout(); s.screens[1].blocks[1].scope = 'all'; has(s, /scope must be open or row/); });
  test('scope open: needs a ref column pointing at a slot with a flow', () => {
    let s = workout(); s.screens[1].blocks[1].slot = 'sessions'; has(s, /scope "open" needs a ref column in slot "sessions"/);
    s = workout(); delete s.needs[0].flow; s.screens[0].blocks.shift(); s.screens[1].blocks.pop(); has(s, /scope "open" needs a ref column in slot "sets"/);
    s = workout(); s.needs[1].columns[0].to = 'sets'; has(s, /own slot/);
  });
  test('scope row: needs a screen opened by a list, and the slot or a ref to the list slot', () => {
    let s = workout(); s.screens[2].blocks[0].slot = 'sessions'; s.screens[2].blocks[0].items = [{ agg: 'count' }]; ok(s); // same slot as the opening list
    s = workout(); s.screens[1].blocks[1].scope = 'row'; has(s, /^Screen "active", block 2: scope "row" needs a screen opened by a list/);
    s = workout(); s.screens[0].blocks[1].open = undefined; s.screens[0].blocks[1].open = null; s.screens.push({ id: 'x', title: 'x', blocks: [{ type: 'note', text: 'x' }] }); s.screens[0].blocks.push({ type: 'button', label: 'd', to: 'session_detail' });
    has(s, /scope "row" needs a screen opened by a list/);
    s = workout(); s.screens[2].blocks.push({ type: 'form', slot: 'sessions', scope: 'row', fields: [{ col: 'notes' }] }); has(s, /scope "row" needs a screen opened by a list/); // a same-slot form has nothing to fill
    s = workout(); s.screens[2].blocks.push({ type: 'form', slot: 'sets', scope: 'row', fields: [{ col: 'exercise' }, { col: 'reps' }] }); ok(s); // child form fills the ref
  });
  test('list open: v2 only, must name an existing screen, only on lists, counts as reachable', () => {
    let s = workout(); s.screens[0].blocks[1].open = 'nope'; has(s, /list "open" goes to unknown screen "nope"/);
    s = base(); s.blocks = [{ type: 'list', slot: 'trips', cols: { title: 'purpose' }, open: 'x' }]; has(s, /list "open" needs screens/);
    s = workout(); s.screens[0].blocks[0].open = 'active'; has(s, /open only applies to a list/);
    s = workout(); s.screens[0].blocks.pop(); has(s, /Screen "session_detail" can't be reached/);
  });
  test('v1 column kinds message lists the new kinds', () => {
    const s = base(); s.needs[0].columns[0].kind = 'blob'; has(s, /kind must be date, datetime, number, text, boolean, choice, duration or ref/);
  });
  test('scopeOf / rowSlotsOf', () => {
    const s = workout();
    assert.deepEqual(rowSlotsOf(s, 'session_detail'), ['sessions']);
    assert.deepEqual(scopeOf(s, s.screens[1].blocks[0], 'active'), { mode: 'open', ref: 'session', parent: 'sessions' });
    assert.deepEqual(scopeOf(s, s.screens[2].blocks[0], 'session_detail'), { mode: 'row', ref: 'session', parent: 'sessions' });
    assert.equal(scopeOf(s, s.screens[0].blocks[1], 'home'), null);
    assert.equal(kindsFit('ref', 'number'), true);
    assert.equal(kindsFit('number', 'ref'), false);
  });
});
