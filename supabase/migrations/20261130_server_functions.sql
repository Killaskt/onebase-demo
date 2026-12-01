-- OneBase server functions: settings, usage counters and the feedback rate limit.
-- Everything here is reachable only with the service role (inside Edge Functions).
-- Row level security is on and there are no policies for anon or authenticated users.

-- One row of settings. Change values in the Supabase dashboard (Table Editor) or with SQL.
create table if not exists public.ops_config (
  id int primary key default 1 check (id = 1),
  ai_enabled boolean not null default true,          -- kill switch for free AI building
  feedback_enabled boolean not null default true,    -- kill switch for feedback uploads
  ai_model text not null default 'claude-opus-5-5',  -- model used for the free tier
  ai_max_tokens int not null default 16000,
  monthly_cap_usd numeric not null default 0,        -- 0 = free AI off until the owner sets a cap
  daily_cap_usd numeric,                             -- null = monthly_cap_usd / 30
  price_in_per_mtok numeric not null default 0,      -- USD per million input tokens for ai_model
  price_out_per_mtok numeric not null default 0,     -- USD per million output tokens for ai_model
  device_new_per_day int not null default 10,
  device_edit_per_day int not null default 40,
  ip_multiplier int not null default 3,
  feedback_per_ip_per_day int not null default 20,
  allowed_prompt_hashes text[] not null default '{}', -- SHA-256 (hex) of accepted system prompts
  turnstile_required boolean not null default false,  -- needs TURNSTILE_SECRET as a function secret
  updated_at timestamptz not null default now()
);
insert into public.ops_config (id) values (1) on conflict (id) do nothing;

-- Daily counters. subject is a salted SHA-256 of a device id or an IP address, or 'global'.
create table if not exists public.usage_daily (
  day date not null,
  scope text not null check (scope in ('device', 'ip', 'global', 'feedback_ip')),
  subject text not null,
  new_count int not null default 0,
  edit_count int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric not null default 0,
  primary key (day, scope, subject)
);

alter table public.ops_config enable row level security;
alter table public.usage_daily enable row level security;

-- Atomic counter bump used by the functions (service role only).
create or replace function public.bump_usage(
  p_day date, p_scope text, p_subject text,
  p_new int default 0, p_edit int default 0,
  p_in bigint default 0, p_out bigint default 0, p_cost numeric default 0
) returns public.usage_daily
language sql security definer set search_path = public as $$
  insert into public.usage_daily as u (day, scope, subject, new_count, edit_count, input_tokens, output_tokens, cost_usd)
  values (p_day, p_scope, p_subject, p_new, p_edit, p_in, p_out, p_cost)
  on conflict (day, scope, subject) do update set
    new_count = u.new_count + excluded.new_count,
    edit_count = u.edit_count + excluded.edit_count,
    input_tokens = u.input_tokens + excluded.input_tokens,
    output_tokens = u.output_tokens + excluded.output_tokens,
    cost_usd = u.cost_usd + excluded.cost_usd
  returning u.*;
$$;
revoke all on function public.bump_usage from public, anon, authenticated;

-- Month-to-date spend, for the monthly cap.
create or replace function public.month_cost(p_day date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from public.usage_daily
  where scope = 'global' and day >= date_trunc('month', p_day)::date and day <= p_day;
$$;
revoke all on function public.month_cost from public, anon, authenticated;

-- Salt for hashing IPs and device ids, generated on the server so no one has to type a secret.
-- Functions use the ONEBASE_HASH_SALT secret if it is set, otherwise this value.
create table if not exists public.ops_secret (
  id int primary key default 1 check (id = 1),
  hash_salt text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into public.ops_secret (id) values (1) on conflict (id) do nothing;
alter table public.ops_secret enable row level security;
revoke all on public.ops_secret from anon, authenticated;
