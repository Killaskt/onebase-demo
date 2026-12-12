// My Base (0.13.0): the pure rules of the Base tab (js/base.js), the AI usage ledger (js/ai-usage.js) and the database
// helpers of Explore and the table view (js/base-data.js) against the vendored sql.js.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import {
  usageLine, tableLabel, parseDay, activityGrid, activityLine, backupAge, needsBackupNudge, nudgeText, hasRealData,
  freeUsage, refill, ownCost, maskKey, currentLedger, addUsage, monthKey, parseFreeHeaders, freeShare,
  readableWhen, dateInputType, findLookalikes, baseName, lookalikeText, editGuard, lockedColumn, linkWarning, toCsv, periodStart, lastAddedText,
} from '../../js/base.js';
import { aiUsage, recordAiUsage, markFreeCapped, noteFreeReply, freeShareNow, isTester, setTester, showRefill, TESTER_KEY, TESTER_DENIED_KEY, USAGE_KEY, FREE_SHARE_KEY } from '../../js/ai-usage.js';
import * as db from '../../js/db.js';
import { tableStats, activityValues, linksTo, updateEntry, revertEntry, deleteEntry, tableRows, tableCsvRows, tableSummary, addedColumn, tableInfo, fieldStats, sortOptions, distinctValues, linkColumns } from '../../js/base-data.js';
import { restoreRows } from '../../js/rows.js';
import { META_SQL } from '../../js/seed.js';

const NOW = new Date(2026, 11, 10, 15, 0, 0); // Thu 10 Dec 2026, 15:00 local

describe('the usage line', () => {
  test('tables, entries and the biggest table in words', () => {
    assert.equal(usageLine([{ table: 'sets', n: 812 }, { table: 'expenses', n: 291 }, { table: 'sleep_nights', n: 96 }, { table: 'bowling', n: 85 }]), '4 tables · 1,284 entries · biggest: Sets');
    assert.equal(usageLine([{ table: 'sleep_nights', n: 1 }]), '1 table · 1 entry · biggest: Sleep nights');
  });
  test('no biggest when every table is empty, and a plain line with no tables', () => {
    assert.equal(usageLine([{ table: 'a', n: 0 }, { table: 'b', n: 0 }]), '2 tables · 0 entries');
    assert.equal(usageLine([]), 'No tables yet');
    assert.equal(tableLabel('sleep_nights'), 'Sleep nights');
  });
});

describe('the activity grid', () => {
  test('parseDay reads dates, local date-times, UTC times and epoch ms; text and impossible dates are null', () => {
    assert.equal(parseDay('2026-12-09'), '2026-12-09');
    assert.equal(parseDay('2026-12-09 18:20'), '2026-12-09');
    assert.equal(parseDay('2026-12-09T18:20:00'), '2026-12-09');
    const utc = new Date(Date.UTC(2026, 11, 9, 12, 0, 0));
    assert.equal(parseDay(utc.toISOString()), `${utc.getFullYear()}-${String(utc.getMonth() + 1).padStart(2, '0')}-${String(utc.getDate()).padStart(2, '0')}`);
    assert.equal(parseDay(new Date(2026, 11, 3, 9).getTime()), '2026-12-03');
    for (const v of ['', null, 'yesterday', '2026-02-30', '12/09/2026', 42, '<script>']) assert.equal(parseDay(v), null, String(v));
  });
  test('28 day buckets, oldest first, ending today; counts per day, levels 0 to 4 and the active line', () => {
    const vals = ['2026-12-10', '2026-12-10', '2026-12-10', '2026-12-10', '2026-12-09', '2026-11-13', '2026-11-12', '2026-12-25', 'not a date'];
    const g = activityGrid(vals, NOW);
    assert.equal(g.cells.length, 28);
    assert.equal(g.cells[0].day, '2026-11-13');
    assert.equal(g.cells[27].day, '2026-12-10');
    assert.equal(g.cells[27].count, 4);
    assert.equal(g.cells[27].level, 4);
    assert.equal(g.cells[26].count, 1);
    assert.equal(g.cells[26].level, 1);
    assert.equal(g.cells[0].count, 1); // 13 Nov is the first day in the window; 12 Nov and a future day are left out
    assert.equal(g.total, 6);
    assert.equal(g.active, 3);
    assert.equal(activityLine(g), 'active 3 of 28 days');
    assert.ok(g.cells.every((c) => c.level >= 0 && c.level <= 4 && (c.count === 0) === (c.level === 0)));
  });
  test('an empty table gives an empty grid', () => {
    const g = activityGrid([], NOW);
    assert.equal(g.active, 0);
    assert.ok(g.cells.every((c) => c.level === 0));
  });
});

describe('backups: age wording and the nudge', () => {
  const ago = (d) => new Date(2026, 11, 10 - d, 9, 0).toISOString();
  test('wording', () => {
    assert.equal(backupAge(null, NOW), 'not backed up yet');
    assert.equal(backupAge(ago(0), NOW), 'backed up today');
    assert.equal(backupAge(ago(1), NOW), 'backed up yesterday');
    assert.equal(backupAge(ago(3), NOW), 'backed up 3 days ago');
    assert.equal(backupAge(ago(59), NOW), 'backed up 59 days ago');
    assert.equal(backupAge(ago(95), NOW), 'backed up 3 months ago');
    assert.equal(backupAge('garbage', NOW), 'not backed up yet');
  });
  test('the nudge: older than 30 days, or never with real data', () => {
    assert.equal(needsBackupNudge({ lastAt: ago(30), now: NOW, realData: true }), false);
    assert.equal(needsBackupNudge({ lastAt: ago(31), now: NOW, realData: false }), true);
    assert.equal(needsBackupNudge({ lastAt: ago(2), now: NOW, realData: true }), false);
    assert.equal(needsBackupNudge({ lastAt: null, now: NOW, realData: true }), true);
    assert.equal(needsBackupNudge({ lastAt: null, now: NOW, realData: false }), false);
    assert.match(nudgeText({ lastAt: null, now: NOW }), /only on this phone/);
    assert.match(nudgeText({ lastAt: ago(40), now: NOW }), /40 days ago/);
  });
  test('real data means rows beyond the starter examples', () => {
    const starter = { games: 12, expenses: 10 };
    assert.equal(hasRealData([{ table: 'games', n: 12 }, { table: 'expenses', n: 10 }], starter), false);
    assert.equal(hasRealData([{ table: 'games', n: 13 }, { table: 'expenses', n: 10 }], starter), true);
    assert.equal(hasRealData([{ table: 'games', n: 0 }, { table: 'sets', n: 1 }], starter), true);
    assert.equal(hasRealData([{ table: 'sets', n: 0 }], starter), false);
  });
});

describe('free AI: the percentage, wording and refill', () => {
  // 0.13.0 follow-up: the percent comes from the free server's x-onebase-free-used header; the app knows no dollar cap.
  test("the server's percent, worded without cents, dollars or daily counts", () => {
    assert.deepEqual(freeUsage({ pct: 0, resets: null }), { pct: 0, line: "0% of this month's free AI used", status: 'Plenty left', none: false });
    assert.deepEqual(freeUsage({ pct: 40, resets: '2027-01-01' }), { pct: 40, line: "40% of this month's free AI used", status: 'Plenty left', none: false });
    assert.equal(freeUsage({ pct: 74 }).status, 'Plenty left');
    assert.equal(freeUsage({ pct: 75 }).status, 'Running low');
    assert.equal(freeUsage({ pct: 99 }).status, 'Running low');
    assert.equal(freeUsage({ pct: 100 }).status, 'Used up');
    assert.equal(freeUsage({ pct: 250 }).pct, 100);
    for (const pct of [0, 1, 40, 80, 100]) {
      const { line, status } = freeUsage({ pct });
      assert.doesNotMatch(`${line} ${status}`, /¢|\$|cent|today|per day/i);
    }
  });
  test('nothing reported this month: "Not used yet this month" with a 0% bar', () => {
    assert.deepEqual(freeUsage(null), { pct: 0, line: 'Not used yet this month', status: 'Plenty left', none: true });
  });
  test('parseFreeHeaders: an integer 0-100 and a YYYY-MM-DD date; anything else is no figure', () => {
    const h = (o) => (n) => (n in o ? o[n] : null);
    assert.deepEqual(parseFreeHeaders(h({ 'x-onebase-free-used': '40', 'x-onebase-free-resets': '2027-01-01' })), { pct: 40, resets: '2027-01-01' });
    assert.deepEqual(parseFreeHeaders(h({ 'x-onebase-free-used': '0' })), { pct: 0, resets: null });
    assert.deepEqual(parseFreeHeaders(h({ 'x-onebase-free-used': '100', 'x-onebase-free-resets': 'soon' })), { pct: 100, resets: null });
    for (const bad of ['101', '-1', '4.5', 'lots', '', '$0.12']) assert.equal(parseFreeHeaders(h({ 'x-onebase-free-used': bad })), null, bad);
    assert.equal(parseFreeHeaders(h({ 'x-onebase-free-resets': '2027-01-01' })), null); // cap off: no percent
    assert.equal(parseFreeHeaders(null), null);
  });
  test('freeShare: only a figure given this UTC month counts (month rollover)', () => {
    const dec = new Date(Date.UTC(2026, 11, 10, 12));
    const stored = { pct: 40, resets: '2027-01-01', at: '2026-12-09T18:00:00.000Z' };
    assert.deepEqual(freeShare(JSON.stringify(stored), dec), { pct: 40, resets: '2027-01-01' });
    assert.equal(freeShare(stored, new Date(Date.UTC(2027, 0, 1, 0, 0, 1))), null); // a new month ignores December's figure
    assert.equal(freeShare({ ...stored, at: '2026-11-30T23:59:00.000Z' }, dec), null);
    assert.equal(freeShare({ ...stored, pct: 'x' }, dec), null);
    assert.equal(freeShare('{nope', dec), null);
    assert.equal(freeShare(null, dec), null);
  });
  test('storage: noteFreeReply keeps the headers under one key; markFreeCapped is 100 and keeps the date', () => {
    localStorage.removeItem(FREE_SHARE_KEY);
    const now = new Date();
    const res = (o) => ({ headers: new Headers(o) });
    noteFreeReply(res({}), now); // an older server: nothing stored
    assert.equal(localStorage.getItem(FREE_SHARE_KEY), null);
    assert.equal(freeShareNow(now), null);
    noteFreeReply(res({ 'x-onebase-free-used': '12', 'x-onebase-free-resets': '2099-01-01' }), now);
    assert.deepEqual(JSON.parse(localStorage.getItem(FREE_SHARE_KEY)), { pct: 12, resets: '2099-01-01', at: now.toISOString() });
    assert.deepEqual(freeShareNow(now), { pct: 12, resets: '2099-01-01' });
    noteFreeReply(res({ 'x-onebase-free-resets': '2099-01-01' }), now); // no percent: the last figure stays
    assert.equal(freeShareNow(now).pct, 12);
    markFreeCapped(now);
    assert.deepEqual(freeShareNow(now), { pct: 100, resets: '2099-01-01' });
    noteFreeReply(null, now); // never throws
    localStorage.removeItem(FREE_SHARE_KEY);
  });
  test("the server's resets date is used when it is still ahead", () => {
    const now = new Date(Date.UTC(2026, 11, 10, 12));
    assert.equal(refill(now, '2027-01-01').line, 'Refills in 22 days · Jan 1');
    assert.equal(refill(now, '2027-02-01').line, 'Refills in 53 days · Feb 1');
    assert.equal(refill(now, '2026-12-01').date, 'Jan 1'); // past: the 1st of next month
    assert.equal(refill(now, 'garbage').date, 'Jan 1');
  });
  test('refills on the 1st of next month (UTC)', () => {
    assert.deepEqual((({ days, date, line }) => ({ days, date, line }))(refill(new Date(Date.UTC(2026, 11, 10, 12)))), { days: 22, date: 'Jan 1', line: 'Refills in 22 days · Jan 1' });
    assert.equal(refill(new Date(Date.UTC(2026, 1, 28, 6))).line, 'Refills tomorrow · Mar 1');
    assert.equal(refill(new Date(Date.UTC(2026, 3, 1, 0, 0, 1))).date, 'May 1');
  });
  test('the ledger counts per UTC month, free and own apart, and starts over in a new month', () => {
    const dec = new Date(Date.UTC(2026, 11, 10));
    assert.equal(monthKey(dec), '2026-12');
    let l = addUsage(null, { path: 'free', usd: 0.05, now: dec });
    l = addUsage(JSON.stringify(l), { path: 'own', usd: 1.5, now: dec });
    l = addUsage(l, { path: 'own', usd: 0.34, now: dec });
    assert.deepEqual(l, { month: '2026-12', free: { usd: 0.05, calls: 1 }, own: { usd: 1.84, calls: 2 } });
    const jan = new Date(Date.UTC(2027, 0, 1, 0, 0, 1));
    assert.deepEqual(currentLedger(l, jan), { month: '2027-01', free: { usd: 0, calls: 0 }, own: { usd: 0, calls: 0 } });
    assert.equal(currentLedger('{not json', dec).free.calls, 0);
    assert.equal(currentLedger({ month: '2026-12', free: { usd: -4, calls: 'x' } }, dec).free.usd, 0);
  });
  test('recordAiUsage prices a reply from its token counts and keeps it in localStorage', () => {
    localStorage.removeItem(USAGE_KEY);
    const now = new Date();
    recordAiUsage({ path: 'own', model: 'claude-sonnet-5-5', usage: { input_tokens: 100000, output_tokens: 10000 }, now });
    recordAiUsage({ path: 'free', model: 'claude-haiku-5-5', usage: { input_tokens: 1000, output_tokens: 100 }, now });
    const l = aiUsage(now);
    assert.equal(l.own.calls, 1);
    assert.ok(Math.abs(l.own.usd - 0.3) < 1e-9); // 100k in at $2/M + 10k out at $10/M
    assert.equal(l.free.calls, 1);
    localStorage.removeItem(USAGE_KEY);
  });
  test('own-key cost and the masked key', () => {
    assert.equal(ownCost(1.8449), '$1.84');
    assert.equal(ownCost(0), '$0.00');
    assert.equal(ownCost(0.001), 'under $0.01');
    assert.equal(maskKey('sk-ant-api03-abcdefghijklmnopa1F2'), 'sk-ant-…a1F2');
    assert.equal(maskKey(''), '');
    assert.doesNotMatch(maskKey('sk-ant-api03-SECRETSECRETa1F2'), /SECRET/);
  });
});

describe('readable dates in the table view and edit sheet', () => {
  const now = new Date(2026, 11, 10, 12);
  test('ISO dates and times read as "9 Dec" and "9 Dec, 18:05"; other years add the year; other text is left alone', () => {
    assert.equal(readableWhen('2026-12-09', now), '9 Dec');
    assert.equal(readableWhen('2025-03-01', now), '1 Mar 2025');
    assert.equal(readableWhen('2026-12-09T18:05', now), '9 Dec, 18:05');
    assert.equal(readableWhen('2026-12-09 08:05:30', now), '9 Dec, 08:05');
    const z = new Date('2026-12-09T18:05:00.000Z');
    assert.equal(readableWhen('2026-12-09T18:05:00.000Z', now), `${z.getDate()} Dec, ${String(z.getHours()).padStart(2, '0')}:${String(z.getMinutes()).padStart(2, '0')}`); // in this phone's time
    for (const v of ['Squat', '2026-13-01', '12/09/2026', '']) assert.equal(readableWhen(v, now), v);
    assert.equal(readableWhen(null, now), '');
    assert.equal(readableWhen(42, now), '42');
  });
  test('the input type keeps the stored shape: date, datetime-local without a zone, else text', () => {
    assert.equal(dateInputType('2026-12-09', 'date'), 'date');
    assert.equal(dateInputType('2026-12-09T18:05', 'datetime'), 'datetime-local');
    assert.equal(dateInputType('2026-12-09T18:05:30', 'datetime'), 'datetime-local');
    assert.equal(dateInputType('2026-12-09T18:05:00.000Z', 'datetime'), 'text'); // a zone would be shifted by the picker
    assert.equal(dateInputType('2026-12-09 18:05', 'datetime'), 'text');
    assert.equal(dateInputType('2026-13-01', 'date'), 'text');
    assert.equal(dateInputType('', 'date'), 'date');
    assert.equal(dateInputType('', 'datetime'), 'datetime-local');
    assert.equal(dateInputType('Squat', 'text'), 'text');
  });
});

describe('tester refill flag (TEMPORARY, remove before launch)', () => {
  test('noteFreeReply sets the flag only on x-onebase-tester: 1; setTester(false) clears it', () => {
    setTester(false);
    assert.equal(isTester(), false);
    noteFreeReply({ headers: new Headers({ 'x-onebase-free-used': '5' }) });
    assert.equal(isTester(), false);
    noteFreeReply({ headers: new Headers({ 'x-onebase-tester': '1' }) });
    assert.equal(isTester(), true);
    setTester(false);
    assert.equal(isTester(), false);
  });
  test('0.18.3: the refill button shows until the server refuses once; a tester reply brings it back', () => {
    localStorage.removeItem(TESTER_KEY); localStorage.removeItem(TESTER_DENIED_KEY);
    assert.equal(showRefill(), true);
    setTester(false);
    assert.equal(showRefill(), false);
    noteFreeReply({ headers: new Headers({ 'x-onebase-tester': '1' }) });
    assert.equal(showRefill(), true);
    localStorage.removeItem(TESTER_KEY); localStorage.removeItem(TESTER_DENIED_KEY);
  });
});

describe('no free cap ships in the app', () => {
  // The free allowance lives only on the server (device_month_cap_usd); the app shows the server's percent.
  test('js/ has no FREE_MONTH constant and no 0.30', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../../js/', import.meta.url);
    const hits = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      if (/FREE_MONTH/.test(src) || src.includes('0.30')) hits.push(f);
    }
    assert.deepEqual(hits, []);
  });
});

describe('Explore: tables that look alike', () => {
  const t = (name, cols) => ({ name, columns: cols.map(([n, k]) => ({ name: n, kind: k })) });
  test('same name apart from copies, numbers and plurals', () => {
    assert.equal(baseName('Expenses_2'), 'expense');
    assert.equal(baseName('expense copy'), 'expense');
    assert.equal(baseName('activities'), 'activity');
    const m = findLookalikes([t('expenses', [['date', 'date']]), t('expenses_2', [['when', 'date']]), t('games', [['date', 'date']])]);
    assert.deepEqual(m.get('expenses'), ['expenses_2']);
    assert.deepEqual(m.get('expenses_2'), ['expenses']);
    assert.equal(m.has('games'), false);
    assert.equal(lookalikeText(['expenses_2']), 'Looks a lot like Expenses 2');
  });
  test('the same columns with the same kinds, but not a shared date alone', () => {
    const a = t('spending', [['date', 'date'], ['amount', 'number'], ['category', 'text']]);
    const b = t('costs', [['date', 'date'], ['amount', 'number'], ['category', 'text']]);
    const c = t('games', [['date', 'date'], ['score', 'number'], ['location', 'text']]);
    const d = t('weights', [['date', 'date'], ['amount', 'text'], ['category', 'text']]); // amount is text here
    const m = findLookalikes([a, b, c, d]);
    assert.deepEqual(m.get('spending'), ['costs']);
    assert.equal(m.has('games'), false);
    assert.equal(m.has('weights'), false);
    assert.equal(findLookalikes([t('x', [['a', 'text']]), t('y', [['a', 'text']])]).size, 0); // one column is too little to say
  });
});

describe('the row-edit guard', () => {
  const info = [{ name: 'id', type: 'INTEGER', pk: 1 }, { name: 'date', type: 'DATE', pk: 0 }, { name: 'score', type: 'INTEGER', pk: 0 }, { name: 'location', type: 'TEXT', pk: 0 }];
  test('the id column can never be edited', () => {
    assert.equal(lockedColumn(info[0]), true);
    assert.equal(lockedColumn({ name: 'ID', type: 'TEXT', pk: 0 }), true); // called id even without a key
    const r = editGuard(info, { id: '99', score: '200' });
    assert.equal(r.ok, false);
    assert.match(r.error, /entry number can't be changed/);
  });
  test('unknown fields and odd names are refused; numbers are checked; empty clears', () => {
    assert.equal(editGuard(info, { 'score; DROP TABLE games': '1' }).ok, false);
    assert.equal(editGuard(info, { nope: '1' }).ok, false);
    assert.match(editGuard(info, { score: 'lots' }).error, /Score needs a number/);
    assert.deepEqual(editGuard(info, { score: '1,250', location: '', date: '2026-12-01' }), { ok: true, values: { score: 1250, location: null, date: '2026-12-01' }, error: null });
    assert.equal(editGuard(info, {}).ok, false);
  });
  test('the linked-rows warning', () => {
    assert.equal(linkWarning([]), null);
    assert.equal(linkWarning([{ table: 'sets', count: 0 }]), null);
    assert.equal(linkWarning([{ table: 'sets', count: 1 }]), "1 entry in Sets points to this one. It stays, but won't be linked to anything.");
    assert.equal(linkWarning([{ table: 'sets', count: 3 }, { table: 'notes', count: 1 }]), "3 entries in Sets and 1 entry in Notes point to this one. They stay, but won't be linked to anything.");
  });
});

describe('the table view helpers', () => {
  test('CSV quotes, escapes and defuses formulas', () => {
    assert.equal(toCsv(['a', 'b'], [[1, 'x,y'], ['=SUM(A1)', 'say "hi"'], [null, '-3']]), 'a,b\r\n1,"x,y"\r\n\'=SUM(A1),"say ""hi"""\r\n,\'-3');
    assert.equal(toCsv(['n'], [[-3]]), 'n\r\n-3'); // a real negative number stays a number
  });
  test('periods start Monday, the 1st, and 1 Jan', () => {
    assert.equal(periodStart('week', NOW), '2026-12-07');
    assert.equal(periodStart('month', NOW), '2026-12-01');
    assert.equal(periodStart('year', NOW), '2026-01-01');
    assert.equal(periodStart('all', NOW), null);
  });
  test('last added wording', () => {
    assert.equal(lastAddedText('2026-12-10', NOW), 'added today');
    assert.equal(lastAddedText('2026-12-09', NOW), 'added yesterday');
    assert.equal(lastAddedText('2026-12-06', NOW), 'added 4 days ago');
    assert.equal(lastAddedText('2026-03-02', NOW), 'last added 2 Mar');
    assert.equal(lastAddedText('2025-03-02', NOW), 'last added 2 Mar 2025');
    assert.equal(lastAddedText(null, NOW), 'nothing dated yet');
  });
});

describe('base-data against sql.js', () => {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const IFACES = [{
    id: 'w', spec: { name: 'Training Log', needs: [
      { slot: 'exercises', columns: [{ key: 'name', kind: 'text' }] },
      { slot: 'sets', columns: [{ key: 'exercise', kind: 'ref', to: 'exercises' }, { key: 'weight', kind: 'number' }] },
    ] },
    bindings: { exercises: { table: 'exercises', access: 'delete', columns: { name: 'name' } }, sets: { table: 'sets', access: 'delete', columns: { exercise: 'exercise', weight: 'weight' } } },
  }];
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    db.setWritable(false);
    await db.claimWriter();
    await db.openFromStore();
    db.setWritable(true);
    db.batch((exec) => {
      META_SQL.forEach((s) => exec(s));
      exec('CREATE TABLE exercises (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, created_at DATETIME)');
      exec('CREATE TABLE sets (id INTEGER PRIMARY KEY AUTOINCREMENT, exercise INTEGER, weight REAL, date DATE)');
      exec('INSERT INTO exercises (name, created_at) VALUES (?, ?), (?, ?)', ['Squat', `${day(0)} 08:00`, 'Bench <b>press</b>', `${day(40)} 08:00`]);
      exec('INSERT INTO sets (exercise, weight, date) VALUES (1, 100, ?), (1, 105, ?), (1, 110, ?), (2, 80, ?)', [day(0), day(1), day(1), day(3)]);
    });
    await db.whenSaved();
  });
  test('stats: biggest first, the added column, last added day and the apps that use each table', () => {
    const s = tableStats({ interfaces: IFACES });
    assert.deepEqual(s.map((t) => [t.table, t.n]), [['sets', 4], ['exercises', 2]]);
    assert.equal(s[0].addedCol, 'date');
    assert.equal(s[1].addedCol, 'created_at'); // a column named like "created" wins
    assert.equal(s[0].lastDay, day(0));
    assert.deepEqual(s[0].apps, ['Training Log']);
    assert.ok(s[0].bytes > 0);
    const g = activityGrid(activityValues({ stats: s }));
    assert.equal(g.total, 5); // 4 sets + 1 exercise in the window; the 40-day-old one is out
    assert.equal(g.cells[27].count, 2);
    assert.equal(addedColumn(tableInfo('sets')), 'date');
  });
  test('search, filter and sort; CSV follows what is shown; summary tiles', () => {
    let r = tableRows('sets', { sort: 'weight:desc' });
    assert.deepEqual(r.rows.map((x) => x.weight), [110, 105, 100, 80]);
    r = tableRows('sets', { q: '10' });
    assert.equal(r.matching, 3);
    r = tableRows('sets', { filter: { col: 'exercise', value: '2' } });
    assert.deepEqual(r.rows.map((x) => x.weight), [80]);
    r = tableRows('sets', { q: '%' });
    assert.equal(r.matching, 0); // the wildcard is searched as text
    const csv = tableCsvRows('sets', { sort: 'oldest' });
    assert.deepEqual(csv.header, ['id', 'exercise', 'weight', 'date']);
    assert.equal(csv.rows[0][2], 80);
    const tiles = tableSummary('sets', {}, { interfaces: IFACES });
    // 0.13.0 polish: short labels with the field as a second line, so nothing is cut off at phone width.
    assert.deepEqual(tiles.map((x) => [x.label, x.of]), [['Entries', ''], ['Average', 'weight'], ['Top', 'weight']]);
    assert.equal(tiles[2].value, 110);
    assert.deepEqual(sortOptions(tableInfo('sets'), linkColumns('sets', IFACES)).map((o) => o.id), ['newest', 'oldest', 'weight:desc', 'weight:asc']);
    assert.deepEqual(distinctValues('sets', 'exercise'), ['1', '2']);
    const f = fieldStats('sets', IFACES);
    assert.equal(f.find((x) => x.name === 'exercise').links, 'exercises');
    assert.equal(f.find((x) => x.name === 'id').locked, true);
  });
  test('edit with undo; the id column is refused', async () => {
    assert.throws(() => updateEntry('sets', 1, { id: 7 }), /entry number/);
    const u = updateEntry('sets', 1, { weight: '102.5' });
    assert.deepEqual(u.before, { weight: 100 });
    assert.equal(db.query('SELECT weight FROM sets WHERE id = 1')[0].weight, 102.5);
    await revertEntry('sets', 1, u.before);
    assert.equal(db.query('SELECT weight FROM sets WHERE id = 1')[0].weight, 100);
    assert.equal(db.query('SELECT COUNT(*) AS n FROM sets WHERE id = 7')[0].n, 0);
  });
  test('links to an entry, delete it alone, and undo brings it back with its id', async () => {
    assert.deepEqual(linksTo('exercises', 1, IFACES), [{ table: 'sets', count: 3 }]);
    assert.deepEqual(linksTo('exercises', 2, IFACES), [{ table: 'sets', count: 1 }]);
    assert.deepEqual(linksTo('sets', 1, IFACES), []);
    const d = deleteEntry('exercises', 1);
    assert.equal(db.query('SELECT COUNT(*) AS n FROM exercises')[0].n, 1);
    assert.equal(db.query('SELECT COUNT(*) AS n FROM sets')[0].n, 4); // the entries pointing to it stay
    restoreRows(d.captured);
    const back = db.query('SELECT * FROM exercises WHERE id = 1')[0];
    assert.equal(back.name, 'Squat');
  });
});
