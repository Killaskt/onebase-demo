// The pure helpers behind the minimal chat (js/unified.js): the location pill and the box's hint, the empty
// state, inline permission card wording and the line it collapses to, the per-turn summary line, the compact build
// card, the Chats list kept on this device, the two settings and the suggestion chips above the message box.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  locationLabel, placeholderFor, emptyState, HOME_CHIPS, consentText, decisionLine, workedFor, turnSummary, buildSummary,
  changesLine, sizeLine, questionRecord, readChats, writeChat, apiFromItems, chatList, QUESTION_CHATS_MAX, CHATS_KEY,
  PERM_KEY, DETAIL_KEY, readSetting, contextChips,
} from '../../js/unified.js';

const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
};
const SPEND = { name: 'Spend Log', needs: [{ slot: 'spend', columns: [{ key: 'item', kind: 'text' }, { key: 'amount', kind: 'currency' }] }] };

describe('where the chat is', () => {
  test('the location pill: Home, in an app, a new app, editing an app', () => {
    assert.equal(locationLabel({ mode: 'any' }), 'Home');
    assert.equal(locationLabel({ mode: 'any', onScreenName: 'Spend Log' }), 'in Spend Log');
    assert.equal(locationLabel({ mode: 'build', onScreenName: 'Spend Log' }), 'New app');
    assert.equal(locationLabel({ mode: 'edit', scopeName: 'Bowling Scorer' }), 'Editing Bowling Scorer');
    assert.equal(locationLabel({ mode: 'edit' }), 'Home');
  });
  test('the message box hint follows the place and the path', () => {
    assert.equal(placeholderFor({ mode: 'any' }), 'Ask or describe an app…');
    assert.equal(placeholderFor({ mode: 'any', onScreenName: 'Gym' }), 'Ask about Gym…');
    assert.equal(placeholderFor({ mode: 'any', path: 'scripted' }), 'Try an example below…');
    assert.equal(placeholderFor({ mode: 'build' }), 'Describe an app…');
    assert.equal(placeholderFor({ mode: 'build', pin: { name: 'X' } }), 'Refine it, or describe a change…');
    assert.equal(placeholderFor({ mode: 'edit', scopeName: 'Gym' }), 'Describe a change to Gym…');
  });
  test('the empty state is one line; in an app its ideas come from the app\'s own columns', () => {
    assert.deepEqual(emptyState({}), { line: 'Ask about your apps, or describe a new one.', chips: HOME_CHIPS });
    const e = emptyState({ onScreen: SPEND });
    assert.equal(e.line, 'Ask about Spend Log or describe a change.');
    assert.deepEqual(e.chips, ['What is my total amount?', 'Add a notes field']);
    assert.equal(emptyState({ onScreen: { name: 'Calc', needs: [] } }).chips[0], 'What does Calc do?');
  });
});

describe('inline permission cards', () => {
  test('a short question, one line of what exactly, and the line it collapses to', () => {
    const ins = consentText({ op: 'insert', app: 'Expense Log', params: [['item', 'Taxi'], ['amount', 30]] });
    assert.deepEqual(ins, { title: 'Add 1 entry to Expense Log?', detail: 'item Taxi · amount 30', short: 'add 1 entry to Expense Log' });
    assert.equal(decisionLine('done', ins.short), 'Allowed · add 1 entry to Expense Log');
    assert.equal(decisionLine('auto', ins.short), 'Allowed · add 1 entry to Expense Log');
    assert.equal(decisionLine('denied', ins.short), 'Denied · add 1 entry to Expense Log');
    assert.equal(decisionLine('done', 'unsaved draft X', 'Replace it'), 'Replace it · unsaved draft X');
  });
  test('reads say what leaves: totals only, or the values with your key', () => {
    const agg = consentText({ op: 'aggregate', app: 'Gym', what: 'Work out a count' });
    assert.equal(agg.title, 'Read your Gym?');
    assert.equal(agg.detail, 'Totals only (work out a count). Your entries stay on this phone.');
    const q = consentText({ op: 'query', app: 'Gym', rows: 25, columns: ['exercise', 'reps'] });
    assert.equal(q.detail, 'The values: 25 entries (exercise, reps), sent to Claude with your key.');
  });
  test('deletes and changes count entries; params stay exact', () => {
    const del = consentText({ op: 'delete', app: 'Gym', rows: 2, params: [['exercise', 'Squat']], lines: ['Rows: 1, 3'] });
    assert.equal(del.title, 'Delete 2 entries from Gym?');
    assert.equal(del.detail, 'exercise Squat · Rows: 1, 3');
    assert.equal(consentText({ op: 'update', app: 'Gym', rows: 1, lines: ['reps 8 → 9'] }).title, 'Change 1 entry in Gym?');
  });
  test('a compare keeps both sides, lag and range on the card', () => {
    const c = consentText({ op: 'compare', a: 'Sleep', b: 'Gym', bucket: 'day', params: [['a', 'avg of hours'], ['b', 'sum of volume'], ['bucket', 'day'], ['lag', 'none'], ['range', 'last 30 days']], lines: ['No rows.'] });
    assert.equal(c.title, 'Compare Sleep with Gym?');
    assert.equal(c.detail, 'avg of hours vs sum of volume · last 30 days. No rows.');
    const lag = consentText({ op: 'compare', a: 'A', b: 'B', bucket: 'week', params: [['a', 'x'], ['b', 'y'], ['lag', 'week after']] });
    assert.equal(lag.detail, 'x vs y · lag: week after. Totals only.');
  });
  test('builds, edits and the draft question', () => {
    assert.equal(consentText({ op: 'build', request: 'a plant log' }).title, 'Build a new app?');
    assert.equal(consentText({ op: 'build', request: 'a plant log' }).detail, '“a plant log”');
    assert.equal(consentText({ op: 'edit', app: 'Gym', request: 'add mood' }).title, 'Change Gym?');
    assert.equal(consentText({ op: 'choice', pin: 'Stock What-If' }).title, 'Unsaved draft: Stock What-If');
  });
});

describe('the summary line of a turn', () => {
  test('names what happened and the model', () => {
    assert.equal(turnSummary([{ role: 'consent', status: 'done', op: 'aggregate', app: 'Spend Log' }]), 'Read Spend Log · Haiku');
    assert.equal(turnSummary([{ role: 'consent', status: 'auto', op: 'insert', app: 'Spend Log' }, { role: 'consent', status: 'auto', op: 'delete', app: 'Spend Log', rows: 2 }]), 'Changed 3 entries · Haiku');
    assert.equal(turnSummary([{ role: 'consent', status: 'denied', op: 'insert', app: 'X' }]), 'Denied 1 · Haiku');
    assert.equal(turnSummary([{ role: 'consent', status: 'done', op: 'build' }]), 'Handed to the builder · Haiku');
    assert.equal(turnSummary([{ role: 'consent', status: 'done', op: 'compare', a: 'Sleep', b: 'Gym' }], { model: 'Sonnet' }), 'Compared Sleep with Gym · Sonnet');
    assert.equal(turnSummary([], { model: '' }), 'Thought for a moment');
    assert.equal(turnSummary([{ role: 'consent', status: 'done', op: 'query', app: 'A' }, { role: 'consent', status: 'done', op: 'query', app: 'B' }]), 'Read 2 apps · Haiku');
  });
  test('the minimal level: how long it worked', () => {
    assert.equal(workedFor(4200), 'Worked for 4s');
    assert.equal(workedFor(100), 'Worked for 1s');
    assert.equal(workedFor(75_000), 'Worked for 1m 15s');
    assert.equal(workedFor(undefined), 'Done');
  });
  test('builder results: the model note moves to the summary line', () => {
    assert.equal(buildSummary({ kind: 'edit', model: 'Haiku' }), 'Changed with Haiku');
    assert.equal(buildSummary({ kind: 'edit', model: 'Sonnet', redone: true }), 'Redone with Sonnet after a check');
    assert.equal(buildSummary({ kind: 'new', model: 'Sonnet' }), 'Made with Sonnet');
    assert.equal(buildSummary({ kind: 'new', draft: {} }), 'Planned · built · checked');
    assert.equal(buildSummary({ kind: 'edit', changes: ['x'] }), 'Planned · changed · checked');
    assert.equal(buildSummary({ error: 'nope', model: 'Haiku' }), '');
  });
  test('What changed is one line; the compact card says its size', () => {
    assert.equal(changesLine([]), '');
    assert.equal(changesLine(['Home: added a note']), 'Home: added a note');
    assert.equal(changesLine(['a', 'b', 'c']), 'a (+2 more)');
    assert.equal(sizeLine({ screens: [{}, {}], needs: [{}] }), '2 screens · 1 table');
    assert.equal(sizeLine({ needs: [] }), '1 screen · no tables');
  });
});

describe('Chats kept on this device', () => {
  const chat = (id, n = 1) => ({ id, allowAll: false, items: [{ role: 'user', text: `question ${id}` }, ...Array.from({ length: n }, () => ({ role: 'agent', text: 'answer' })), { role: 'consent', text: 'x' }] });
  test('only answered chats are kept, as text', () => {
    assert.equal(questionRecord({ id: 'a', items: [{ role: 'user', text: 'hi' }] }), null);
    const r = questionRecord(chat('a'), 5);
    assert.deepEqual(r, { id: 'a', title: 'question a', updated: 5, items: [{ role: 'user', text: 'question a' }, { role: 'agent', text: 'answer' }], allowAll: false });
    const long = questionRecord({ id: 'b', items: [{ role: 'user', text: 'x'.repeat(80) }, { role: 'agent', text: 'ok' }] });
    assert.equal(long.title.length, 60);
    assert.ok(long.title.endsWith('…'));
  });
  test('newest first, replaced by id, capped at the last 20; bad storage is an empty list', () => {
    const s = store();
    for (let k = 0; k < QUESTION_CHATS_MAX + 3; k++) writeChat(s, questionRecord(chat(`c${k}`), k));
    let list = readChats(s);
    assert.equal(list.length, QUESTION_CHATS_MAX);
    assert.equal(list[0].id, `c${QUESTION_CHATS_MAX + 2}`);
    writeChat(s, questionRecord(chat('c5'), 1000));
    list = readChats(s);
    assert.equal(list[0].id, 'c5');
    assert.equal(list.filter((r) => r.id === 'c5').length, 1);
    assert.deepEqual(readChats(store({ [CHATS_KEY]: '{not json' })), []);
    assert.deepEqual(readChats(store({ [CHATS_KEY]: '[{"id":1}]' })), []);
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    assert.doesNotThrow(() => writeChat(full, questionRecord(chat('z'))));
  });
  test('a reopened chat gives the model its questions and answers back', () => {
    const api = apiFromItems([{ role: 'user', text: 'q1' }, { role: 'agent', text: 'a1' }, { role: 'user', text: 'unanswered' }, { role: 'user', text: 'q2' }, { role: 'note', text: 'n' }, { role: 'agent', text: 'a2' }]);
    assert.deepEqual(api, [
      { role: 'user', content: 'q1' }, { role: 'assistant', content: [{ type: 'text', text: 'a1' }] },
      { role: 'user', content: 'q2' }, { role: 'assistant', content: [{ type: 'text', text: 'a2' }] },
    ]);
  });
  test('the panel lists questions, drafts and app chats together, newest first', () => {
    const rows = chatList({
      questions: [{ id: 'q', title: 'How much?', updated: Date.parse('2026-12-10T10:00:00Z') }],
      drafts: [{ id: 'd', title: 'Stock What-If', updated_at: '2026-12-10T11:00:00Z' }],
      apps: [{ id: 'i', name: 'Gym', at: null }],
    });
    assert.deepEqual(rows.map((r) => [r.kind, r.title, r.sub]), [['draft', 'Stock What-If', 'New app'], ['question', 'How much?', 'Question'], ['app', 'Changes to Gym', 'Gym']]);
  });
});

describe('settings and suggestions', () => {
  test('Ask first / Allow all and Detailed / Minimal: known values only, safe defaults', () => {
    assert.equal(PERM_KEY, 'onebase.agentPerm');
    assert.equal(DETAIL_KEY, 'onebase.agentDetail');
    assert.equal(readSetting(store(), DETAIL_KEY, ['detailed', 'minimal'], 'detailed'), 'detailed');
    assert.equal(readSetting(store({ [DETAIL_KEY]: 'minimal' }), DETAIL_KEY, ['detailed', 'minimal'], 'detailed'), 'minimal');
    assert.equal(readSetting(store({ [DETAIL_KEY]: 'loud' }), DETAIL_KEY, ['detailed', 'minimal'], 'detailed'), 'detailed');
    assert.equal(readSetting({ getItem: () => { throw new Error('blocked'); } }, PERM_KEY, ['ask', 'all'], 'ask'), 'ask');
  });
  test('chips: 2 to 4, by place; open-ended ones fill the box', () => {
    const cases = [
      contextChips({}),
      contextChips({ onScreen: SPEND }),
      contextChips({ mode: 'edit', scopeName: 'Gym' }),
      contextChips({ mode: 'build' }),
      contextChips({ mode: 'build', pin: { name: 'X' } }),
      contextChips({ pin: { name: 'X' } }),
      contextChips({ suggestions: ['Add a chart of scores', 'Show my best game', 'third'] }),
    ];
    for (const c of cases) {
      assert.ok(c.length >= 2 && c.length <= 4, JSON.stringify(c));
      assert.equal(new Set(c.map((x) => x.text)).size, c.length);
      for (const x of c) if (x.text.endsWith('…')) assert.equal(typeof x.fill, 'string');
    }
    assert.deepEqual(cases[0].map((x) => x.text), [...HOME_CHIPS, 'Compare two apps…']);
    assert.equal(cases[1][0].text, 'What is my total amount?');
    assert.deepEqual(cases[2].map((x) => x.text), ['Add a field…', 'Change the look', 'Add a chart', 'Rename it…']);
    assert.deepEqual(cases[4][0], { text: 'Preview', act: 'preview' });
    assert.deepEqual(cases[6].slice(0, 2), [{ text: 'Add a chart of scores', next: true }, { text: 'Show my best game', next: true }]);
  });
});
