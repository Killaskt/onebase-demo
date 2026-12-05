-- Model picked in the chat + a per-device monthly spend cap.
-- model_prices: {"<model id>": {"in": USD per MTok input, "out": USD per MTok output}}. The free
-- server accepts only models listed here (or the legacy ai_model with price_* > 0).
alter table public.ops_config add column if not exists model_prices jsonb not null default '{}'::jsonb;
-- USD per device per calendar month (UTC); 0 = off.
alter table public.ops_config add column if not exists device_month_cap_usd numeric not null default 0;

-- month_cost now takes a scope and subject so the function can sum one device's spend.
drop function if exists public.month_cost(date);
create or replace function public.month_cost(p_day date, p_scope text default 'global', p_subject text default 'global') returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from public.usage_daily
  where scope = p_scope and subject = p_subject and day >= date_trunc('month', p_day)::date and day <= p_day;
$$;
revoke all on function public.month_cost(date, text, text) from public, anon, authenticated;
