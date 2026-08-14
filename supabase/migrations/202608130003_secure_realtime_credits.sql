-- Server-authoritative credits. The browser can read its wallet and invoke
-- narrowly-scoped RPCs, but cannot insert usage or mutate balances directly.

alter table public.credit_wallets add column if not exists next_grant_at timestamptz;
alter table public.credit_wallets replica identity full;
alter table public.credit_usage replica identity full;

create or replace function public.credit_snapshot(requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.credit_wallets%rowtype; safe_timezone text; allowance integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  safe_timezone := coalesce(nullif(requested_timezone, ''), 'UTC');
  begin perform now() at time zone safe_timezone;
  exception when invalid_parameter_value then safe_timezone := 'UTC'; end;

  insert into public.credit_wallets(user_id, balance, timezone, last_grant_day, next_grant_at)
  values (
    auth.uid(), 100, safe_timezone, (now() at time zone safe_timezone)::date,
    (((now() at time zone safe_timezone)::date + 1)::timestamp at time zone safe_timezone)
  ) on conflict (user_id) do nothing;

  select * into wallet from public.credit_wallets where user_id = auth.uid() for update;
  allowance := case wallet.plan_id when 'free' then 100 when 'pro' then 2000 else 100 end;

  -- next_grant_at cannot be moved earlier by changing timezone, preventing users
  -- from repeatedly crossing date boundaries to mint extra grants.
  if wallet.next_grant_at is null or now() >= wallet.next_grant_at then
    update public.credit_wallets set
      balance = allowance,
      timezone = safe_timezone,
      last_grant_day = (now() at time zone safe_timezone)::date,
      next_grant_at = (((now() at time zone safe_timezone)::date + 1)::timestamp at time zone safe_timezone),
      updated_at = now()
    where user_id = auth.uid() returning * into wallet;
  end if;

  return jsonb_build_object(
    'plan', wallet.plan_id,
    'total', allowance,
    'remaining', wallet.balance,
    'used', greatest(0, allowance - wallet.balance),
    'next_grant_at', wallet.next_grant_at
  );
end;
$$;

create or replace function public.consume_credits(usage_action text, usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare snapshot jsonb; new_balance integer; allowance integer; debit integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if char_length(usage_action) not between 1 and 100 or char_length(usage_model) not between 1 and 100 then
    raise exception 'INVALID_USAGE_METADATA';
  end if;
  -- Prices are owned by the database. A modified browser cannot request a
  -- cheaper debit. Unknown actions are rejected instead of receiving a default.
  debit := case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;

  snapshot := public.credit_snapshot(coalesce((select timezone from public.credit_wallets where user_id = auth.uid()), 'UTC'));
  allowance := (snapshot->>'total')::integer;

  update public.credit_wallets
  set balance = balance - debit, updated_at = now()
  where user_id = auth.uid() and balance >= debit
  returning balance into new_balance;

  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.credit_usage(user_id, action, model, credits)
  values (auth.uid(), usage_action, usage_model, debit);

  return jsonb_build_object(
    'plan', snapshot->>'plan', 'total', allowance, 'remaining', new_balance,
    'used', allowance - new_balance,
    'next_grant_at', snapshot->>'next_grant_at'
  );
end;
$$;

revoke all on function public.credit_snapshot(text) from public, anon;
revoke all on function public.consume_credits(text, text) from public, anon;
revoke all on function public.claim_daily_credits(text) from public, anon, authenticated;
revoke all on function public.consume_credits(text, text, integer) from public, anon, authenticated;
drop function if exists public.consume_credits(text, text, integer);
drop function if exists public.claim_daily_credits(text);
grant execute on function public.credit_snapshot(text) to authenticated;
grant execute on function public.consume_credits(text, text) to authenticated;
revoke insert, update, delete, truncate on public.credit_wallets from anon, authenticated;
revoke insert, update, delete, truncate on public.credit_usage from anon, authenticated;

-- Realtime applies each subscriber's RLS policy before sending a row.
do $$ begin
  alter publication supabase_realtime add table public.credit_wallets;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.credit_usage;
exception when duplicate_object then null; end $$;