# Ask your life (spike)

Questions that span apps over time: "Do I train harder after good sleep?", "Do I spend more in weeks I work out less?". Until now every chat tool worked on one interface. `onebase__compare` joins two of them by date.

## How it works

The chat model fills in a small JSON plan; it never writes SQL.

```json
{ "a": { "interface": "isleep", "slot": "nights", "date": "day", "value": "hours", "agg": "avg" },
  "b": { "interface": "igym", "slot": "sessions", "date": "at", "value": "volume", "agg": "sum" },
  "bucket": "week", "lag": 1, "range_days": 90 }
```

`js/insight.js` does the rest:

1. **Validate, strictly.** Unknown keys are refused. The interface must be installed with its tools on (third-party apps start off). The slot and the columns must be declared by that interface's spec. The date column must be a `date` or `datetime`; the value column must be a number (or `duration`) unless `agg` is `count`. Each name is then mapped through the binding to the real table and column, checked against `PRAGMA table_info`, and quoted with `qi()`. `bucket` is `day`, `week` (Monday start) or `month`; `lag` is 0 or 1; `range_days` is 7 to 365 (default by bucket: day 90, week 180, month 365, so a month question gets enough buckets for a correlation).
2. **Build the SQL from those identifiers only.** One `GROUP BY` bucket query per side; the dates of the window are bound with `?`.
3. **Align and compute.** Buckets of a are paired with the same bucket of b, or with the next one when `lag` is 1. Result: number of pairs, Pearson `r` (null under 4 pairs or with no variance), strength word (none under 0.1, weak, moderate from 0.3, strong from 0.5), the mean of b in the top half and the bottom half of buckets ranked by a, and caveats ("little data" under 8 pairs; correlation is not cause, always).

Choices worth knowing: the bucket that contains today is left out because it is unfinished; `sum` and `count` series count a bucket with no rows as 0, but only between the series' first and last bucket with data (after someone stops logging, later buckets are unknown, not 0, so they can't invent a pattern), while `avg`, `max` and `min` leave it missing.

## Privacy

The model receives only the plan's echo, the statistics and at most 30 bucket pairs `{bucket, a, b}`. No rows, no ids, no text columns. Note: with `bucket: "day"` and one entry per day, a daily total equals that entry's value, so day buckets are aggregates in form only; the consent card names the bucket so the person can see this. The existing consent card (Allow or Deny, honouring Always allow like an aggregate tool) is built from the validated plan and says so. Every call is written to the local `_ob_agent_log`.

## Limits

- Two series, one lag step, correlation only. No partial correlations, no p-values, no more than one pair of apps per call.
- Small, noisy data is the normal case on a phone; the caveats say so and the model is expected to pass them on.
- Both apps need a date column bound to a real table. Interfaces whose tools are off, and tables in `CONNECTOR_TABLES`, are not comparable.
- Seed data: Bowling and Expenses overlap in dates but only for about three weeks, so the default seed is unchanged. Tests build their own fixtures.

## Free chat: built on branch claude/unified-agent, not deployed

Free chat offers `onebase__compare` through a flattened definition (`freeCompareTool()` in `js/free-chat.js`) with op `compare`. The server (`supabase/functions/_shared/chat.js`) allows the `compare` op only under the name `onebase__compare`, and a `compare` result must be exactly the aggregate shape `runCompare` in `js/insight.js` returns: the echo of the plan, the statistics, at most 6 short caveats and at most 30 bucket pairs, numbers and fixed words only, in at most 4000 characters (`fitCompareForFree` drops the oldest pairs to fit). Anything extra is refused as rows.

- The definition is flat for `checkTools`: no schema descriptions, no type arrays, lag as an integer 0 to 1, schema JSON under 2048 characters (939 now), description at most 240 characters (203 now).
- The same change adds the hand-off ops `build` and `edit` (tools `onebase__build_interface` and `onebase__edit_interface`); their result is `{status: 'handed_off' | 'asked_person'}` and nothing else. Rows stay off on the free tier.
- The summary gains a boolean `onScreen` so the model knows which app the person is using.
- `FREE_CHAT_SYSTEM` changed, so its new SHA-256 (`node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat`) must be added to `ops_config.allowed_prompt_hashes`. Deploy needs: redeploy the `ai` edge function with the new `_shared/chat.js`, and add the hash. The old hash can stay for old clients. Not done yet (needs Shaz's approval).
- Eval: `tests/eval/compare-quality.mjs` now sends the real free definition (no test-only workaround).

## Prompt hash

`CHAT_SYSTEM` gained one sentence about `[on screen]`, and `FREE_CHAT_SYSTEM` changed (hand-off and compare lines), so the free hash changes: see above. The own-key chat is not hash-checked.

## Does a real model plan it right? (opt-in eval)

`EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/compare-quality.mjs` (add `--hints` to try the experimental description, `--only 4,5` for some questions, `--dry` to check the request and fixtures offline). It sends 12 questions through the free server as device `eval-compare-quality` and reads only the first reply (planning step, no tool_result is ever sent). It sends the real free definition (`freeCompareTool()`). Each plan is validated and run on synthetic data with planted relationships. About 4 cents a run; skipped in CI and without `EVAL_SERVER`.

## Tests

`tests/unit/insight.test.mjs` (validation, bucketing, lag, maths, privacy) and `tests/e2e/insight.spec.mjs` (stubbed model, two apps, consent card, answer).
