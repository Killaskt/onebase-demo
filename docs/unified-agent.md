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
  that opens full screen, the "what changed" card with Undo, and the model note ("Made with Haiku" / "Redone with Sonnet
  after a check"). Follow-ups refine the same draft until it is saved.
- **An unsaved draft stays pinned** at the top of the chat (with Save and Discard) while the person asks other things,
  until it is saved or discarded. A reload restores it, as the New interface chat does today.
- **Models do not change.** Chat on Haiku. New apps on Sonnet. Edits Haiku first with the one-time Sonnet retry. Build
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

## Not in scope

Capture inbox, zero-prompt start, proactive nudges: later bets from the vision page. This design leaves room for them
(the chat is the one entry point they will use).
