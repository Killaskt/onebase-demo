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

## Free chat: not enabled

The free server path (`js/free-chat.js` and `supabase/functions/ai`, `_shared/chat.js`) validates more than the system prompt:

- Every tool must carry an `op` in `FREE_OPS` (`aggregate`, `navigate`); anything else is refused with `tool_not_allowed`.
- Every tool result must match a per-op shape in `RESULT_SHAPES` (an aggregate is `{value, table}` only) and be under 4000 characters; anything else is refused as rows.
- The system prompt hash allowlist (`ops_config.allowed_prompt_hashes`) only matters if `FREE_CHAT_SYSTEM` changes. It would not need to: the tool's description carries the instructions.

So allowing compare in free chat needs a **server deploy** (no prompt hash change): a new op (for example `compare`) in `FREE_OPS`, a `compare` entry in `RESULT_SHAPES` that checks the output shape and size, matching server unit tests, and `freeBuiltinTools` offering the tool with that op. Until then it is own-key only; free chat refuses it and shows the own-key note.

## Prompt hash

`CHAT_SYSTEM` and `FREE_CHAT_SYSTEM` are unchanged, so no hash changes. The tool is described in its own definition.

## Does a real model plan it right? (opt-in eval)

`EVAL_SERVER=1 node --import ./tests/setup.mjs tests/eval/compare-quality.mjs` (add `--hints` to try the experimental description, `--only 4,5` for some questions, `--dry` to check the request and fixtures offline). It sends 12 questions through the free server as device `eval-compare-quality` and reads only the first reply (planning step, no tool_result is ever sent). Test-only workarounds: compare is declared with `op: 'aggregate'` so the server forwards it, and the definition is cut down to what `checkTools` accepts (description 240 characters, no schema descriptions, no type array, lag as min/max). Each plan is validated and run on synthetic data with planted relationships. About 4 cents a run; skipped in CI and without `EVAL_SERVER`.

## Tests

`tests/unit/insight.test.mjs` (validation, bucketing, lag, maths, privacy) and `tests/e2e/insight.spec.mjs` (stubbed model, two apps, consent card, answer).
