// The pure decisions behind the one chat sheet (js/unified.js): routing, hand-offs, the pinned draft and its
// save-or-replace question, and saved transcripts as chat items.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { entryMode, routeMessage, draftPin, applyDraftChoice, DRAFT_CHOICES, resolveHandoff, sceneLine, itemsFromBuilderChat, REQUEST_MAX } from '../../js/unified.js';

describe('entry and routing', () => {
  test('each door opens the one chat in its mode', () => {
    assert.deepEqual(entryMode('button'), { mode: 'any', scope: null });
    assert.deepEqual(entryMode('tile'), { mode: 'build', scope: null });
    assert.deepEqual(entryMode('draft'), { mode: 'build', scope: null });
    assert.deepEqual(entryMode('edit', { ifaceId: 'i1' }), { mode: 'edit', scope: 'i1' });
    assert.deepEqual(entryMode('edit'), { mode: 'any', scope: null }); // no app to scope to
  });
  test('build mode builds, edit mode edits the scoped app, any mode goes to the chat model', () => {
    assert.deepEqual(routeMessage({ mode: 'build' }), { target: 'builder', kind: 'new' });
    assert.deepEqual(routeMessage({ mode: 'edit', scope: 'i1' }), { target: 'builder', kind: 'edit', iface: 'i1' });
    assert.deepEqual(routeMessage({ mode: 'edit' }), { target: 'chat' });
    assert.deepEqual(routeMessage({ mode: 'any' }), { target: 'chat' });
  });
});

describe('hand-offs from the chat model', () => {
  test('on Home a build request is a new app; inside an app an edit names the app', () => {
    assert.deepEqual(resolveHandoff({ tool: 'onebase__build_interface', input: { request: ' a tip splitter ' } }), { ok: true, kind: 'new', request: 'a tip splitter', pin: null });
    assert.deepEqual(resolveHandoff({ tool: 'onebase__edit_interface', input: { interface: 'i1', request: 'add mood' }, ifaceIds: ['i1', 'i2'] }), { ok: true, kind: 'edit', request: 'add mood', iface: 'i1' });
  });
  test('refuses an empty request, an unknown app and an unknown tool', () => {
    assert.equal(resolveHandoff({ tool: 'onebase__build_interface', input: { request: '  ' } }).ok, false);
    assert.equal(resolveHandoff({ tool: 'onebase__build_interface', input: null }).ok, false);
    assert.equal(resolveHandoff({ tool: 'onebase__edit_interface', input: { interface: 'nope', request: 'x' }, ifaceIds: ['i1'] }).ok, false);
    assert.equal(resolveHandoff({ tool: 'onebase__other', input: { request: 'x' } }).ok, false);
  });
  test('the request is capped', () => {
    const r = resolveHandoff({ tool: 'onebase__build_interface', input: { request: 'x'.repeat(5000) } });
    assert.equal(r.request.length, REQUEST_MAX);
  });
  test('an unsaved draft is returned as the pin that needs a decision', () => {
    const build = { id: 'd1', chat: [], draft: { name: 'Stock', description: 'd', icon: '📈' }, installedId: null };
    const r = resolveHandoff({ tool: 'onebase__build_interface', input: { request: 'tips' }, build });
    assert.equal(r.pin.name, 'Stock');
    // A saved draft does not ask.
    assert.equal(resolveHandoff({ tool: 'onebase__build_interface', input: { request: 'tips' }, build: { ...build, installedId: 'i9' } }).pin, null);
  });
});

describe('the pinned draft', () => {
  test('pinned only while it has an app that is not installed', () => {
    assert.equal(draftPin(null), null);
    assert.equal(draftPin({ id: 'd', draft: null, installedId: null }), null);
    assert.equal(draftPin({ id: 'd', draft: { name: 'A' }, installedId: 'i1' }), null);
    assert.deepEqual(draftPin({ id: 'd', draft: { name: 'A' }, installedId: null }), { id: 'd', name: 'A', description: '', icon: null });
    assert.equal(draftPin({ id: 'd', draft: {}, installedId: null }).name, 'Untitled app');
  });
  test('save first, replace or cancel', () => {
    assert.deepEqual(DRAFT_CHOICES.map((c) => c.id), ['save', 'replace', 'cancel']);
    assert.deepEqual(applyDraftChoice('save', 'r'), { action: 'save-first', request: 'r' });
    assert.deepEqual(applyDraftChoice('replace', 'r'), { action: 'build', request: 'r', unpin: true });
    assert.deepEqual(applyDraftChoice('cancel', 'r'), { action: 'none' });
    assert.deepEqual(applyDraftChoice('anything else', 'r'), { action: 'none' });
  });
});

describe('scene line and saved transcripts', () => {
  test('says where the person is', () => {
    assert.match(sceneLine({ mode: 'build' }), /Building a new app/);
    assert.match(sceneLine({ mode: 'build', pin: { name: 'Stock' } }), /Refining your draft: Stock/);
    assert.match(sceneLine({ mode: 'edit', scopeName: 'Bowling' }), /Changing Bowling/);
    assert.match(sceneLine({ mode: 'any', onScreenName: 'Bowling' }), /You are in Bowling/);
    assert.match(sceneLine({ mode: 'any' }), /Ask about anything/);
  });
  test('a saved draft and an edit chat become user bubbles and build cards; nothing is dropped', () => {
    const chat = [{ role: 'user', text: 'make it' }, { role: 'agent', text: 'done', brief: 'b', draft: { name: 'A' } }, { role: 'user', text: 'bigger' }, { role: 'agent', text: 'ok', error: true }, null, { role: 'user' }];
    const items = itemsFromBuilderChat(chat, { draftId: 'd1' });
    assert.deepEqual(items.map((i) => i.role), ['user', 'build', 'user', 'build']);
    assert.equal(items[1].draftId, 'd1');
    assert.equal(items[1].kind, 'new');
    assert.equal(items[1].brief, 'b');
    const edit = itemsFromBuilderChat([{ role: 'agent', text: 'x', changes: ['c'], version: 3, model: 'haiku' }], { ifaceId: 'i1' });
    assert.equal(edit[0].kind, 'edit');
    assert.equal(edit[0].ifaceId, 'i1');
    assert.equal(edit[0].version, 3);
    assert.deepEqual(itemsFromBuilderChat(undefined), []);
  });
});
