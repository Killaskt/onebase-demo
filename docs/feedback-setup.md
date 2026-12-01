# Feedback inbox (Supabase Edge Function)

Feedback is always saved on the device first. If the person accepts the opt-in prompt, the app sends it with one POST to a Supabase Edge Function. The function holds the privileges on the server side, so there is **no Supabase key in the app or in this repo**. (The `feedback` URL in `js/feedback-config.js` is public and is not a secret.)

```
app (opt-in accepted) --POST JSON--> Edge Function "feedback" --service role--> table public.feedback
                                                                           \--> private bucket "feedback"
```

## What the function checks
`supabase/functions/feedback/` (logic in `handler.js`, wiring in `index.ts`):
- Only POST with JSON, only from the allowed origins in `supabase/functions/_shared/http.js` (others get 403). Requests with no Origin header are refused unless the secret `ONEBASE_ALLOW_NO_ORIGIN` is `1` (handy for curl tests; leave it unset in production).
- Valid uuid, kind (`bug`, `idea`, `other`), note 1 to 4000 characters, context at most 200 KB, at most 3 pictures, each a real JPEG of at most 5 MB, whole body at most 16 MB.
- `ops_config.feedback_enabled` is the kill switch (false answers 503 "paused").
- `ops_config.feedback_per_ip_per_day` (default 20) limits reports per network per UTC day. Only a salted hash of the IP is stored, in `usage_daily` with scope `feedback_ip`.
- Pictures go to the private bucket at `YYYY-MM-DD/<id>-<n>.jpg`, then the row is inserted. Retrying the same report is safe (duplicate pictures and duplicate ids count as success).
- It logs only the report id, status and timing, never note or context text.

## Deploy
1. The migration `supabase/migrations/20261130_server_functions.sql` must be applied (it creates `ops_config`, `usage_daily` and `bump_usage`). The `public.feedback` table and the private `feedback` bucket (image/jpeg only, 5 MB per file) must exist.
2. No secret is required. The salt for hashing IPs comes from the optional `ONEBASE_HASH_SALT` secret, or else from the random value the server generated in the service-only `ops_secret` table. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically.
3. Deploy with JWT verification off, because the app sends no key: `supabase functions deploy feedback --no-verify-jwt`.
4. The endpoint is `https://<project-ref>.supabase.co/functions/v1/feedback`; put it in `js/feedback-config.js`.

## Drop the old public insert policies
Earlier versions of the app wrote straight to the table and bucket with the public key. Once the function is live, remove those policies so only the function can write:

```sql
drop policy "anon can insert feedback" on public.feedback;
drop policy "anon can upload feedback pictures" on storage.objects;
```

Row level security stays on, with no policies for `anon`. The public key then has no access to feedback at all.

## Settings
```sql
update public.ops_config set feedback_enabled = false where id = 1;      -- pause uploads (apps keep the reports and retry)
update public.ops_config set feedback_per_ip_per_day = 50 where id = 1;  -- change the daily limit
```

## Reading feedback
- Dashboard: **Table Editor** > `feedback`. Pictures are in **Storage** > `feedback`; the paths are in `image_paths`.
- Scripts: use the `service_role` key (kept private, never in the app) against the REST API and create signed URLs for the pictures.
- Without Supabase, testers can use **My Data > Feedback > Copy all** and paste the text to you.

## Testing
- Unit tests: `tests/unit/server-feedback.test.mjs` runs the handler with fake storage and database.
- Automated browsers and Node ignore the real endpoint, so tests never post to the live inbox. Tests set `window.__obFeedbackConfig = { endpoint: '...' }` and route-mock that URL.

## Status (2026-12-01)

- Deployed: function `feedback` (version 1, `verify_jwt` off) in project `onebase-feedback` (`xrtzwckkpvloidagaswn`). A live test stored a row and a picture; a foreign origin got 403 and a non-JPEG picture 400.
- The two anon INSERT policies above have been DROPPED. The public key can no longer add rows or pictures; only the function can.
- The setup test rows were deleted. Two tiny test pictures remain in the bucket under `2026-11-29/` and `2026-12-01/`.
