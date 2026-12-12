---
name: onebase-delegate
description: Hand OneBase build or test work to a subagent with a Definition of Done, then review it before accepting. Use when the lead agent splits mechanical work (code to an approved design, tests, screenshots) off from planning and review.
---

# Delegating to a subagent

Shaz's rule: plan and review with the strongest model. Hand implementation out as small tasks with a written goal, the files to touch, and a Definition of Done. Review every result yourself.

## Model
Sonnet by default; Haiku for mechanical work; Opus only for hard core logic (see `/token-saving`).

## Isolation
- Give each parallel task its own git worktree and branch, e.g. `git worktree add /home/user/onebase-<topic> -b claude/<topic> origin/main`.
- Give each worktree its own e2e port (8798, 8799, 8800, ...), set through `PORT` and `PW_PORT`.
- Subagents commit on their branch and **never push, merge or deploy**. The lead does that.

## Brief template
```
Goal: <one sentence, user-visible outcome>
Context: read CLAUDE.md, then <only the docs/files needed>. Design decisions already made: <list>. Don't revisit them.
Files: <expected to touch>; new JS files go into sw.js FILES.
Constraints: CLAUDE.md hard rules (no keys, free UI never shows money or caps, no skipped tests, no live model calls).
Definition of Done:
- <behaviour 1..n, testable>
- unit tests for the pure logic; e2e for the flow (Pixel 7), with existing specs updated rather than deleted
- `npm run check` says RESULT: OK (or `npm run check:all` for UI work; it lists floating-nav ~344/~376 apart as local-only)
- docs/<feature>.md updated ("as built")
- screenshots (light + dark) saved to <scratchpad path> for UI work
- commit on <branch> with a clear message; report: files changed, test counts, anything not done and why
```

## Review (before accepting)
1. Read the diff (`git diff origin/main...<branch>`), not just the report.
2. Rerun the unit and e2e tests yourself.
3. Look at the screenshots, and check the hard rules: no money or caps in the free UI, no keys, the version bumped in all places.
4. Send fixes back with SendMessage to the same subagent, which keeps its context. If it hits a usage limit, resume it the same way once the limit resets.
