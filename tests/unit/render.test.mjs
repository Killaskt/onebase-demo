// renderScreen / submitForm against a real in-memory database (fake-indexeddb + vendored sql.js).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { renderScreen, renderBlocks, submitForm, openFlow, activeFlow, startFlow, finishFlow, fmtDateTime, nowIso } from '../../js/render.js';

const spec = {
  name: 'Trips',
  needs: [{ slot: 'trips', access: 'write', columns: [{ key: 'date', kind: 'date' }, { key: 'miles', kind: 'number' }, { key: 'purpose', kind: 'text' }] }],
  screens: [
    { id: 'home', title: 'Trips', blocks: [
      { type: 'stats', slot: 'trips', items: [{ agg: 'count', label: 'Trips' }] },
      { type: 'button', label: 'Log <a> trip', to: 'log', style: 'primary' },
      { type: 'button', label: 'Other', to: 'log', style: 'secondary' },
      { type: 'button', label: 'History', to: 'history', style: 'link' },
      { type: 'button', label: 'More', to: 'history', style: 'link' }] },
    { id: 'log', title: 'Log', blocks: [{ type: 'form', slot: 'trips', then: 'back', fields: [{ col: 'date' }, { col: 'miles' }, { col: 'purpose', suggest: true }] }] },
    { id: 'history', title: 'History', blocks: [{ type: 'list', slot: 'trips', rule: true, sort: { col: 'miles', dir: 'desc' }, cols: { title: 'purpose', value: 'miles' } }] },
  ],
};
const iface = { spec, bindings: { trips: { table: 'trips', access: 'write', columns: { date: 'date', miles: 'miles', purpose: 'purpose' } } } };

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
  db.run('DROP TABLE IF EXISTS trips');
  db.run('CREATE TABLE trips (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, miles REAL, purpose TEXT)');
});

describe('renderScreen', () => {
  test('home renders buttons as go actions, escaped, with link buttons grouped in one card', () => {
    const html = renderScreen(iface, 'home');
    assert.match(html, /<button class="btn primary wide" data-act="go" data-to="log">Log &lt;a&gt; trip<\/button>/);
    assert.match(html, /<button class="btn wide" data-act="go" data-to="log">Other<\/button>/);
    assert.match(html, /data-act="go" data-to="history"/);
    assert.equal((html.match(/nav-link"/g) || []).length, 2);
    assert.equal((html.match(/<path d="M9 5l7 7-7 7"\/>/g) || []).length, 2);
    assert.match(html, /<div class="card"><button class="row action nav-link"[^]*More[^]*<\/div>/);
    assert.ok(!html.includes('data-form'));
  });
  test('form carries its ref and a unique datalist id', () => {
    const html = renderScreen(iface, 'log');
    assert.match(html, /data-form="log\.0"/);
    assert.match(html, /<datalist id="dl-log-0-purpose">/);
  });
  test('list rule bar and panel use refs; ruleOpen is a ref', () => {
    assert.match(renderScreen(iface, 'history'), /data-act="edit-rule" data-block="history\.0"/);
    assert.match(renderScreen(iface, 'history', { ruleOpen: 'history.0' }), /data-change="rule-sort" data-block="history\.0"/);
    assert.ok(!renderScreen(iface, 'history', { ruleOpen: 'home.0' }).includes('rule-panel'));
  });
  test('renderBlocks renders the home screen; a v1 spec is one "home" screen', () => {
    assert.equal(renderBlocks(iface), renderScreen(iface, 'home'));
    const v1 = { spec: { ...spec, screens: undefined, blocks: spec.screens[1].blocks }, bindings: iface.bindings };
    assert.match(renderBlocks(v1), /data-form="home\.0"/);
  });
});

describe('submitForm', () => {
  const fd = (o) => ({ get: (k) => o[k] });
  test('inserts the row and returns table and then', () => {
    const out = submitForm(iface, 'log.0', fd({ date: '2026-11-20', miles: '12', purpose: 'Client' }));
    assert.deepEqual(out, { table: 'trips', then: 'back' });
    assert.deepEqual(db.query('SELECT date, miles, purpose FROM trips'), [{ date: '2026-11-20', miles: 12, purpose: 'Client' }]);
  });
  test('a bad ref is not a form', () => {
    assert.throws(() => submitForm(iface, 'home.0', fd({})), /Not a form/);
    assert.throws(() => submitForm(iface, 'nope.9', fd({})), /Not a form/);
  });
});

// ---- slice 2: datetime, flows, scope, row detail ----
const wspec = {
  name: 'Workout',
  needs: [
    { slot: 'sessions', access: 'write', flow: { start: 'started_at', end: 'ended_at', screen: 'active' },
      columns: [{ key: 'started_at', kind: 'datetime' }, { key: 'ended_at', kind: 'datetime' }, { key: 'notes', kind: 'text' }] },
    { slot: 'sets', access: 'write', columns: [{ key: 'session', kind: 'ref', to: 'sessions' }, { key: 'exercise', kind: 'text' }, { key: 'reps', kind: 'number' }, { key: 'at', kind: 'datetime' }] },
  ],
  screens: [
    { id: 'home', title: 'Workout', blocks: [
      { type: 'button', label: 'Start workout', action: 'start', slot: 'sessions' },
      { type: 'button', label: 'Finish it', action: 'finish', slot: 'sessions', style: 'link' },
      { type: 'list', slot: 'sessions', cols: { title: 'started_at', value: 'notes' }, open: 'detail' }] },
    { id: 'active', title: 'Active', blocks: [
      { type: 'form', slot: 'sets', scope: 'open', fields: [{ col: 'exercise' }, { col: 'reps' }, { col: 'at' }] },
      { type: 'stats', slot: 'sets', scope: 'open', items: [{ agg: 'count', label: 'Sets' }, { agg: 'sum', col: 'reps', label: 'Reps' }] },
      { type: 'list', slot: 'sets', scope: 'open', cols: { title: 'exercise', value: 'reps' } }] },
    { id: 'detail', title: 'Detail', blocks: [
      { type: 'stats', slot: 'sessions', scope: 'row', items: [{ agg: 'count', label: 'Rows' }] },
      { type: 'stats', slot: 'sets', scope: 'row', items: [{ agg: 'count', label: 'Sets' }] },
      { type: 'list', slot: 'sets', scope: 'row', cols: { title: 'exercise', value: 'reps' } },
      { type: 'form', slot: 'sets', scope: 'row', fields: [{ col: 'exercise' }, { col: 'reps' }] }] },
  ],
};
const wiface = { spec: wspec, bindings: {
  sessions: { table: 'sessions', access: 'write', columns: { started_at: 'started_at', ended_at: 'ended_at', notes: 'notes' } },
  sets: { table: 'sets', access: 'write', columns: { session: 'session', exercise: 'exercise', reps: 'reps', at: 'at' } } } };
const fd = (o) => ({ get: (k) => o[k] });
const statVals = (html) => [...html.matchAll(/stat-value">([^<]*)</g)].map((m) => m[1]);

describe('slice 2 rendering', () => {
  beforeEach(() => {
    db.run('DROP TABLE IF EXISTS sessions');
    db.run('DROP TABLE IF EXISTS sets');
    db.run('CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, started_at DATETIME, ended_at DATETIME, notes TEXT)');
    db.run('CREATE TABLE sets (id INTEGER PRIMARY KEY AUTOINCREMENT, session INTEGER, exercise TEXT, reps REAL, at DATETIME)');
  });

  test('datetime formatting: "Nov 28, 8:38 AM"; other years show the year', () => {
    const y = new Date().getFullYear();
    assert.equal(fmtDateTime(`${y}-11-28T08:38`), 'Nov 28, 8:38 AM');
    assert.equal(fmtDateTime(`${y}-11-28T00:05`), 'Nov 28, 12:05 AM');
    assert.equal(fmtDateTime(`${y}-11-28T13:07`), 'Nov 28, 1:07 PM');
    assert.equal(fmtDateTime('2020-01-02T12:00'), 'Jan 2, 2020, 12:00 PM');
    assert.match(nowIso(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  test('a datetime form field is datetime-local defaulting to now; ref fields are never rendered', () => {
    const html = renderScreen(wiface, 'active');
    assert.equal(html.includes('Start one first'), true); // no open flow yet
    startFlow(wiface, 'sessions');
    const open = renderScreen(wiface, 'active');
    assert.match(open, /<input type="datetime-local" name="at" value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}" required>/);
    assert.ok(!open.includes('name="session"'));
  });

  test('open-flow query: newest row with end NULL; ended rows and start-less rows are ignored', () => {
    assert.equal(openFlow(wiface, 'sessions'), null);
    db.run("INSERT INTO sessions (started_at, ended_at) VALUES ('2026-11-01T08:00', '2026-11-01T09:00')");
    db.run('INSERT INTO sessions (notes) VALUES (?)', ['no start']);
    assert.equal(openFlow(wiface, 'sessions'), null);
    db.run("INSERT INTO sessions (started_at) VALUES ('2026-11-02T08:00')");
    db.run("INSERT INTO sessions (started_at) VALUES ('2026-11-03T08:00')");
    const f = openFlow(wiface, 'sessions');
    assert.equal(f.id, 4);
    assert.equal(f.started, '2026-11-03T08:00');
    assert.equal(openFlow(wiface, 'sets'), null); // not a flow slot
  });

  test('startFlow inserts only a start; a second start reuses the open flow; finishFlow only sets the end', () => {
    const a = startFlow(wiface, 'sessions');
    assert.deepEqual([a.existed, a.screen, a.id], [false, 'active', 1]);
    const b = startFlow(wiface, 'sessions');
    assert.deepEqual([b.existed, b.id], [true, 1]);
    assert.equal(db.rowCount('sessions'), 1);
    const row = db.query('SELECT * FROM sessions')[0];
    assert.match(row.started_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    assert.equal(row.ended_at, null);
    // an older ended session is never touched by finish
    db.run("INSERT INTO sessions (started_at, ended_at, notes) VALUES ('2020-01-01T10:00', '2020-01-01T11:00', 'old')");
    assert.deepEqual(finishFlow(wiface, 'sessions'), { id: 1, table: 'sessions' });
    assert.match(db.query('SELECT ended_at FROM sessions WHERE id = 1')[0].ended_at, /^\d{4}-/);
    assert.deepEqual(db.query('SELECT started_at, ended_at, notes FROM sessions WHERE id = 2'), [{ started_at: '2020-01-01T10:00', ended_at: '2020-01-01T11:00', notes: 'old' }]);
    assert.equal(finishFlow(wiface, 'sessions'), null); // nothing open any more
    assert.equal(db.rowCount('sessions'), 2);
    assert.throws(() => startFlow(wiface, 'sets'), /Not a flow/);
  });

  test('flows need write access', () => {
    const ro = { ...wiface, bindings: { ...wiface.bindings, sessions: { ...wiface.bindings.sessions, access: 'read' } } };
    assert.throws(() => startFlow(ro, 'sessions'), /read access/);
    assert.equal(db.rowCount('sessions'), 0);
  });

  test('activeFlow reports minutes since the start', () => {
    assert.equal(activeFlow(wiface), null);
    db.run("INSERT INTO sessions (started_at) VALUES ('2026-11-28T08:00')");
    const a = activeFlow(wiface, new Date(2026, 10, 28, 8, 23, 30));
    assert.deepEqual([a.slot, a.screen, a.minutes], ['sessions', 'active', 23]);
  });

  test('buttons with an action render flow-start / flow-finish with the slot', () => {
    const html = renderScreen(wiface, 'home');
    assert.match(html, /<button class="btn primary wide" data-act="flow-start" data-slot="sessions">Start workout<\/button>/);
    assert.match(html, /<button class="row action nav-link" data-act="flow-finish" data-slot="sessions">/);
  });

  test('form submit fills the ref from the open flow; refuses when nothing is open', () => {
    assert.throws(() => submitForm(wiface, 'active.0', fd({ exercise: 'Squat', reps: '5', at: '2026-11-28T08:40' })), /Start one first/);
    assert.equal(db.rowCount('sets'), 0);
    startFlow(wiface, 'sessions');
    submitForm(wiface, 'active.0', fd({ exercise: 'Squat', reps: '5', at: '2026-11-28T08:40', session: '999' })); // a posted ref is ignored
    assert.deepEqual(db.query('SELECT session, exercise, reps, at FROM sets'), [{ session: 1, exercise: 'Squat', reps: 5, at: '2026-11-28T08:40' }]);
  });

  test('scope open: lists and stats filter by the open flow; no open flow shows empty and the form shows a note with the start label', () => {
    db.run("INSERT INTO sessions (started_at, ended_at) VALUES ('2026-11-01T08:00', '2026-11-01T09:00')");
    db.run("INSERT INTO sets (session, exercise, reps) VALUES (1, 'Old', 10)");
    let html = renderScreen(wiface, 'active');
    assert.match(html, /Start one first: tap &quot;Start workout&quot;/);
    assert.deepEqual(statVals(html), ['0', '—']);
    assert.ok(!html.includes('Old'));
    startFlow(wiface, 'sessions'); // id 2
    submitForm(wiface, 'active.0', fd({ exercise: 'Bench', reps: '8', at: '2026-11-28T08:40' }));
    submitForm(wiface, 'active.0', fd({ exercise: 'Row', reps: '12', at: '2026-11-28T08:45' }));
    html = renderScreen(wiface, 'active');
    assert.deepEqual(statVals(html), ['2', '20']);
    assert.ok(html.includes('Bench') && html.includes('Row') && !html.includes('Old'));
  });

  test('the form note is generic when no start button exists', () => {
    const spec2 = clone(wspec); spec2.screens[0].blocks.shift();
    const html = renderScreen({ ...wiface, spec: spec2 }, 'active');
    assert.match(html, /Start one first\./);
    assert.ok(!html.includes('tap &quot;'));
  });

  test('list open: rows are tappable buttons carrying the row id; detail shows the one row and its children', () => {
    db.run("INSERT INTO sessions (started_at, ended_at, notes) VALUES ('2026-11-01T08:00', '2026-11-01T09:00', 'a')");
    db.run("INSERT INTO sessions (started_at, ended_at, notes) VALUES ('2026-11-02T08:00', '2026-11-02T09:00', 'b')");
    db.run("INSERT INTO sets (session, exercise, reps) VALUES (1, 'One', 1), (2, 'Two', 2), (2, 'Three', 3)");
    const home = renderScreen(wiface, 'home');
    assert.match(home, /<button class="row item tap" data-act="open-row" data-to="detail" data-row="2">/);
    assert.match(home, /data-row="1"/);
    assert.ok(home.includes('Nov 2, 8:00 AM') || home.includes('2026-11-02') || /Nov 2, /.test(home));
    const d = renderScreen(wiface, 'detail', { row: 2 });
    assert.deepEqual(statVals(d), ['1', '2']); // one session row; two child sets
    assert.ok(d.includes('Two') && d.includes('Three') && !d.includes('One'));
    assert.match(d, /data-form="detail\.3"/);
    assert.deepEqual(statVals(renderScreen(wiface, 'detail', { row: 99 })), ['0', '0']);
    assert.deepEqual(statVals(renderScreen(wiface, 'detail')), ['0', '0']); // no row selected
    // a form on a detail screen fills the ref from the row
    submitForm(wiface, 'detail.3', fd({ exercise: 'Extra', reps: '4' }), { row: 1 });
    assert.deepEqual(db.query("SELECT session FROM sets WHERE exercise = 'Extra'"), [{ session: 1 }]);
    assert.throws(() => submitForm(wiface, 'detail.3', fd({ exercise: 'X', reps: '4' })), /Open an item first/);
  });

  test('chart/list formatting of datetime values', () => {
    db.run("INSERT INTO sessions (started_at, ended_at, notes) VALUES ('2026-11-02T14:30', NULL, 'a')");
    assert.match(renderScreen(wiface, 'home'), new RegExp(`Nov 2, ${new Date().getFullYear() === 2026 ? '' : '2026, '}2:30 PM`));
  });
});
const clone = (o) => JSON.parse(JSON.stringify(o));
