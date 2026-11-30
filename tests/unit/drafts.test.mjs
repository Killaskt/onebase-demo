// js/drafts.js against fake-indexeddb and the vendored sql.js, set up the way gaps.test.mjs does it.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { DRAFTS_SQL, saveDraft, listDrafts, getDraft, deleteDraft, markInstalled, draftTitle, relTime } from '../../js/drafts.js';
import { META_SQL } from '../../js/seed.js';

async function boot() {
  db.setWritable(false);
  await db.claimWriter();
  await db.openFromStore();
  db.setWritable(true);
}
beforeEach(async () => { globalThis.indexedDB = new IDBFactory(); await boot(); });

const U = (text) => ({ role: 'user', text });
const A = (text) => ({ role: 'agent', text });
const SPEC = { name: 'Alley Leaderboard', needs: [], blocks: [] };
const tick = () => new Promise((r) => setTimeout(r, 3));

describe('saved new-interface chats', () => {
  test('the table is part of the meta tables', () => {
    assert.ok(META_SQL.includes(DRAFTS_SQL));
    assert.match(DRAFTS_SQL, /_ob_drafts/);
  });
  test('reading before the table exists is empty; saving creates it', async () => {
    assert.deepEqual(listDrafts(), []);
    assert.equal(getDraft('x'), null);
    assert.equal(await saveDraft({ id: 'a', chat: [U('hi')], spec: null }), 'a');
    assert.equal(listDrafts().length, 1);
  });
  test('nothing is saved for a chat without a user message', async () => {
    assert.equal(await saveDraft({ id: 'a', chat: [], spec: null }), null);
    assert.equal(await saveDraft({ id: 'a', chat: [A('welcome')], spec: null }), null);
    assert.equal(await saveDraft({ id: 'a', chat: [U('   ')], spec: null }), null);
    assert.deepEqual(listDrafts(), []);
    assert.equal(db.query("SELECT name FROM sqlite_master WHERE name = '_ob_drafts'").length, 0);
  });
  test('upsert keeps one row, created_at, and stores chat and spec as JSON', async () => {
    await saveDraft({ id: 'a', chat: [U('one')], spec: null });
    const first = getDraft('a');
    await tick();
    const chat = [U('one'), { role: 'agent', text: 'ok', brief: 'b', suggestions: ['s'], draft: true }];
    await saveDraft({ id: 'a', chat, spec: SPEC });
    assert.equal(listDrafts().length, 1);
    const d = getDraft('a');
    assert.deepEqual(d.chat, chat);
    assert.deepEqual(d.spec, SPEC);
    assert.equal(d.created_at, first.created_at);
    assert.ok(d.updated_at > first.updated_at);
    assert.equal(d.installed_as, null);
  });
  test('title: the app name, else the first user message trimmed', async () => {
    assert.equal(draftTitle([U('Track my plants')], null), 'Track my plants');
    assert.equal(draftTitle([A('x'), U('  Track\n my   plants ')], null), 'Track my plants');
    assert.equal(draftTitle([U('Track my plants')], SPEC), 'Alley Leaderboard');
    const long = draftTitle([U('a'.repeat(100))], null);
    assert.ok(long.length <= 40 && long.endsWith('…'));
    await saveDraft({ id: 'a', chat: [U('Track my plants')], spec: null });
    assert.equal(getDraft('a').title, 'Track my plants');
    await saveDraft({ id: 'a', chat: [U('Track my plants')], spec: SPEC });
    assert.equal(getDraft('a').title, 'Alley Leaderboard');
  });
  test('list is newest updated first', async () => {
    await saveDraft({ id: 'a', chat: [U('a')], spec: null });
    await tick();
    await saveDraft({ id: 'b', chat: [U('b')], spec: null });
    await tick();
    assert.deepEqual(listDrafts().map((d) => d.id), ['b', 'a']);
    await saveDraft({ id: 'a', chat: [U('a'), A('r')], spec: null });
    assert.deepEqual(listDrafts().map((d) => d.id), ['a', 'b']);
  });
  test('markInstalled sticks across saves of the same app and clears when the app changes', async () => {
    await saveDraft({ id: 'a', chat: [U('a')], spec: SPEC });
    await markInstalled('a', 'i123');
    assert.equal(getDraft('a').installed_as, 'i123');
    await saveDraft({ id: 'a', chat: [U('a'), A('more')], spec: SPEC });
    assert.equal(getDraft('a').installed_as, 'i123');
    await saveDraft({ id: 'a', chat: [U('a'), A('more'), U('b')], spec: { ...SPEC, name: 'V2' } });
    assert.equal(getDraft('a').installed_as, null);
  });
  test('delete removes only that chat; deleting a missing one is fine', async () => {
    await saveDraft({ id: 'a', chat: [U('a')], spec: null });
    await saveDraft({ id: 'b', chat: [U('b')], spec: null });
    await deleteDraft('a');
    await deleteDraft('zzz');
    assert.deepEqual(listDrafts().map((d) => d.id), ['b']);
    assert.equal(getDraft('a'), null);
  });
  test('relTime', () => {
    const now = Date.parse('2026-06-10T12:00:00Z');
    assert.equal(relTime('2026-06-10T11:59:40Z', now), 'Just now');
    assert.equal(relTime('2026-06-10T11:55:00Z', now), '5 min ago');
    assert.equal(relTime('2026-06-10T09:00:00Z', now), '3 h ago');
    assert.equal(relTime('2026-06-09T09:00:00Z', now), 'Yesterday');
    assert.equal(relTime('2026-06-07T09:00:00Z', now), '3 days ago');
    assert.equal(relTime('nope', now), '');
  });
});
