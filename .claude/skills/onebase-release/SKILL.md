---
name: onebase-release
description: Ship a OneBase change - bump the version, run tests, open the PR, watch CI, merge only on Shaz's OK, reset the dev branch and confirm the live site. Use for any change headed to main.
---

# OneBase release

Follow in order. Skip nothing; say plainly in chat which steps ran and their results.

## 1. Before the PR
1. **Version** (pre-1.0, `0.MINOR.PATCH`: MINOR for features with PATCH reset to 0, PATCH for fixes only). Change all of:
   - `js/version.js` `VERSION`
   - `sw.js` `CACHE = 'onebase-<version>'`
   - `tests/unit/slice4.test.mjs` (~lines 167–187) and `tests/unit/slice4c.test.mjs` (~40–91): the current version, the
     "next patch" and "next minor" values used in the `minVersion` checks.
2. **New JS files** are listed in `FILES` in `sw.js`.
3. **Prompts:** if any system prompt changed (`js/agent.js` SYSTEM, `js/free-chat.js`, `js/import-ai.js`,
   `js/import-photo.js`), run `/onebase-ai-deploy` for the hash **before** merging. Check with
   `git diff origin/main -- js/agent.js js/free-chat.js js/import-ai.js js/import-photo.js`.
4. **Server code** changed under `supabase/functions/`? Deploy it first (`/onebase-ai-deploy`). It must work with the
   app already live.
5. **Docs:** the matching `docs/*.md`, plus a line for this version in `PROJECT.md` "Status".
6. **Tests**, both green apart from the two known local-only failures (`floating-nav.spec.mjs` ~344, ~376):
   ```
   npm run check        # unit + release guards; short summary
   npm run check:all    # adds e2e (own server); use for UI/layout changes, else let CI run e2e on the PR
   ```
   Full output when you need to debug: `npm run test:unit`, or `PORT=8800 node tests/serve.mjs &` then
   `PW_PORT=8800 npx playwright test --trace off`.
   If you rebased onto a new main, run them before and after the rebase.
7. For UI changes, take screenshots (Playwright, Pixel 7, light and dark) and show Shaz.

## 2. PR
- Push only to the session's dev branch (`claude/eager-mendel-xc3ns6` unless told otherwise).
- Create it: `gh api -X POST repos/Killaskt/onebase-demo/pulls -f title="<version>: <what>" -f head=<branch> -f base=main -F body=@<file>`.
- The body says what changed for users, server steps (done or not), tests run, and screenshots if any. End it with the attribution lines your harness gives you.
- Subscribe to PR activity. CI: `gh api repos/Killaskt/onebase-demo/commits/<sha>/check-runs --jq '.check_runs[]|"\(.name) \(.status) \(.conclusion)"'`.
- A red CI is fixed at the root cause (e.g. wait for animations before measuring), never by skipping the test.

## 3. Merge (only with Shaz's explicit OK for this PR)
```
gh api -X PUT repos/Killaskt/onebase-demo/pulls/<n>/merge -f merge_method=squash -f sha=<head sha>
git fetch origin main <branch> && git checkout <branch>
OLD=$(git rev-parse origin/<branch>) && git reset --hard origin/main
git push --force-with-lease=<branch>:$OLD origin <branch>
```
Then unsubscribe from the PR.

## 4. After
- Pages deploy: check-runs on the merge sha show `deploy completed success`. Then
  `curl -s https://killaskt.github.io/onebase-demo/js/version.js | grep VERSION` shows the new version.
- `/onebase-handoff`: update the Notion Handoff page, the log and the tickets. Then update `PROJECT.md` Status in the next PR if it still says "in review".
