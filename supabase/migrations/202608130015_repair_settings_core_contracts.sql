-- Repair contracts skipped when earlier migrations encountered pre-existing
-- partial tables. This migration is idempotent and safe for complete projects.

create table if not exists public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  source_type text not null check (source_type in ('Document','Website','Integration')),
  status text not null default 'Processing' check (status in ('Processing','Ready','Synced','Failed')),
  size_label text not null default '—',
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists knowledge_sources_workspace_idx
  on public.knowledge_sources(workspace_id, created_at desc);

alter table public.knowledge_sources enable row level security;
drop policy if exists "knowledge_sources_select" on public.knowledge_sources;
drop policy if exists "knowledge_sources_insert" on public.knowledge_sources;
drop policy if exists "knowledge_sources_update" on public.knowledge_sources;
drop policy if exists "knowledge_sources_delete" on public.knowledge_sources;
create policy "knowledge_sources_select" on public.knowledge_sources
  for select to authenticated
  using (private.workspace_permission(workspace_id, 'settings', (select auth.uid())));
create policy "knowledge_sources_insert" on public.knowledge_sources
  for insert to authenticated
  with check (
    created_by = (select auth.uid()) and
    private.workspace_permission(workspace_id, 'settings', (select auth.uid()))
  );
create policy "knowledge_sources_update" on public.knowledge_sources
  for update to authenticated
  using (private.workspace_permission(workspace_id, 'settings', (select auth.uid())))
  with check (private.workspace_permission(workspace_id, 'settings', (select auth.uid())));
create policy "knowledge_sources_delete" on public.knowledge_sources
  for delete to authenticated
  using (private.workspace_permission(workspace_id, 'settings', (select auth.uid())));

create table if not exists public.credit_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null default 'free' check (plan_id in ('free','pro','studio')),
  balance integer not null default 100 check (balance >= 0),
  timezone text not null default 'UTC',
  last_grant_day date,
  next_grant_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.credit_wallets add column if not exists next_grant_at timestamptz;

create table if not exists public.credit_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  model text not null,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default now()
);

create index if not exists credit_usage_user_created_idx
  on public.credit_usage(user_id, created_at desc);

alter table public.credit_wallets enable row level security;
alter table public.credit_usage enable row level security;
drop policy if exists "wallet_select_own" on public.credit_wallets;
drop policy if exists "usage_select_own" on public.credit_usage;
create policy "wallet_select_own" on public.credit_wallets
  for select to authenticated using (user_id = (select auth.uid()));
create policy "usage_select_own" on public.credit_usage
  for select to authenticated using (user_id = (select auth.uid()));

insert into public.credit_wallets(user_id, balance)
select id, 100 from auth.users on conflict (user_id) do nothing;

create or replace function public.credit_snapshot(requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.credit_wallets; safe_timezone text; allowance integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  safe_timezone := coalesce(nullif(requested_timezone, ''), 'UTC');
  begin perform now() at time zone safe_timezone;
  exception when invalid_parameter_value then safe_timezone := 'UTC'; end;
  allowance := 100;
  insert into public.credit_wallets(user_id,balance,timezone,last_grant_day,next_grant_at)
  values(auth.uid(),allowance,safe_timezone,(now() at time zone safe_timezone)::date,
    (((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone))
  on conflict(user_id) do nothing;
  select * into wallet from public.credit_wallets where user_id=auth.uid() for update;
  allowance := case wallet.plan_id when 'free' then 100 else 2000 end;
  if wallet.next_grant_at is null or now() >= wallet.next_grant_at then
    update public.credit_wallets set balance=allowance,timezone=safe_timezone,
      last_grant_day=(now() at time zone safe_timezone)::date,
      next_grant_at=(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone),
      updated_at=now() where user_id=auth.uid() returning * into wallet;
  end if;
  return jsonb_build_object('plan',wallet.plan_id,'total',allowance,'remaining',wallet.balance,
    'used',allowance-wallet.balance,'next_grant_at',wallet.next_grant_at);
end;
$$;

create or replace function public.claim_daily_credits(requested_timezone text default 'UTC')
returns integer language plpgsql security definer set search_path = '' as $$
begin
  return (public.credit_snapshot(requested_timezone)->>'remaining')::integer;
end;
$$;

create or replace function public.consume_credits(
  usage_action text,
  usage_model text,
  requested_credits integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare snapshot jsonb; debit integer; new_balance integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  debit := coalesce(requested_credits, case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end);
  if debit is null or debit <= 0 then raise exception 'INVALID_USAGE_ACTION'; end if;
  snapshot := public.credit_snapshot(coalesce((select timezone from public.credit_wallets where user_id=auth.uid()),'UTC'));
  update public.credit_wallets set balance=balance-debit,updated_at=now()
  where user_id=auth.uid() and balance>=debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.credit_usage(user_id,action,model,credits)
  values(auth.uid(),usage_action,usage_model,debit);
  return jsonb_build_object('plan',snapshot->>'plan','total',(snapshot->>'total')::integer,
    'remaining',new_balance,'used',(snapshot->>'total')::integer-new_balance,
    'next_grant_at',snapshot->>'next_grant_at');
end;
$$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  delete from auth.users where id=auth.uid();
end;
$$;

revoke all on function public.credit_snapshot(text) from public, anon;
revoke all on function public.claim_daily_credits(text) from public, anon;
revoke all on function public.consume_credits(text,text,integer) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.credit_snapshot(text) to authenticated;
grant execute on function public.claim_daily_credits(text) to authenticated;
grant execute on function public.consume_credits(text,text,integer) to authenticated;
grant execute on function public.delete_my_account() to authenticated;