---
name: onebase-ai-deploy
description: Deploy the OneBase free AI edge function (ai) to Supabase, add system-prompt hashes to the allow list, and run a live check that costs no model tokens. Use when supabase/functions changes or any system prompt changes.
---

# Deploy the `ai` edge function

The project is Supabase `xrtzwckkpvloidagaswn` (onebase-feedback). The function is `ai` with `verify_jwt` false. Never print, request or store keys. The Anthropic key is the Supabase secret `ONEBASE-ANTHROPIC-API-KEY`, and nobody touches it.

## 1. What changed?
```
git diff origin/main --stat -- supabase/functions
git diff origin/main -- js/agent.js js/free-chat.js js/import-ai.js js/import-photo.js   # prompt text?
```
Server tests: `npm run test:unit` (server-*.test.mjs). The change must stay backward compatible with the app already live: add fields or headers, don't change body shapes.

## 2. Allow-list hash (only if a system prompt changed)
```
node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs          # builder (new/edit): one line per tier, allow-list all three
node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat   # free chat
node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --map    # import mapping
node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --photo  # photo import
```
Append the hash with `execute_sql` (keep the old ones while old app versions are cached):
```sql
update ops_config set allowed_prompt_hashes = array_append(allowed_prompt_hashes, '<hash>'), updated_at = now()
where id = 1 and not ('<hash>' = any(allowed_prompt_hashes));
select cardinality(allowed_prompt_hashes) from ops_config where id = 1;
```
Then add the same hash to `supabase/allowed-prompt-hashes.json` (the repo mirror). `tests/unit/release-guards.test.mjs`
fails in CI when a current prompt's hash is missing from that file. There were 13 hashes as of 2026-12-12.

## 3. Deploy
Call `deploy_edge_function` with `project_id` xrtzwckkpvloidagaswn, `name` ai, `entrypoint_path` index.ts, `verify_jwt` false. **Send all 7 files every time** (missing files break the deploy), with their contents read from the repo:

| name in deploy | repo path |
| --- | --- |
| `index.ts` | `supabase/functions/ai/index.ts` |
| `handler.js` | `supabase/functions/ai/handler.js` |
| `../_shared/http.js` | `supabase/functions/_shared/http.js` |
| `../_shared/chat.js` | `supabase/functions/_shared/chat.js` |
| `../_shared/cost.js` | `supabase/functions/_shared/cost.js` |
| `../_shared/map.js` | `supabase/functions/_shared/map.js` |
| `../_shared/photo.js` | `supabase/functions/_shared/photo.js` |

The result shows the new `version`. It was v9 as of 2026-12-10. Record the new version in `docs/ai-server.md` and in Notion.

## 4. Live check (no model cost)
Send an unregistered chat prompt. The server must refuse it before calling Anthropic:
```
curl -s -D - -X POST https://xrtzwckkpvloidagaswn.supabase.co/functions/v1/ai \
  -H 'Origin: https://killaskt.github.io' -H 'content-type: application/json' \
  --data '{"kind":"chat","system":"OneBase free chat (summaries only). probe","effort":"low","device":"probe","summary":[],"tools":[],"messages":[{"role":"user","content":"hi"}]}'
```
Expect `403` with `prompt_not_allowed`, plus the CORS headers, including `access-control-expose-headers: x-onebase-free-used, x-onebase-free-resets`. To prove a new code path is live, pick a probe that the old code would answer differently. For example, in v8 a tool the old code didn't know returned `tool_not_allowed`, where the new code returned `prompt_not_allowed`. Never send a registered prompt, because that one costs money.

## Order with the app
Deploy the server first, then run the live check, then merge the app, which needs Shaz's OK. Then run `/onebase-handoff`.
