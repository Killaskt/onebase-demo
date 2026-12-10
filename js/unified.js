// One agent, aware of where you are (docs/unified-agent.md). The pure decisions behind the one chat sheet, with no DOM
// and no database, so they can be tested on their own (tests/unit/unified.test.mjs):
//
//   - which way a typed message goes (the chat model, or straight to the builder),
//   - what a build or edit hand-off from the chat model means, given where the person is,
//   - the unsaved draft that stays pinned at the top of the chat, and the "save first or replace" question,
//   - turning a saved builder transcript (a New interface draft, or an app's edit chat) into chat items.
//
// Models do not change here: chat is Haiku, new apps Sonnet, edits Haiku first with the one-time Sonnet retry (agent.js).

export const MODES = ['any', 'build', 'edit'];

// How the chat sheet opens, by the door the person used.
//   button: the agent button. Ready for anything; on Home it can build a new app, inside an app it edits that app.
//   tile:   the New interface tile. The same chat in build mode (starter ideas), every message goes to the builder.
//   edit:   Edit with agent in an app's drawer. The same chat scoped to that app, every message goes to the builder.
//   draft:  a saved New interface chat reopened from Recent chats: build mode on that draft.
export function entryMode(entry, { ifaceId = null } = {}) {
  if (entry === 'tile' || entry === 'draft') return { mode: 'build', scope: null };
  if (entry === 'edit' && ifaceId) return { mode: 'edit', scope: ifaceId };
  return { mode: 'any', scope: null };
}

// Which way a typed message goes. In build mode every message builds or refines the draft, in edit mode it changes the
// scoped app, and in "any" mode the chat model reads it (a question is answered, a request is handed to the builder).
// The builder only ever gets the request plus the current draft or spec, never the chat's other messages.
export function routeMessage({ mode, scope = null }) {
  if (mode === 'build') return { target: 'builder', kind: 'new' };
  if (mode === 'edit' && scope) return { target: 'builder', kind: 'edit', iface: scope };
  return { target: 'chat' };
}

// ---------- the unsaved draft ----------
// A build session is { id, chat: builder transcript, draft: spec | null, installedId: id | null }.
// It is pinned (with Save and Discard) while it has an app and that app is not installed yet.
export function draftPin(build) {
  if (!build || !build.draft || build.installedId) return null;
  const d = build.draft;
  return { id: build.id, name: String(d.name || 'Untitled app'), description: String(d.description || ''), icon: d.icon || null };
}

// What the person can answer when a second build request arrives while a draft is unsaved.
export const DRAFT_CHOICES = [
  { id: 'save', label: 'Save it first' },
  { id: 'replace', label: 'Replace it' },
  { id: 'cancel', label: 'Cancel' },
];
// 'save' installs the pinned draft first and builds the new request afterwards; 'replace' unpins the draft (it stays in
// Recent chats, nothing is deleted) and builds the new request; 'cancel' does neither.
export function applyDraftChoice(choice, request) {
  if (choice === 'save') return { action: 'save-first', request };
  if (choice === 'replace') return { action: 'build', request, unpin: true };
  return { action: 'none' };
}

// A hand-off from the chat model (onebase__build_interface / onebase__edit_interface), resolved against where the
// person is. On Home a build request makes a new app; an edit names the app it changes. Returns
//   { ok: false, error }                         the tool result says what was wrong
//   { ok: true, kind: 'new', request, pin }      pin: the unsaved draft that needs a decision first, or null
//   { ok: true, kind: 'edit', request, iface }
export const REQUEST_MAX = 500;
export function resolveHandoff({ tool, input, ifaceIds = [], build = null }) {
  const request = String((input && input.request) || '').trim().slice(0, REQUEST_MAX);
  if (!request) return { ok: false, error: 'request is required.' };
  if (tool === 'onebase__build_interface') return { ok: true, kind: 'new', request, pin: draftPin(build) };
  if (tool === 'onebase__edit_interface') {
    const id = input && input.interface;
    if (!ifaceIds.includes(id)) return { ok: false, error: 'No installed interface has that id.' };
    return { ok: true, kind: 'edit', request, iface: id };
  }
  return { ok: false, error: 'Unknown tool.' };
}

// Where the person is, for the line under the chat's title.
export function sceneLine({ mode, scopeName = null, onScreenName = null, pin = null }) {
  if (mode === 'build') return pin ? `Refining your draft: ${pin.name}` : 'Building a new app. Describe what you want.';
  if (mode === 'edit' && scopeName) return `Changing ${scopeName}. Describe a change.`;
  if (onScreenName) return `You are in ${onScreenName}. Ask about it, or describe a change.`;
  return 'Ask about anything, or describe a new app.';
}

// ---------- saved transcripts as chat items ----------
// A New interface draft keeps its builder transcript as [{ role: 'user' | 'agent', text, brief?, suggestions?, draft?, error? }]
// and an app keeps its edit chat as [{ role, text, tag?, changes?, version?, model?, redone?, error?, brief?, suggestions? }].
// The chat shows both as a user bubble followed by a build card. `ifaceId` / `draftId` say which app or draft a card is about.
export function itemsFromBuilderChat(chat, { ifaceId = null, draftId = null } = {}) {
  const out = [];
  for (const m of Array.isArray(chat) ? chat : []) {
    if (!m || typeof m.text !== 'string') continue;
    if (m.role === 'user') { out.push({ role: 'user', text: m.text }); continue; }
    const card = { role: 'build', kind: ifaceId ? 'edit' : 'new', text: m.text };
    if (ifaceId) card.ifaceId = ifaceId;
    if (draftId) card.draftId = draftId;
    for (const k of ['brief', 'suggestions', 'tag', 'changes', 'version', 'model', 'redone', 'error', 'draft']) if (m[k] !== undefined && m[k] !== false) card[k] = m[k];
    out.push(card);
  }
  return out;
}

// The model-facing builder transcript of a draft, reduced to what the builder takes: [{ role, text }].
export const builderMessages = (chat) => chat.map(({ role, text }) => ({ role, text }));

// ---------- the minimal chat look (docs/unified-agent.md "Chat look") ----------

// The location pill in the chat's header: where the next message is about. Build and edit modes say so instead.
export function locationLabel({ mode, scopeName = null, onScreenName = null }) {
  if (mode === 'build') return 'New app';
  if (mode === 'edit' && scopeName) return `Editing ${scopeName}`;
  return onScreenName ? `in ${onScreenName}` : 'Home';
}

// The message box's hint, by where the person is.
export function placeholderFor({ mode, scopeName = null, onScreenName = null, pin = null, path = 'own' }) {
  if (mode === 'build') return pin ? 'Refine it, or describe a change…' : 'Describe an app…';
  if (mode === 'edit' && scopeName) return `Describe a change to ${scopeName}…`;
  if (path === 'scripted') return 'Try an example below…';
  return onScreenName ? `Ask about ${onScreenName}…` : 'Ask or describe an app…';
}

// The empty chat: one line and a few suggestions. In an app the suggestions come from its name and tables only (no AI call).
export const HOME_CHIPS = ['What do I have?', 'Build a habit tracker', 'Which app has the most entries?'];
export function emptyState({ onScreen = null }) {
  if (!onScreen) return { line: 'Ask about your apps, or describe a new one.', chips: HOME_CHIPS };
  const name = String(onScreen.name || 'this app');
  const cols = (onScreen.needs || []).flatMap((n) => (n && Array.isArray(n.columns) ? n.columns : []));
  const num = cols.find((c) => c && (c.kind === 'number' || c.kind === 'currency'));
  const label = (k) => String(k).replace(/_/g, ' ');
  const ask = num ? `What is my total ${label(num.key)}?` : (onScreen.needs || []).length ? `How many entries are in ${name}?` : `What does ${name} do?`;
  const change = cols.some((c) => c && c.key === 'note') ? 'Add a chart' : (onScreen.needs || []).length ? 'Add a notes field' : 'Add another input';
  return { line: `Ask about ${name} or describe a change.`, chips: [ask, change] };
}

// An inline permission card: a short question, one line of what exactly, and the one grey line it collapses to once
// answered. `card` is what the app knows about the call:
//   { op: 'aggregate'|'query'|'navigate'|'insert'|'update'|'delete'|'compare'|'build'|'edit'|'choice',
//     app, rows, params: [[k, v]], lines: [..], request, a, b, bucket, pin }
const lower = (t) => String(t).charAt(0).toLowerCase() + String(t).slice(1);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function consentText(card) {
  const app = card.app || 'this app';
  const params = (card.params || []).map(([k, v]) => `${k} ${v}`).join(' · ');
  const lines = (card.lines || []).join(' · ');
  switch (card.op) {
    case 'aggregate': return { title: `Read your ${app}?`, detail: `Totals only (${lower(card.what || 'one number')}${params ? `, ${params}` : ''}). Your entries stay on this phone.`, short: `read ${app} totals` };
    case 'query': return { title: `Read your ${app}?`, detail: `The values: ${plural(card.rows || 0, 'entry', 'entries')}${card.columns ? ` (${card.columns.join(', ')})` : ''}, sent to Claude with your key.${params ? ` ${params}` : ''}`, short: `read ${app} values` };
    case 'navigate': return { title: `Open ${app}?`, detail: card.what || 'Opens a screen.', short: `open ${app}` };
    case 'insert': return { title: `Add 1 entry to ${app}?`, detail: params || 'An empty entry.', short: `add 1 entry to ${app}` };
    case 'update': return { title: `Change ${plural(card.rows || 1, 'entry', 'entries')} in ${app}?`, detail: lines || params, short: `change ${plural(card.rows || 1, 'entry', 'entries')} in ${app}` };
    case 'delete': return { title: `Delete ${plural(card.rows || 1, 'entry', 'entries')} from ${app}?`, detail: [params, lines].filter(Boolean).join(' · '), short: `delete ${plural(card.rows || 1, 'entry', 'entries')} from ${app}` };
    case 'compare': {
      // The exact sides stay on the card: what is computed on each side, the bucket, any lag and the range.
      const pm = Object.fromEntries(card.params || []);
      const what = [pm.a && pm.b ? `${pm.a} vs ${pm.b}` : `by ${card.bucket}`, pm.lag && pm.lag !== 'none' ? `lag: ${pm.lag}` : '', pm.range || ''].filter(Boolean).join(' · ');
      return { title: `Compare ${card.a} with ${card.b}?`, detail: `${what}. ${lines || 'Totals only.'}`, short: `compare ${card.a} with ${card.b}` };
    }
    case 'build': return { title: 'Build a new app?', detail: `“${card.request}”`, short: `build “${card.request}”` };
    case 'edit': return { title: `Change ${app}?`, detail: `“${card.request}”`, short: `change ${app}` };
    case 'choice': return { title: `Unsaved draft: ${card.pin}`, detail: 'Save it first, or replace it? A replaced draft stays in Chats.', short: `unsaved draft ${card.pin}` };
    default: return { title: `Use ${app}?`, detail: params, short: `use ${app}` };
  }
}
// The grey line an answered card collapses to.
export function decisionLine(status, short, chosen = '') {
  if (chosen) return `${chosen} · ${short}`;
  if (status === 'denied') return `Denied · ${short}`;
  return `Allowed · ${short}`;
}

// "Worked for 4s": the minimal summary of a turn.
export function workedFor(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'Done';
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `Worked for ${s}s` : `Worked for ${Math.floor(s / 60)}m ${s % 60}s`;
}

// One short line for everything the agent did in a chat turn (tool calls, permissions, thinking), shown above the
// reply and tappable for the details. `trace` is the turn's consent and action items.
export function turnSummary(trace, { model = 'Haiku' } = {}) {
  const decided = trace.filter((t) => t.role === 'consent');
  const read = new Set();
  const changed = [];
  let compared = null;
  let built = null;
  let denied = 0;
  for (const t of decided) {
    if (t.status === 'denied') { denied++; continue; }
    if (t.op === 'aggregate' || t.op === 'query' || t.op === 'navigate') read.add(t.app);
    else if (t.op === 'compare') compared = `Compared ${t.a} with ${t.b}`;
    else if (t.op === 'build') built = 'Handed to the builder';
    else if (t.op === 'edit') built = `Handed ${t.app} to the builder`;
    else if (['insert', 'update', 'delete'].includes(t.op)) changed.push(t.rows || 1);
  }
  const parts = [];
  if (read.size) parts.push(read.size === 1 ? `Read ${[...read][0]}` : `Read ${read.size} apps`);
  if (compared) parts.push(compared);
  const n = changed.reduce((a, b) => a + b, 0);
  if (n) parts.push(`changed ${plural(n, 'entry', 'entries')}`);
  if (built) parts.push(built);
  if (denied) parts.push(`denied ${denied}`);
  if (!parts.length) parts.push('Thought for a moment');
  if (model) parts.push(model);
  const s = parts.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// The summary line of a builder result: what the pipeline did and the model note.
export function buildSummary(m) {
  if (m.error) return '';
  if (m.model) return m.redone ? `Redone with ${m.model} after a check` : m.kind === 'edit' ? `Changed with ${m.model}` : `Made with ${m.model}`;
  if (m.kind === 'new') return m.draft || m.brief ? 'Planned · built · checked' : '';
  return m.changes && m.changes.length ? 'Planned · changed · checked' : m.brief ? 'Planned' : '';
}

// One line for "What changed": the first change and how many more.
export function changesLine(changes) {
  if (!changes || !changes.length) return '';
  return changes.length === 1 ? changes[0] : `${changes[0]} (+${changes.length - 1} more)`;
}

// "2 screens · 1 table" for the compact build card.
export function sizeLine(spec) {
  const screens = spec && Array.isArray(spec.screens) ? spec.screens.length : 1;
  const tables = spec && Array.isArray(spec.needs) ? spec.needs.length : 0;
  return `${plural(screens, 'screen', 'screens')} · ${tables ? plural(tables, 'table', 'tables') : 'no tables'}`;
}

// ---------- chats (the Chats panel) ----------
// Home question chats are kept on this device in localStorage, text only, the last QUESTION_CHATS_MAX of them. Build
// drafts (_ob_drafts) and app edit chats (_ob_interfaces.chat) are already kept in the database; the panel lists all three.
export const QUESTION_CHATS_MAX = 20;
export const CHATS_KEY = 'onebase.agentChats';
const TEXT_ROLES = ['user', 'agent', 'note'];
export function questionRecord(c, now = Date.now()) {
  const items = (c.items || []).filter((m) => TEXT_ROLES.includes(m.role) && typeof m.text === 'string' && m.text).map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }));
  if (!items.some((m) => m.role === 'agent')) return null; // only chats the chat model answered
  const first = items.find((m) => m.role === 'user');
  const title = first ? (first.text.length > 60 ? `${first.text.slice(0, 59)}…` : first.text) : 'Chat';
  return { id: c.id, title, updated: now, items, allowAll: !!c.allowAll };
}
export function readChats(storage) {
  try {
    const v = JSON.parse(storage.getItem(CHATS_KEY));
    return Array.isArray(v) ? v.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.items)) : [];
  } catch { return []; }
}
// Adds or replaces one chat (newest first, capped). Returns the new list.
export function writeChat(storage, rec) {
  if (!rec) return readChats(storage);
  const list = [rec, ...readChats(storage).filter((r) => r.id !== rec.id)].sort((a, b) => b.updated - a.updated).slice(0, QUESTION_CHATS_MAX);
  try { storage.setItem(CHATS_KEY, JSON.stringify(list)); } catch { /* full or private mode: the chat just isn't kept */ }
  return list;
}
// The model-facing history rebuilt from a kept chat's text: each question with the answer that followed it.
export function apiFromItems(items) {
  const out = [];
  for (let k = 0; k < items.length; k++) {
    const m = items[k];
    if (m.role !== 'user') continue;
    const a = items.slice(k + 1).find((x) => x.role === 'agent' || x.role === 'user');
    if (a && a.role === 'agent') out.push({ role: 'user', content: m.text }, { role: 'assistant', content: [{ type: 'text', text: a.text }] });
  }
  return out;
}
// The Chats panel, newest first: kept question chats, build drafts and app edit chats.
//   questions: [{ id, title, updated(ms) }], drafts: [{ id, title, updated_at(ISO), sub }], apps: [{ id, name, at(ISO|null) }]
export function chatList({ questions = [], drafts = [], apps = [] }) {
  const t = (x) => { const n = typeof x === 'number' ? x : Date.parse(x); return Number.isFinite(n) ? n : 0; };
  const rows = [
    ...questions.map((q) => ({ kind: 'question', id: q.id, title: q.title, at: t(q.updated), sub: 'Question' })),
    ...drafts.map((d) => ({ kind: 'draft', id: d.id, title: d.title, at: t(d.updated_at), sub: d.sub || 'New app' })),
    ...apps.map((a) => ({ kind: 'app', id: a.id, title: `Changes to ${a.name}`, at: t(a.at), sub: a.name })),
  ];
  return rows.sort((a, b) => b.at - a.at);
}

// ---------- chat settings (per device) ----------
export const PERM_KEY = 'onebase.agentPerm'; // 'ask' | 'all': the last used, the default for a new chat
export const DETAIL_KEY = 'onebase.agentDetail'; // 'detailed' | 'minimal'
export function readSetting(storage, key, allowed, dflt) {
  try { const v = storage.getItem(key); return allowed.includes(v) ? v : dflt; } catch { return dflt; }
}

// The row of 2 to 4 suggestions just above the message box, always there and refreshed after every turn from where the
// person is (no AI call). Each is { text } (tap sends it), { text, fill } (ends in "…": tap puts `fill` in the box to
// finish) or { text, act } (tap runs that action, e.g. Preview). `suggestions` are the builder's next-step ideas from the
// latest build or edit, which come first.
const fillChip = (text, fill) => ({ text, fill });
export function contextChips({ mode = 'any', onScreen = null, scopeName = null, pin = null, suggestions = [] }) {
  const out = [];
  const add = (c) => { if (out.length < 4 && !out.some((x) => x.text === c.text)) out.push(c); };
  for (const t of suggestions.slice(0, 2)) add({ text: String(t), next: true });
  if (mode === 'build') {
    if (pin) { add({ text: 'Preview', act: 'preview' }); add(fillChip('Refine…', 'Make it ')); add({ text: 'Add a chart' }); add(fillChip('Add a field…', 'Add a field for ')); }
    else { add({ text: 'Build a habit tracker' }); add({ text: 'Build a reading list' }); add(fillChip('Track…', 'Track my ')); }
    return out;
  }
  if (mode === 'edit' && scopeName) {
    add(fillChip('Add a field…', 'Add a field for ')); add({ text: 'Change the look' }); add({ text: 'Add a chart' }); add(fillChip('Rename it…', 'Rename it to '));
    return out;
  }
  if (onScreen) {
    add({ text: emptyState({ onScreen }).chips[0] });
    add(fillChip('Add a field…', `Add a field to ${onScreen.name} for `)); add({ text: `Change the look of ${onScreen.name}` }); add({ text: `Add a chart to ${onScreen.name}` });
    return out;
  }
  if (pin) { add({ text: 'Preview', act: 'preview' }); add(fillChip(`Refine ${pin.name}…`, `Change ${pin.name} so it `)); }
  for (const t of HOME_CHIPS) add({ text: t });
  add(fillChip('Compare two apps…', 'Does my '));
  return out;
}
