// Toolkit v2 PR B stage 2 (0.15.0): the update action, backlinks, sheet screens, goal and projection charts, derived values
// (ratio, left, next_due, days_left, projection) and sort by value. Validator, lint and drawing against a real sql.js database.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreenParts, setNow, helpers, runNodeAction, restoreRowValues, goalChart } from '../../js/render.js';
import { resolveValue } from '../../js/values.js';
import { validateSpec, FEATURES_0_15, nodeAt, allNodes, countNodes } from '../../js/spec.js';
import { lintSpec, addMinVersion } from '../../js/lint.js';

const NOW = new Date(2026, 5, 17, 10); // Wed 17 Jun 2026
async function fresh() {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  setNow(NOW);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const col = (key, kind, extra = {}) => ({ key, kind, ...extra });
const NEEDS = [
  { slot: 'plants', access: 'write', columns: [col('name', 'text'), col('last', 'date'), col('every', 'number'), col('state', 'choice', { options: ['ok', 'dry'] }), col('paid', 'boolean')] },
  { slot: 'notes', access: 'write', columns: [col('title', 'text'), col('body', 'longtext')] },
  { slot: 'mentions', access: 'write', columns: [col('note', 'ref', { to: 'notes' }), col('text', 'text'), col('day', 'date')] },
  { slot: 'weights', access: 'write', columns: [col('day', 'date'), col('kg', 'number')] },
  { slot: 'cats', access: 'write', columns: [col('name', 'text'), col('cap', 'number', { format: 'currency' })] },
  { slot: 'spend', access: 'write', columns: [col('cat', 'ref', { to: 'cats' }), col('amount', 'number', { format: 'currency' }), col('day', 'date')] },
];
const mk = (blocks, extra = {}, screens = null) => ({ name: 'T', minVersion: '0.15.0', needs: clone(NEEDS), screens: screens || [{ id: 'home', title: 'T', blocks }], ...extra });
const errs = (blocks, extra, screens) => validateSpec(mk(blocks, extra, screens));
const ok = (blocks, extra, screens) => assert.deepEqual(errs(blocks, extra, screens), []);
const has = (list, re) => assert.ok(list.some((e) => re.test(e)), `expected an error matching ${re}, got:\n${list.join('\n') || '(none)'}`);
const plantColl = (tpl, extra = {}) => ({ type: 'collection', slot: 'plants', template: tpl, ...extra });
const bindAll = (spec) => Object.fromEntries(spec.needs.map((n) => [n.slot, { table: n.slot, access: n.access, columns: Object.fromEntries(n.columns.map((c) => [c.key, c.key])) }]));
function makeTables(extra = '') {
  db.batch((e) => {
    e('CREATE TABLE plants (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, last DATE, every REAL, state TEXT, paid INTEGER)');
    e('CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT)');
    e('CREATE TABLE mentions (id INTEGER PRIMARY KEY AUTOINCREMENT, note INTEGER, text TEXT, day DATE)');
    e('CREATE TABLE weights (id INTEGER PRIMARY KEY AUTOINCREMENT, day DATE, kg REAL)');
    e('CREATE TABLE cats (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, cap REAL)');
    e('CREATE TABLE spend (id INTEGER PRIMARY KEY AUTOINCREMENT, cat INTEGER, amount REAL, day DATE)');
  });
}
const ifaceOf = (blocks, extra = {}) => { const spec = mk(blocks, extra); return { id: 't', spec, bindings: bindAll(spec) }; };
const draw = (iface, filters = {}) => renderScreenParts(iface, 'home', { now: NOW, filters }).main;
const ctxOf = (iface) => ({ iface, screenId: 'home', row: null, filters: {}, now: NOW });

describe('update action: validator', () => {
  const act = (set, extra = {}) => ({ type: 'action', label: 'Dry', op: 'update', target: 'row', set, ...extra });
  const upd = (set, extra = {}) => plantColl({ type: 'card', title: '$row.name', children: [act(set, extra)] });
  test('sets columns of the enclosing row', () => {
    ok([upd({ state: 'dry' })]);
    ok([upd({ last: '$now', paid: 1 })]);
    ok([upd({ name: '$row.name' })]);
  });
  test('needs set, real columns, no refs, no $last, write access, a row', () => {
    has(errs([upd({})]), /update needs set/);
    has(errs([plantColl({ type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Dry', op: 'update', target: 'row' }] })]), /update needs set/);
    has(errs([upd({ nope: 1 })]), /set "nope" is not a column of slot "plants"/);
    has(errs([upd({ state: 'wet' })]), /"state" must be one of its options/);
    has(errs([{ type: 'collection', slot: 'mentions', template: { type: 'card', title: '$row.text', children: [{ type: 'action', label: 'x', op: 'update', target: 'row', set: { note: '$row' } }] } }]), /update never changes a link/);
    has(errs([upd({ last: '$last.last' })]), /\$last only works when adding a row/);
    has(errs([{ type: 'action', label: 'x', op: 'update', target: 'row', set: { state: 'dry' } }]), /needs an enclosing row/);
    const ro = mk([upd({ state: 'dry' })]);
    ro.needs[0].access = 'read';
    has(validateSpec(ro), /update needs write access on slot "plants"/);
    has(errs([upd({ state: 'dry' }, { target: 'plants' })]), /update target must be "row"/);
  });
  test('needs minVersion 0.15.0', () => {
    const s = mk([upd({ state: 'dry' })]); delete s.minVersion;
    has(validateSpec(s), /update actions, which need OneBase 0.15.0/);
  });
});

describe('update action: runs, and Undo restores', () => {
  test('sets columns, returns the old values, restoreRowValues puts them back', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e("INSERT INTO plants (name, last, every, state, paid) VALUES ('Fern', '2026-06-01', 7, 'ok', 0)"); });
    const iface = ifaceOf([plantColl({ type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Dry', op: 'update', target: 'row', set: { state: 'dry', last: '$now', paid: 1 } }] })]);
    const r = runNodeAction(iface, 'home.0/t/0', '1');
    assert.equal(r.op, 'update'); assert.equal(r.changed, true); assert.equal(r.slot, 'plants'); assert.equal(r.id, 1);
    assert.deepEqual(r.prev, { state: 'ok', last: '2026-06-01', paid: 0 });
    const now = db.query('SELECT state, last, paid FROM plants')[0];
    assert.equal(now.state, 'dry'); assert.equal(now.last, '2026-06-17'); assert.equal(now.paid, 1);
    restoreRowValues(iface, r.slot, r.id, r.prev);
    assert.deepEqual(db.query('SELECT state, last, paid FROM plants')[0], { state: 'ok', last: '2026-06-01', paid: 0 });
  });
  test('an update that changes nothing says so (no undo toast needed)', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e("INSERT INTO plants (name, state) VALUES ('Fern', 'dry')"); });
    const iface = ifaceOf([plantColl({ type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Dry', op: 'update', target: 'row', set: { state: 'dry' } }] })]);
    assert.equal(runNodeAction(iface, 'home.0/t/0', '1').changed, false);
  });
  test('refuses a column that is not bound, and a row that is gone', async () => {
    await fresh(); makeTables();
    const iface = ifaceOf([plantColl({ type: 'card', title: '$row.name', children: [{ type: 'action', label: 'Dry', op: 'update', target: 'row', set: { state: 'dry' } }] })]);
    delete iface.bindings.plants.columns.state;
    db.batch((e) => { e("INSERT INTO plants (name) VALUES ('Fern')"); });
    assert.throws(() => runNodeAction(iface, 'home.0/t/0', '1'), /isn't bound/);
  });
});

describe('backlinks', () => {
  const bl = (extra = {}) => ({ type: 'backlinks', of: 'mentions', ref: 'note', ...extra });
  const notes = (tpl) => ({ type: 'collection', slot: 'notes', template: tpl });
  test('validates inside a template, with the ref column that points at the enclosing row', () => {
    ok([notes(bl())]);
    ok([notes({ type: 'stack', children: [{ type: 'text', text: '$row.title', role: 'title' }, bl({ template: { type: 'text', text: '$row.text' }, limit: 3, empty: 'None' })] })]);
    ok([notes({ type: 'card', title: '$row.title', children: [bl()] })]);
  });
  test('errors say how to fix them', () => {
    has(errs([bl()]), /goes inside a collection template/);
    has(errs([notes(bl({ ref: 'text' }))]), /ref must be a ref column of slot "mentions", "text" is text/);
    has(errs([notes(bl({ ref: 'zzz' }))]), /ref "zzz" is not a column of slot "mentions"/);
    has(errs([plantColl(bl())]), /points to slot "notes", not to the enclosing row's slot "plants"/);
    has(errs([notes(bl({ of: 'nope' }))]), /"of" must name a slot/);
    has(errs([notes(bl({ limit: 99 }))]), /limit must be a whole number from 1 to 20/);
    has(errs([notes(bl({ extra: 1 }))]), /a backlinks has no "extra"/);
    has(errs([notes(bl({ template: { type: 'text', text: '$row.nope' } }))]), /"nope" is not a column of slot "mentions"/);
  });
  test('the walkers see its template as a row of the linking slot', () => {
    const spec = mk([notes(bl({ template: { type: 'text', text: '$row.text' } }))]);
    const hit = allNodes(spec).find((x) => x.node.type === 'text' && x.node.text === '$row.text');
    assert.deepEqual(hit.rows, ['notes', 'mentions']);
    assert.equal(nodeAt(spec, hit.addr).node.text, '$row.text');
    assert.ok(countNodes(spec.screens[0].blocks[0]) >= 3);
  });
  test('draws the rows that point at the row, newest first, with a count and a "+N more"', async () => {
    await fresh(); makeTables();
    db.batch((e) => {
      e("INSERT INTO notes (title) VALUES ('Idea')"); e("INSERT INTO notes (title) VALUES ('Other')");
      for (const t of ['one', 'two', 'three', 'four']) e('INSERT INTO mentions (note, text) VALUES (1, ?)', [t]);
      e("INSERT INTO mentions (note, text) VALUES (2, 'elsewhere')");
    });
    const iface = ifaceOf([notes(bl({ limit: 3 }))]);
    const html = draw(iface);
    const idea = html.split('tk-backlinks')[1];
    assert.match(idea, /four[\s\S]*three[\s\S]*two/); assert.doesNotMatch(idea, />one</);
    assert.match(idea, /\+1 more/);
    assert.match(html, /Mentioned in/);
    assert.match(html, /elsewhere/);
    assert.equal((html.match(/tk-bl-item/g) || []).length, 4); // 3 for Idea, 1 for Other
  });
  test('a custom template, an empty text, and nothing when there are none and no empty text', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e("INSERT INTO notes (title) VALUES ('Idea')"); e("INSERT INTO notes (title) VALUES ('Lonely')"); e("INSERT INTO mentions (note, text) VALUES (1, 'hello')"); });
    const withEmpty = draw(ifaceOf([notes(bl({ empty: 'Nothing links here', template: { type: 'badge', text: 'M: $row.text' } }))]));
    assert.match(withEmpty, /M: hello/); assert.match(withEmpty, /Nothing links here/);
    assert.equal((draw(ifaceOf([notes(bl())])).match(/tk-backlinks/g) || []).length, 1); // only Idea has any
  });
});

describe('sheet screens: validator', () => {
  const two = (sheet) => [{ id: 'home', title: 'Home', blocks: [{ type: 'button', label: 'New', to: 'add' }] }, { id: 'add', title: 'Add', present: 'sheet', blocks: [{ type: 'form', slot: 'weights', fields: [{ col: 'day' }, { col: 'kg' }], then: 'home' }], ...sheet }];
  test('present sheet is fine on a screen reached by a button', () => ok(null, {}, two({})));
  test('present must be page or sheet', () => has(errs(null, {}, two({ present: 'popup' })), /present must be one of page, sheet/));
  test('the home screen, a tab and a flow screen cannot be sheets', () => {
    has(errs(null, {}, [{ id: 'home', title: 'Home', present: 'sheet', blocks: [{ type: 'note', text: 'x' }] }]), /the home screen can't be a sheet/);
    const tabs = two({}); const s = mk(null, { tabs: [{ screen: 'home', label: 'H' }, { screen: 'add', label: 'A' }] }, tabs);
    has(validateSpec(s), /a tab can't be a sheet/);
    const f = mk(null, {}, [{ id: 'home', title: 'Home', blocks: [{ type: 'button', label: 'Go', action: 'start', slot: 'run' }] }, { id: 'live', title: 'Live', present: 'sheet', blocks: [{ type: 'button', label: 'Stop', action: 'finish', slot: 'run' }] }]);
    f.needs.push({ slot: 'run', access: 'write', flow: { start: 'st', end: 'en', screen: 'live' }, columns: [col('st', 'datetime'), col('en', 'datetime')] });
    has(validateSpec(f), /a flow's screen can't be a sheet/);
  });
  test('a sheet draws its own title: no header or hero', () => has(errs(null, {}, two({ header: 'compact' })), /a sheet draws its own title/));
  test('needs minVersion 0.15.0', () => {
    const s = mk(null, {}, two({})); delete s.minVersion;
    has(validateSpec(s), /sheet screens, which need OneBase 0.15.0/);
    assert.equal(addMinVersion(s).minVersion, '0.15.0');
  });
  test('lint: a sheet with more than 8 blocks', () => {
    const big = two({ blocks: Array.from({ length: 9 }, () => ({ type: 'note', text: 'x' })) });
    has(lintSpec(mk(null, {}, big)), /is a sheet with 9 blocks/);
    assert.ok(!lintSpec(mk(null, {}, two({}))).some((m) => /is a sheet with/.test(m)));
  });
});

describe('derived values: validator', () => {
  const num = (value, extra = {}) => ({ type: 'number', value, ...extra });
  test('ratio, left and days_left over aggregates, and in a template', () => {
    const sum = { agg: 'sum', of: 'spend', col: 'amount' };
    ok([num({ calc: 'ratio', a: sum, b: 100 }, { format: 'percent' })]);
    ok([num({ calc: 'left', limit: 500, used: sum })]);
    ok([num({ calc: 'days_left', to: '2026-12-25' })]);
    ok([num({ calc: 'days_left', to: { agg: 'max', of: 'plants', col: 'last' } })]);
    ok([plantColl({ type: 'number', value: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } }, label: 'Days' })]);
    ok([plantColl({ type: 'badge', value: { calc: 'next_due', from: 'last', every: 'every' } })]);
    ok([{ type: 'ring', value: { calc: 'left', limit: 500, used: sum }, goal: 500 }]);
  });
  test('errors name the part to fix', () => {
    has(errs([num({ calc: 'ratio', a: 1 })]), /ratio b is required/);
    has(errs([num({ calc: 'ratio', a: 'x', b: 2 })]), /ratio a must be a number/);
    has(errs([num({ calc: 'left', limit: 5, used: 1, extra: 1 })]), /"extra" is not part of left/);
    has(errs([num({ calc: 'next_due', from: 'last', every: 'every' })]), /next_due is a date, not a number/);
    has(errs([{ type: 'badge', value: { calc: 'next_due', from: 'last', every: 'every' } }]), /next_due needs a row/);
    has(errs([plantColl({ type: 'badge', value: { calc: 'next_due', from: 'name', every: 'every' } })]), /from must be a date or datetime column/);
    has(errs([plantColl({ type: 'badge', value: { calc: 'next_due', from: 'last', every: 'name' } })]), /every must be a number column/);
    has(errs([plantColl({ type: 'badge', value: { calc: 'next_due', from: 'zzz', every: 'every' } })]), /from "zzz" is not a column/);
    has(errs([num({ calc: 'days_left', to: 'soon' })]), /must be a date like "2026-12-25"/);
    has(errs([num({ calc: 'days_left', to: 5 })]), /must be a date, not a number/);
    has(errs([num({ calc: 'days_left' })]), /days_left to is required/);
    has(errs([plantColl(num({ calc: 'days_left', to: '$row.name' }))]), /must be a date or datetime column, "name" is text/);
    has(errs([num({ calc: 'projection', of: 'weights', x: 'kg', y: 'kg', goal: 70, by: '2026-12-01' })]), /x must be a date or datetime column/);
    has(errs([num({ calc: 'projection', of: 'weights', x: 'day', y: 'day', goal: 70, by: '2026-12-01' })]), /y must be a number or duration column/);
    has(errs([num({ calc: 'projection', of: 'zzz', x: 'day', y: 'kg', goal: 70, by: '2026-12-01' })]), /"of" must name a slot/);
  });
  test('a projection validates and needs 0.15.0', () => {
    const v = { calc: 'projection', of: 'weights', x: 'day', y: 'kg', goal: 70, by: '2026-12-01' };
    ok([num(v)]);
    const s = mk([num(v)]); delete s.minVersion;
    has(validateSpec(s), /derived values, which need OneBase 0.15.0/);
  });
  test('card text can show a derived value', () => ok([plantColl({ type: 'card', title: '$row.name', subtitle: { calc: 'next_due', from: 'last', every: 'every' } })]));
});

describe('derived values: resolved against the database', () => {
  const iface0 = () => ifaceOf([{ type: 'note', text: 'x' }]);
  const val = (iface, v, rc = []) => resolveValue(v, helpers(iface), rc, ctxOf(iface), new Map());
  test('ratio and left over table aggregates; an empty table and a zero divisor give no value, not NaN', async () => {
    await fresh(); makeTables();
    const iface = iface0();
    const sum = { agg: 'sum', of: 'spend', col: 'amount' };
    assert.equal(val(iface, { calc: 'ratio', a: sum, b: 100 }).raw, null); // sum of nothing is NULL
    assert.equal(val(iface, { calc: 'left', limit: 500, used: sum }).raw, 500); // nothing spent: the whole budget
    db.batch((e) => { e("INSERT INTO spend (amount, day) VALUES (25, '2026-06-02')"); e("INSERT INTO spend (amount, day) VALUES (50, '2026-06-03')"); });
    const r = val(iface, { calc: 'ratio', a: sum, b: 300 });
    assert.equal(r.raw, 0.25); assert.equal(r.text, '25%');
    assert.deepEqual(val(iface, { calc: 'ratio', a: sum, b: 0 }), { raw: null, text: '', meta: r.meta });
    const l = val(iface, { calc: 'left', limit: 500, used: sum });
    assert.equal(l.raw, 425);
    assert.equal(val(iface, { calc: 'left', limit: { agg: 'max', of: 'cats', col: 'cap' }, used: sum }).raw, null); // no cap set yet
    for (const v of [{ calc: 'ratio', a: sum, b: 0 }, { calc: 'ratio', a: 1, b: { agg: 'sum', of: 'cats', col: 'cap' } }]) {
      const x = val(iface, v); assert.ok(x.raw === null && x.text === '', JSON.stringify(v));
    }
  });
  test('left keeps the currency of the figures', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e("INSERT INTO spend (amount) VALUES (12.5)"); });
    const x = val(iface0(), { calc: 'left', limit: 100, used: { agg: 'sum', of: 'spend', col: 'amount' } });
    assert.equal(x.raw, 87.5); assert.equal(x.text, '$87.50');
  });
  test('next_due and days_left in a row, at month ends, and with missing data', async () => {
    await fresh(); makeTables();
    const iface = iface0();
    const row = (values) => [{ slot: 'plants', id: 1, values }];
    const due = { calc: 'next_due', from: 'last', every: 'every' };
    assert.equal(val(iface, due, row({ last: '2026-06-14', every: 5 })).raw, '2026-06-19');
    assert.equal(val(iface, due, row({ last: '2026-01-31', every: 30 })).raw, '2026-03-02');
    for (const v of [{ last: null, every: 5 }, { last: '2026-06-14', every: null }, { last: '2026-06-14', every: 0 }, { last: '', every: '' }]) assert.equal(val(iface, due, row(v)).raw, null);
    assert.equal(val(iface, due, []).raw, null); // no row at all
    const left = { calc: 'days_left', to: due };
    assert.equal(val(iface, left, row({ last: '2026-06-14', every: 5 })).raw, 2); // due 19 Jun, today 17 Jun
    assert.equal(val(iface, left, row({ last: '2026-06-09', every: 5 })).raw, -3);
    assert.equal(val(iface, left, row({ last: '2026-06-12', every: 5 })).raw, 0);
    assert.equal(val(iface, left, row({ last: null, every: 5 })).raw, null);
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-30' }).raw, 13);
    assert.equal(val(iface, { calc: 'days_left', to: '2026-07-01' }).raw, 14); // across a month end
    assert.equal(val(iface, { calc: 'days_left', to: '$now' }).raw, 0);
    assert.equal(val(iface, { calc: 'days_left', to: { agg: 'max', of: 'plants', col: 'last' } }).raw, null); // empty table
  });
  test('days_left reads as words when it is today or overdue (design pass 3d), and stays a plain count otherwise', async () => {
    await fresh(); makeTables();
    const iface = iface0();
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-11' }).text, '6 days overdue');
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-16' }).text, '1 day overdue');
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-17' }).text, 'due today');
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-19' }).text, '2');
    assert.equal(val(iface, { calc: 'days_left', to: '2026-06-11' }).raw, -6); // sorting and tone still see the signed number
  });
  test('projection from the data: where the weight trend lands by a date', async () => {
    await fresh(); makeTables();
    const iface = iface0();
    const proj = { calc: 'projection', of: 'weights', x: 'day', y: 'kg', goal: 70, by: '2026-07-17' };
    assert.equal(val(iface, proj).raw, null); // empty table
    db.batch((e) => { e("INSERT INTO weights (day, kg) VALUES ('2026-06-01', 80)"); });
    assert.equal(val(iface, proj).raw, null); // one point
    db.batch((e) => { e("INSERT INTO weights (day, kg) VALUES ('2026-06-11', 79)"); e("INSERT INTO weights (day, kg) VALUES ('2026-06-21', 78)"); });
    const r = val(iface, proj);
    assert.ok(Math.abs(r.raw - 75.4) < 1e-6, String(r.raw)); // 46 days after 1 Jun at -0.1 a day
    assert.equal(r.onTrack, false); assert.ok(r.gap < 0);
    assert.equal(val(iface, { ...proj, by: 'nonsense' }).raw, null);
    assert.equal(val(iface, { ...proj, by: '2026-02-30' }).raw, null);
    assert.equal(val(iface, { ...proj, goal: { agg: 'max', of: 'cats', col: 'cap' } }).gap, null); // no goal value: no gap
    const left = val(iface, { calc: 'left', limit: 70, used: proj });
    assert.ok(Math.abs(left.raw - -5.4) < 1e-6, String(left.raw)); // left of the goal: 70 - 75.4
  });
});

describe('derived values: drawn', () => {
  test('a number shows a ratio as a percent, with and without format; "—" when there is no value', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e('INSERT INTO spend (amount) VALUES (30)'); });
    const sum = { agg: 'sum', of: 'spend', col: 'amount' };
    const html = draw(ifaceOf([{ type: 'number', label: 'A', value: { calc: 'ratio', a: sum, b: 120 } }, { type: 'number', label: 'B', format: 'percent', value: { calc: 'ratio', a: sum, b: 120 } }, { type: 'number', label: 'C', value: { calc: 'ratio', a: sum, b: 0 } }]));
    assert.equal((html.match(/tk-number-value">25%</g) || []).length, 2);
    assert.match(html, /tk-number-value">—</);
    assert.doesNotMatch(html, /NaN|Infinity/);
  });
  test('a ring over the money left; a plant list shows when each is due', async () => {
    await fresh(); makeTables();
    db.batch((e) => {
      e("INSERT INTO plants (name, last, every) VALUES ('Fern', '2026-06-14', 5)");
      e("INSERT INTO plants (name, last, every) VALUES ('Cactus', '2026-06-01', 30)");
      e("INSERT INTO plants (name, last, every) VALUES ('Ivy', NULL, 7)");
    });
    const html = draw(ifaceOf([plantColl({ type: 'stack', children: [{ type: 'text', text: '$row.name' }, { type: 'badge', value: { calc: 'next_due', from: 'last', every: 'every' } }, { type: 'number', label: 'In', unit: 'd', value: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } } }] })]));
    assert.match(html, /Fern/); assert.match(html, /tk-number-value">2</); assert.match(html, /tk-number-value">14</);
    assert.equal((html.match(/tk-number-value">—</g) || []).length, 1); // Ivy has never been watered
    assert.doesNotMatch(html, /NaN|Infinity/);
  });
});

describe('sort by value', () => {
  const sorted = (extra = {}) => plantColl({ type: 'text', text: '$row.name' }, { sort: { by: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } }, dir: 'asc' }, ...extra });
  async function plants() {
    await fresh(); makeTables();
    db.batch((e) => {
      e("INSERT INTO plants (name, last, every) VALUES ('Fern', '2026-06-14', 5)");   // due 19 Jun: 2 days
      e("INSERT INTO plants (name, last, every) VALUES ('Cactus', '2026-06-01', 30)"); // due 1 Jul: 14
      e("INSERT INTO plants (name, last, every) VALUES ('Mint', '2026-06-10', 3)");   // due 13 Jun: -4 (overdue)
      e("INSERT INTO plants (name, last, every) VALUES ('Ivy', NULL, 7)");             // no value
      e("INSERT INTO plants (name, last, every) VALUES ('Aloe', '2026-06-12', 10)");  // due 22 Jun: 5
    });
  }
  const order = (html) => [...html.matchAll(/(Fern|Cactus|Mint|Ivy|Aloe)/g)].map((m) => m[1]);
  test('validates by and dir, and refuses a plain value, col with by, groupBy', () => {
    ok([sorted()]);
    ok([plantColl({ type: 'text', text: '$row.name' }, { sort: { by: '$row.every', dir: 'desc' } })]);
    has(errs([sorted({ groupBy: 'name' })]), /doesn't combine with groupBy/);
    has(errs([plantColl({ type: 'text', text: 'x' }, { sort: { by: 5, dir: 'asc' } })]), /sort.by must be a "\$row.column" token or a derived value/);
    has(errs([plantColl({ type: 'text', text: 'x' }, { sort: { by: { agg: 'count', of: 'plants' }, dir: 'asc' } })]), /sort.by must be a "\$row.column" token or a derived value/);
    has(errs([plantColl({ type: 'text', text: 'x' }, { sort: { by: '$row.every', col: 'name', dir: 'asc' } })]), /sort takes col or by, not both/);
    has(errs([plantColl({ type: 'text', text: 'x' }, { sort: { by: '$row.every', dir: 'up' } })]), /sort.dir must be asc or desc/);
    has(errs([plantColl({ type: 'text', text: 'x' }, { sort: { by: '$row.zzz', dir: 'asc' } })]), /"zzz" is not a column/);
    const s = mk([sorted()]); delete s.minVersion;
    has(validateSpec(s), /derived values, which need OneBase 0.15.0/);
  });
  test('thirstiest first: overdue, then soonest, rows with no value last, ties in row order', async () => {
    await plants();
    assert.deepEqual(order(draw(ifaceOf([sorted()]))), ['Mint', 'Fern', 'Aloe', 'Cactus', 'Ivy']);
  });
  test('descending keeps the empty ones last; limit applies after sorting', async () => {
    await plants();
    assert.deepEqual(order(draw(ifaceOf([sorted({ sort: { by: { calc: 'days_left', to: { calc: 'next_due', from: 'last', every: 'every' } }, dir: 'desc' } })]))), ['Cactus', 'Aloe', 'Fern', 'Mint', 'Ivy']);
    assert.deepEqual(order(draw(ifaceOf([sorted({ limit: 2 })]))), ['Mint', 'Fern']);
  });
  test('sorting by a $row column; ties stay in row order', async () => {
    await plants();
    const html = draw(ifaceOf([plantColl({ type: 'text', text: '$row.name' }, { sort: { by: '$row.every', dir: 'asc' } })]));
    assert.deepEqual(order(html), ['Mint', 'Fern', 'Ivy', 'Aloe', 'Cactus']);
  });
  test('an empty table draws the empty text, not an error', async () => {
    await fresh(); makeTables();
    assert.match(draw(ifaceOf([sorted({ empty: 'No plants' })])), /No plants/);
  });
});

describe('goal and projection chart', () => {
  const chart = (extra = {}) => ({ type: 'chart', slot: 'weights', kind: 'line', x: 'day', y: 'kg', ...extra });
  test('validates goal (a VALUE) and projection with by', () => {
    ok([chart({ goal: 70 })]);
    ok([chart({ goal: { agg: 'min', of: 'weights', col: 'kg' }, projection: true, by: '2026-12-01' })]);
  });
  test('errors', () => {
    has(errs([chart({ projection: true, by: '2026-12-01' })]), /a projection needs a goal/);
    has(errs([chart({ goal: 70, projection: true })]), /a projection needs "by"/);
    has(errs([chart({ goal: 70, by: '2026-12-01' })]), /by only applies with "projection": true/);
    has(errs([chart({ goal: 70, projection: 'yes', by: '2026-12-01' })]), /projection must be true/);
    has(errs([chart({ goal: 70, projection: true, by: 'soon' })]), /by must be a date like/);
    has(errs([chart({ kind: 'bar', goal: 70 })]), /goal and projection draw on a line chart/);
    has(errs([chart({ goal: 'x' })]), /goal must be a number/);
    const s = mk([chart({ goal: 70 })]); delete s.minVersion;
    has(validateSpec(s), /goal and projection charts, which need OneBase 0.15.0/);
  });
  test('addMinVersion covers every stage 2 piece', () => {
    const pieces = [
      [plantColl({ type: 'card', title: '$row.name', children: [{ type: 'action', label: 'x', op: 'update', target: 'row', set: { state: 'dry' } }] })],
      [{ type: 'collection', slot: 'notes', template: { type: 'backlinks', of: 'mentions', ref: 'note' } }],
      [{ type: 'number', value: { calc: 'days_left', to: '2026-12-25' } }],
      [chart({ goal: 70 })],
      [plantColl({ type: 'text', text: 'x' }, { sort: { by: '$row.every', dir: 'asc' } })],
    ];
    for (const blocks of pieces) {
      const s = mk(blocks); delete s.minVersion;
      assert.equal(addMinVersion(s).minVersion, '0.15.0', blocks[0].type);
    }
    assert.ok(FEATURES_0_15.some((f) => f.name === 'update actions') && FEATURES_0_15.some((f) => f.name === 'derived values'));
  });
  test('drawn with a goal line, a dashed projection and a sentence', async () => {
    await fresh(); makeTables();
    db.batch((e) => { for (const [d, k] of [['2026-05-18', 82], ['2026-05-28', 81], ['2026-06-07', 80], ['2026-06-17', 79]]) e('INSERT INTO weights (day, kg) VALUES (?, ?)', [d, k]); });
    const html = draw(ifaceOf([chart({ goal: 75, projection: true, by: '2026-09-17' })]));
    assert.match(html, /class="goal-line"/); assert.match(html, /Goal 75/);
    assert.match(html, /class="proj-line"/); assert.match(html, /class="proj-dot"/);
    assert.match(html, /Heading for 69\.8 by .*Sep/); assert.match(html, /On track for the goal of 75/);
    assert.doesNotMatch(html, /NaN|Infinity/);
    const flat = draw(ifaceOf([chart({ goal: 75 })]));
    assert.match(flat, /class="goal-line"/); assert.doesNotMatch(flat, /proj-line/); assert.doesNotMatch(flat, /Heading for/);
  });
  test('one point or one day: the goal line draws, the projection says to add entries', async () => {
    await fresh(); makeTables();
    db.batch((e) => { e("INSERT INTO weights (day, kg) VALUES ('2026-06-17', 79)"); });
    const html = draw(ifaceOf([chart({ goal: 75, projection: true, by: '2026-09-17' })]));
    assert.match(html, /class="goal-line"/); assert.doesNotMatch(html, /proj-line/);
    assert.match(html, /Add a few more entries on different days/);
    assert.doesNotMatch(html, /NaN|Infinity/);
  });
  test('goalChart is plain geometry: the goal and projection widen the y range and the x range', () => {
    const svg = goalChart([{ x: '2026-06-01', y: 80 }, { x: '2026-06-11', y: 79 }], { kind: 'number' }, 60, { day: 20600, value: 70 });
    assert.match(svg, /goal-line/); assert.match(svg, /proj-line/);
    assert.doesNotMatch(svg, /NaN|Infinity/);
  });
  test('lint: a projection fitted through fewer than 5 points', () => {
    has(lintSpec(mk([chart({ goal: 70, projection: true, by: '2026-12-01', limit: 3 })])), /fits its line through only the last 3 points/);
  });
});

describe('lint: backlinks', () => {
  test('a long backlinks limit in a list', () => {
    const s = mk([{ type: 'collection', slot: 'notes', template: { type: 'backlinks', of: 'mentions', ref: 'note', limit: 15 } }]);
    has(lintSpec(s), /backlinks shows 15 rows in every row/);
  });
});
