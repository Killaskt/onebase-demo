-- TEMPORARY (remove before launch): tester refill. See docs/ai-server.md "Temporary tester refill".
-- Lets the owner's own device(s) reset their monthly free-AI usage while testing.
alter table public.ops_config add column if not exists tester_devices text[] not null default '{}'; -- raw device ids

-- Zeroes one device's usage for the UTC month of p_day. Global and ip rows are not touched, so global spend stays honest.
create or replace function public.reset_device_month(p_day date, p_subject text) returns void
language sql security definer set search_path = public as $$
  update public.usage_daily
  set cost_usd = 0, input_tokens = 0, output_tokens = 0, new_count = 0, edit_count = 0, chat_count = 0
  where scope = 'device' and subject = p_subject
    and day >= date_trunc('month', p_day)::date
    and day < (date_trunc('month', p_day) + interval '1 month')::date;
$$;
revoke all on function public.reset_device_month(date, text) from public, anon, authenticated;
