-- Shared workspace control plane: membership, invitations, teams, permissions,
-- active context, shared settings/credits, and workspace-scoped conversations.

create schema if not exists private;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (organization_id,user_id)
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  is_personal boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.workspaces add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.workspaces add column if not exists is_personal boolean not null default false;
alter table public.workspaces add column if not exists settings jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists active_workspace_id uuid references public.workspaces(id) on delete set null;
alter table public.conversations add column if not exists workspace_id uuid references public.workspaces(id) on delete cascade;

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member','guest')),
  permissions jsonb not null default '{"chat":true,"agents":true,"integrations":false,"invite":false,"manage_members":false,"manage_teams":false,"manage_settings":false,"view_usage":true}'::jsonb,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin','member','guest')),
  permissions jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','revoked','expired')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days',
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists workspace_invitation_pending_email_idx
  on public.workspace_invitations(workspace_id, lower(email)) where status = 'pending';
create index if not exists workspace_members_user_idx on public.workspace_members(user_id, workspace_id);
create index if not exists workspace_invitations_email_idx on public.workspace_invitations(lower(email), status, created_at desc);
create index if not exists conversations_workspace_idx on public.conversations(workspace_id, updated_at desc);

create table if not exists public.workspace_teams (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 240),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table if not exists public.workspace_team_members (
  team_id uuid not null references public.workspace_teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists public.workspace_credit_wallets (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  plan_id text not null default 'team' check (plan_id in ('team','business','enterprise')),
  allowance integer not null default 2000 check (allowance > 0),
  balance integer not null default 2000 check (balance >= 0),
  timezone text not null default 'UTC',
  next_grant_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_credit_usage (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  model text not null,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default now()
);
create index if not exists workspace_usage_created_idx on public.workspace_credit_usage(workspace_id, created_at desc);

create or replace function private.workspace_role(target_workspace uuid, target_user uuid default auth.uid())
returns text language sql stable security definer set search_path = '' as $$
  select role from public.workspace_members where workspace_id = target_workspace and user_id = target_user;
$$;

create or replace function private.workspace_permission(target_workspace uuid, permission_name text, target_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    role in ('owner','admin') or (permissions ->> permission_name)::boolean,
    false
  ) from public.workspace_members where workspace_id = target_workspace and user_id = target_user;
$$;

create or replace function private.organization_member(target_organization uuid, target_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.organization_members where organization_id=target_organization and user_id=target_user);
$$;

-- Existing workspace creators become owners when upgrading an installation.
insert into public.workspace_members(workspace_id, user_id, role, permissions)
select w.id, w.created_by, 'owner',
  '{"chat":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true}'::jsonb
from public.workspaces w
on conflict (workspace_id, user_id) do nothing;

insert into public.workspace_credit_wallets(workspace_id)
select id from public.workspaces on conflict (workspace_id) do nothing;

create or replace function public.create_team_workspace(workspace_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_workspace_id uuid; new_organization_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if char_length(trim(workspace_name)) not between 1 and 80 then raise exception 'INVALID_WORKSPACE_NAME'; end if;
  insert into public.organizations(name,created_by) values(trim(workspace_name),auth.uid()) returning id into new_organization_id;
  insert into public.organization_members(organization_id,user_id,role) values(new_organization_id,auth.uid(),'owner');
  insert into public.workspaces(organization_id,name, created_by, is_personal)
    values (new_organization_id,trim(workspace_name), auth.uid(), false) returning id into new_workspace_id;
  insert into public.workspace_members(workspace_id, user_id, role, permissions)
    values (new_workspace_id, auth.uid(), 'owner', '{"chat":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true}');
  insert into public.workspace_credit_wallets(workspace_id) values (new_workspace_id);
  update public.profiles set active_workspace_id = new_workspace_id, updated_at = now() where id = auth.uid();
  return new_workspace_id;
end;
$$;

create or replace function public.set_active_workspace(target_workspace uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if target_workspace is not null and private.workspace_role(target_workspace, auth.uid()) is null then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
  update public.profiles set active_workspace_id = target_workspace, updated_at = now() where id = auth.uid();
end;
$$;

create or replace function public.invite_workspace_member(target_workspace uuid, target_email text, requested_role text default 'member')
returns public.workspace_invitations language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations; safe_email text := lower(trim(target_email));
begin
  if not private.workspace_permission(target_workspace, 'invite', auth.uid()) then raise exception 'INVITE_FORBIDDEN'; end if;
  if safe_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'INVALID_EMAIL'; end if;
  if requested_role not in ('admin','member','guest') then raise exception 'INVALID_ROLE'; end if;
  insert into public.workspace_invitations(workspace_id,email,role,invited_by)
  values(target_workspace,safe_email,requested_role,auth.uid())
  on conflict (workspace_id, lower(email)) where status = 'pending'
  do update set role = excluded.role, invited_by = auth.uid(), expires_at = now() + interval '14 days', created_at = now()
  returning * into invitation;
  return invitation;
end;
$$;

create or replace function public.respond_workspace_invitation(invitation_id uuid, response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations; account_email text := lower(coalesce(auth.jwt()->>'email',''));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('accepted','rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into invitation from public.workspace_invitations where id = invitation_id for update;
  if invitation.id is null or lower(invitation.email) <> account_email then raise exception 'INVITATION_NOT_FOUND'; end if;
  if invitation.status <> 'pending' or invitation.expires_at <= now() then raise exception 'INVITATION_UNAVAILABLE'; end if;
  update public.workspace_invitations set status=response, responded_at=now() where id=invitation_id;
  if response = 'accepted' then
    insert into public.workspace_members(workspace_id,user_id,role,permissions)
      values(invitation.workspace_id,auth.uid(),invitation.role,
        case when invitation.role='admin' then '{"chat":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true}'::jsonb
        else '{"chat":true,"agents":true,"integrations":false,"invite":false,"manage_members":false,"manage_teams":false,"manage_settings":false,"view_usage":true}'::jsonb end)
      on conflict (workspace_id,user_id) do update set role=excluded.role, permissions=excluded.permissions, updated_at=now();
    update public.profiles set active_workspace_id=invitation.workspace_id, updated_at=now() where id=auth.uid();
  end if;
  return invitation.workspace_id;
end;
$$;

create or replace function public.update_workspace_member(target_workspace uuid, target_user uuid, requested_role text, requested_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  if requested_role not in ('admin','member','guest') then raise exception 'INVALID_ROLE'; end if;
  if private.workspace_role(target_workspace,target_user) = 'owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  update public.workspace_members set role=requested_role, permissions=coalesce(requested_permissions,'{}'::jsonb), updated_at=now()
    where workspace_id=target_workspace and user_id=target_user;
end;
$$;

create or replace function public.remove_workspace_member(target_workspace uuid, target_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if target_user <> auth.uid() and not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  if private.workspace_role(target_workspace,target_user) = 'owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  delete from public.workspace_members where workspace_id=target_workspace and user_id=target_user;
  update public.profiles set active_workspace_id=null where id=target_user and active_workspace_id=target_workspace;
end;
$$;

create or replace function public.workspace_credit_snapshot(target_workspace uuid, requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; safe_timezone text := coalesce(nullif(requested_timezone,''),'UTC');
begin
  if private.workspace_role(target_workspace,auth.uid()) is null then raise exception 'WORKSPACE_ACCESS_DENIED'; end if;
  begin perform now() at time zone safe_timezone; exception when invalid_parameter_value then safe_timezone := 'UTC'; end;
  insert into public.workspace_credit_wallets(workspace_id,timezone,next_grant_at) values(target_workspace,safe_timezone,(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone)) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  if wallet.next_grant_at is null or now() >= wallet.next_grant_at then
    update public.workspace_credit_wallets set balance=allowance,timezone=safe_timezone,next_grant_at=(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone),updated_at=now() where workspace_id=target_workspace returning * into wallet;
  end if;
  return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',wallet.balance,'used',wallet.allowance-wallet.balance,'next_grant_at',wallet.next_grant_at,'workspace_id',target_workspace);
end;
$$;

create or replace function public.consume_workspace_credits(target_workspace uuid, usage_action text, usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare snapshot jsonb; debit integer; new_balance integer;
begin
  if not private.workspace_permission(target_workspace,'chat',auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
  debit := case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  snapshot := public.workspace_credit_snapshot(target_workspace,'UTC');
  update public.workspace_credit_wallets set balance=balance-debit,updated_at=now() where workspace_id=target_workspace and balance>=debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.workspace_credit_usage(workspace_id,user_id,action,model,credits) values(target_workspace,auth.uid(),usage_action,usage_model,debit);
  return snapshot || jsonb_build_object('remaining',new_balance,'used',(snapshot->>'total')::integer-new_balance);
end;
$$;

alter table public.workspace_members enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.workspace_teams enable row level security;
alter table public.workspace_team_members enable row level security;
alter table public.workspace_credit_wallets enable row level security;
alter table public.workspace_credit_usage enable row level security;

create policy "workspace_members_visible" on public.workspace_members for select to authenticated using (private.workspace_role(workspace_id,auth.uid()) is not null);
create policy "organizations_visible" on public.organizations for select to authenticated using (private.organization_member(id,auth.uid()));
create policy "organization_members_visible" on public.organization_members for select to authenticated using (private.organization_member(organization_id,auth.uid()));
create policy "team_workspaces_visible" on public.workspaces for select to authenticated using (private.workspace_role(id,auth.uid()) is not null);
create policy "team_workspaces_update" on public.workspaces for update to authenticated using (private.workspace_permission(id,'manage_settings',auth.uid())) with check (private.workspace_permission(id,'manage_settings',auth.uid()));
create policy "workspace_invitations_visible" on public.workspace_invitations for select to authenticated using (lower(email)=lower(coalesce(auth.jwt()->>'email','')) or private.workspace_permission(workspace_id,'invite',auth.uid()));
create policy "workspace_teams_visible" on public.workspace_teams for select to authenticated using (private.workspace_role(workspace_id,auth.uid()) is not null);
create policy "workspace_teams_manage" on public.workspace_teams for all to authenticated using (private.workspace_permission(workspace_id,'manage_teams',auth.uid())) with check (private.workspace_permission(workspace_id,'manage_teams',auth.uid()));
create policy "workspace_team_members_visible" on public.workspace_team_members for select to authenticated using (exists(select 1 from public.workspace_teams t where t.id=team_id and private.workspace_role(t.workspace_id,auth.uid()) is not null));
create policy "workspace_team_members_manage" on public.workspace_team_members for all to authenticated using (exists(select 1 from public.workspace_teams t where t.id=team_id and private.workspace_permission(t.workspace_id,'manage_teams',auth.uid()))) with check (exists(select 1 from public.workspace_teams t where t.id=team_id and private.workspace_permission(t.workspace_id,'manage_teams',auth.uid())));
create policy "workspace_wallet_visible" on public.workspace_credit_wallets for select to authenticated using (private.workspace_role(workspace_id,auth.uid()) is not null);
create policy "workspace_usage_visible" on public.workspace_credit_usage for select to authenticated using (private.workspace_permission(workspace_id,'view_usage',auth.uid()));
create policy "shared_conversations_select" on public.conversations for select to authenticated using (workspace_id is not null and private.workspace_role(workspace_id,auth.uid()) is not null);
create policy "shared_conversations_insert" on public.conversations for insert to authenticated with check (workspace_id is not null and user_id=auth.uid() and private.workspace_permission(workspace_id,'chat',auth.uid()));
create policy "shared_conversations_update" on public.conversations for update to authenticated using (workspace_id is not null and private.workspace_permission(workspace_id,'chat',auth.uid())) with check (workspace_id is not null and private.workspace_permission(workspace_id,'chat',auth.uid()));
create policy "shared_conversations_delete" on public.conversations for delete to authenticated using (workspace_id is not null and (user_id=auth.uid() or private.workspace_permission(workspace_id,'manage_settings',auth.uid())));

revoke all on function public.create_team_workspace(text), public.set_active_workspace(uuid), public.invite_workspace_member(uuid,text,text), public.respond_workspace_invitation(uuid,text), public.update_workspace_member(uuid,uuid,text,jsonb), public.remove_workspace_member(uuid,uuid), public.workspace_credit_snapshot(uuid,text), public.consume_workspace_credits(uuid,text,text) from public, anon;
grant execute on function public.create_team_workspace(text), public.set_active_workspace(uuid), public.invite_workspace_member(uuid,text,text), public.respond_workspace_invitation(uuid,text), public.update_workspace_member(uuid,uuid,text,jsonb), public.remove_workspace_member(uuid,uuid), public.workspace_credit_snapshot(uuid,text), public.consume_workspace_credits(uuid,text,text) to authenticated;
grant select on public.workspace_members, public.workspace_invitations, public.workspace_teams, public.workspace_team_members, public.workspace_credit_wallets, public.workspace_credit_usage to authenticated;
grant select,update on public.workspaces to authenticated;
grant insert,update,delete on public.workspace_teams, public.workspace_team_members to authenticated;

alter table public.workspace_members replica identity full;
alter table public.workspace_invitations replica identity full;
alter table public.workspace_credit_wallets replica identity full;
alter table public.workspace_credit_usage replica identity full;
do $$ begin alter publication supabase_realtime add table public.workspace_members; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.workspace_invitations; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.workspace_credit_wallets; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.workspace_credit_usage; exception when duplicate_object then null; end $$;