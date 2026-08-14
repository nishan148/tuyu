-- Enforce one workspace context per account and add server-controlled team access.

do $$
declare membership record; retained_workspace uuid;
begin
  for membership in
    select user_id
    from public.workspace_members
    group by user_id
    having count(*) > 1
  loop
    select wm.workspace_id into retained_workspace
    from public.workspace_members wm
    join public.workspaces w on w.id=wm.workspace_id
    where wm.user_id=membership.user_id
    order by
      case when exists(select 1 from public.conversations c where c.workspace_id=wm.workspace_id)
        or exists(select 1 from public.workspace_credit_usage u where u.workspace_id=wm.workspace_id)
        or exists(select 1 from public.workspace_teams t where t.workspace_id=wm.workspace_id)
        or exists(select 1 from public.workspace_members peer where peer.workspace_id=wm.workspace_id and peer.user_id<>membership.user_id)
        then 0 else 1 end,
      case when wm.workspace_id=(select active_workspace_id from public.profiles where id=membership.user_id) then 0 else 1 end,
      wm.joined_at
    limit 1;

    update public.profiles set active_workspace_id=retained_workspace,updated_at=now() where id=membership.user_id;
    delete from public.workspace_members where user_id=membership.user_id and workspace_id<>retained_workspace;
  end loop;
end;
$$;

create unique index if not exists workspace_members_one_workspace_per_user_idx
  on public.workspace_members(user_id);

alter table public.workspace_teams
  add column if not exists permissions jsonb not null default '{"chat":false,"billing":false,"agents":false,"send_chat_messages":false,"settings":false}'::jsonb;

update public.workspace_members
set permissions = permissions || '{"billing":false,"send_chat_messages":true,"settings":false}'::jsonb
where permissions is not null;

create or replace function private.workspace_permission(target_workspace uuid, permission_name text, target_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    wm.role in ('owner','admin')
    or (wm.permissions ->> permission_name)::boolean
    or (permission_name = 'chat' and (wm.permissions ->> 'send_chat_messages')::boolean)
    or (permission_name = 'settings' and (wm.permissions ->> 'manage_settings')::boolean)
    or exists (
      select 1
      from public.workspace_team_members tm
      join public.workspace_teams wt on wt.id = tm.team_id
      where wt.workspace_id = target_workspace
        and tm.user_id = target_user
        and (
          (wt.permissions ->> permission_name)::boolean
          or (permission_name = 'chat' and (wt.permissions ->> 'send_chat_messages')::boolean)
          or (permission_name = 'settings' and (wt.permissions ->> 'settings')::boolean)
        )
    ), false)
  from public.workspace_members wm
  where wm.workspace_id = target_workspace and wm.user_id = target_user;
$$;

create or replace function public.workspace_has_permission(target_workspace uuid, permission_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.workspace_permission(target_workspace, permission_name, auth.uid());
$$;

create or replace function public.create_team_workspace(workspace_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_workspace_id uuid; new_organization_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if exists (select 1 from public.workspace_members where user_id = auth.uid()) then
    raise exception 'WORKSPACE_ALREADY_EXISTS';
  end if;
  if char_length(trim(workspace_name)) not between 1 and 80 then raise exception 'INVALID_WORKSPACE_NAME'; end if;
  insert into public.organizations(name,created_by) values(trim(workspace_name),auth.uid()) returning id into new_organization_id;
  insert into public.organization_members(organization_id,user_id,role) values(new_organization_id,auth.uid(),'owner');
  insert into public.workspaces(organization_id,name,created_by,is_personal)
    values(new_organization_id,trim(workspace_name),auth.uid(),false) returning id into new_workspace_id;
  insert into public.workspace_members(workspace_id,user_id,role,permissions)
    values(new_workspace_id,auth.uid(),'owner','{"chat":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"billing":true,"send_chat_messages":true,"settings":true}');
  insert into public.workspace_credit_wallets(workspace_id) values(new_workspace_id);
  update public.profiles set active_workspace_id=new_workspace_id,updated_at=now() where id=auth.uid();
  return new_workspace_id;
end;
$$;

create or replace function public.set_active_workspace(target_workspace uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if target_workspace is null and exists(select 1 from public.workspace_members where user_id=auth.uid()) then
    raise exception 'WORKSPACE_REQUIRED';
  end if;
  if target_workspace is not null and private.workspace_role(target_workspace,auth.uid()) is null then
    raise exception 'WORKSPACE_ACCESS_DENIED';
  end if;
  update public.profiles set active_workspace_id=target_workspace,updated_at=now() where id=auth.uid();
end;
$$;

create or replace function public.respond_workspace_invitation(invitation_id uuid, response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations; account_email text := lower(coalesce(auth.jwt()->>'email',''));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('accepted','rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into invitation from public.workspace_invitations where id=invitation_id for update;
  if invitation.id is null or lower(invitation.email)<>account_email then raise exception 'INVITATION_NOT_FOUND'; end if;
  if invitation.status<>'pending' or invitation.expires_at<=now() then raise exception 'INVITATION_UNAVAILABLE'; end if;
  if response='accepted' and exists(select 1 from public.workspace_members where user_id=auth.uid()) then
    raise exception 'WORKSPACE_ALREADY_EXISTS';
  end if;
  update public.workspace_invitations set status=response,responded_at=now() where id=invitation_id;
  if response='accepted' then
    insert into public.workspace_members(workspace_id,user_id,role,permissions)
      values(invitation.workspace_id,auth.uid(),invitation.role,
        case when invitation.role='admin' then '{"chat":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"billing":true,"send_chat_messages":true,"settings":true}'::jsonb
        else '{"chat":true,"agents":true,"integrations":false,"invite":false,"manage_members":false,"manage_teams":false,"manage_settings":false,"view_usage":true,"billing":false,"send_chat_messages":true,"settings":false}'::jsonb end);
    update public.profiles set active_workspace_id=invitation.workspace_id,updated_at=now() where id=auth.uid();
  end if;
  return invitation.workspace_id;
end;
$$;

create or replace function public.update_workspace_member(target_workspace uuid,target_user uuid,requested_role text,requested_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare actor_role text;
begin
  if not private.workspace_permission(target_workspace,'manage_members',auth.uid()) then raise exception 'MEMBER_MANAGEMENT_FORBIDDEN'; end if;
  actor_role := private.workspace_role(target_workspace,auth.uid());
  if requested_role not in ('admin','member','guest') then raise exception 'INVALID_ROLE'; end if;
  if private.workspace_role(target_workspace,target_user)='owner' then raise exception 'OWNER_IMMUTABLE'; end if;
  if requested_role='admin' and actor_role<>'owner' then raise exception 'OWNER_REQUIRED_FOR_ADMIN'; end if;
  if private.workspace_role(target_workspace,target_user)='admin' and actor_role<>'owner' then raise exception 'OWNER_REQUIRED_FOR_ADMIN'; end if;
  update public.workspace_members set role=requested_role,permissions=coalesce(requested_permissions,'{}'::jsonb),updated_at=now()
  where workspace_id=target_workspace and user_id=target_user;
end;
$$;

create or replace function public.create_workspace_team(target_workspace uuid,team_name text,team_description text default '',team_permissions jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare team_id uuid;
begin
  if not private.workspace_permission(target_workspace,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  if char_length(trim(team_name)) not between 1 and 80 then raise exception 'INVALID_TEAM_NAME'; end if;
  insert into public.workspace_teams(workspace_id,name,description,created_by,permissions)
  values(target_workspace,trim(team_name),coalesce(trim(team_description),''),auth.uid(),jsonb_build_object(
    'chat',coalesce((team_permissions->>'chat')::boolean,false),
    'billing',coalesce((team_permissions->>'billing')::boolean,false),
    'agents',coalesce((team_permissions->>'agents')::boolean,false),
    'send_chat_messages',coalesce((team_permissions->>'send_chat_messages')::boolean,false),
    'settings',coalesce((team_permissions->>'settings')::boolean,false)
  )) returning id into team_id;
  return team_id;
end;
$$;

create or replace function public.update_workspace_team(target_team uuid,team_name text,team_description text,team_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare workspace_id_value uuid;
begin
  select workspace_id into workspace_id_value from public.workspace_teams where id=target_team;
  if not private.workspace_permission(workspace_id_value,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  update public.workspace_teams set name=trim(team_name),description=coalesce(trim(team_description),''),permissions=jsonb_build_object(
    'chat',coalesce((team_permissions->>'chat')::boolean,false),
    'billing',coalesce((team_permissions->>'billing')::boolean,false),
    'agents',coalesce((team_permissions->>'agents')::boolean,false),
    'send_chat_messages',coalesce((team_permissions->>'send_chat_messages')::boolean,false),
    'settings',coalesce((team_permissions->>'settings')::boolean,false)
  ),updated_at=now()
  where id=target_team;
end;
$$;

create or replace function public.set_workspace_team_members(target_team uuid,target_members uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare workspace_id_value uuid;
begin
  select workspace_id into workspace_id_value from public.workspace_teams where id=target_team;
  if not private.workspace_permission(workspace_id_value,'manage_teams',auth.uid()) then raise exception 'TEAM_MANAGEMENT_FORBIDDEN'; end if;
  if exists(select 1 from unnest(coalesce(target_members,'{}'::uuid[])) member_id where not exists(select 1 from public.workspace_members where workspace_id=workspace_id_value and user_id=member_id)) then
    raise exception 'TEAM_MEMBER_NOT_IN_WORKSPACE';
  end if;
  delete from public.workspace_team_members where team_id=target_team;
  insert into public.workspace_team_members(team_id,user_id) select target_team,member_id from unnest(coalesce(target_members,'{}'::uuid[])) member_id;
end;
$$;

create or replace function public.workspace_credit_snapshot(target_workspace uuid,requested_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; safe_timezone text:=coalesce(nullif(requested_timezone,''),'UTC');
begin
  if not private.workspace_permission(target_workspace,'billing',auth.uid()) and not private.workspace_permission(target_workspace,'view_usage',auth.uid()) then raise exception 'BILLING_FORBIDDEN'; end if;
  begin perform now() at time zone safe_timezone; exception when invalid_parameter_value then safe_timezone:='UTC'; end;
  insert into public.workspace_credit_wallets(workspace_id,timezone,next_grant_at) values(target_workspace,safe_timezone,(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone)) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  if wallet.next_grant_at is null or now()>=wallet.next_grant_at then update public.workspace_credit_wallets set balance=allowance,timezone=safe_timezone,next_grant_at=(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone),updated_at=now() where workspace_id=target_workspace returning * into wallet; end if;
  return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',wallet.balance,'used',wallet.allowance-wallet.balance,'next_grant_at',wallet.next_grant_at,'workspace_id',target_workspace);
end;
$$;

create or replace function public.consume_workspace_credits(target_workspace uuid,usage_action text,usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare snapshot jsonb; debit integer; new_balance integer;
begin
  if not private.workspace_permission(target_workspace,'send_chat_messages',auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
  debit:=case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  snapshot:=public.workspace_credit_snapshot(target_workspace,'UTC');
  update public.workspace_credit_wallets set balance=balance-debit,updated_at=now() where workspace_id=target_workspace and balance>=debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.workspace_credit_usage(workspace_id,user_id,action,model,credits) values(target_workspace,auth.uid(),usage_action,usage_model,debit);
  return snapshot||jsonb_build_object('remaining',new_balance,'used',(snapshot->>'total')::integer-new_balance);
end;
$$;

create or replace function public.workspace_usage_rows(target_workspace uuid)
returns setof public.workspace_credit_usage language sql stable security definer set search_path = '' as $$
  select usage.* from public.workspace_credit_usage usage
  where usage.workspace_id=target_workspace
    and private.workspace_permission(target_workspace,'view_usage',auth.uid())
  order by usage.created_at desc limit 100;
$$;

revoke all on function public.workspace_has_permission(uuid,text),public.create_workspace_team(uuid,text,text,jsonb),public.update_workspace_team(uuid,text,text,jsonb),public.set_workspace_team_members(uuid,uuid[]),public.workspace_usage_rows(uuid) from public,anon;
grant execute on function public.workspace_has_permission(uuid,text),public.create_workspace_team(uuid,text,text,jsonb),public.update_workspace_team(uuid,text,text,jsonb),public.set_workspace_team_members(uuid,uuid[]),public.workspace_usage_rows(uuid) to authenticated;
