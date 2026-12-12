# One agent, aware of where you are (design, approved 2026-12-10)

Status: approved by Shaz 2026-12-10. Built on branch claude/unified-agent (from 0.11.0), not deployed, not merged, no version bump. The free server needs a deploy and a new prompt hash before the free path works (see the deploy notes in docs/ask-your-life.md).

## Why

There were three overlapping ways to talk to the AI: the floating agent button (questions), the New interface tile (build
an app) and each app's Edit with agent (change an app). People should not have to know which door to use, and a request
such as "track my sleep and tell me if it affects my lifting" is a build and a question at once. One agent with one chat
also fits the direction in the Notion vision page (the agent runs everything: build, edit, ask, later capture).

## The decision

- **One agent, one chat.** The agent button, the New interface tile and Edit with agent all open the same chat sheet.
- **Aware of where you are.**
  - On Home: ask about anything, or describe a new app and it builds it.
  - Inside an app: "add a mood field" edits that app; questions are about that app first.
- **The New interface tile stays as a shortcut.** It opens the same chat in build mode (starter ideas, later the
  zero-prompt "what are you juggling?" taps), so newcomers still see an obvious "make an app" button.
- **Edit with agent** opens the same chat scoped to that app.
- **The build experience is kept intact, inside the chat,** as a build card: the visible plan, live progress, a preview
  that opens full screen, the "what changed" card with Undo, and the model note ("Changed with Sonnet"). Follow-ups refine the same draft until it is saved.
- **An unsaved draft stays pinned** at the top of the chat (with Save and Discard) while the person asks other things,
  until it is saved or discarded. A reload restores it, as the New interface chat does today.
- **Models do not change.** Chat on Haiku. New apps and edits on Sonnet (0.18.2; before that edits were Haiku first). Build
  and edit requests still go through the builder (kinds `new` and `edit`), with only the request and the current draft or
  spec, never the whole chat history, so quality, cost and caps behave as today.

## Free tier (no own key)

Haiku can do all of this; what blocks it today is the free server's allowlist, not the model.

- The free chat gains the build and edit hand-off tools and `onebase__compare` ("Ask your life").
- Server change (supabase/functions/_shared/chat.js): allow the hand-off ops and a `compare` op, with strict result
  shapes (hand-off results are a short status, compare results the aggregate shape from js/insight.js), and relax the
  tool-definition checks just enough for the compare schema (or flatten the schema to fit). Needs a deploy and, because
  FREE_CHAT_SYSTEM changes, a new hash in ops_config.allowed_prompt_hashes.
- **Rows stay off on the free tier** (privacy decision D1: free chat never sees row values). Whether to allow row reads
  with per-read consent on the free tier is an open question for Shaz (grill-me list), not part of this design.

## Open details (decided defaults, change if the build shows otherwise)

- The plan shows inside the build card, collapsed after the build finishes.
- A second build request while a draft is unsaved asks: save the draft first, or replace it?
- The chat history is per device, as today; the builder never receives it.

## Chat look (minimal chat, approved 2026-12-10)

The chat looks like a modern assistant app: one header, one stream, one input. Nothing about behaviour, routing, the
free/own-key model rules, server validation, Undo or draft persistence changed. Pure helpers are in `js/unified.js`
(tested in `tests/unit/chat-look.test.mjs`); the end-to-end checks are `tests/e2e/chat-minimal.spec.mjs`.

- **Opening.** From the agent button the sheet grows out of the button (clip-path from a circle, about 360 ms,
  `cubic-bezier(.32,.72,0,1)`; contents fade in a moment later) and is usable at once. Closing folds it back into the
  button when the button is visible, otherwise it slides down. Other doors (New interface tile, Edit with agent) use
  the normal rise. Reduced motion: a plain fade. The agent button hides while the sheet is open, so it never covers Send.
- **Header.** "Agent", a location pill ("Home", "in Expense Log", "New app", "Editing Bowling Scorer"), a Chats button
  and Close. The pill opens a menu of Home, the installed apps and New app; picking one moves the app there and changes
  the chat's place, with the conversation kept on screen.
- **Chats.** The Chats button shows a list in the sheet (back arrow): New chat, then earlier chats newest first:
  build drafts, app change chats and Home question chats. Question chats are kept on this device in localStorage
  (`onebase.agentChats`, the last 20, text only) and give the model its questions and answers back when reopened. New
  chat never deletes anything.
- **Empty state.** One grey line ("Ask about your apps, or describe a new one." / "Ask about Expense Log or describe a
  change."). Build mode keeps its starter ideas, and a fresh chat on Home shows the same idea cards under the line:
  a tap turns the chat into a build chat (free: sends the quick idea; own key: fills the box). Not inside an app.
  Later these cards are where data-based app suggestions go.
- **Suggestions.** A slim row of 2 to 4 chips is always just above the message box (not in the stream), refreshed
  after every turn by simple rules, no AI: Home ideas to ask or build; inside an app a question from its own columns plus
  "Add a field…", "Change the look", "Add a chart"; with a pinned draft "Preview" and "Refine…"; after a build or edit the
  builder's own next steps first. A chip sends; one ending in "…" puts its start in the box to finish.
- **Under the box.** An options row: the model (a menu with your own key; with free AI a "Free" button whose tap shows
  which model does what), Ask first / Allow all, and ⋯ chat settings (Agent details, Interface tools). A spot for a
  future attach button is marked in the code but nothing is shown. Below it one grey line, "Free · rows never leave your
  phone" (own key: "Your key"), with an ⓘ that shows the full privacy wording.
- **Permissions.** Each one is a small card in the stream ("Add 1 entry to Expense Log?", one line of exactly what,
  Allow / Deny) that shrinks to one grey line once answered ("Allowed · add 1 entry to Expense Log"). Allow all means no
  asking and no exceptions (deletes too); every change still has Undo. The mode is kept per chat, and a new chat starts
  with the last one used (`onebase.agentPerm`). The save-first-or-replace question for an unsaved draft is a choice,
  not a permission, so it is still asked under Allow all. The one-time AI notice and the import cost check are unchanged.
- **Work and thinking.** While the agent works one grey live line shows what it is doing. Afterwards a turn's tool
  calls, answered permissions and thinking fold into one summary line above the reply ("Read Expense Log · changed 1
  entry · Haiku"); tap it for the list and "How I thought about this".
- **Agent details** (⋯ → Agent details, `onebase.agentDetail`): Detailed (default) is the above, with the What changed
  line and the build card shown. Minimal shows only "Worked for 4s" or "Done", the reply and Undo; everything else is a
  tap away. This setting moves to My Base → Settings when that exists.
- **Builds and edits.** The unsaved draft is one slim line at the top: icon, name, "· not saved", Save and ⋯ (Preview,
  Keep refining, Discard, which asks first). The build card is compact: icon, name, "1 screen · 2 tables", Preview ›.
  What changed is one line ("✓ Home: added a note (+1 more)  Undo", tap for the list); the model note ("Changed with
  Sonnet" since 0.18.2; "Redone with Sonnet after a check" only on the Haiku-first path) is on the summary line.
- **Message actions.** Edit and Copy are hidden until a long-press (touch), hover (pointer) or keyboard focus; Try
  again stays visible.

## Not in scope

Capture inbox, zero-prompt start, proactive nudges: later bets from the vision page. This design leaves room for them
(the chat is the one entry point they will use).
