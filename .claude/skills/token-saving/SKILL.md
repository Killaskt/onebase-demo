---
name: token-saving
description: Keep long sessions cheap by pushing heavy reading and coding into subagents with fresh context, and picking the cheapest model that does the job well. Use at the start of any multi-step task, and whenever a session has grown long.
---

# Saving tokens with subagents

## Why it works
Every step of a session re-reads the whole conversation. In a long session even a small step is expensive. A subagent
starts with an empty context, reads only the files it needs, and returns a short report, so heavy work done there costs
far less than the same work done in the lead session, even on the same model.

## Rules for the lead session
1. **Delegate anything that reads or writes a lot:** big files, multi-file changes, test-fix loops, screenshots,
   surveys of the codebase. Keep in the lead: decisions, briefs, reviews, short edits, talking to the user.
2. **Pick the model per task:**
   - **Haiku:** lookups, grep-and-summarise, mechanical edits with an exact recipe, formatting docs.
   - **Sonnet (default):** building to a clear spec or contract, tests, CSS, docs, e2e and screenshots.
   - **Opus:** only for hard design or core logic (a new grammar, validator rules, tricky concurrency or security), or
     after Sonnet failed twice on the same task.
3. **Small brief, big pointer.** Don't paste file contents into the brief. Point to the files and docs and say which
   sections to read. Include the goal, the scope, what not to touch, and a Definition of Done
   (see `/onebase-delegate`).
4. **Ask for a short report:** files changed, test counts, the API stage N+1 needs, deviations, what's not done.
   Never ask for full diffs or file dumps; read the diff yourself with `git diff --stat`, then only the parts that
   matter.
5. **Don't re-read what a subagent read.** Trust its report for orientation; verify by running tests and reading the
   diff of risky parts.
6. **Fix in place.** Send corrections to the same subagent with SendMessage: it keeps its context, which is cheaper
   than a new one.
7. **Run in parallel** when tasks don't touch the same files, each in its own git worktree and port.
8. **Long session?** Start a fresh session with a handoff prompt (Notion Handoff page plus a doc in the repo) rather
   than dragging a huge context through more work.

## Lead-session habits
- Prefer `grep -n` and reading line ranges over whole files.
- Cut tool output to what you need (`| head`, `| cut -c1-200`, `--stat`).
- Don't re-fetch pages or files already in context.
- Batch independent tool calls in one message.
