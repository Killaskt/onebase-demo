-- Free agent chat (kind 'chat', 0.7.2): Haiku price and a per-day chat counter.
-- Apply BEFORE deploying the updated ai function. Safe to re-run. Changes no cap value and no other setting.

begin;

-- 1. Haiku 5.5 list price, USD per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing
--    (read 2026-12-08): $0.10 input and $0.50 output for prompts up to 100,000 tokens. Free chat requests are
--    capped at 64 KB, far below that tier. Adds the key only; other models' prices are left as they are.
update public.ops_config
set model_prices = coalesce(model_prices, '{}'::jsonb) || '{"claude-haiku-5-5":{"in":0.1,"out":0.5}}'::jsonb,
    updated_at = now()
where id = 1;

-- 2. Chat messages per device / IP / day (limit in code: CHAT_PER_DAY in supabase/functions/_shared/chat.js).
--    Spend still goes to cost_usd, so chat shares the same per-device monthly cap and global caps as builds.
alter table public.usage_daily add column if not exists chat_count int not null default 0;

-- bump_usage gains p_chat (default 0). Drop and recreate so there is one signature, not an ambiguous overload.
drop function if exists public.bump_usage(date, text, text, int, int, bigint, bigint, numeric);
create or replace function public.bump_usage(
  p_day date, p_scope text, p_subject text,
  p_new int default 0, p_edit int default 0,
  p_in bigint default 0, p_out bigint default 0, p_cost numeric default 0,
  p_chat int default 0
) returns public.usage_daily
language sql security definer set search_path = public as $$
  insert into public.usage_daily as u (day, scope, subject, new_count, edit_count, chat_count, input_tokens, output_tokens, cost_usd)
  values (p_day, p_scope, p_subject, p_new, p_edit, p_chat, p_in, p_out, p_cost)
  on conflict (day, scope, subject) do update set
    new_count = u.new_count + excluded.new_count,
    edit_count = u.edit_count + excluded.edit_count,
    chat_count = u.chat_count + excluded.chat_count,
    input_tokens = u.input_tokens + excluded.input_tokens,
    output_tokens = u.output_tokens + excluded.output_tokens,
    cost_usd = u.cost_usd + excluded.cost_usd
  returning u.*;
$$;
revoke all on function public.bump_usage(date, text, text, int, int, bigint, bigint, numeric, int) from public, anon, authenticated;

commit;
