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
