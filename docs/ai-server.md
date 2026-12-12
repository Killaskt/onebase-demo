# Free AI server (OneBase)

People without their own Anthropic key can still build with the in-app agent. Their requests go to a
Supabase Edge Function (`supabase/functions/ai`) that holds the Anthropic key, enforces strict limits
and a spend cap, and streams the answer back. People who add their own key in the key settings keep
calling Anthropic directly from the browser; that path is unchanged and never touches this server.

## How it works (in words)

1. The app (`js/agent.js`) has no key set and `js/ai-config.js` has an endpoint. It POSTs
   `{ kind: 'new'|'edit', system, messages, effort, device }` to the function. `device` is a random id
   kept in `localStorage` (`onebase.deviceId`).
2. The function checks, in order: origin (CORS allow list; no Origin only if `ONEBASE_ALLOW_NO_ORIGIN=1`),
   body size (200 KB; 2.8 MB for the `photo` kind only, see below), message shape (at most 40 entries), `ai_enabled`, `monthly_cap_usd > 0`,
   the SHA-256 of `system` against `allowed_prompt_hashes`, Turnstile (if required), the monthly and
   daily budget, then the per-device and per-IP daily counters. Any failure returns an error and Anthropic is never called.
3. The request is counted first (so parallel requests cannot slip past), then the function calls
   Anthropic with the server's model and a max_tokens capped by `ai_max_tokens`. The client cannot choose either.
4. The SSE stream is passed straight through to the browser while the function reads the token usage.
   When it ends it adds tokens and cost to the device, IP and global rows of `usage_daily`. If the browser
   disconnects early, what was produced so far is still recorded.
5. If Anthropic fails, the client gets `502 upstream` with a short message (the upstream body is never
   forwarded) and the count for that request is refunded.

Device ids and IP addresses are stored only as salted SHA-256 hashes. Prompts and replies are never logged;
logs carry only status, tokens, cost and timing.

Error codes the app understands: `rate_limited`, `over_budget`, `paused`, `prompt_not_allowed`
(plus `bad_request`, `too_large`, `forbidden_origin`, `turnstile_failed`, `upstream`, `server`).

## Free agent chat (`kind: 'chat'`, 0.7.2)

People without a key can chat with the agent in **summary-only** mode (`js/free-chat.js`, server checks in
`supabase/functions/_shared/chat.js`). The app sends a structured summary (interface names, tables, columns,
row counts, summary tool names), summary tool definitions (`aggregate`, `navigate`, `list_tools`,
`needs_own_key`), the typed messages and summary-shaped tool results. The server refuses anything carrying rows
(`rows_not_allowed`), any other tool (`tool_not_allowed`), bodies over 64 KB, more than 5 model requests per typed
message (`step_cap`), and a system prompt that does not start with the chat marker and match a hash. It calls
Haiku (`claude-haiku-5-5`, priced from `model_prices`) without streaming, `max_tokens` 1024, effort low, and passes
back only text and calls to offered tools. Each typed message counts once in `usage_daily.chat_count` (30 per device
per day, `CHAT_PER_DAY`; an IP gets `ip_multiplier` times that); every step's cost goes to the same device, IP and
global spend as builds, so the $0.30 per device per month cap covers chat too. Migration:
`supabase/migrations/20261208_free_chat.sql`. Prompt hash: `node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat`.

## Free import mapping (`kind: 'map'`, 0.8.0)

Importing a CSV, TSV or JSON file (`docs/import.md`) asks the AI which table the file belongs in and which column goes
where. Without an own key this goes to the same function (`js/import-ai.js`, server checks in
`supabase/functions/_shared/map.js`, modeled on `chat`). The body is
`{ kind: 'map', model, effort: 'low', device, system, columns, targets, samples?, note?, current? }`:

- `columns`: up to 60, each `{ name, type: number|text|date|boolean, dateFormat? }`.
- `targets`: up to 12 tables, each `{ interfaceId, name, table, columns: [{ name, kind }] }` (up to 40 columns).
- `samples`: only after the person tapped Yes for that import: at most 5 rows, at most 20 cells each, each cell a string
  (200 characters or less), number, boolean or null. More is refused with `rows_not_allowed`, as is any field that looks like
  the file itself (`rows`, `data`, `file`, `csv`, ...). Any other unknown field is `bad_request`.
- `note`: what the person typed in a follow-up (300 characters), and `current`: the mapping as it stands (checked against what was offered).
- The whole body is at most 32 KB (`too_large`).

The system prompt must start with `MAP_MARKER` ("OneBase import mapping.") and its SHA-256 must be in `allowed_prompt_hashes`
(`node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --map`). The builder kinds (`new`, `edit`) refuse a prompt that
starts with the map marker, the `chat` kind already refuses anything but its own marker, and the `map` kind refuses every
prompt but its own. The model is the constant `MAP_MODEL` in `_shared/map.js` (now `claude-sonnet-5-5`; the request's `model`
must equal it or be left out). To try Haiku later, change that constant and `IMPORT_MODEL` in `js/import-ai.js` together, and
make sure `model_prices` has the price. The call is not streamed, `max_tokens` 1024 (or `ai_max_tokens` if lower), effort low.
The reply goes back as `{ mapping, usage }`: `mapping` is the one JSON object found in the model's text, kept only if it names
a table and columns that were in the request with types that fit (`null` otherwise); nothing else the model said is returned.

**Counting.** A map request counts as an **edit**: it adds 1 to `edit_count` for the device, the IP and the global row, is
limited by `device_edit_per_day` (and `ip_multiplier` for an IP), and its cost goes to the same per-device month cap, monthly
and daily budget as everything else. No migration and no new column: `usage_daily` and `bump_usage` are unchanged. A request
the server refuses, or an upstream failure, is not counted (the count is given back).

Server steps for this release (not done by the code change): add the map prompt hash to `allowed_prompt_hashes` (same SQL as in
"Each release" below, with the hash from `--map`) and redeploy the `ai` function.

## Free photo import (`kind: 'photo'`, 0.9.0)

Reading a photo of a receipt or a handwritten log into rows (`docs/import.md`, "Photos") goes, without an own key, to the same function
(`js/import-photo.js`; server checks in `supabase/functions/_shared/photo.js`, modeled on `map.js`). The app asks the person for a tap on
**every** photo before sending. The body is `{ kind: 'photo', model, effort: 'low', device, system, image, target }`:

- `image`: `{ media_type, data }`, exactly one: base64 **JPEG, PNG or WebP**, at most **2 MB decoded** (`too_large`, 413), and the file's own
  first bytes must match the type it claims (JPEG `FF D8 FF`, PNG signature, `RIFF....WEBP`). The app sends a JPEG of at most 1.5 MB, long
  edge 1568, EXIF removed on the device. A list of images, a URL, or any other field is refused (`bad_request`; names like `rows`, `images`,
  `file`, `data` are `rows_not_allowed`).
- `target`: ONE table, `{ interfaceId, name, table, columns: [{ name, kind }] }` (up to 40 columns, kinds number, text, date, datetime,
  boolean): the same whitelist as a `map` target, names and kinds only. No rows, no row counts.
- No `messages`, `note`, `samples` or `current`: the user message is written by the server (`userText`) from the checked target; the app writes
  the same text for the own-key path (a unit test keeps them identical).

**Body limit.** The handler's `MAX_BODY` stays 200 KB for every other kind. The `photo` kind is the only one allowed more, `PHOTO_MAX_BODY`
(2.8 MB plus 64 KB for the prompt and schema; 2 MB of image is about 2.8 MB as base64). The kind is only known after the body is read, so the
early size checks use the larger cap and the 200 KB cap is applied right after parsing: any other kind (or invalid JSON) over 200 KB is still
`too_large` (413), and a declared `content-length` over the photo cap is refused without reading.

**Prompt.** `PHOTO_SYSTEM` (`js/import-photo.js`) starts with `PHOTO_MARKER` ("OneBase photo import.") and its SHA-256 must be in
`allowed_prompt_hashes` (`node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --photo`). The builder kinds (`new`, `edit`) refuse a
prompt that starts with the photo marker, `chat` and `map` already refuse anything but their own marker, and the `photo` kind refuses every
prompt but its own.

**Model.** `PHOTO_MODEL` in `_shared/photo.js` is `claude-sonnet-5-5` for now (the request's `model` must equal it or be left out). L8
(`docs/import.md`, "Is Haiku good enough?") decides whether `claude-haiku-5-5`, already priced in `ops_config.model_prices`, replaces it:
change the constant here and in `js/import-photo.js` together. The call is not streamed, effort low, `max_tokens` 4096 (or `ai_max_tokens` if
lower).

**Reply.** `{ table, usage }`. `table` is `{ columns, rows }` or `null`: kept only if the model's text held one JSON object with exactly those
two keys, every column a column of the target (each once, at most 40), at most 200 rows (the rest dropped), each row made as long as `columns`,
cells a string (200 characters at most, control characters turned into spaces), a finite number, true/false or null, and not entirely empty.
Anything else the model said, and any other key, is dropped. The photo is data: nothing in it, and nothing the model writes, is executed.

**Counting.** Like `map`: one **edit** per request (`edit_count`, `device_edit_per_day`, `ip_multiplier` for an IP), costed from the
usage the reply reports at the photo model's `model_prices` entry against the same per-device month cap and global caps; a refused request or
an upstream failure is given back. No migration. **Never logged or stored:** the image, the prompt, the rows or the device id; logs carry
status, kind, model, tokens, cost, whether a table came back, and timing.

Server steps for this release (not done by the code change): deploy `ai` with the changed `handler.js` and the new `_shared/photo.js`, then add
the photo prompt hash to `allowed_prompt_hashes` (the SQL under "Each release" below, with the hash from `--photo`). Nothing else.

## Free usage share headers (0.13.0, not yet deployed)

Every successful free reply (kinds `new`, `edit`, `chat`, `map`, `photo`) carries two headers the app shows on My Base (docs/my-base.md). Both are listed in `Access-Control-Expose-Headers` (`corsHeaders()` in `_shared/http.js`) so the browser can read them.

- `x-onebase-free-used`: integer percent 0-100 of this device's `device_month_cap_usd` spent this UTC month (`freeUsedPct`): 0 for no spend, at least 1 for any spend, rounded down, 100 only once the cap is reached. Spend is the same `monthCost(today, 'device', subject)` the cap check reads. `chat`, `map` and `photo` add this call's cost; `new` and `edit` stream, so their headers carry the spend before the call. Left out when the cap is 0 (off); the spend is then not read at all.
- `x-onebase-free-resets`: the first day of next month, UTC, `YYYY-MM-DD`.
- A 429 `device_cap` sends `x-onebase-free-used: 100` and the resets date. Other errors send neither.
- No header or body ever carries a dollar figure or the cap. Body shapes, prompt hashes and validators are unchanged, so older apps are unaffected.

## AI consent gate (0.7.3)

Apple guideline 5.1.2(i): before data goes to a third-party AI, say who receives it and what is sent, and get an OK.
`js/ai-consent.js` holds one gate, `ensureAiConsent()` (Promise<boolean>). `js/app.js` awaits it before every call into
the AI modules: free and own-key building (`ask()` before `askModel`), and the agent chat (`sendAgent()` before
`runChat`, which covers both the free summary-only chat and the own-key chat). `agent.js`, `chat.js` and
`free-chat.js` are the only files that call `fetch` on `AI_SERVER.endpoint` or `api.anthropic.com`, and the app reaches them
only through those two entry points (a unit test checks the gate comes first). A new AI entry point must call the gate too.

- **Copy** (`AI_CONSENT_COPY`): "Before you use AI". What you type, and the details the AI needs (app names, columns and
  counts; rows only if you use your own key and approve each read), is sent to Anthropic's Claude to answer. OneBase
  doesn't store your prompts on its server. With your own key, requests go straight from your device to Anthropic.
  Buttons: Continue, Not now.
- **Storage**: `localStorage['onebase.aiConsent']` holds the accepted version (`AI_CONSENT_VERSION`, now 1), beside the key
  and model settings. A lower or missing value asks again, so changing the copy and bumping the version re-asks everyone.
- **Not now** (also Escape or a tap outside): no request is made, nothing is saved, and the app falls back to what it does
  with AI unavailable (the scripted replies). The next attempt asks again.
- **Settings**: the key sheet and the interface menu show "AI data sharing: On/Off". Turning it off removes the stored
  version, so the next AI use asks again; turning it on shows the same copy.
- **Per-send taps** are separate from this screen. Sample rows of an imported file: the "Send 5 sample rows to help the AI read this file?" card (see `docs/import.md`). Photos (0.9.0): "Send this photo to the AI to read it? It leaves your device.", asked for every photo before
  anything is sent, and `importPhotoSend()` calls `ensureAiConsent()` first; see "Free photo import" above and `docs/import.md`.

## Prompt caching

Every upstream request (new, edit, chat, map, photo) sends the system prompt as one text block with
`cache_control: {type: "ephemeral"}` (5-minute cache, `cachedSystem()` in `_shared/cost.js`). The text is not changed, and the
`allowed_prompt_hashes` check runs on the client's string before the block is built. Build and edit have no tools, so their prefix
is the same for everyone and caches across devices; chat puts the breakpoint on its last system block, so tools plus system cache per
conversation (useful inside a tool loop).

Cost is worked out in one place, `usageCost()` in `_shared/cost.js`, from Anthropic's three disjoint input counts:
plain `input_tokens` at `in`, `cache_read_input_tokens` at `cache_read` (default 0.1 x `in`), `cache_creation_input_tokens` at
`cache_write` (default 1.25 x `in`), output at `out`. Live prices: `{"claude-haiku-5-5":{"in":0.1,"out":0.5,"cache_read":0.01,"cache_write":0.125},
"claude-sonnet-5-5":{"in":2,"out":10,"cache_read":0.1,"cache_write":2.5}}`. `usage_daily.input_tokens` and the `usage.input_tokens` returned to
the app still mean the total of all three input counts; the non-streamed kinds also return `cache_read_input_tokens` and
`cache_creation_input_tokens` when non-zero, the streamed builds pass Anthropic's `message_start` usage through, and the logs carry
`cache_read` and `cache_write`. The DB has no columns for the split, so it is not stored. A prompt shorter than the model's minimum
cacheable length is simply not cached (no error, no write charge).

## Settings: `ops_config` (one row, id = 1)

| Field | Default | Meaning |
|---|---|---|
| `ai_enabled` | true | Kill switch for free AI. false returns `paused`. |
| `ai_model` | claude-opus-5-5 | Model used when the app sends no `model` (older builds). Set to claude-sonnet-5-5. |
| `model_prices` | {} | Models people may pick in the chat, with prices: `{"<id>": {"in": USD/MTok, "out": USD/MTok}}`. A picked model that isn't listed (and isn't `ai_model` with prices set) gets 400 `model_not_allowed`. Each call is charged at its model's price. Optional per-model `cache_read` (default 0.1 x `in`) and `cache_write` (default 1.25 x `in`), see "Prompt caching". |
| `device_month_cap_usd` | 0 | Spend per device per UTC calendar month; at or over it the device gets 429 `device_cap`. 0 = off. Chosen: 0.30, raised to 1.00 on 2026-12-12 (owner's decision: free edits moved to Sonnet in 0.18.2). Cost is recorded after each call, so one build can run a little past it. |
| `ai_max_tokens` | 16000 | Hard ceiling on output tokens per request. |
| `monthly_cap_usd` | 0 | Month-to-date spend ceiling. **0 keeps free AI off.** |
| `daily_cap_usd` | null | Daily ceiling; null means `monthly_cap_usd / 30`. |
| `price_in_per_mtok` | 0 | USD per million input tokens for `ai_model` (legacy fallback; `model_prices` wins). |
| `price_out_per_mtok` | 0 | USD per million output tokens. |
| `device_new_per_day` | 10 | New-interface builds per device per UTC day. |
| `device_edit_per_day` | 40 | Edits per device per UTC day. |
| `ip_multiplier` | 3 | A single IP may use this many times the device limits (shared networks). |
| `allowed_prompt_hashes` | {} | SHA-256 (hex) of system prompts the server accepts. Empty rejects everything. |
| `turnstile_required` | false | Require a Cloudflare Turnstile token (needs `TURNSTILE_SECRET`; the app does not send one yet). |

Safe starting point: leave the defaults, set the prices from Anthropic's price list for `ai_model`,
set a small monthly cap (for example 20), and add the current prompt hash.

```sql
update ops_config set
  model_prices = '{"claude-sonnet-5-5":{"in":2,"out":10},"claude-haiku-5-5":{"in":0.1,"out":0.5}}',   -- Sonnet builds, Haiku edits and chats (live rows also carry cache prices, see above)
  ai_model = 'claude-sonnet-5-5', price_in_per_mtok = 2, price_out_per_mtok = 10,
  device_month_cap_usd = 0.30,
  monthly_cap_usd = 20, daily_cap_usd = null,   -- the whole-app ceiling, still the owner's call
  updated_at = now()
where id = 1;
```

Free building (the owner's key, capped per device per month) picks the model per request in the app
(`FREE_MODELS` / `freeModelFor(kind)` in `js/agent.js`). Since 0.18.2 both `new` (a new app) and `edit` (a change to an
installed app) are Sonnet (owner decision, 2026-12-11: Haiku could not use the same tools under the 0.18 rules and changed
apps in bad ways). A free edit goes through the normal `run()` flow: validate, lint, requirement errors, up to two repair
passes, like a Sonnet build, and is labelled Sonnet. The Haiku-first path with `guardEdit` (`js/edit-guard.js`) and one redo
on `FREE_FALLBACK` only runs when `FREE_MODELS.edit` differs from `FREE_FALLBACK` (the eval scripts set it to Haiku). Cost:
a Sonnet edit is roughly 15-20x a Haiku edit; prompt caching (`cachedSystem` on the server) makes back-to-back edits
cheaper. No server change: the Sonnet system prompt hash is already allow-listed and Sonnet is priced in `model_prices`.
Keep `claude-haiku-5-5` in `model_prices` too: free chat uses it (dropping it makes every chat fail with
`model_not_allowed`). Earlier eval (`tests/eval/edit-eval.mjs`, opt-in, `EVAL_SERVER=1`, never in CI) on the pre-0.18 rules:
Haiku 19/22 did what was asked at about 0.2 cents per edit, Sonnet 11/13 at about 4.4 cents.
With their own key, people pick Sonnet, Opus or Haiku in the picker above the chat box (`MODELS` in `js/agent.js`), it applies
to everything (no Haiku step, no fallback), and the call goes straight to Anthropic.

Key rotation: the owner's Anthropic key is created with a 1-year life. A reminder is scheduled about a month
before it ends; to rotate, create a new key, replace the function secret (saved as `ONEBASE-ANTHROPIC-API-KEY`; `ANTHROPIC_API_KEY` also works), then revoke the old key. Rough cost per new build: Sonnet ~7¢, Opus ~14¢, Haiku <1¢ (estimates).

Kill switch: `update ops_config set ai_enabled = false where id = 1;` (takes effect on the next request).
Setting `monthly_cap_usd = 0` has the same effect.

## Secrets (Edge Function secrets)

- `ANTHROPIC_API_KEY` (saved in this project as `ONEBASE-ANTHROPIC-API-KEY`; the function reads either): the key that pays for free builds. Never commit it.
- `ONEBASE_HASH_SALT` (optional): salts device and IP hashes. If it is not set, the functions use the random salt the server generated in the service-only `ops_secret` table. Changing the salt resets everyone's counters.
- `TURNSTILE_SECRET`: optional, only with `turnstile_required = true`.
- `ONEBASE_ALLOW_NO_ORIGIN=1`: optional, lets non-browser callers (curl, smoke tests) through. Leave unset in production.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically. Deploy `ai` with `verify_jwt = false`.

## Each release: update `allowed_prompt_hashes`

The server only serves the exact system prompts it knows. Whenever the builder prompt in `js/agent.js` changes (since
0.18.0 one per toolkit tier, `SYSTEMS.haiku`, `.sonnet`, `.opus`):

```
node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs
```

It prints one `<tier> <hash>` line per tier (`--tier haiku` prints one). Append every printed hash (keep the previous ones
while old app versions are still cached):

```sql
update ops_config
set allowed_prompt_hashes = array_append(allowed_prompt_hashes, '<hash>'), updated_at = now()
where id = 1 and not ('<hash>' = any(allowed_prompt_hashes));
```

Drop old hashes later with `array_remove(allowed_prompt_hashes, '<old hash>')`. An app with an unknown
prompt shows "This version of OneBase needs an update. Reload the app."

## Reading usage

```sql
-- Today's spend (UTC)
select cost_usd, new_count, edit_count, input_tokens, output_tokens
from usage_daily where scope = 'global' and day = (now() at time zone 'utc')::date;

-- Month to date
select month_cost((now() at time zone 'utc')::date);  -- whole app; add 'device', '<hash>' for one device

-- Spend per day this month
select day, cost_usd from usage_daily
where scope = 'global' and day >= date_trunc('month', now())::date order by day;

-- Top devices today
select subject, new_count, edit_count, cost_usd from usage_daily
where scope = 'device' and day = (now() at time zone 'utc')::date order by cost_usd desc limit 20;

-- Top IPs today
select subject, new_count, edit_count, cost_usd from usage_daily
where scope = 'ip' and day = (now() at time zone 'utc')::date order by cost_usd desc limit 20;
```

## Backstop

The caps above only count what this function sees. Also set a spend limit in the Anthropic console for the
workspace that owns `ANTHROPIC_API_KEY`, a little above `monthly_cap_usd`, and use a dedicated key so it can be revoked on its own.
Enforcement is checked before each request, so one request can overshoot the cap by its own cost.

## Status (2026-12-01)

- Deployed: function `ai` (version 1, `verify_jwt` off) in project `onebase-feedback` (`xrtzwckkpvloidagaswn`). Live checks: an unset cap answers 503 `paused`, a foreign origin 403, a bad body 400.
- Free AI is ON (0.7.1, 2026-12-08): `monthly_cap_usd` = 30 (owner's decision), `daily_cap_usd` 30 since 2026-12-11 (was null = $1/day), `device_month_cap_usd` = 1.00 since 2026-12-12 (was 0.30), Sonnet only, and `js/ai-config.js` has `enabled: true`. Kill switch: `ai_enabled = false` (server) or `enabled: false` (app).
- 0.4.2 (2026-12-05): chat model picker and the per-device monthly cap. Needs migration `20261205_model_pick.sql` and a redeploy of `ai` (see below for status).
- To switch on: set the `ANTHROPIC_API_KEY` secret, set `monthly_cap_usd`, `model_prices` and `device_month_cap_usd` (SQL above), and `allowed_prompt_hashes` (run `node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs`), set a spend limit in the Anthropic console, then set `enabled: true` in `js/ai-config.js` and release.

## Temporary tester refill (remove before launch)

Live since 2026-12-11: migration applied, `ai` function v11 deployed (checked: non-tester refill returns 403 `not_allowed`). A `tester_devices` entry may be the raw device id or its salted hash (the `usage_daily` device subject); the devices that had used free AI by 2026-12-11 were added by hash, and on 2026-12-12 every device in `usage_daily` (49) was added again at the owner's request.

A TEMPORARY button so the owner can reset their own device's monthly free-AI usage while testing (0.17.2). Every piece is marked
`TEMPORARY (remove before launch)` in the code. Remove all of it before public launch:

- **Migration** `supabase/migrations/20261211_tester_refill.sql`: `ops_config.tester_devices text[]` (raw device ids) and
  `reset_device_month(p_day, p_subject)`, which zeroes cost, tokens and counts for that device's rows (`scope = 'device'`) in the
  UTC month of `p_day`. `global` and `ip` rows are never touched, so global spend stays honest and the global caps still protect us.
- **Server** `supabase/functions/ai/handler.js`: `kind: 'refill'` (body `{ kind: 'refill', device }`), handled right after the body
  is parsed, before the effort/system/messages checks. Origin checks still apply. A device not in `tester_devices` (or a missing
  column) gets 403 `not_allowed`. A tester gets 200 `{ ok: true }` with `x-onebase-free-used: 0`, the reset date and `x-onebase-tester: 1`.
  No model call, no usage bump; the log line is `{fn, kind, status}` only. Every other reply to a tester device (success,
  `device_cap`, `rate_limited`) also carries `x-onebase-tester: 1`. `index.ts`: `db.resetDeviceMonth`. `_shared/http.js`: the header is exposed to CORS.
- **Client**: `js/ai-usage.js` (`noteFreeReply` sets `onebase.tester`, `isTester()`, `setTester()`), `js/tester.js` (`refillFree()`,
  `showTesterId()`), the `tester-refill` action and `#tester` hook in `js/app.js`, the button in `js/my-base.js`, `js/tester.js` in `sw.js` FILES.
- **Tests**: the `tester refill` blocks in `tests/unit/server-ai.test.mjs` and `tests/unit/my-base.test.mjs`, and `tests/e2e/tester-refill.spec.mjs`.

Add a device: open the app with `#tester` in the URL (shows "Device ID (for testing)" with a Copy button), then run
`update ops_config set tester_devices = array_append(tester_devices, '<device id>') where id = 1;`
Since 0.18.3 the button shows on My Base on every free device until the server refuses it once (403 sets `onebase.tester.denied`; `showRefill()` in `js/ai-usage.js`); a later tester header clears the refusal. A refused device's toast points to `#tester` for its id.
