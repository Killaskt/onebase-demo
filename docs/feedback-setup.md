# Feedback inbox setup (Supabase)

Feedback is always saved on the device first. Follow these steps once to also upload it to a Supabase project you own.

## 1. Create the project
1. Sign in at supabase.com and create a new project (any region, free plan is fine).
2. Wait until it finishes provisioning.

## 2. Create the table
Open **SQL Editor**, paste and run:

```sql
create table public.feedback (
  id uuid primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('bug', 'idea', 'other')),
  note text not null check (char_length(note) <= 4000),
  app_version text,
  interface_name text,
  screen text,
  context jsonb check (pg_column_size(context) <= 200000),
  image_paths jsonb,
  device jsonb
);

alter table public.feedback enable row level security;

-- Anyone holding the public key may add feedback. No select, update or delete.
create policy "anon can insert feedback"
  on public.feedback for insert
  to anon
  with check (true);
```

## 3. Create the private picture bucket
1. **Storage** > **New bucket**, name it `feedback`, leave **Public bucket** OFF.
2. Set a **file size limit** (for example 2 MB) and allowed MIME types `image/jpeg`.
3. Run in the SQL Editor:

```sql
create policy "anon can upload feedback pictures"
  on storage.objects for insert
  to anon
  with check (bucket_id = 'feedback');
```

Do not add select, update or delete policies for `anon`.

## 4. Opt a specific deploy in (do not commit the key)
1. **Project Settings** > **API**: copy the **Project URL** and the **anon / publishable key**.
2. Create `js/feedback-config.local.js` next to the committed config. This file is gitignored — never commit it, and never paste the key into `js/feedback-config.js` (that file stays empty in the repo).

```js
export const FEEDBACK = { url: 'https://YOUR-PROJECT.supabase.co', anonKey: 'YOUR-ANON-KEY', table: 'feedback', bucket: 'feedback' };
```

3. Reload the app. The override is loaded at boot when the file is present. The service worker does not precache it, so the app still loads if the file is missing. GitHub Pages will not upload unless you deliberately add this file to the deployed tree.

The anon key is meant to be public when row level security only lets it insert, but it is still kept out of the default so hosted builds stay off until you opt them in. Never put the `service_role` key in the app. People using the app must also accept a v2 on-device opt-in before anything is uploaded; a previous install does not count as consent.

## 5. Reading feedback (developer)
- Dashboard: **Table Editor** > `feedback`. Pictures are in **Storage** > `feedback`; the paths are in `image_paths`.
- Scripts: use the `service_role` key (kept private, never in the app) against `{url}/rest/v1/feedback?order=created_at.desc`, and create signed URLs for the pictures.
- Without Supabase, testers can use **My Data > Feedback > Copy all** and paste the text to you.

## Abuse caveat
Anyone who views the app source can see the public key and insert rows. Keep the damage small: the `char_length(note)` and `pg_column_size(context)` checks above, the bucket file size limit and MIME restriction, and periodically deleting junk rows. If it gets abused, rotate the anon key in Supabase and update `js/feedback-config.local.js` on the deploy that uses it.
