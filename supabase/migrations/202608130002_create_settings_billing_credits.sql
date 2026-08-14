-- MythMind settings control plane: profiles, organizations, workspaces,
-- knowledge sources, daily timezone-aware credits, usage ledger, and RLS.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Builder',
  email text,
  timezone text not null default 'UTC',
  country text not null default 'Global',
  role text not null default 'Builder',
  preferences jsonb not null default '{"product_updates":true,"usage_alerts":true,"reduced_motion":false}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

create table if not exists public.credit_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null default 'free' check (plan_id in ('free','pro','studio')),
  balance integer not null default 100 check (balance >= 0),
  timezone text not null default 'UTC',
  last_grant_day date,
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  model text not null,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default now()
);

create index if not exists organization_members_user_idx on public.organization_members(user_id);
create index if not exists workspaces_organization_idx on public.workspaces(organization_id);
create index if not exists knowledge_sources_workspace_idx on public.knowledge_sources(workspace_id);
create index if not exists credit_usage_user_created_idx on public.credit_usage(user_id, created_at desc);

create or replace function public.is_organization_member(target_organization uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = target_organization and user_id = auth.uid()
  );
$$;

create or replace function public.create_organization(organization_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if char_length(trim(organization_name)) not between 1 and 80 then raise exception 'Invalid organization name'; end if;
  insert into public.organizations(name, created_by) values (trim(organization_name), auth.uid()) returning id into new_id;
  insert into public.organization_members(organization_id, user_id, role) values (new_id, auth.uid(), 'owner');
  insert into public.workspaces(organization_id, name, created_by) values (new_id, 'Main workspace', auth.uid());
  return new_id;
end;
$$;

create or replace function public.claim_daily_credits(requested_timezone text default 'UTC')
returns integer language plpgsql security definer set search_path = '' as $$
declare wallet public.credit_wallets%rowtype; local_day date; daily_allowance integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  begin
    perform now() at time zone requested_timezone;
  exception when invalid_parameter_value then requested_timezone := 'UTC';
  end;
  local_day := (now() at time zone requested_timezone)::date;
  insert into public.credit_wallets(user_id, balance, timezone, last_grant_day)
  values (auth.uid(), 100, requested_timezone, local_day)
  on conflict (user_id) do nothing;
  select * into wallet from public.credit_wallets where user_id = auth.uid() for update;
  daily_allowance := case wallet.plan_id when 'free' then 100 else wallet.balance end;
  if wallet.last_grant_day is distinct from local_day then
    update public.credit_wallets set balance = daily_allowance, timezone = requested_timezone,
      last_grant_day = local_day, updated_at = now() where user_id = auth.uid()
      returning * into wallet;
  elsif wallet.timezone is distinct from requested_timezone then
    update public.credit_wallets set timezone = requested_timezone, updated_at = now()
      where user_id = auth.uid() returning * into wallet;
  end if;
  update public.profiles set timezone = requested_timezone, updated_at = now() where id = auth.uid();
  return wallet.balance;
end;
$$;

create or replace function public.consume_credits(usage_action text, usage_model text, requested_credits integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare current_balance integer; spent integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if requested_credits <= 0 then raise exception 'Credits must be positive'; end if;
  perform public.claim_daily_credits(coalesce((select timezone from public.credit_wallets where user_id = auth.uid()), 'UTC'));
  select balance into current_balance from public.credit_wallets where user_id = auth.uid() for update;
  spent := least(current_balance, requested_credits);
  if spent = 0 then return 0; end if;
  update public.credit_wallets set balance = balance - spent, updated_at = now() where user_id = auth.uid();
  insert into public.credit_usage(user_id, action, model, credits) values (auth.uid(), usage_action, usage_model, spent);
  return current_balance - spent;
end;
$$;

create or replace function public.bootstrap_settings_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare organization_id uuid;
begin
  insert into public.profiles(id, display_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1), 'Builder'), new.email)
  on conflict (id) do nothing;
  insert into public.credit_wallets(user_id, balance) values (new.id, 100) on conflict (user_id) do nothing;
  insert into public.organizations(name, created_by) values ('Personal', new.id) returning id into organization_id;
  insert into public.organization_members(organization_id, user_id, role) values (organization_id, new.id, 'owner');
  insert into public.workspaces(organization_id, name, created_by) values (organization_id, 'My workspace', new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_settings_created on auth.users;
create trigger on_auth_user_settings_created after insert on auth.users for each row execute function public.bootstrap_settings_user();

-- Backfill account-level records for users created before this migration. Their
-- personal organizations are lazily created by ensure_settings_home on first use.
insert into public.profiles(id, display_name, email)
select id, coalesce(raw_user_meta_data->>'display_name', split_part(email, '@', 1), 'Builder'), email
from auth.users on conflict (id) do nothing;
insert into public.credit_wallets(user_id, balance)
select id, 100 from auth.users on conflict (user_id) do nothing;

create or replace function public.ensure_settings_home()
returns uuid language plpgsql security definer set search_path = '' as $$
declare organization_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select om.organization_id into organization_id from public.organization_members om
    where om.user_id = auth.uid() order by om.created_at limit 1;
  if organization_id is null then
    insert into public.organizations(name, created_by) values ('Personal', auth.uid()) returning id into organization_id;
    insert into public.organization_members(organization_id, user_id, role) values (organization_id, auth.uid(), 'owner');
    insert into public.workspaces(organization_id, name, created_by) values (organization_id, 'My workspace', auth.uid());
  end if;
  return organization_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.workspaces enable row level security;
alter table public.knowledge_sources enable row level security;
alter table public.credit_wallets enable row level security;
alter table public.credit_usage enable row level security;

create policy "profiles_select_own" on public.profiles for select using (id = auth.uid());
create policy "profiles_update_own" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles_insert_own" on public.profiles for insert with check (id = auth.uid());
create policy "organizations_member_select" on public.organizations for select using (public.is_organization_member(id));
create policy "organization_members_member_select" on public.organization_members for select using (public.is_organization_member(organization_id));
create policy "workspaces_member_all" on public.workspaces for all using (public.is_organization_member(organization_id)) with check (public.is_organization_member(organization_id));
create policy "knowledge_member_all" on public.knowledge_sources for all
  using (exists (select 1 from public.workspaces w where w.id = workspace_id and public.is_organization_member(w.organization_id)))
  with check (exists (select 1 from public.workspaces w where w.id = workspace_id and public.is_organization_member(w.organization_id)));
create policy "wallet_select_own" on public.credit_wallets for select using (user_id = auth.uid());
create policy "usage_select_own" on public.credit_usage for select using (user_id = auth.uid());

grant execute on function public.claim_daily_credits(text) to authenticated;
grant execute on function public.consume_credits(text,text,integer) to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.is_organization_member(uuid) to authenticated;
grant execute on function public.ensure_settings_home() to authenticated;