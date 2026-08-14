-- Free onboarding: automatic personal workspace, 100 daily credits, five files,
-- no manual Free workspace/team creation, and invitation-based joining.

alter table public.billing_plans drop constraint if exists billing_plans_team_limit_check;
alter table public.billing_plans drop constraint if exists billing_plans_members_per_team_check;
alter table public.billing_plans add constraint billing_plans_team_limit_check check (team_limit >= 0);
alter table public.billing_plans add constraint billing_plans_members_per_team_check check (members_per_team is null or members_per_team >= 0);

update public.billing_plans
set credits=100,credit_interval='daily',attachment_limit=5,team_limit=0,members_per_team=0,
    beta_models=false,priority_support=false
where id='free';

update public.workspace_credit_wallets
set allowance=100,balance=least(balance,100),credit_interval='daily',updated_at=now()
where plan_id='free';

-- Joining an invited workspace is independent of owning the automatic Free home.
drop index if exists public.workspace_members_one_workspace_per_user_idx;

create or replace function private.provision_free_workspace(target_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid; target_organization uuid; account_name text;
begin
  if target_user is null or not exists(select 1 from auth.users where id=target_user) then
    raise exception 'ACCOUNT_NOT_FOUND';
  end if;

  select workspace.id into target_workspace
  from public.workspaces workspace
  join public.workspace_members membership on membership.workspace_id=workspace.id
  where workspace.created_by=target_user and workspace.is_personal and membership.user_id=target_user
  order by workspace.created_at limit 1;

  if target_workspace is null then
    select workspace.id into target_workspace
    from public.workspaces workspace
    join public.workspace_members membership on membership.workspace_id=workspace.id
    where workspace.created_by=target_user and membership.user_id=target_user and membership.role='owner'
    order by workspace.created_at limit 1;
    if target_workspace is not null then
      update public.workspaces set is_personal=true,updated_at=now() where id=target_workspace;
    end if;
  end if;

  if target_workspace is null then
    select coalesce(nullif(trim(profile.display_name),''),split_part(coalesce(account.email,''),'@',1),'MythMind user')
      into account_name
    from auth.users account left join public.profiles profile on profile.id=account.id
    where account.id=target_user;
    insert into public.organizations(name,created_by)
      values(left(account_name || '''s workspace',80),target_user) returning id into target_organization;
    insert into public.organization_members(organization_id,user_id,role)
      values(target_organization,target_user,'owner') on conflict do nothing;
    insert into public.workspaces(organization_id,name,created_by,is_personal)
      values(target_organization,'My workspace',target_user,true) returning id into target_workspace;
    insert into public.workspace_members(workspace_id,user_id,role,permissions)
      values(target_workspace,target_user,'owner','{"chat":true,"billing":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"send_chat_messages":true,"settings":true}'::jsonb)
      on conflict(workspace_id,user_id) do nothing;
  end if;

  insert into public.workspace_credit_wallets(workspace_id,plan_id,allowance,balance,credit_interval,timezone,next_grant_at)
    values(target_workspace,'free',100,100,'daily','UTC',(((now() at time zone 'UTC')::date+1)::timestamp at time zone 'UTC'))
    on conflict(workspace_id) do nothing;
  insert into public.workspace_subscriptions(workspace_id,plan_id,status)
    values(target_workspace,'free','inactive') on conflict(workspace_id) do nothing;
  update public.profiles set active_workspace_id=coalesce(active_workspace_id,target_workspace),updated_at=now() where id=target_user;
  return target_workspace;
end;
$$;

create or replace function public.ensure_free_workspace()
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return private.provision_free_workspace(auth.uid());
end;
$$;

-- The deployed auth trigger is the authoritative registration hook.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,display_name,avatar_url)
  values(new.id,coalesce(new.raw_user_meta_data->>'display_name',new.raw_user_meta_data->>'full_name',split_part(coalesce(new.email,''),'@',1)),new.raw_user_meta_data->>'avatar_url')
  on conflict(id) do update set
    display_name=coalesce(excluded.display_name,public.profiles.display_name),
    avatar_url=coalesce(excluded.avatar_url,public.profiles.avatar_url),updated_at=now();
  perform private.provision_free_workspace(new.id);
  return new;
end;
$$;

-- Existing accounts are repaired immediately; sign-in also calls ensure_free_workspace.
do $$ declare account record; begin
  for account in select id from auth.users loop perform private.provision_free_workspace(account.id); end loop;
end $$;

create or replace function public.create_team_workspace(workspace_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_workspace_id uuid; new_organization_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists(
    select 1 from public.workspace_members membership
    join public.workspace_credit_wallets wallet on wallet.workspace_id=membership.workspace_id
    where membership.user_id=auth.uid() and membership.role='owner' and wallet.plan_id<>'free'
  ) then raise exception 'PLAN_WORKSPACE_CREATION_REQUIRES_UPGRADE'; end if;
  if char_length(trim(workspace_name)) not between 1 and 80 then raise exception 'INVALID_WORKSPACE_NAME'; end if;
  insert into public.organizations(name,created_by) values(trim(workspace_name),auth.uid()) returning id into new_organization_id;
  insert into public.organization_members(organization_id,user_id,role) values(new_organization_id,auth.uid(),'owner');
  insert into public.workspaces(organization_id,name,created_by,is_personal)
    values(new_organization_id,trim(workspace_name),auth.uid(),false) returning id into new_workspace_id;
  insert into public.workspace_members(workspace_id,user_id,role,permissions)
    values(new_workspace_id,auth.uid(),'owner','{"chat":true,"billing":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"send_chat_messages":true,"settings":true}'::jsonb);
  insert into public.workspace_credit_wallets(workspace_id,plan_id,allowance,balance,credit_interval)
    values(new_workspace_id,'free',100,100,'daily');
  insert into public.workspace_subscriptions(workspace_id,plan_id,status) values(new_workspace_id,'free','inactive');
  update public.profiles set active_workspace_id=new_workspace_id,updated_at=now() where id=auth.uid();
  return new_workspace_id;
end;
$$;

create or replace function public.respond_workspace_invitation(invitation_id uuid,response text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation public.workspace_invitations; account_email text:=lower(coalesce(auth.jwt()->>'email',''));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if response not in ('accepted','rejected') then raise exception 'INVALID_RESPONSE'; end if;
  select * into invitation from public.workspace_invitations where id=invitation_id for update;
  if invitation.id is null or lower(invitation.email)<>account_email then raise exception 'INVITATION_NOT_FOUND'; end if;
  if invitation.status<>'pending' or invitation.expires_at<=now() then raise exception 'INVITATION_UNAVAILABLE'; end if;
  update public.workspace_invitations set status=response,responded_at=now() where id=invitation_id;
  if response='accepted' then
    insert into public.workspace_members(workspace_id,user_id,role,permissions)
    values(invitation.workspace_id,auth.uid(),invitation.role,
      case when invitation.role='admin' then '{"chat":true,"billing":true,"agents":true,"integrations":true,"invite":true,"manage_members":true,"manage_teams":true,"manage_settings":true,"view_usage":true,"send_chat_messages":true,"settings":true}'::jsonb else private.team_member_permissions() end)
    on conflict(workspace_id,user_id) do update set role=excluded.role,permissions=excluded.permissions,updated_at=now();
    update public.profiles set active_workspace_id=invitation.workspace_id,updated_at=now() where id=auth.uid();
  end if;
  return invitation.workspace_id;
end;
$$;

create or replace function private.enforce_message_attachment_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid; attachment_limit integer;
begin
  select conversations.workspace_id into target_workspace
  from public.messages join public.conversations on conversations.id=messages.conversation_id
  where messages.id=new.message_id;
  if target_workspace is null then attachment_limit:=5;
  else select plans.attachment_limit into attachment_limit from public.billing_plans plans where plans.id=private.workspace_plan(target_workspace); end if;
  if (select count(*) from public.message_attachments where message_id=new.message_id)>=coalesce(attachment_limit,5) then raise exception 'PLAN_ATTACHMENT_LIMIT_REACHED'; end if;
  return new;
end;
$$;

revoke all on function private.provision_free_workspace(uuid) from public,anon,authenticated;
revoke all on function public.ensure_free_workspace() from public,anon;
grant execute on function public.ensure_free_workspace() to authenticated;